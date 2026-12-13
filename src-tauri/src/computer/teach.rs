//! Teach mode: the agent shows the user how to use an app, one step at a time. Each step rings
//! a control of a window (found through UI Automation or Accessibility, or a point of a
//! screenshot) and puts a guide balloon beside it with the agent's text and a Next button, then
//! waits for the user: they do the step themselves and press Next, or End to stop the guide.
//!
//! Both windows are Nyxs' own, above everything and out of screenshots, like the computer-use
//! frame. The ring lets clicks through to the app; the balloon takes them without taking the
//! focus from the app. The balloon's page answers by navigating to `ANSWER_HOST`, which the
//! window refuses and reads here, so it needs no access to the app's commands.

use std::sync::{mpsc, Mutex, OnceLock};
use std::time::Duration;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const BALLOON: &str = "computer-teach";
const RING: &str = "computer-teach-ring";
/// Where the balloon's page sends the user's answer and its own size.
const ANSWER_HOST: &str = "teach.nyxs.invalid";
/// The longest a step waits for the user. Claude Code doesn't cut it sooner: Nyxs' computer
/// server is an `sdk` one, which has no idle timeout there, and its per-call limit defaults to
/// `1e8` ms unless the user sets `MCP_TOOL_TIMEOUT`.
const MAX_WAIT: Duration = Duration::from_secs(30 * 60);

/// The balloon's layout in CSS pixels, as `computer-teach.html` draws it: the card's width, the
/// empty margin around it (room for its shadow), the arrow's height and the gap between the
/// arrow's tip and the control.
const CARD_W: f64 = 300.0;
const PAD: f64 = 12.0;
const ARROW: f64 = 8.0;
const GAP: f64 = 6.0;
/// How far the arrow stays from the card's corners.
const ARROW_INSET: f64 = 20.0;
/// The ring's margin around the control.
const RING_PAD: f64 = 4.0;
/// A point of a screenshot is ringed as a square this wide.
const POINT_SIZE: f64 = 28.0;

/// A rectangle on the desktop, in the displays' units (physical pixels on Windows, points on
/// macOS).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Where the balloon goes for a control.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Placement {
    pub window: Rect,
    /// Below the control (its arrow on top) or above it.
    pub below: bool,
    /// The arrow's center from the card's left edge, in CSS pixels.
    pub arrow: f64,
}

/// The balloon for a card `card_h` CSS pixels tall beside `target`, on `display`, at `scale`
/// display units per CSS pixel: below the control when it fits, else above, else as close as
/// the display allows; centered on it, kept on the display, the arrow pointing at its center.
pub(super) fn place(target: Rect, display: Rect, scale: f64, card_h: f64) -> Placement {
    let px = |css: f64| (css * scale).round() as i32;
    let w = px(CARD_W + 2.0 * PAD);
    let h = px(card_h + ARROW + 2.0 * PAD);
    let center = target.x + target.w / 2;
    let x = (center - w / 2).clamp(display.x, (display.x + display.w - w).max(display.x));
    let below_y = target.y + target.h + px(GAP) - px(PAD);
    let above_y = target.y - px(GAP) - h + px(PAD);
    let bottom = display.y + display.h;
    let (below, y) = if below_y + h <= bottom {
        (true, below_y)
    } else if above_y >= display.y {
        (false, above_y)
    } else {
        // Taller than the room on either side: over the control, inside the display.
        (true, below_y.clamp(display.y, (bottom - h).max(display.y)))
    };
    let arrow = ((center - x) as f64 / scale - PAD).clamp(ARROW_INSET, CARD_W - ARROW_INSET);
    Placement {
        window: Rect { x, y, w, h },
        below,
        arrow,
    }
}

/// The ring around `target`.
pub(super) fn ring_rect(target: Rect, scale: f64) -> Rect {
    let pad = (RING_PAD * scale).round() as i32;
    Rect {
        x: target.x - pad,
        y: target.y - pad,
        w: target.w + 2 * pad,
        h: target.h + 2 * pad,
    }
}

/// A point of the desktop ringed as a small square.
pub(super) fn point_rect(x: i32, y: i32, scale: f64) -> Rect {
    let half = (POINT_SIZE * scale / 2.0).round() as i32;
    Rect {
        x: x - half,
        y: y - half,
        w: 2 * half,
        h: 2 * half,
    }
}

