//! Shrinks a picture the user attached to a JPEG of at most a given size, for the image
//! description service. The page did it with a canvas: up to 13 JPEG encodes of a full-size photo
//! on its own thread, each one freezing the window. The steps are the same: quality 0.85, then
//! 0.12 less while above 0.5, then 0.8 of the size each time, 12 tries at most.

/// The JPEG of the picture in the raw body, at most `x-max-bytes` long when the steps get there
/// (else the smallest they made). An error for a picture it can't read (only JPEG and PNG): the
/// page then shrinks it itself.
#[tauri::command]
pub async fn nyxs_shrink_image(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("nyxs_shrink_image expects the picture's bytes as a raw body.".into());
    };
    let max_bytes = super::attachments::raw_header(&request, "nyxs_shrink_image", "x-max-bytes")?
        .parse::<usize>()
        .map_err(|e| format!("nyxs_shrink_image: bad x-max-bytes: {e}"))?;
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || shrink(&bytes, max_bytes))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

/// An RGB picture, 3 bytes a pixel, row after row.
struct Rgb {
    width: usize,
    height: usize,
    pixels: Vec<u8>,
}

fn shrink(bytes: &[u8], max_bytes: usize) -> Result<Vec<u8>, String> {
    let picture = decode(bytes)?;
    let mut scale = 1.0_f64;
    let mut quality = 0.85_f64;
    // The picture at the last scale asked for: the first four encodes only change the quality.
    let mut sized: Option<(f64, Rgb)> = None;
    let mut encode = |scale: f64, quality: f64| -> Result<Vec<u8>, String> {
        let width = ((picture.width as f64 * scale).round() as usize).max(1);
        let height = ((picture.height as f64 * scale).round() as usize).max(1);
        let whole = width == picture.width && height == picture.height;
        if !whole && sized.as_ref().map(|(s, _)| *s) != Some(scale) {
            sized = Some((scale, resize(&picture, width, height)));
        }
        let at = match &sized {
            Some((_, p)) if !whole => p,
            _ => &picture,
        };
        let mut out = Vec::new();
        jpeg_encoder::Encoder::new(&mut out, (quality * 100.0).round().clamp(1.0, 100.0) as u8)
            .encode(
                &at.pixels,
                at.width as u16,
                at.height as u16,
                jpeg_encoder::ColorType::Rgb,
            )
            .map_err(|e| format!("Couldn't encode the picture: {e}"))?;
        Ok(out)
    };
    let mut out = encode(scale, quality)?;
    let mut guard = 0;
    while out.len() > max_bytes && guard < 12 {
        if quality > 0.5 {
            quality -= 0.12;
        } else {
            scale *= 0.8;
        }
        out = encode(scale, quality)?;
        guard += 1;
    }
    Ok(out)
}

fn decode(bytes: &[u8]) -> Result<Rgb, String> {
    let picture = if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        decode_jpeg(bytes)?
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        decode_png(bytes)?
    } else {
        return Err("Only JPEG and PNG pictures are shrunk here.".into());
    };
    // JPEG encodes at most 65,535 pixels a side.
    if picture.width > u16::MAX as usize || picture.height > u16::MAX as usize {
        return Err("The picture is too large.".into());
    }
    Ok(picture)
}

fn decode_jpeg(bytes: &[u8]) -> Result<Rgb, String> {
    use zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions};
    let options = DecoderOptions::default()
        .jpeg_set_out_colorspace(ColorSpace::RGB)
        .set_max_width(u16::MAX as usize)
        .set_max_height(u16::MAX as usize);
    let mut decoder = zune_jpeg::JpegDecoder::new_with_options(ZCursor::new(bytes), options);
    let pixels = decoder
        .decode()
        .map_err(|e| format!("Couldn't read the JPEG: {e:?}"))?;
    let info = decoder.info().ok_or("Couldn't read the JPEG's size.")?;
    let picture = Rgb {
        width: info.width as usize,
        height: info.height as usize,
        pixels,
    };
    if picture.pixels.len() != picture.width * picture.height * 3 {
        return Err("The JPEG's pixels don't match its size.".into());
    }
    // A browser draws a photo turned as its camera said: so did the canvas.
    let orientation = decoder.exif().map_or(1, |exif| exif_orientation(exif));
    Ok(oriented(picture, orientation))
}

