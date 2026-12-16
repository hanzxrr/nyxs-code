//! Pictures of what the preview shows.

#[cfg(any(windows, target_os = "macos"))]
use std::time::Duration;

use tauri::{AppHandle, Manager};

#[cfg(any(windows, target_os = "macos"))]
use super::pages::find;

/// Saves what the preview shows right now — `x/y/width/height` are the page area in the
/// window, in CSS pixels — as a PNG at `path`. `tab` names the browser tab whose website is
/// shown there (see `capture_png`).
#[tauri::command]
pub async fn preview_capture(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    path: String,
    tab: Option<String>,
) -> Result<(), String> {
    let png = capture_png(&app, x, y, width, height, tab).await?;
    std::fs::write(&path, png).map_err(|e| e.to_string())
}

/// The same picture as `preview_capture`, as base64 PNG, for the agent to look at.
#[tauri::command]
pub async fn preview_capture_png(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    tab: Option<String>,
) -> Result<String, String> {
    use base64::Engine;
    let png = capture_png(&app, x, y, width, height, tab).await?;
    Ok(base64::engine::general_purpose::STANDARD.encode(png))
}

/// A screenshot ready for a model: JPEG (base64) of `width`x`height` pixels, from a picture of
/// `source_width`x`source_height`.
#[derive(serde::Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct JpegShot {
    data: String,
    width: u32,
    height: u32,
    source_width: u32,
    source_height: u32,
}

/// The same picture as `preview_capture_png`, cut to `crop` (x, y, width, height in CSS pixels
/// from the area's corner) when given, shrunk to at most `max` pixels on its longer side and sent
/// as JPEG. The
/// page used to get the whole PNG, decode it, draw it on a canvas and encode the JPEG itself, all
/// on the interface's thread; here it's a blocking thread's work and a fraction of the bytes.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn preview_capture_jpeg(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    tab: Option<String>,
    max: u32,
    crop: Option<[f64; 4]>,
) -> Result<JpegShot, String> {
    let (rgba, w, h) = capture_rgba(&app, x, y, width, height, tab).await?;
    // The picture can be at another resolution than the CSS pixels the crop is given in.
    let crop = crop.map(|[cx, cy, cw, ch]| {
        let (kx, ky) = (w as f64 / width, h as f64 / height);
        [cx * kx, cy * ky, cw * kx, ch * ky]
    });
    tauri::async_runtime::spawn_blocking(move || jpeg_shot(&rgba, w, h, max, crop))
        .await
        .map_err(|e| e.to_string())?
}

const JPEG_QUALITY: u8 = 85;

fn jpeg_shot(
    rgba: &[u8],
    w: u32,
    h: u32,
    max: u32,
    crop: Option<[f64; 4]>,
) -> Result<JpegShot, String> {
    use base64::Engine;
    let rect = match crop {
        None => PixelRect {
            x: 0,
            y: 0,
            width: w,
            height: h,
        },
        Some([cx, cy, cw, ch]) => {
            let left = cx.max(0.0).round().min(w as f64);
            let top = cy.max(0.0).round().min(h as f64);
            let right = (cx + cw).round().min(w as f64);
            let bottom = (cy + ch).round().min(h as f64);
            if right - left < 1.0 || bottom - top < 1.0 {
                return Err("That region is outside the picture.".into());
            }
            PixelRect {
                x: left as u32,
                y: top as u32,
                width: (right - left) as u32,
                height: (bottom - top) as u32,
            }
        }
    };
    let part = if rect.width == w && rect.height == h {
        rgba.to_vec()
    } else {
        crop_rgba(rgba, w, rect)
    };
    let scale = (max.max(1) as f64 / rect.width.max(rect.height) as f64).min(1.0);
    let ow = ((rect.width as f64 * scale).round() as u32).max(1);
    let oh = ((rect.height as f64 * scale).round() as u32).max(1);
    let pixels = if (ow, oh) == (rect.width, rect.height) {
        part
    } else {
        shrink_rgba(&part, rect.width, rect.height, ow, oh)
    };
    if ow > u16::MAX as u32 || oh > u16::MAX as u32 {
        return Err("The picture is too large for a JPEG.".into());
    }
    let mut jpeg = Vec::new();
    jpeg_encoder::Encoder::new(&mut jpeg, JPEG_QUALITY)
        .encode(&pixels, ow as u16, oh as u16, jpeg_encoder::ColorType::Rgba)
        .map_err(|e| format!("Couldn't encode the screenshot: {e}"))?;
    Ok(JpegShot {
        data: base64::engine::general_purpose::STANDARD.encode(jpeg),
        width: ow,
        height: oh,
        source_width: w,
        source_height: h,
    })
}

