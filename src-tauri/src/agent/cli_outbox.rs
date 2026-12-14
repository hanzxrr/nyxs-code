//! A CLI run's output on its way to the page, sent in batches: a streamed reply is hundreds of
//! lines a second, and one IPC message per line kept the page busy. Claude Code's runs
//! (`claude_code/sink.rs`) and the other CLIs' (`agent_cli.rs`) send through it.

use super::*;
use std::sync::mpsc;
use tauri::ipc::Channel;

/// At most one message to the page per this long while output streams.
pub(super) const FLUSH_EVERY: Duration = Duration::from_millis(16);

/// An event that can carry several others, in order.
pub(super) trait Batched: Serialize {
    fn batch(events: Vec<Self>) -> Self
    where
        Self: Sized;
}

/// When an event leaves for the page. Whatever waits goes before it, in the same message.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Leaves {
    /// At once when nothing was sent in the last `FLUSH_EVERY`, else once it has passed.
    WithTheNext,
    Now,
    /// Now, as the run's last: the flusher ends.
    Last,
}

/// Where a run's output leaves from. An event that comes right after another waits in `pending`
/// until `FLUSH_EVERY` has passed since the last send, and the run's flusher (`spawn_flusher`)
/// sends it then.
pub(super) struct Outbox<E> {
    /// The page's channel, none while the page reloads.
    channel: Option<Channel<E>>,
    pending: Vec<E>,
    last_send: Option<Instant>,
    /// Wakes the run's flusher when `pending` gets its first event. Without one (tests), every
    /// event is sent at once.
    wake: Option<mpsc::Sender<()>>,
}

impl<E> Default for Outbox<E> {
    fn default() -> Self {
        Outbox {
            channel: None,
            pending: Vec::new(),
            last_send: None,
            wake: None,
        }
    }
}

impl<E: Batched> Outbox<E> {
    pub(super) fn attached(channel: Channel<E>) -> Self {
        Outbox {
            channel: Some(channel),
            ..Outbox::default()
        }
    }

    /// Sends in batches from now on: `spawn_flusher` gets the other end.
    pub(super) fn batched(&mut self) -> mpsc::Receiver<()> {
        let (tx, rx) = mpsc::channel();
        self.wake = Some(tx);
        rx
    }

    pub(super) fn is_attached(&self) -> bool {
        self.channel.is_some()
    }

    /// The output goes to this page from now on. What's pending was for the one before it.
    pub(super) fn attach(&mut self, channel: Channel<E>) {
        self.flush();
        self.channel = Some(channel);
    }

    /// The page went away (it reloads), and what wasn't sent to it yet with it.
    pub(super) fn detach(&mut self) {
        self.channel = None;
        self.pending.clear();
    }

    /// Sends what's pending, in one message.
    pub(super) fn flush(&mut self) {
        if self.pending.is_empty() {
            return;
        }
        let mut events = std::mem::take(&mut self.pending);
        let message = if events.len() == 1 {
            events.remove(0)
        } else {
            E::batch(events)
        };
        self.last_send = Some(Instant::now());
        if let Some(channel) = &self.channel {
            if channel.send(message).is_err() {
                self.channel = None;
            }
        }
    }

    /// How long the flusher waits before sending what's pending.
    fn until_flush(&self) -> Duration {
        self.last_send
            .map_or(Duration::ZERO, |t| FLUSH_EVERY.saturating_sub(t.elapsed()))
    }

    pub(super) fn send(&mut self, event: E, leaves: Leaves) {
        if self.channel.is_none() {
            return;
        }
        self.pending.push(event);
        if leaves == Leaves::Last {
            self.wake = None;
        }
        let Some(wake) = &self.wake else {
            return self.flush();
        };
        if leaves == Leaves::Now {
            return self.flush();
        }
        if self.pending.len() == 1 && self.until_flush().is_zero() {
            return self.flush();
        }
        if self.pending.len() == 1 && wake.send(()).is_err() {
            self.flush();
        }
    }
}

/// Sends a run's pending output once `FLUSH_EVERY` has passed since the last send, each time
/// `Outbox::send` wakes it. It ends with the run: on its last event, or once its sink is gone.
pub(super) fn spawn_flusher<S: Send + 'static, E: Batched + 'static>(
    sink: &Arc<Mutex<S>>,
    wake: mpsc::Receiver<()>,
    outbox: fn(&mut S) -> &mut Outbox<E>,
) {
    let sink = Arc::downgrade(sink);
    std::thread::spawn(move || {
        while wake.recv().is_ok() {
            let Some(sink) = sink.upgrade() else {
                return;
            };
            let wait = outbox(&mut sink.lock().unwrap_or_else(|e| e.into_inner())).until_flush();
            std::thread::sleep(wait);
            outbox(&mut sink.lock().unwrap_or_else(|e| e.into_inner())).flush();
        }
    });
}

/// A page's channel that keeps the JSON of each message it gets.
#[cfg(test)]
pub(super) fn recording<E>() -> (Channel<E>, Arc<Mutex<Vec<String>>>) {
    let got = Arc::new(Mutex::new(Vec::new()));
    let keep = got.clone();
    let channel = Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(json) = body {
            keep.lock().unwrap_or_else(|e| e.into_inner()).push(json);
        }
        Ok(())
    });
    (channel, got)
}