/// What the user did with a step.
#[derive(Debug, PartialEq)]
pub enum Answer {
    Next,
    End,
    /// The turn stopped, another step replaced this one, or the user never answered.
    Gone,
}

impl Answer {
    pub fn as_str(&self) -> &'static str {
        match self {
            Answer::Next => "next",
            Answer::End => "end",
            Answer::Gone => "gone",
        }
    }
}

/// The step on screen: where it points, and who waits for its answer.
struct Step {
    target: Rect,
    display: Rect,
    scale: f64,
    answer: mpsc::Sender<Answer>,
}

fn current() -> &'static Mutex<Option<Step>> {
    static STEP: OnceLock<Mutex<Option<Step>>> = OnceLock::new();
    STEP.get_or_init(|| Mutex::new(None))
}

/// What the balloon's page says, from the address it navigates to.
#[derive(Debug, PartialEq)]
enum PageSays {
    Answer(Answer),
    /// Its card is this tall, in CSS pixels.
    Height(f64),
}

fn page_says(url: &tauri::Url) -> Option<PageSays> {
    if url.host_str() != Some(ANSWER_HOST) {
        return None;
    }
    match url.path() {
        "/next" => Some(PageSays::Answer(Answer::Next)),
        "/end" => Some(PageSays::Answer(Answer::End)),
        "/size" => url
            .query_pairs()
            .find(|(k, _)| k == "h")
            .and_then(|(_, v)| v.parse::<f64>().ok())
            .filter(|h| h.is_finite() && *h > 0.0)
            .map(|h| PageSays::Height(h.min(2000.0))),
        _ => None,
    }
}

fn on_page(app: &AppHandle, says: PageSays) {
    match says {
        PageSays::Answer(a) => {
            if let Some(step) = current().lock().unwrap_or_else(|e| e.into_inner()).take() {
                let _ = step.answer.send(a);
            }
        }
        PageSays::Height(card_h) => {
            let (target, display, scale) = {
                let s = current().lock().unwrap_or_else(|e| e.into_inner());
                let Some(step) = s.as_ref() else { return };
                (step.target, step.display, step.scale)
            };
            let p = place(target, display, scale, card_h);
            let (Some(balloon), Some(ring)) = (
                app.get_webview_window(BALLOON),
                app.get_webview_window(RING),
            ) else {
                return;
            };
            let _ = balloon.eval(format!(
                "window.nyxsTeachPlace && window.nyxsTeachPlace({}, {:.1})",
                p.below, p.arrow
            ));
            let r = ring_rect(target, scale);
            super::overlay::place_window(&ring, r.x, r.y, r.w, r.h);
            let w = p.window;
            super::overlay::place_window(&balloon, w.x, w.y, w.w, w.h);
        }
    }
}

/// The step's text and the buttons' labels, as the page takes them.
fn step_json(text: &str, next: &str, end: &str) -> String {
    serde_json::json!({ "text": text, "next": next, "end": end }).to_string()
}

fn build(app: &AppHandle, label: &str, query: String) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(label) {
        return Ok(w);
    }
    let answers = app.clone();
    let _job = crate::stall_watch::doing("open-computer-guide");
    WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App(format!("computer-teach.html?{query}").into()),
    )
    .title("Nyxs guide")
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .focused(false)
    .visible(false)
    .on_navigation(move |url| match page_says(url) {
        Some(says) => {
            let app = answers.clone();
            // Off the webview's own callback: placing the windows goes through the event loop.
            std::thread::spawn(move || on_page(&app, says));
            false
        }
        None => url.host_str() != Some(ANSWER_HOST),
    })
    .build()
    .map_err(|e| format!("Couldn't show the guide: {e}"))
}