/// An RGBA picture made smaller by averaging the pixels each new one covers (as a canvas does
/// when it draws a picture smaller), one direction at a time.
fn shrink_rgba(rgba: &[u8], w: u32, h: u32, ow: u32, oh: u32) -> Vec<u8> {
    let (w, h, ow, oh) = (w as usize, h as usize, ow as usize, oh as usize);
    let span = |i: usize, from: usize, to: usize| {
        let a = i * from / to;
        let b = ((i + 1) * from / to).max(a + 1).min(from);
        a..b
    };
    // Across: h rows of ow pixels, as sums kept in u32.
    let mut across = vec![0u32; h * ow * 4];
    for y in 0..h {
        let row = &rgba[y * w * 4..(y + 1) * w * 4];
        for ox in 0..ow {
            let cols = span(ox, w, ow);
            let n = cols.len() as u32;
            let mut sum = [0u32; 4];
            for x in cols {
                for c in 0..4 {
                    sum[c] += row[x * 4 + c] as u32;
                }
            }
            let at = (y * ow + ox) * 4;
            for c in 0..4 {
                across[at + c] = (sum[c] + n / 2) / n;
            }
        }
    }
    // Down: oh rows from the h rows above.
    let mut out = vec![0u8; ow * oh * 4];
    for oy in 0..oh {
        let rows = span(oy, h, oh);
        let n = rows.len() as u32;
        for ox in 0..ow {
            let mut sum = [0u32; 4];
            for y in rows.clone() {
                let at = (y * ow + ox) * 4;
                for c in 0..4 {
                    sum[c] += across[at + c];
                }
            }
            let at = (oy * ow + ox) * 4;
            for c in 0..4 {
                out[at + c] = ((sum[c] + n / 2) / n) as u8;
            }
        }
    }
    out
}

/// A rectangle in pixels. It and the two crops below only serve the WebView2 capture, but are
/// tested on every OS.
#[cfg_attr(not(windows), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq)]
struct PixelRect {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

/// Where the window area `x/y/width/height` (CSS pixels, `scale` device pixels each) falls in
/// the picture of a webview placed at `view_pos` with `view_size` (device pixels, in the
/// window) whose picture is `image` pixels: the picture may be at another resolution than the
/// screen, so the rectangle is scaled to it. Clipped to the picture; None if nothing is left.
#[cfg_attr(not(windows), allow(dead_code))]
fn crop_in_view(
    (x, y, width, height): (f64, f64, f64, f64),
    scale: f64,
    view_pos: (i32, i32),
    view_size: (u32, u32),
    image: (u32, u32),
) -> Option<PixelRect> {
    if view_size.0 == 0 || view_size.1 == 0 || image.0 == 0 || image.1 == 0 {
        return None;
    }
    let rx = image.0 as f64 / view_size.0 as f64;
    let ry = image.1 as f64 / view_size.1 as f64;
    let left = ((x * scale - view_pos.0 as f64) * rx).round().max(0.0);
    let top = ((y * scale - view_pos.1 as f64) * ry).round().max(0.0);
    let right = (((x + width) * scale - view_pos.0 as f64) * rx)
        .round()
        .min(image.0 as f64);
    let bottom = (((y + height) * scale - view_pos.1 as f64) * ry)
        .round()
        .min(image.1 as f64);
    if right - left < 1.0 || bottom - top < 1.0 {
        return None;
    }
    Some(PixelRect {
        x: left as u32,
        y: top as u32,
        width: (right - left) as u32,
        height: (bottom - top) as u32,
    })
}

/// The part `rect` of an RGBA picture `width` pixels wide.
#[cfg_attr(not(windows), allow(dead_code))]
fn crop_rgba(rgba: &[u8], width: u32, rect: PixelRect) -> Vec<u8> {
    let stride = width as usize * 4;
    let mut out = Vec::with_capacity(rect.width as usize * rect.height as usize * 4);
    for row in rect.y..rect.y + rect.height {
        let start = row as usize * stride + rect.x as usize * 4;
        out.extend_from_slice(&rgba[start..start + rect.width as usize * 4]);
    }
    out
}

fn encode_png(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

/// A PNG as 8-bit RGBA, whatever its own color type.
#[cfg(any(windows, target_os = "macos", test))]
fn decode_rgba(png_bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    let mut decoder = png::Decoder::new(png_bytes);
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => buf,
        png::ColorType::Rgb => buf
            .as_chunks::<3>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect(),
        png::ColorType::GrayscaleAlpha => buf
            .as_chunks::<2>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[0], p[0], p[1]])
            .collect(),
        png::ColorType::Grayscale => buf.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        png::ColorType::Indexed => return Err("Unexpected indexed PNG".into()),
    };
    Ok((rgba, info.width, info.height))
}

