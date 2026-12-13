//! Where a tab's page is, and its back and forward history.

use tauri::{AppHandle, Manager};

use super::pages::{find, with_pages};

/// Read in the page after it moves: where it is, and what its history allows. `navigation` is
/// Chromium's Navigation API; where it's missing (WebKit) the tab keeps to its own history.
const NAV_JS: &str = "({url: location.href, length: history.length, canBack: window.navigation ? navigation.canGoBack : null, canForward: window.navigation ? navigation.canGoForward : null})";

/// What the tab hears when its page moves on its own (`preview-nav`).
#[derive(serde::Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct NavReport {
    tab: String,
    url: String,
    nav: u64,
    length: u32,
    can_back: Option<bool>,
    can_forward: Option<bool>,
}

/// The report for what `NAV_JS` returned, or None for a page that isn't a website (the blank
/// page a webview starts on, an error page).
fn nav_report(tab: &str, nav: u64, v: &serde_json::Value) -> Option<NavReport> {
    let url = v.get("url")?.as_str()?;
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return None;
    }
    Some(NavReport {
        tab: tab.to_string(),
        url: url.to_string(),
        nav,
        length: v
            .get("length")
            .and_then(|l| l.as_u64())
            .map_or(0, |l| l as u32),
        can_back: v.get("canBack").and_then(|b| b.as_bool()),
        can_forward: v.get("canForward").and_then(|b| b.as_bool()),
    })
}

/// Tells the tab where its page is now. The page is asked, rather than trusting the event's
/// address, because only the page knows its history; the answer is dropped if the tab asked
/// for another address meanwhile.
pub(super) fn report_nav(wv: &tauri::Webview) {
    use tauri::Emitter;
    let label = wv.label().to_string();
    let Some((tab, nav)) = with_pages(|pages| {
        pages
            .iter()
            .find(|(_, p)| p.label == label)
            .map(|(t, p)| (t.clone(), p.nav))
    }) else {
        return;
    };
    let app = wv.app_handle().clone();
    let _ = wv.eval_with_callback(NAV_JS, move |raw| {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&raw) else {
            return;
        };
        let Some(report) = nav_report(&tab, nav, &value) else {
            return;
        };
        let current = with_pages(|pages| match pages.get_mut(&tab) {
            Some(p) if p.label == label && p.nav == nav => {
                p.url = report.url.clone();
                true
            }
            _ => false,
        });
        if current {
            let _ = app.emit("preview-nav", report);
        }
    });
}

/// On Windows the page also reports what a page load never shows: a script changing the
/// address (`pushState`, a `#hash`) and a step back or forward in its history.
pub(super) fn watch_address(wv: &tauri::Webview) {
    #[cfg(windows)]
    {
        use webview2_com::{HistoryChangedEventHandler, SourceChangedEventHandler};
        let label = wv.label().to_string();
        let app = wv.app_handle().clone();
        let _ = wv.with_webview(move |pw| unsafe {
            let Ok(core) = pw.controller().CoreWebView2() else {
                return;
            };
            let report = move || {
                if let Some(wv) = app.get_webview(&label) {
                    report_nav(&wv);
                }
            };
            let on_source = report.clone();
            let mut token = Default::default();
            let _ = core.add_SourceChanged(
                &SourceChangedEventHandler::create(Box::new(move |_, _| {
                    on_source();
                    Ok(())
                })),
                &mut token,
            );
            let _ = core.add_HistoryChanged(
                &HistoryChangedEventHandler::create(Box::new(move |_, _| {
                    report();
                    Ok(())
                })),
                &mut token,
            );
        });
    }
    #[cfg(not(windows))]
    let _ = wv;
}

/// Steps the tab's page through its own history, as the browser's back and forward buttons do.
#[tauri::command]
pub async fn preview_history(app: AppHandle, tab: String, delta: i32) -> Result<(), String> {
    let wv = find(&app, &tab).ok_or("This tab has no website open.")?;
    wv.eval(format!("history.go({delta})"))
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reports_a_website_with_its_history() {
        let v = json!({"url": "https://example.com/a?b=1#c", "length": 3, "canBack": true, "canForward": false});
        assert_eq!(
            nav_report("tab-1", 7, &v),
            Some(NavReport {
                tab: "tab-1".into(),
                url: "https://example.com/a?b=1#c".into(),
                nav: 7,
                length: 3,
                can_back: Some(true),
                can_forward: Some(false),
            })
        );
        // WebKit has no Navigation API: the history buttons are left to the tab.
        let webkit = json!({"url": "http://localhost:3000/", "length": 1, "canBack": null, "canForward": null});
        let r = nav_report("t", 1, &webkit).unwrap();
        assert_eq!((r.can_back, r.can_forward), (None, None));
        assert_eq!(
            serde_json::to_value(&r).unwrap()["canForward"],
            serde_json::Value::Null
        );
    }

    #[test]
    fn skips_pages_that_are_not_websites() {
        for url in [
            "about:blank",
            "chrome-error://chromewebdata/",
            "data:text/html,x",
        ] {
            assert_eq!(
                nav_report("t", 1, &json!({"url": url, "length": 1})),
                None,
                "{url}"
            );
        }
        assert_eq!(nav_report("t", 1, &serde_json::Value::Null), None);
    }
}