fn decode_png(bytes: &[u8]) -> Result<Rgb, String> {
    let mut decoder = png::Decoder::new(bytes);
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("Couldn't read the PNG: {e}"))?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let frame = reader
        .next_frame(&mut buf)
        .map_err(|e| format!("Couldn't read the PNG: {e}"))?;
    let (width, height) = (frame.width as usize, frame.height as usize);
    let channels = match frame.color_type {
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        png::ColorType::Indexed => return Err("Couldn't expand the PNG's palette.".into()),
    };
    let mut pixels = Vec::with_capacity(width * height * 3);
    for row in buf[..frame.buffer_size()].chunks_exact(frame.line_size) {
        for px in row[..width * channels].chunks_exact(channels) {
            let (rgb, alpha) = match channels {
                1 => ([px[0]; 3], 255),
                2 => ([px[0]; 3], px[1]),
                3 => ([px[0], px[1], px[2]], 255),
                _ => ([px[0], px[1], px[2]], px[3]),
            };
            // A JPEG has no transparency: over black, as a canvas exports it.
            pixels.extend(rgb.map(|c| ((c as u16 * alpha as u16 + 127) / 255) as u8));
        }
    }
    Ok(Rgb {
        width,
        height,
        pixels,
    })
}

/// The Orientation tag (1 to 8) of EXIF data that starts at its TIFF header; 1 when it has none.
fn exif_orientation(exif: &[u8]) -> u16 {
    let little = match exif.get(..4) {
        Some(b"II*\0") => true,
        Some(b"MM\0*") => false,
        _ => return 1,
    };
    let u16_at = |at: usize| {
        exif.get(at..at + 2).map(|b| {
            if little {
                u16::from_le_bytes([b[0], b[1]])
            } else {
                u16::from_be_bytes([b[0], b[1]])
            }
        })
    };
    let u32_at = |at: usize| {
        exif.get(at..at + 4).map(|b| {
            let b = [b[0], b[1], b[2], b[3]];
            if little {
                u32::from_le_bytes(b)
            } else {
                u32::from_be_bytes(b)
            }
        })
    };
    let Some(ifd) = u32_at(4).map(|o| o as usize) else {
        return 1;
    };
    let Some(entries) = u16_at(ifd) else {
        return 1;
    };
    for i in 0..entries as usize {
        let entry = ifd + 2 + i * 12;
        if u16_at(entry) == Some(0x0112) {
            return u16_at(entry + 8)
                .filter(|o| (1..=8).contains(o))
                .unwrap_or(1);
        }
    }
    1
}

/// The picture turned and flipped as EXIF `orientation` says it was taken.
fn oriented(picture: Rgb, orientation: u16) -> Rgb {
    if !(2..=8).contains(&orientation) {
        return picture;
    }
    let (w, h) = (picture.width, picture.height);
    let swaps = orientation >= 5;
    let (ow, oh) = if swaps { (h, w) } else { (w, h) };
    let mut pixels = vec![0; picture.pixels.len()];
    for y in 0..oh {
        for x in 0..ow {
            let (sx, sy) = match orientation {
                2 => (w - 1 - x, y),
                3 => (w - 1 - x, h - 1 - y),
                4 => (x, h - 1 - y),
                5 => (y, x),
                6 => (y, h - 1 - x),
                7 => (w - 1 - y, h - 1 - x),
                _ => (w - 1 - y, x),
            };
            let from = (sy * w + sx) * 3;
            let to = (y * ow + x) * 3;
            pixels[to..to + 3].copy_from_slice(&picture.pixels[from..from + 3]);
        }
    }
    Rgb {
        width: ow,
        height: oh,
        pixels,
    }
}

