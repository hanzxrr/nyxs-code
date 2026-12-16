//! Where a run's output goes: to the page's channel, and into a log of the turn in progress
//! that is replayed when a reloaded page attaches again.

use crate::agent::cli_outbox::{self, Batched, Leaves, Outbox};
use crate::agent::*;
use serde::Deserialize;
use std::sync::mpsc;
use tauri::ipc::Channel;

/// Where a run's output goes. The app's page can reload while Claude Code keeps working: the
/// output of the turn in progress is kept, and replayed to the reloaded page when it attaches
/// again, so the reply is rebuilt whole and the turn carries on.
/// Output reaches the page in batches (`cli_outbox.rs`).
#[derive(Default)]
pub(super) struct RunSink {
    pub(super) outbox: Outbox<ClaudeCodeEvent>,
    log: Vec<ClaudeCodeEvent>,
    log_bytes: usize,
    /// The last turn ended: the next line starts a new one, and a new log.
    after_result: bool,
    /// Control requests already answered, left out of a replay so they aren't asked twice.
    pub(super) answered: std::collections::HashSet<String>,
    pub(super) session_id: Option<String>,
    pub(super) exit: Option<Option<i32>>,
}

/// Past this a turn's log stops growing; a replay then rebuilds only its start.
const MAX_LOG_BYTES: usize = 128 * 1024 * 1024;

/// A replay goes in batches of this many events.
const REPLAY_BATCH: usize = 256;

#[derive(Deserialize)]
struct LineHead {
    #[serde(rename = "type")]
    kind: Option<String>,
    subtype: Option<String>,
    session_id: Option<String>,
    request_id: Option<String>,
}

/// A stream-json line's head. Claude Code writes `type` first, so for most lines it is read
/// from the line's start instead of parsing it whole (an assistant message or a file read can
/// be megabytes). `system` lines (the session id) and control requests (their id) are parsed.
fn line_head(line: &str) -> Option<LineHead> {
    if let Some(rest) = line.strip_prefix(r#"{"type":""#) {
        if let Some(kind) = rest.split('"').next() {
            if kind != "system" && kind != "control_request" {
                return Some(LineHead {
                    kind: Some(kind.to_string()),
                    subtype: None,
                    session_id: None,
                    request_id: None,
                });
            }
        }
    }
    serde_json::from_str::<LineHead>(line).ok()
}

impl RunSink {
    pub(super) fn attached(channel: Channel<ClaudeCodeEvent>) -> Self {
        RunSink {
            outbox: Outbox::attached(channel),
            ..RunSink::default()
        }
    }

    /// Sends the output to the page in batches from now on: `spawn_flusher` gets the other end.
    pub(super) fn batched(&mut self) -> mpsc::Receiver<()> {
        self.outbox.batched()
    }

    /// The page went away (it reloads): what wasn't sent to it is in the log for its replay.
    pub(super) fn detach(&mut self) {
        self.outbox.detach();
    }

    /// Sends what's pending, in one message.
    pub(super) fn flush(&mut self) {
        self.outbox.flush();
    }

    fn send(&mut self, event: ClaudeCodeEvent) {
        let leaves = match event {
            ClaudeCodeEvent::Exit { .. } => Leaves::Last,
            _ => Leaves::WithTheNext,
        };
        self.outbox.send(event, leaves);
    }

    pub(super) fn emit(&mut self, event: ClaudeCodeEvent) {
        if let ClaudeCodeEvent::Stdout { line } = &event {
            let head = line_head(line);
            let kind = head.as_ref().and_then(|h| h.kind.as_deref()).unwrap_or("");
            if let Some(h) = head.as_ref().filter(|h| {
                h.kind.as_deref() == Some("system") && h.subtype.as_deref() == Some("init")
            }) {
                self.session_id = h.session_id.clone().or(self.session_id.take());
            }
            // Answers to the app's own requests (usage, context) are only for whoever asked, and
            // the guessed next prompt comes after the turn's result without starting a new one.
            if kind != "control_response" && kind != "prompt_suggestion" {
                if self.after_result {
                    self.log.clear();
                    self.log_bytes = 0;
                    self.answered.clear();
                    self.after_result = false;
                }
                self.record(event.clone(), line.len());
                if kind == "result" {
                    self.after_result = true;
                }
            }
        } else {
            let size = match &event {
                ClaudeCodeEvent::Stderr { line } => line.len(),
                _ => 0,
            };
            self.record(event.clone(), size);
        }
        self.send(event);
    }