/// A picture of the window area `x/y/width/height` (CSS pixels). It comes from the webview
/// itself, so another window over Nyxs or a panel partly off the screen doesn't show in it:
/// the tab's own webview when `tab` has a website open, else the app's webview (a local page,
/// with the drawings the annotation bar adds to it, is an iframe there). WebView2 and WebKit
/// draw it; on Linux nothing does. If WebView2's picture fails, the screen is used only while
/// Nyxs is the focused window: otherwise another app's window over it could end up in the picture.
async fn capture_png(
    app: &AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    tab: Option<String>,
) -> Result<Vec<u8>, String> {
    let (rgba, w, h) = capture_rgba(app, x, y, width, height, tab).await?;
    // Encoding is CPU work: off the async runtime's threads.
    tauri::async_runtime::spawn_blocking(move || encode_png(&rgba, w, h))
        .await
        .map_err(|e| e.to_string())?
}

/// The picture `capture_png` takes, as 8-bit RGBA and its size.
async fn capture_rgba(
    app: &AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    tab: Option<String>,
) -> Result<(Vec<u8>, u32, u32), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "no main window".to_string())?;
    if window.is_minimized().unwrap_or(false) {
        return Err("The Nyxs window is minimized, so the preview isn't on screen.".into());
    }
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    if (width * scale).round() < 1.0 || (height * scale).round() < 1.0 {
        return Err("Nothing to capture.".into());
    }
    // A tab's page isn't moved, resized or shown while its picture is taken: a resize that
    // landed meanwhile left WebView2 drawing the page at its old size, cut by its box or with
    // an empty strip beside it, until the next resize.
    #[cfg(any(windows, target_os = "macos"))]
    let lock = tab.as_deref().map(super::pages::tab_lock);
    #[cfg(any(windows, target_os = "macos"))]
    let _turn = match &lock {
        Some(lock) => Some(lock.lock().await),
        None => None,
    };
    #[cfg(target_os = "macos")]
    {
        let view = tab
            .as_deref()
            .and_then(|t| find(app, t))
            .or_else(|| app.get_webview("main"))
            .ok_or("The page is gone.")?;
        capture_view(&view, (x, y, width, height), scale).await
    }
    #[cfg(windows)]
    {
        let view = tab
            .as_deref()
            .and_then(|t| find(app, t))
            .or_else(|| app.get_webview("main"));
        if let Some(view) = view {
            let _awake = tab.is_some().then(|| crate::preview_memory::in_use(&view));
            if tab.is_some() {
                super::lifecycle::mark_pictured(view.label());
            }
            match capture_view(&view, (x, y, width, height), scale).await {
                Ok(png) => return Ok(png),
                Err(e) if window.is_focused().unwrap_or(false) => {
                    log::warn!("preview capture from the webview failed, using the screen: {e}")
                }
                Err(e) => {
                    return Err(format!(
                        "Couldn't take the picture from the browser ({e}), and Nyxs isn't the \
                         focused window, so the screen may show another app over it."
                    ))
                }
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        #[cfg(not(windows))]
        let _ = tab;
        let origin = window.inner_position().map_err(|e| e.to_string())?;
        let left = origin.x + (x * scale).round() as i32;
        let top = origin.y + (y * scale).round() as i32;
        let w = (width * scale).round() as i32;
        let h = (height * scale).round() as i32;
        // Copying the pixels is CPU work: off the async runtime's threads.
        tauri::async_runtime::spawn_blocking(move || {
            capture_screen(left, top, w, h).map(|rgba| (rgba, w as u32, h as u32))
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

/// The window area `rect` (CSS pixels) as `view` draws it.
#[cfg(any(windows, target_os = "macos"))]
async fn capture_view(
    view: &tauri::Webview,
    rect: (f64, f64, f64, f64),
    scale: f64,
) -> Result<(Vec<u8>, u32, u32), String> {
    let pos = view.position().map_err(|e| e.to_string())?;
    let size = view.size().map_err(|e| e.to_string())?;
    let (tx, rx) = std::sync::mpsc::channel::<Result<Vec<u8>, String>>();
    view.with_webview(move |pw| {
        if let Err(e) = start_capture_preview(&pw, tx.clone()) {
            let _ = tx.send(Err(e));
        }
    })
    .map_err(|e| e.to_string())?;
    // Waiting for the picture, decoding and cropping it all run on a blocking thread: a
    // full-window PNG is tens of milliseconds of CPU.
    tauri::async_runtime::spawn_blocking(move || {
        let shot = rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| "The webview didn't draw its picture in time.".to_string())??;
        let (rgba, iw, ih) = decode_rgba(&shot)?;
        let crop = crop_in_view(
            rect,
            scale,
            (pos.x, pos.y),
            (size.width, size.height),
            (iw, ih),
        )
        .ok_or("Nothing of the page is in that area.")?;
        Ok((crop_rgba(&rgba, iw, crop), crop.width, crop.height))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Asks WebKit for a PNG of everything the webview shows, holes for the app's menus or not; it
/// arrives through `tx`.
#[cfg(target_os = "macos")]
fn start_capture_preview(
    pw: &tauri::webview::PlatformWebview,
    tx: std::sync::mpsc::Sender<Result<Vec<u8>, String>>,
) -> Result<(), String> {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError};

    let view = unsafe { pw.inner().cast::<AnyObject>().as_ref() }.ok_or("The page is gone.")?;
    let done = block2::RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
        let png = unsafe { image.as_ref() }
            .and_then(|image| image.TIFFRepresentation())
            .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
            .and_then(|rep| unsafe {
                rep.representationUsingType_properties(
                    NSBitmapImageFileType::PNG,
                    &NSDictionary::new(),
                )
            })
            .map(|png| png.to_vec());
        let _ = tx.send(png.ok_or_else(|| match unsafe { error.as_ref() } {
            Some(e) => e.localizedDescription().to_string(),
            None => "The page gave no picture.".into(),
        }));
    });
    let whole: *const AnyObject = std::ptr::null();
    unsafe {
        let () = msg_send![view, takeSnapshotWithConfiguration: whole, completionHandler: &*done];
    }
    Ok(())
}

/// Asks WebView2 for a PNG of everything the webview shows; it arrives through `tx`.
#[cfg(windows)]
fn start_capture_preview(
    pw: &tauri::webview::PlatformWebview,
    tx: std::sync::mpsc::Sender<Result<Vec<u8>, String>>,
) -> Result<(), String> {
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
    use windows::Win32::System::Com::{IStream, STREAM_SEEK_SET};
    use windows::Win32::UI::Shell::SHCreateMemStream;
    unsafe {
        let core = pw.controller().CoreWebView2().map_err(|e| e.to_string())?;
        let stream: IStream = SHCreateMemStream(None).ok_or("Couldn't make a memory stream.")?;
        let out = stream.clone();
        let handler = CapturePreviewCompletedHandler::create(Box::new(move |result| {
            let read = result.map_err(|e| e.to_string()).and_then(|()| {
                out.Seek(0, STREAM_SEEK_SET, None)
                    .map_err(|e| e.to_string())?;
                let mut bytes = Vec::new();
                let mut chunk = vec![0u8; 64 * 1024];
                loop {
                    let mut n = 0u32;
                    let _ = out.Read(chunk.as_mut_ptr().cast(), chunk.len() as u32, Some(&mut n));
                    if n == 0 {
                        break;
                    }
                    bytes.extend_from_slice(&chunk[..n as usize]);
                }
                Ok(bytes)
            });
            let _ = tx.send(read);
            Ok(())
        }));
        core.CapturePreview(
            COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
            &stream,
            &handler,
        )
        .map_err(|e| e.to_string())
    }
}

#[cfg(windows)]
fn capture_screen(left: i32, top: i32, w: i32, h: i32) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT,
        DIB_RGB_COLORS, SRCCOPY,
    };
    unsafe {
        let screen = GetDC(std::ptr::null_mut());
        if screen.is_null() {
            return Err("GetDC failed".into());
        }
        let mem = CreateCompatibleDC(screen);
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, bmp);
        let ok = BitBlt(mem, 0, 0, w, h, screen, left, top, SRCCOPY | CAPTUREBLT);
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            biHeight: -h, // top-down rows
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..std::mem::zeroed()
        };
        let mut buf = vec![0u8; (w * h * 4) as usize];
        let rows = GetDIBits(
            mem,
            bmp,
            0,
            h as u32,
            buf.as_mut_ptr().cast(),
            &mut info,
            DIB_RGB_COLORS,
        );
        SelectObject(mem, old);
        DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(std::ptr::null_mut(), screen);
        if ok == 0 || rows == 0 {
            return Err("Screen capture failed".into());
        }
        // BGRA → RGBA, fully opaque.
        for px in buf.as_chunks_mut::<4>().0 {
            px.swap(0, 2);
            px[3] = 255;
        }
        Ok(buf)
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn capture_screen(_left: i32, _top: i32, _w: i32, _h: i32) -> Result<Vec<u8>, String> {
    Err("Screenshots aren't available on Linux.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crops_the_window_area_out_of_a_webviews_picture() {
        // The panel's page at (100, 50) CSS px on a 150 % screen, in the app's webview.
        let full = crop_in_view(
            (100.0, 50.0, 400.0, 300.0),
            1.5,
            (0, 0),
            (1800, 1200),
            (1800, 1200),
        );
        assert_eq!(
            full,
            Some(PixelRect {
                x: 150,
                y: 75,
                width: 600,
                height: 450
            })
        );
        // A website's own webview starts where the page does: the whole picture.
        assert_eq!(
            crop_in_view(
                (100.0, 50.0, 400.0, 300.0),
                1.5,
                (150, 75),
                (600, 450),
                (600, 450)
            ),
            Some(PixelRect {
                x: 0,
                y: 0,
                width: 600,
                height: 450
            })
        );
        // A picture at another resolution than the screen is cropped at its own.
        assert_eq!(
            crop_in_view(
                (100.0, 50.0, 400.0, 300.0),
                1.5,
                (150, 75),
                (600, 450),
                (400, 300)
            ),
            Some(PixelRect {
                x: 0,
                y: 0,
                width: 400,
                height: 300
            })
        );
        // Clipped to the picture; nothing left is no picture.
        assert_eq!(
            crop_in_view(
                (-10.0, 0.0, 30.0, 20.0),
                1.0,
                (0, 0),
                (100, 100),
                (100, 100)
            ),
            Some(PixelRect {
                x: 0,
                y: 0,
                width: 20,
                height: 20
            })
        );
        assert_eq!(
            crop_in_view(
                (200.0, 0.0, 30.0, 20.0),
                1.0,
                (0, 0),
                (100, 100),
                (100, 100)
            ),
            None
        );
        assert_eq!(
            crop_in_view((0.0, 0.0, 30.0, 20.0), 1.0, (0, 0), (0, 0), (100, 100)),
            None
        );
    }

    #[test]
    fn crops_and_reencodes_a_picture() {
        // 3x2: each pixel holds its own column and row.
        let rgba: Vec<u8> = (0..2u8)
            .flat_map(|y| (0..3u8).flat_map(move |x| [x, y, 0, 255]))
            .collect();
        let rect = PixelRect {
            x: 1,
            y: 1,
            width: 2,
            height: 1,
        };
        let part = crop_rgba(&rgba, 3, rect);
        assert_eq!(part, vec![1, 1, 0, 255, 2, 1, 0, 255]);
        let png = encode_png(&part, 2, 1).unwrap();
        assert_eq!(decode_rgba(&png).unwrap(), (part, 2, 1));

        // WebView2 may hand an RGB picture: it comes back opaque RGBA.
        let mut rgb = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut rgb, 1, 1);
            encoder.set_color(png::ColorType::Rgb);
            encoder.set_depth(png::BitDepth::Eight);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(&[9, 8, 7])
                .unwrap();
        }
        assert_eq!(decode_rgba(&rgb).unwrap(), (vec![9, 8, 7, 255], 1, 1));
    }

    #[test]
    fn shrinks_by_averaging_the_pixels_covered() {
        // 4x2 in columns of 0 and 200: halved across, each new pixel is their mean.
        let rgba: Vec<u8> = (0..2)
            .flat_map(|_| [0u8, 200, 0, 200].into_iter().flat_map(|v| [v, v, v, 255]))
            .collect();
        assert_eq!(
            shrink_rgba(&rgba, 4, 2, 2, 1),
            vec![100, 100, 100, 255, 100, 100, 100, 255]
        );
        // The same size is the same picture; one pixel is the mean of all.
        assert_eq!(shrink_rgba(&rgba, 4, 2, 4, 2), rgba);
        assert_eq!(shrink_rgba(&rgba, 4, 2, 1, 1), vec![100, 100, 100, 255]);
    }

    #[test]
    fn a_jpeg_shot_fits_the_longer_side_and_keeps_the_source_size() {
        let (w, h) = (2536u32, 1308u32);
        let rgba: Vec<u8> = (0..h)
            .flat_map(|y| (0..w).flat_map(move |x| [(x % 251) as u8, (y % 241) as u8, 90, 255]))
            .collect();
        let started = std::time::Instant::now();
        let shot = jpeg_shot(&rgba, w, h, 1280, None).unwrap();
        let took = started.elapsed();
        assert_eq!((shot.width, shot.height), (1280, 660));
        assert_eq!((shot.source_width, shot.source_height), (w, h));
        use base64::Engine;
        let jpeg = base64::engine::general_purpose::STANDARD
            .decode(&shot.data)
            .unwrap();
        assert_eq!(&jpeg[..2], &[0xFF, 0xD8]);
        let png = encode_png(&rgba, w, h).unwrap();
        eprintln!(
            "jpeg_shot {w}x{h} -> 1280: {} ms, {} KB as base64 (the whole PNG was {} KB as base64)",
            took.as_millis(),
            shot.data.len() / 1024,
            png.len() * 4 / 3 / 1024
        );

        // A close-up is cut in the picture's own pixels, at full resolution when it fits.
        let zoom = jpeg_shot(&rgba, w, h, 1280, Some([100.0, 50.0, 400.0, 300.0])).unwrap();
        assert_eq!((zoom.width, zoom.height), (400, 300));
        // A region past the picture is cut to it; one wholly outside is refused.
        let edge = jpeg_shot(&rgba, w, h, 1280, Some([2500.0, 1300.0, 400.0, 300.0])).unwrap();
        assert_eq!((edge.width, edge.height), (36, 8));
        assert!(jpeg_shot(&rgba, w, h, 1280, Some([3000.0, 0.0, 10.0, 10.0])).is_err());
    }
}