/// The picture at `width` × `height`, each pixel the mean of the ones it covers.
fn resize(picture: &Rgb, width: usize, height: usize) -> Rgb {
    let (w, h) = (picture.width, picture.height);
    // The source columns and rows each one covers, at least one.
    let spans = |from: usize, to: usize| -> Vec<(usize, usize)> {
        (0..to)
            .map(|i| {
                let start = i * from / to;
                let end = ((i + 1) * from / to).max(start + 1).min(from);
                (start, end)
            })
            .collect()
    };
    let columns = spans(w, width);
    let rows = spans(h, height);
    let mut pixels = Vec::with_capacity(width * height * 3);
    let mut sums = vec![0u32; width * 3];
    for &(y0, y1) in &rows {
        sums.iter_mut().for_each(|s| *s = 0);
        for y in y0..y1 {
            let line = &picture.pixels[y * w * 3..(y + 1) * w * 3];
            for (i, &(x0, x1)) in columns.iter().enumerate() {
                for px in line[x0 * 3..x1 * 3].as_chunks::<3>().0 {
                    sums[i * 3] += px[0] as u32;
                    sums[i * 3 + 1] += px[1] as u32;
                    sums[i * 3 + 2] += px[2] as u32;
                }
            }
        }
        for (i, &(x0, x1)) in columns.iter().enumerate() {
            let n = ((x1 - x0) * (y1 - y0)) as u32;
            for c in 0..3 {
                pixels.push(((sums[i * 3 + c] + n / 2) / n) as u8);
            }
        }
    }
    Rgb {
        width,
        height,
        pixels,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A photo-like picture: smooth gradients with noise, which JPEG can't squeeze much.
    fn photo(width: usize, height: usize) -> Rgb {
        let mut seed = 12345u32;
        let mut pixels = Vec::with_capacity(width * height * 3);
        for y in 0..height {
            for x in 0..width {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                let noise = (seed >> 26) as usize;
                pixels.push(((x * 255 / width) + noise).min(255) as u8);
                pixels.push(((y * 255 / height) + noise).min(255) as u8);
                pixels.push((((x + y) % 256) ^ noise) as u8);
            }
        }
        Rgb {
            width,
            height,
            pixels,
        }
    }

    fn jpeg(picture: &Rgb, quality: u8) -> Vec<u8> {
        let mut out = Vec::new();
        jpeg_encoder::Encoder::new(&mut out, quality)
            .encode(
                &picture.pixels,
                picture.width as u16,
                picture.height as u16,
                jpeg_encoder::ColorType::Rgb,
            )
            .unwrap();
        out
    }

    fn size_of_jpeg(bytes: &[u8]) -> (usize, usize) {
        let p = decode(bytes).unwrap();
        (p.width, p.height)
    }

    #[test]
    fn shrinks_a_photo_under_the_limit_by_the_canvas_steps() {
        let big = jpeg(&photo(1600, 1200), 95);
        assert!(big.len() > 170_000);
        let small = shrink(&big, 170_000).unwrap();
        assert!(small.len() <= 170_000, "{}", small.len());
        // Quality alone isn't enough for this one: it got smaller by 0.8 steps, keeping its shape.
        let (w, h) = size_of_jpeg(&small);
        assert!(w < 1600 && h < 1200);
        assert_eq!((w as f64 / h as f64 * 100.0).round(), 133.0);
        let scale = w as f64 / 1600.0;
        let steps = scale.ln() / 0.8_f64.ln();
        assert!((steps - steps.round()).abs() < 0.01, "{scale}");
    }

    #[test]
    fn stops_after_twelve_tries() {
        let big = jpeg(&photo(400, 300), 95);
        let out = shrink(&big, 10).unwrap();
        // 3 quality steps (0.73, 0.61, 0.49), then 9 of 0.8: 400 × 0.8⁹ = 54.
        assert_eq!(size_of_jpeg(&out), (54, 40));
    }

    #[test]
    fn reads_a_png_with_transparency_over_black() {
        let mut png_bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png_bytes, 2, 1);
            encoder.set_color(png::ColorType::Rgba);
            let mut writer = encoder.write_header().unwrap();
            writer
                .write_image_data(&[255, 255, 255, 255, 255, 0, 0, 0])
                .unwrap();
        }
        let picture = decode(&png_bytes).unwrap();
        assert_eq!(picture.pixels, vec![255, 255, 255, 0, 0, 0]);
        assert!(decode(b"GIF89a").is_err());
    }

    #[test]
    fn turns_a_photo_as_its_exif_says() {
        // 2 × 1: red, green.
        let picture = || Rgb {
            width: 2,
            height: 1,
            pixels: vec![255, 0, 0, 0, 255, 0],
        };
        let six = oriented(picture(), 6);
        assert_eq!((six.width, six.height), (1, 2));
        assert_eq!(six.pixels, vec![255, 0, 0, 0, 255, 0]);
        let eight = oriented(picture(), 8);
        assert_eq!(eight.pixels, vec![0, 255, 0, 255, 0, 0]);
        assert_eq!(oriented(picture(), 2).pixels, vec![0, 255, 0, 255, 0, 0]);
        // Big-endian TIFF, one IFD entry: Orientation = 6.
        let exif = [
            b'M', b'M', 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0,
        ];
        assert_eq!(exif_orientation(&exif), 6);
        assert_eq!(exif_orientation(b"nonsense"), 1);
    }

    #[test]
    fn resizes_by_the_mean_of_each_block() {
        let picture = Rgb {
            width: 2,
            height: 2,
            pixels: vec![0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 0],
        };
        assert_eq!(resize(&picture, 1, 1).pixels, vec![128, 128, 128]);
    }
}