    fn record(&mut self, event: ClaudeCodeEvent, size: usize) {
        if self.log_bytes + size <= MAX_LOG_BYTES {
            self.log_bytes += size;
            self.log.push(event);
        }
    }

    /// A turn is in progress: it started and hasn't sent its result yet.
    pub(super) fn busy(&self) -> bool {
        !self.after_result
            && self
                .log
                .iter()
                .any(|e| matches!(e, ClaudeCodeEvent::Stdout { .. }))
    }

    /// Sends the turn's log in batches of `REPLAY_BATCH` (a long turn is thousands of events).
    pub(super) fn replay_to(&self, channel: &Channel<ClaudeCodeEvent>) {
        let kept: Vec<ClaudeCodeEvent> = self
            .log
            .iter()
            .filter(|event| {
                let ClaudeCodeEvent::Stdout { line } = event else {
                    return true;
                };
                !line_head(line)
                    .filter(|h| h.kind.as_deref() == Some("control_request"))
                    .and_then(|h| h.request_id)
                    .is_some_and(|id| self.answered.contains(&id))
            })
            .cloned()
            .collect();
        for batch in kept.chunks(REPLAY_BATCH) {
            let _ = channel.send(ClaudeCodeEvent::Batch {
                events: batch.to_vec(),
            });
        }
    }
}

/// Sends the run's pending output when its time comes (`cli_outbox::spawn_flusher`).
pub(super) fn spawn_flusher(sink: &Arc<Mutex<RunSink>>, wake: mpsc::Receiver<()>) {
    cli_outbox::spawn_flusher(sink, wake, |s| &mut s.outbox);
}

fn as_str<S: serde::Serializer>(line: &Arc<str>, s: S) -> Result<S::Ok, S::Error> {
    s.serialize_str(line)
}

/// A line of JSON goes as the JSON itself, so the page parses it once: as a string, the event's
/// JSON escaped it and the page parsed it twice (3 ms instead of 2 for a 1.8 MB tool result).
/// Any other line, or one that isn't an object, goes as a string.
fn as_json_or_str<S: serde::Serializer>(line: &Arc<str>, s: S) -> Result<S::Ok, S::Error> {
    use serde::Serialize;
    if line.trim_start().starts_with('{') {
        if let Ok(raw) = serde_json::from_str::<&serde_json::value::RawValue>(line) {
            return raw.serialize(s);
        }
    }
    s.serialize_str(line)
}

/// A line is shared (`Arc<str>`) between the log and what goes to the page, so keeping it for
/// a replay doesn't copy it.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ClaudeCodeEvent {
    Stdout {
        #[serde(serialize_with = "as_json_or_str")]
        line: Arc<str>,
    },
    Stderr {
        #[serde(serialize_with = "as_str")]
        line: Arc<str>,
    },
    Exit {
        code: Option<i32>,
    },
    /// Several of the others, in order.
    Batch {
        events: Vec<ClaudeCodeEvent>,
    },
}

impl Batched for ClaudeCodeEvent {
    fn batch(events: Vec<Self>) -> Self {
        ClaudeCodeEvent::Batch { events }
    }
}

#[cfg(test)]
mod run_sink_tests {
    use super::*;
    use crate::agent::cli_outbox::{recording, FLUSH_EVERY};

    fn out(line: &str) -> ClaudeCodeEvent {
        ClaudeCodeEvent::Stdout { line: line.into() }
    }

