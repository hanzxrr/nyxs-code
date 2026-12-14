//! What the app draws over a page: holes for its menus, their shadows, and the dim of a dialog.

use tauri::AppHandle;

use super::pages::{find, with_pages};

/// A rectangle of the app (a menu) to show through a tab's page, relative to the page's
/// top-left corner in logical pixels. Linux can't cut them: there they're parsed and dropped.
#[derive(serde::Deserialize)]
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
pub struct Hole {
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) width: f64,
    pub(super) height: f64,
    pub(super) radius: f64,
    /// The panel's CSS `box-shadow`, which falls on the page around the hole.
    #[serde(default)]
    shadow: Option<String>,
}

/// The argument of preview_shadows.js for these holes: the ones with a shadow, and the page's
/// width in logical pixels. "" when none has one, so the page draws nothing.
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
fn shadows_arg(holes: &[Hole], page_width: f64) -> String {
    let boxes: Vec<_> = holes
        .iter()
        .filter_map(|h| {
            let shadow = h.shadow.as_deref().map(str::trim)?;
            (!shadow.is_empty() && shadow != "none").then(|| {
                serde_json::json!({
                    "x": h.x, "y": h.y, "width": h.width, "height": h.height,
                    "radius": h.radius, "shadow": shadow,
                })
            })
        })
        .collect();
    if boxes.is_empty() {
        return String::new();
    }
    let w = if page_width.is_finite() {
        page_width
    } else {
        0.0
    };
    serde_json::json!({ "w": w, "boxes": boxes }).to_string()
}

/// Draws the shadows of the panels shown through the page (see preview_shadows.js).
pub(super) const SHADOWS_JS: &str = include_str!("../preview_shadows.js");

pub(super) fn shadows_of(label: &str) -> String {
    with_pages(|pages| {
        pages
            .values()
            .find(|p| p.label == label)
            .map_or_else(String::new, |p| p.shadows.clone())
    })
}

/// Cuts holes in a tab's page where the app draws its own menus. The native webview always
/// draws over the app, and hiding it for a menu meant a snapshot first: slow, and it blinked.
/// No holes restores the whole page. False where the platform can't do it, so the caller
/// falls back to hiding the page.
#[tauri::command]
pub async fn preview_set_holes(
    app: AppHandle,
    tab: String,
    holes: Vec<Hole>,
    page_width: Option<f64>,
) -> Result<bool, String> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        let Some(wv) = find(&app, &tab) else {
            return Ok(false);
        };
        let shadows = shadows_arg(&holes, page_width.unwrap_or(0.0));
        let changed = with_pages(|pages| {
            pages.get_mut(&tab).is_some_and(|p| {
                let changed = p.shadows != shadows;
                p.shadows = shadows.clone();
                changed
            })
        });
        if changed {
            let arg = if shadows.is_empty() { "null" } else { &shadows };
            let _ = wv.eval(format!("{SHADOWS_JS}({arg});"));
        }
        #[cfg(target_os = "macos")]
        {
            let through = dim_of(wv.label()) > 0.0;
            wv.with_webview(move |pw| unsafe {
                super::mac_holes::cut(pw.inner(), &holes, through);
            })
            .map_err(|e| e.to_string())?;
        }
        #[cfg(windows)]
        let scale = wv.window().scale_factor().map_err(|e| e.to_string())?;
        #[cfg(windows)]
        wv.with_webview(move |pw| unsafe {
            // WebView2 runs inside a child window of wry's; clipping it clips the page.
            let mut hwnd = Default::default();
            if pw.controller().ParentWindow(&mut hwnd).is_ok() {
                clip_window(hwnd.0 as _, &holes, scale);
            }
        })
        .map_err(|e| e.to_string())?;
        Ok(true)
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (app, tab, holes, page_width);
        Ok(false)
    }
}

#[cfg(windows)]
pub(super) unsafe fn clip_window(
    hwnd: windows_sys::Win32::Foundation::HWND,
    holes: &[Hole],
    scale: f64,
) {
    use windows_sys::Win32::Graphics::Gdi::{
        CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, RGN_DIFF,
    };
    if holes.is_empty() {
        SetWindowRgn(hwnd, std::ptr::null_mut(), 1);
        return;
    }
    let px = |v: f64| (v * scale).round() as i32;
    let region = CreateRectRgn(0, 0, i16::MAX as i32, i16::MAX as i32);
    for h in holes {
        let d = px(h.radius * 2.0);
        let hole = CreateRoundRectRgn(
            px(h.x),
            px(h.y),
            px(h.x + h.width) + 1,
            px(h.y + h.height) + 1,
            d,
            d,
        );
        CombineRgn(region, region, hole, RGN_DIFF);
        DeleteObject(hole);
    }
    // On success the window owns the region.
    if SetWindowRgn(hwnd, region, 1) == 0 {
        DeleteObject(region);
    }
}

/// Dims the page under a dialog (see preview_dim.js); called with the alpha.
pub(super) const DIM_JS: &str = include_str!("../preview_dim.js");

/// Dims a tab's page by `alpha` (0 removes it) while one of the app's dialogs is open. The
/// dialog's backdrop is drawn by the app, under the native webview, so it can't darken the
/// page: a layer inside the page does it instead. It keeps clicks from the page: on Windows it
/// reports them, on macOS the whole page lets them through to the backdrop.
#[tauri::command]
pub async fn preview_set_dim(app: AppHandle, tab: String, alpha: f64) -> Result<(), String> {
    if let Some(wv) = find(&app, &tab) {
        let alpha = if alpha.is_finite() {
            alpha.clamp(0.0, 0.9)
        } else {
            0.0
        };
        with_pages(|pages| {
            if let Some(p) = pages.get_mut(&tab) {
                p.dim = alpha
            }
        });
        #[cfg(target_os = "macos")]
        wv.with_webview(move |pw| unsafe {
            super::mac_holes::set_through(pw.inner(), alpha > 0.0);
        })
        .map_err(|e| e.to_string())?;
        wv.eval(format!("{DIM_JS}({alpha});"))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub(super) fn dim_of(label: &str) -> f64 {
    with_pages(|pages| {
        pages
            .values()
            .find(|p| p.label == label)
            .map_or(0.0, |p| p.dim)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_page_draws_only_real_shadows_around_its_holes() {
        let hole = |shadow: Option<&str>| Hole {
            x: 10.0,
            y: 20.0,
            width: 300.0,
            height: 120.0,
            radius: 8.0,
            shadow: shadow.map(str::to_string),
        };
        assert_eq!(shadows_arg(&[], 600.0), "");
        assert_eq!(
            shadows_arg(&[hole(None), hole(Some("none")), hole(Some(" "))], 600.0),
            ""
        );
        // A quote in the value stays inside the JSON string: the argument is evaluated as code.
        let shadow = r#"rgba(0, 0, 0, 0.25) 0px 25px 50px -12px, "x"); alert(1); ("#;
        let arg: serde_json::Value =
            serde_json::from_str(&shadows_arg(&[hole(None), hole(Some(shadow))], 600.0)).unwrap();
        assert_eq!(
            arg,
            json!({"w": 600.0, "boxes": [{
                "x": 10.0, "y": 20.0, "width": 300.0, "height": 120.0, "radius": 8.0, "shadow": shadow,
            }]})
        );
        let arg: serde_json::Value =
            serde_json::from_str(&shadows_arg(&[hole(Some("0 0 4px red"))], f64::NAN)).unwrap();
        assert_eq!(arg["w"], json!(0.0));
    }
}
