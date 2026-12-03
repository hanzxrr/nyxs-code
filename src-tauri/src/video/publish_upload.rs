//! YouTube's resumable upload
//! (https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol): a POST with
//! the video's data answers where to send the file, which goes in pieces; after a dropped
//! connection YouTube says how much it has, and the rest goes on from there.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use reqwest::blocking::{Client, RequestBuilder, Response};
use reqwest::header::{
    AUTHORIZATION, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, LOCATION, RANGE,
};
use reqwest::redirect::Policy;
use serde_json::Value;

pub const YOUTUBE_UPLOAD: &str = "https://www.googleapis.com/upload/youtube/v3/videos";

/// Pieces must be a multiple of 256 KB.
const CHUNK: u64 = 8 * 1024 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5 * 60);
/// Tries in a row without YouTube taking another byte.
const MAX_TRIES: u32 = 6;

#[derive(Debug, PartialEq)]
pub struct Outcome {
    pub video_id: String,
    /// What YouTube says it left the video as.
    pub privacy: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum UploadError {
    Cancelled,
    /// The access token isn't valid: the user has to connect again.
    SignIn,
    /// YouTube said no, with its reason.
    Rejected(String),
    Network(String),
    /// Every byte went out and no answer came back.
    Unconfirmed,
}

pub fn send(
    endpoint: &str,
    token: &str,
    file: &Path,
    body: &Value,
    stop: &AtomicBool,
    progress: &dyn Fn(u64, u64),
) -> Result<Outcome, UploadError> {
    Upload {
        client: client()?,
        endpoint,
        token,
        stop,
        chunk: CHUNK,
        pause: Duration::from_secs(1),
    }
    .run(file, body, progress)
}

/// 308 is YouTube's "go on", not a redirect to follow.
pub(super) fn client() -> Result<Client, UploadError> {
    Client::builder()
        .redirect(Policy::none())
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|e| UploadError::Network(e.to_string()))
}

pub(super) struct Upload<'a> {
    pub client: Client,
    pub endpoint: &'a str,
    pub token: &'a str,
    pub stop: &'a AtomicBool,
    pub chunk: u64,
    /// The first wait after a failure; it doubles.
    pub pause: Duration,
}

/// What YouTube answered to a piece.
enum Step {
    Done(Outcome),
    /// It has this many bytes.
    Has(u64),
    Retry(String),
}