    #[test]
    fn a_line_of_json_goes_as_json_and_any_other_as_text() {
        let json = |e: &ClaudeCodeEvent| serde_json::to_string(e).unwrap();
        assert_eq!(
            json(&out(r#"{"type":"assistant","text":"a \"b\""}"#)),
            r#"{"kind":"stdout","line":{"type":"assistant","text":"a \"b\""}}"#
        );
        for text in ["warning: not json", r#"{"cut":"#, "42"] {
            assert_eq!(
                json(&out(text)),
                serde_json::json!({ "kind": "stdout", "line": text }).to_string()
            );
        }
        let err = ClaudeCodeEvent::Stderr {
            line: r#"{"a":1}"#.into(),
        };
        assert_eq!(json(&err), r#"{"kind":"stderr","line":"{\"a\":1}"}"#);
    }

    #[test]
    fn streamed_lines_reach_the_page_in_batches() {
        let (channel, got) = recording();
        let mut sink = RunSink::attached(channel);
        let wake = sink.batched();
        let sink = Arc::new(Mutex::new(sink));
        spawn_flusher(&sink, wake);
        for n in 0..3 {
            emit_line(&sink, &format!(r#"{{"type":"stream_event","n":{n}}}"#));
        }
        std::thread::sleep(FLUSH_EVERY * 10);
        let messages = got.lock().unwrap_or_else(|e| e.into_inner()).clone();
        // The first goes at once, the two right after it together.
        assert_eq!(messages.len(), 2, "{messages:?}");
        assert!(messages[0].starts_with(r#"{"kind":"stdout""#));
        assert!(
            messages[1].starts_with(r#"{"kind":"batch""#)
                && messages[1].contains(r#"{"type":"stream_event","n":2}"#)
        );

        // The exit goes with whatever is pending, at once.
        emit_line(&sink, r#"{"type":"result","subtype":"success"}"#);
        sink.lock()
            .unwrap_or_else(|e| e.into_inner())
            .emit(ClaudeCodeEvent::Exit { code: Some(0) });
        let messages = got.lock().unwrap_or_else(|e| e.into_inner()).clone();
        assert!(messages
            .last()
            .unwrap()
            .contains(r#"{"kind":"exit","code":0}"#));
    }

    fn emit_line(sink: &Mutex<RunSink>, line: &str) {
        sink.lock()
            .unwrap_or_else(|e| e.into_inner())
            .emit(out(line));
    }

    #[test]
    fn a_lines_type_is_read_from_its_start() {
        let big = format!(r#"{{"type":"assistant","message":"{}"}}"#, "x".repeat(1000));
        assert_eq!(line_head(&big).unwrap().kind.as_deref(), Some("assistant"));
        let init = line_head(r#"{"type":"system","subtype":"init","session_id":"s"}"#).unwrap();
        assert_eq!(init.session_id.as_deref(), Some("s"));
        let ask = line_head(r#"{"type":"control_request","request_id":"r1"}"#).unwrap();
        assert_eq!(ask.request_id.as_deref(), Some("r1"));
        let other_order = line_head(r#"{"session_id":"s","type":"result"}"#).unwrap();
        assert_eq!(other_order.kind.as_deref(), Some("result"));
    }

    #[test]
    fn keeps_only_the_turn_in_progress() {
        let mut sink = RunSink::default();
        assert!(!sink.busy());
        sink.emit(out(
            r#"{"type":"system","subtype":"init","session_id":"s-1"}"#,
        ));
        sink.emit(out(r#"{"type":"stream_event","event":{}}"#));
        assert!(sink.busy());
        assert_eq!(sink.session_id.as_deref(), Some("s-1"));
        sink.emit(out(r#"{"type":"result","subtype":"success"}"#));
        assert!(!sink.busy());
        assert_eq!(sink.log.len(), 3);

        // The app's own requests while idle neither start a turn nor clear the last one.
        sink.emit(out(
            r#"{"type":"control_response","response":{"request_id":"nyxs-1"}}"#,
        ));
        assert!(!sink.busy());
        assert_eq!(sink.log.len(), 3);

        // Nor does the next-prompt guess the CLI sends once the turn is over.
        sink.emit(out(
            r#"{"type":"prompt_suggestion","suggestion":"Run the tests","session_id":"s-1"}"#,
        ));
        assert!(!sink.busy());
        assert_eq!(sink.log.len(), 3);

        sink.answered.insert("old".into());
        sink.emit(out(r#"{"type":"user","isReplay":true}"#));
        assert!(sink.busy());
        assert_eq!(sink.log.len(), 1);
        assert!(sink.answered.is_empty());
    }
}