/// Shows one step and waits for the user's answer (or `cancel`, or `MAX_WAIT`).
pub fn show_step(
    app: &AppHandle,
    target: Rect,
    display: Rect,
    scale: f64,
    text: &str,
    next: &str,
    end: &str,
) -> Result<Answer, String> {
    let (tx, rx) = mpsc::channel();
    // A step still on screen (its turn stopped without saying so) gives way.
    if let Some(old) = current()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .replace(Step {
            target,
            display,
            scale,
            answer: tx,
        })
    {
        let _ = old.answer.send(Answer::Gone);
    }
    let json = step_json(text, next, end);
    let ring = build(app, RING, "ring=1".into())?;
    let _ = ring.set_ignore_cursor_events(true);
    let fresh = app.get_webview_window(BALLOON).is_none();
    let balloon = build(
        app,
        BALLOON,
        format!("step={}", super::overlay::url_encode(&json)),
    )?;
    // A new page draws the step from its address and reports its size once loaded.
    if !fresh {
        let _ = balloon.eval(format!("window.nyxsTeach && window.nyxsTeach({json})"));
    }
    let answer = rx.recv_timeout(MAX_WAIT).unwrap_or(Answer::Gone);
    hide(app);
    Ok(answer)
}

/// Takes the guide off the screen; a step waiting is answered `Gone`.
pub fn cancel(app: &AppHandle) {
    if let Some(step) = current().lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = step.answer.send(Answer::Gone);
    }
    hide(app);
}

fn hide(app: &AppHandle) {
    for label in [BALLOON, RING] {
        if let Some(w) = app.get_webview_window(label) {
            super::overlay::hide_window(&w);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Rect = Rect {
        x: 0,
        y: 0,
        w: 1920,
        h: 1080,
    };

    #[test]
    fn the_balloon_goes_below_the_control_and_points_at_it() {
        let button = Rect {
            x: 900,
            y: 100,
            w: 120,
            h: 30,
        };
        let p = place(button, SCREEN, 1.0, 100.0);
        assert!(p.below);
        // 324 wide, centered on the button's center (960).
        assert_eq!(
            p.window,
            Rect {
                x: 798,
                y: 124,
                w: 324,
                h: 132
            }
        );
        // The arrow's tip sits GAP below the button: window top + PAD.
        assert_eq!(p.window.y + 12, 130 + 6);
        assert_eq!(p.arrow, 150.0);
    }

    #[test]
    fn near_the_bottom_it_goes_above_and_at_the_edge_it_stays_on_screen() {
        let low = Rect {
            x: 10,
            y: 1040,
            w: 40,
            h: 20,
        };
        let p = place(low, SCREEN, 1.0, 100.0);
        assert!(!p.below);
        assert_eq!(p.window.x, 0);
        assert_eq!(p.window.y + p.window.h - 12, 1040 - 6);
        // The arrow can't reach the button's center (30) past the card's corner.
        assert_eq!(p.arrow, 20.0);
    }

    #[test]
    fn sizes_follow_the_displays_scale() {
        let p = place(
            Rect {
                x: 2000,
                y: 200,
                w: 100,
                h: 40,
            },
            Rect {
                x: 1920,
                y: 0,
                w: 2880,
                h: 1620,
            },
            1.5,
            100.0,
        );
        assert_eq!((p.window.w, p.window.h), (486, 198));
        assert!(p.window.x >= 1920);
        assert_eq!(
            ring_rect(
                Rect {
                    x: 10,
                    y: 10,
                    w: 20,
                    h: 20
                },
                1.5
            ),
            Rect {
                x: 4,
                y: 4,
                w: 32,
                h: 32
            }
        );
        assert_eq!(
            point_rect(100, 100, 1.0),
            Rect {
                x: 86,
                y: 86,
                w: 28,
                h: 28
            }
        );
    }

    #[test]
    fn reads_what_the_page_says_and_nothing_else() {
        let u = |s: &str| tauri::Url::parse(s).unwrap();
        assert_eq!(
            page_says(&u("https://teach.nyxs.invalid/next")),
            Some(PageSays::Answer(Answer::Next))
        );
        assert_eq!(
            page_says(&u("https://teach.nyxs.invalid/end")),
            Some(PageSays::Answer(Answer::End))
        );
        assert_eq!(
            page_says(&u("https://teach.nyxs.invalid/size?h=118.5")),
            Some(PageSays::Height(118.5))
        );
        assert_eq!(page_says(&u("https://teach.nyxs.invalid/size?h=-1")), None);
        assert_eq!(page_says(&u("https://example.com/next")), None);
        assert_eq!(
            page_says(&u("http://tauri.localhost/computer-teach.html")),
            None
        );
    }
}