impl Upload<'_> {
    pub fn run(
        &self,
        file: &Path,
        body: &Value,
        progress: &dyn Fn(u64, u64),
    ) -> Result<Outcome, UploadError> {
        let io = |e: std::io::Error| UploadError::Network(format!("{}: {e}", file.display()));
        let mut f = File::open(file).map_err(io)?;
        let total = f.metadata().map_err(io)?.len();
        if total == 0 {
            return Err(UploadError::Rejected("the file is empty".into()));
        }
        let session = self.open_session(body, total)?;
        let mut at = 0u64;
        let mut all_sent = false;
        let mut tries = 0u32;
        // Once the last byte is out, YouTube may have the video whatever happens to its answer.
        let ended = |all_sent: bool, or: UploadError| {
            if all_sent {
                UploadError::Unconfirmed
            } else {
                or
            }
        };
        progress(0, total);
        loop {
            if self.stop.load(Ordering::Relaxed) {
                return Err(ended(all_sent, UploadError::Cancelled));
            }
            let len = self.chunk.min(total - at);
            let mut piece = vec![0u8; len as usize];
            f.seek(SeekFrom::Start(at)).map_err(io)?;
            f.read_exact(&mut piece).map_err(io)?;
            all_sent |= at + len == total;
            let sent = self
                .put(&session)
                .header(CONTENT_TYPE, "video/mp4")
                .header(
                    CONTENT_RANGE,
                    format!("bytes {at}-{}/{total}", at + len - 1),
                )
                .body(piece)
                .send();
            let mut step = self.step(sent)?;
            while let Step::Retry(why) = step {
                tries += 1;
                if tries >= MAX_TRIES {
                    return Err(ended(all_sent, UploadError::Network(why)));
                }
                if self.wait(self.pause * 2u32.pow(tries - 1)) {
                    return Err(ended(all_sent, UploadError::Cancelled));
                }
                let asked = self
                    .put(&session)
                    .header(CONTENT_LENGTH, 0)
                    .header(CONTENT_RANGE, format!("bytes */{total}"))
                    .send();
                step = self.step(asked)?;
            }
            match step {
                Step::Done(o) => {
                    progress(total, total);
                    return Ok(o);
                }
                Step::Has(n) => {
                    if n >= total {
                        return Err(UploadError::Unconfirmed);
                    }
                    if n > at {
                        tries = 0;
                    } else {
                        tries += 1;
                        if tries >= MAX_TRIES {
                            return Err(ended(
                                all_sent,
                                UploadError::Network("YouTube stopped taking the file".into()),
                            ));
                        }
                    }
                    at = n;
                    progress(at, total);
                }
                Step::Retry(_) => unreachable!("the loop above ends on an answer"),
            }
        }
    }

    fn put(&self, session: &str) -> RequestBuilder {
        self.client
            .put(session)
            .header(AUTHORIZATION, format!("Bearer {}", self.token))
    }

    /// Where to send the file. It's only used on the host that was asked: the token goes with it.
    fn open_session(&self, body: &Value, total: u64) -> Result<String, UploadError> {
        let url = format!("{}?uploadType=resumable&part=snippet,status", self.endpoint);
        let res = self
            .client
            .post(url)
            .header(AUTHORIZATION, format!("Bearer {}", self.token))
            .header(CONTENT_TYPE, "application/json; charset=UTF-8")
            .header("X-Upload-Content-Length", total)
            .header("X-Upload-Content-Type", "video/mp4")
            .body(body.to_string())
            .send()
            .map_err(|e| UploadError::Network(plain(&e)))?;
        if !res.status().is_success() {
            return Err(refused(res));
        }
        let location = res
            .headers()
            .get(LOCATION)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let origin = |u: &str| reqwest::Url::parse(u).ok().map(|u| u.origin());
        if location.is_empty() || origin(&location) != origin(self.endpoint) {
            return Err(UploadError::Network(
                "YouTube didn't say where to send the file".into(),
            ));
        }
        Ok(location)
    }

    fn step(&self, sent: Result<Response, reqwest::Error>) -> Result<Step, UploadError> {
        let res = match sent {
            Ok(r) => r,
            Err(e) => return Ok(Step::Retry(plain(&e))),
        };
        let code = res.status().as_u16();
        match code {
            200 | 201 => {
                let text = res.text().unwrap_or_default();
                let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
                match v.get("id").and_then(Value::as_str) {
                    Some(id) => Ok(Step::Done(Outcome {
                        video_id: id.to_string(),
                        privacy: v
                            .pointer("/status/privacyStatus")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                    })),
                    None => Err(UploadError::Unconfirmed),
                }
            }
            308 => Ok(Step::Has(
                res.headers()
                    .get(RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|r| r.rsplit('-').next()?.parse::<u64>().ok())
                    .map_or(0, |last| last + 1),
            )),
            429 | 500..=599 => Ok(Step::Retry(format!("YouTube answered {code}"))),
            _ => Err(refused(res)),
        }
    }

    /// Waits, in small steps so a cancel is noticed. True when it was cancelled.
    fn wait(&self, total: Duration) -> bool {
        let mut left = total;
        while !left.is_zero() && !self.stop.load(Ordering::Relaxed) {
            let now = left.min(Duration::from_millis(100));
            std::thread::sleep(now);
            left -= now;
        }
        self.stop.load(Ordering::Relaxed)
    }
}

/// An error without its URL: the session's address is as good as a key.
fn plain(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        "the connection timed out".into()
    } else if e.is_connect() {
        "couldn't connect".into()
    } else {
        "the connection dropped".into()
    }
}

/// YouTube's refusal, with its own words.
fn refused(res: Response) -> UploadError {
    let code = res.status().as_u16();
    if code == 401 {
        return UploadError::SignIn;
    }
    let text = res.text().unwrap_or_default();
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let text_at = |p: &str| v.pointer(p).and_then(Value::as_str).unwrap_or("");
    UploadError::Rejected(
        match (text_at("/error/errors/0/reason"), text_at("/error/message")) {
            ("", "") => format!("HTTP {code}"),
            ("", m) => m.to_string(),
            (r, "") => r.to_string(),
            (r, m) => format!("{m} ({r})"),
        },
    )
}
