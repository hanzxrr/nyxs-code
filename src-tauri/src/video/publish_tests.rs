//! The publish packages, their checks and the upload against a fake YouTube on this computer.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;

use super::super::publish_check::{
    facts, file_issues, full_description, parse_loudness, parse_out_time, parse_utc, shown_size,
    text_issues, Check, FileFacts, Issue, Level,
};
use super::super::publish_upload::{client, Outcome, Upload, UploadError};
use super::*;

const NOW: i64 = 1_796_000_000;
const LATER: &str = "2027-01-05T09:00:00Z";

/// A folder removed even when the test fails.
struct Temp(PathBuf);

impl Temp {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(media::new_id("nyxs-publish"));
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
    fn list(&self) -> PathBuf {
        self.0.join("data").join("packages.json")
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn package() -> Package {
    Package {
        video_path: "C:/w/out/short.mp4".into(),
        title: "Why octopuses have three hearts".into(),
        description: "Two pump to the gills.".into(),
        sources: vec![Source {
            title: "Smithsonian".into(),
            url: "https://example.org/octopus".into(),
        }],
        language: "en".into(),
        realistic_ai: Some(false),
        made_for_kids: Some(false),
        ..Default::default()
    }
}

fn good_facts() -> FileFacts {
    FileFacts {
        size: 10,
        stamp: "10-1".into(),
        duration_secs: 41.0,
        picture_secs: 41.0,
        read_secs: 41.0,
        width: 1080,
        height: 1920,
        has_audio: true,
        loudness_lufs: Some(-14.2),
        peak_db: Some(-1.5),
        read_errors: None,
    }
}

fn codes(issues: &[Issue]) -> Vec<&'static str> {
    issues.iter().map(|i| i.code).collect()
}

fn fine(facts: FileFacts) -> impl Fn(&Package, Option<&str>) -> Check {
    move |p, at| Check {
        facts: Some(facts.clone()),
        issues: text_issues(p, at, NOW),
        description: full_description(p),
    }
}

// Texts and dates.

#[test]
fn a_ready_package_has_nothing_to_fix() {
    assert_eq!(text_issues(&package(), None, NOW), vec![]);
    assert_eq!(file_issues("a.mp4", &good_facts()), vec![]);
}

#[test]
fn puts_the_sources_under_the_description() {
    let mut p = package();
    p.sources_label = "Fuentes:".into();
    p.sources.push(Source {
        title: String::new(),
        url: "https://example.org/2".into(),
    });
    assert_eq!(
        full_description(&p),
        "Two pump to the gills.\n\nFuentes:\nSmithsonian: https://example.org/octopus\nhttps://example.org/2"
    );
    p.sources.clear();
    assert_eq!(full_description(&p), "Two pump to the gills.");
}

#[test]
fn puts_the_credits_of_the_models_the_video_shows_last() {
    let t = Temp::new();
    let video = t.0.join("short.mp4");
    let mut p = package();
    p.video_path = video.to_string_lossy().into_owned();
    p.sources_label = "Fuentes:".into();
    p.credits_label = "Créditos:".into();
    // No file beside the video: nothing owed, as before.
    assert_eq!(
        full_description(&p),
        "Two pump to the gills.

Fuentes:
Smithsonian: https://example.org/octopus"
    );
    fs::write(
        format!("{}.assets.json", video.display()),
        r#"{"assets":[
            {"id":"polyhaven.clean_asphalt","name":"Clean Asphalt","license":"CC0-1.0","credit":"Clean Asphalt, de Dimitrios Savva (Poly Haven), CC0"},
            {"id":"sketchfab.urban-10","name":"Urban '10","license":"CC-BY-4.0","credit":"Urban '10, de Daniel Zhabotinsky (Sketchfab), CC BY 4.0"},
            {"id":"khronos.car-concept","name":"CarConcept","license":"CC-BY-4.0","credit":"CarConcept, de Eric Chadwick (Khronos glTF Sample Assets), CC BY 4.0"}
        ]}"#,
    )
    .unwrap();
    assert_eq!(
        full_description(&p),
        "Two pump to the gills.

Fuentes:
Smithsonian: https://example.org/octopus

Créditos:
Urban '10, de Daniel Zhabotinsky (Sketchfab), CC BY 4.0
CarConcept, de Eric Chadwick (Khronos glTF Sample Assets), CC BY 4.0"
    );
    assert!(!text_issues(&p, None, NOW)
        .iter()
        .any(|i| i.code == "creditUnknown"));
    p.credits_label.clear();
    assert!(full_description(&p).contains(
        "

Credits:
Urban '10"
    ));
    // An asset that had left the library when the video was rendered: its credit can't be given.
    fs::write(
        format!("{}.assets.json", video.display()),
        r#"{"assets":[{"id":"sketchfab.gone","name":"sketchfab.gone","license":"","credit":"","missing":true}]}"#,
    )
    .unwrap();
    let issues = text_issues(&p, None, NOW);
    let unknown = issues
        .iter()
        .find(|i| i.code == "creditUnknown")
        .expect("creditUnknown");
    assert_eq!(unknown.level, Level::Error);
    assert_eq!(unknown.params["name"], "sketchfab.gone");
}

#[test]
fn counts_the_title_in_characters_and_the_description_in_bytes() {
    let mut p = package();
    p.title = "ñ".repeat(100);
    assert!(text_issues(&p, None, NOW).is_empty());
    p.title.push('x');
    assert_eq!(codes(&text_issues(&p, None, NOW)), ["titleTooLong"]);
    let mut p = package();
    p.sources.clear();
    p.description = "ñ".repeat(2501);
    assert_eq!(
        codes(&text_issues(&p, None, NOW)),
        ["descriptionTooLong", "noSources"]
    );
}

#[test]
fn asks_what_youtube_asks() {
    let mut p = package();
    p.title = "a <b>".into();
    p.language.clear();
    p.realistic_ai = None;
    p.made_for_kids = None;
    assert_eq!(
        codes(&text_issues(&p, None, NOW)),
        [
            "angleBrackets",
            "languageMissing",
            "aiUnanswered",
            "kidsUnanswered"
        ]
    );
}

#[test]
fn a_date_that_passed_is_refused() {
    let mut p = package();
    p.visibility = Visibility::Scheduled;
    let of = |at| codes(&text_issues(&p, at, NOW));
    assert_eq!(of(None), ["dateMissing"]);
    assert_eq!(of(Some("tomorrow")), ["dateInvalid"]);
    assert_eq!(of(Some("2020-01-01T00:00:00Z")), ["datePast"]);
    assert!(of(Some(LATER)).is_empty());
}

#[test]
fn reads_utc_dates() {
    assert_eq!(parse_utc("1970-01-01T00:00:00Z"), Some(0));
    assert_eq!(parse_utc("2024-02-29T12:30:15.000Z"), Some(1_709_209_815));
    assert_eq!(parse_utc("2026-12-02T00:00:00Z"), Some(1_796_169_600));
    for bad in [
        "2025-02-29T00:00:00Z",
        "2026-13-01T00:00:00Z",
        "2026-12-02T25:00:00Z",
        "2026-12-02",
    ] {
        assert_eq!(parse_utc(bad), None, "{bad}");
    }
}

// The file.

#[test]
fn a_short_is_vertical_and_at_most_three_minutes() {
    let of = |f: FileFacts| codes(&file_issues("a.mp4", &f));
    let base = good_facts;
    assert_eq!(
        of(FileFacts {
            width: 1920,
            height: 1080,
            ..base()
        }),
        ["notVertical"]
    );
    assert_eq!(
        of(FileFacts {
            width: 720,
            height: 1280,
            ..base()
        }),
        ["lowResolution"]
    );
    assert!(of(FileFacts {
        width: 2160,
        height: 3840,
        ..base()
    })
    .is_empty());
    let lasting = |s| FileFacts {
        duration_secs: s,
        picture_secs: s,
        read_secs: s,
        ..base()
    };
    assert!(of(lasting(60.0)).is_empty());
    assert_eq!(of(lasting(61.0)), ["overAMinute"]);
    assert_eq!(of(lasting(180.0)), ["overAMinute"]);
    assert_eq!(of(lasting(180.5)), ["tooLong"]);
    assert_eq!(codes(&file_issues("a.mov", &base())), ["notMp4"]);
}

#[test]
fn notices_a_cut_off_file_and_bad_sound() {
    let of = |f: FileFacts| codes(&file_issues("a.mp4", &f));
    let base = good_facts;
    assert_eq!(
        of(FileFacts {
            read_secs: 20.0,
            ..base()
        }),
        ["damaged"]
    );
    assert_eq!(
        of(FileFacts {
            read_errors: Some("moov atom not found".into()),
            ..base()
        }),
        ["damaged"]
    );
    assert_eq!(
        of(FileFacts {
            has_audio: false,
            ..base()
        }),
        ["noAudio"]
    );
    assert_eq!(
        of(FileFacts {
            loudness_lufs: Some(-99.0),
            peak_db: Some(-99.0),
            ..base()
        }),
        ["noAudio"]
    );
    assert_eq!(
        of(FileFacts {
            loudness_lufs: Some(-27.0),
            ..base()
        }),
        ["quiet"]
    );
    assert_eq!(
        of(FileFacts {
            loudness_lufs: Some(-6.0),
            peak_db: Some(0.4),
            ..base()
        }),
        ["loud", "clipping"]
    );
}

#[test]
fn reads_what_ffmpeg_prints() {
    let text = "noise {x}\n[Parsed_loudnorm_0 @ 1] \n{\n\t\"input_i\" : \"-14.20\",\n\t\"input_tp\" : \"-1.03\"\n}\n";
    assert_eq!(parse_loudness(text), Some((-14.2, -1.03)));
    assert_eq!(
        parse_loudness("{\"input_i\" : \"-inf\", \"input_tp\" : \"-inf\"}"),
        Some((-99.0, -99.0))
    );
    assert_eq!(
        parse_out_time("out_time_us=N/A\nout_time_us=500000\nprogress=end\n"),
        Some(0.5)
    );
    let turned = json!({"streams": [{"codec_type": "video", "width": 1920, "height": 1080, "side_data_list": [{"rotation": -90}]}]});
    assert_eq!(shown_size(&turned), Some((1080, 1920)));
}

// The store.

#[test]
fn keeps_packages_and_refuses_stale_edits() {
    let tmp = Temp::new();
    let file = tmp.list();
    assert!(list(&file).unwrap().is_empty());
    let a = save(&file, package()).unwrap();
    assert!(!a.id.is_empty());
    assert_eq!(
        (a.revision, a.visibility, a.status),
        (1, Visibility::Private, Status::Draft)
    );
    let b = save(
        &file,
        Package {
            title: "New".into(),
            ..a.clone()
        },
    )
    .unwrap();
    assert_eq!(b.revision, 2);
    assert_eq!(save(&file, a).unwrap_err().code, "publishChanged");
    assert_eq!(list(&file).unwrap(), vec![b.clone()]);
    delete(&file, &b.id).unwrap();
    assert!(list(&file).unwrap().is_empty());
    assert!(delete(&file, &b.id).is_err());
}

#[test]
fn an_edit_cannot_say_it_was_uploaded() {
    let tmp = Temp::new();
    let file = tmp.list();
    let sneaky = Package {
        status: Status::Uploaded,
        video_id: Some("x".into()),
        ..package()
    };
    let a = save(&file, sneaky).unwrap();
    assert_eq!((a.status, a.video_id.clone()), (Status::Draft, None));
    let b = save(
        &file,
        Package {
            status: Status::Uploaded,
            ..a
        },
    )
    .unwrap();
    assert_eq!(b.status, Status::Draft);
}

#[test]
fn a_damaged_list_is_kept_aside() {
    let tmp = Temp::new();
    let file = tmp.list();
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(&file, "[{").unwrap();
    assert!(list(&file).unwrap_err().contains("kept as"));
    let kept = fs::read_dir(file.parent().unwrap())
        .unwrap()
        .flatten()
        .count();
    assert_eq!(kept, 1);
    assert!(list(&file).unwrap().is_empty());
}

#[test]
fn lists_a_projects_exports_newest_first() {
    let tmp = Temp::new();
    let out = tmp.0.join("out");
    assert!(exports_in(&out).is_empty());
    fs::create_dir_all(out.join("folder.mp4")).unwrap();
    let when = |secs| UNIX_EPOCH + Duration::from_secs(secs);
    for (name, bytes, at) in [
        ("old.mp4", "x", 1_000),
        ("new.MP4", "x", 2_000),
        ("a.png", "x", 3_000),
        ("empty.mp4", "", 4_000),
    ] {
        fs::write(out.join(name), bytes).unwrap();
        let f = fs::File::options()
            .write(true)
            .open(out.join(name))
            .unwrap();
        f.set_modified(when(at)).unwrap();
    }
    let names: Vec<_> = exports_in(&out).into_iter().map(|e| e.name).collect();
    assert_eq!(names, ["new.MP4", "old.mp4"]);
}

// What is sent.

#[test]
fn the_request_always_says_the_privacy() {
    let mut p = package();
    let body = request_body(&p, None);
    assert_eq!(body["status"]["privacyStatus"], "private");
    assert_eq!(body["status"].get("publishAt"), None);
    assert_eq!(body["snippet"].get("tags"), None);
    p.visibility = Visibility::Scheduled;
    p.realistic_ai = Some(true);
    let body = request_body(&p, Some(LATER));
    assert_eq!(body["status"]["privacyStatus"], "private");
    assert_eq!(body["status"]["publishAt"], LATER);
    assert_eq!(body["status"]["containsSyntheticMedia"], true);
    assert_eq!(body["status"]["selfDeclaredMadeForKids"], false);
    // A date left from before doesn't publish a video that is now private.
    p.visibility = Visibility::Private;
    assert_eq!(
        request_body(&p, Some(LATER))["status"].get("publishAt"),
        None
    );
}

#[test]
fn the_request_always_says_the_category() {
    let mut p = package();
    assert_eq!(request_body(&p, None)["snippet"]["categoryId"], "27");
    p.category = Category::Comedy;
    let snippet = &request_body(&p, None)["snippet"];
    assert_eq!(snippet["categoryId"], "23");
    assert_eq!(snippet["title"], "Why octopuses have three hearts");
    assert_eq!(snippet["defaultLanguage"], "en");
    // Saved before there were categories, or with one YouTube wouldn't take.
    let read = |text: &str| serde_json::from_str::<Package>(text).unwrap().category;
    assert_eq!(read(r#"{"title":"Old"}"#), Category::Education);
    assert_eq!(read(r#"{"category":"999"}"#), Category::Education);
    assert_eq!(read(r#"{"category":"28"}"#), Category::Science);
}

#[test]
fn offers_the_same_categories_as_the_dialog() {
    let api = include_str!("../../../src/lib/video/publishApi.ts");
    let list = api.split_once("PUBLISH_CATEGORIES = [").unwrap().1;
    let ids: Vec<&str> = list
        .split_once(']')
        .unwrap()
        .0
        .split('"')
        .skip(1)
        .step_by(2)
        .collect();
    assert_eq!(ids.len(), 14);
    for id in ids {
        let read: Category = serde_json::from_value(json!(id)).unwrap();
        assert_eq!(json!(read), id);
    }
}

fn confirm(p: &Package) -> Confirmed {
    Confirmed {
        id: p.id.clone(),
        revision: p.revision,
        file_stamp: "10-1".into(),
        publish_at_utc: None,
    }
}

fn never(_: &Path, _: &Value, _: &AtomicBool) -> Result<Outcome, UploadError> {
    panic!("nothing should be sent");
}

#[test]
fn only_what_was_confirmed_goes_out() {
    let tmp = Temp::new();
    let file = tmp.list();
    let p = save(&file, package()).unwrap();
    let ok = fine(good_facts());

    let stale = Confirmed {
        revision: 0,
        ..confirm(&p)
    };
    assert_eq!(
        upload_with(&file, &stale, &ok, never).unwrap_err().code,
        "publishChanged"
    );
    let other_file = Confirmed {
        file_stamp: "11-2".into(),
        ..confirm(&p)
    };
    assert_eq!(
        upload_with(&file, &other_file, &ok, never)
            .unwrap_err()
            .code,
        "publishChanged"
    );
    let unknown = Confirmed {
        id: "nope".into(),
        ..confirm(&p)
    };
    assert_eq!(
        upload_with(&file, &unknown, &ok, never).unwrap_err().code,
        "publishChanged"
    );

    let untitled = save(
        &file,
        Package {
            title: " ".into(),
            ..p
        },
    )
    .unwrap();
    let err = upload_with(&file, &confirm(&untitled), &ok, never).unwrap_err();
    assert_eq!(err.code, "publishNotReady");
    assert_eq!(list(&file).unwrap()[0].status, Status::Draft);
}

#[test]
fn writes_what_came_of_the_upload() {
    let tmp = Temp::new();
    let file = tmp.list();
    let p = save(&file, package()).unwrap();
    let ok = fine(good_facts());
    let run = |r: Result<Outcome, UploadError>| upload_with(&file, &confirm(&p), &ok, |_, _, _| r);
    let status = || list(&file).unwrap()[0].status;

    assert_eq!(
        run(Err(UploadError::Cancelled)).unwrap_err().code,
        "publishCancelled"
    );
    assert_eq!(status(), Status::Draft);
    assert_eq!(
        run(Err(UploadError::SignIn)).unwrap_err().code,
        "publishSignIn"
    );
    assert_eq!(status(), Status::Draft);
    let no = run(Err(UploadError::Rejected("quota".into()))).unwrap_err();
    assert_eq!((no.code, status()), ("publishRejected", Status::Failed));
    assert_eq!(
        run(Err(UploadError::Unconfirmed)).unwrap_err().code,
        "publishUnconfirmed"
    );
    assert_eq!(status(), Status::Unconfirmed);
    let done = run(Ok(Outcome {
        video_id: "abc".into(),
        privacy: Some("private".into()),
    }))
    .unwrap();
    assert_eq!(
        (done.status, done.video_id.as_deref()),
        (Status::Uploaded, Some("abc"))
    );
    assert_eq!(done.error, None);

    assert_eq!(
        upload_with(&file, &confirm(&p), &ok, never)
            .unwrap_err()
            .code,
        "publishDone"
    );
    assert_eq!(done.uploaded_stamp.as_deref(), Some("10-1"));
    assert_eq!(save(&file, done).unwrap_err().code, "publishDone");
}

#[test]
fn one_upload_at_a_time_and_no_edits_meanwhile() {
    let tmp = Temp::new();
    let file = tmp.list();
    let p = save(&file, package()).unwrap();
    let ok = fine(good_facts());
    upload_with(&file, &confirm(&p), &ok, |_, _, stop| {
        assert_eq!(list(&file).unwrap()[0].status, Status::Uploading);
        assert_eq!(
            upload_with(&file, &confirm(&p), &ok, never)
                .unwrap_err()
                .code,
            "publishBusy"
        );
        assert_eq!(save(&file, p.clone()).unwrap_err().code, "publishBusy");
        assert!(delete(&file, &p.id).is_err());
        video_publish_cancel(p.id.clone());
        assert!(stop.load(Ordering::Relaxed));
        Err(UploadError::Cancelled)
    })
    .unwrap_err();
    // Nyxs closed halfway through: whether it arrived isn't known.
    update(&file, &p.id, |p| p.status = Status::Uploading).unwrap();
    assert_eq!(list(&file).unwrap()[0].status, Status::Unconfirmed);
}

// The upload, against a fake YouTube.

struct Request {
    method: String,
    headers: String,
    body: Vec<u8>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.lines().find_map(|l| {
            let (k, v) = l.split_once(':')?;
            k.eq_ignore_ascii_case(name).then(|| v.trim())
        })
    }
}

fn read_request(stream: &TcpStream) -> Option<Request> {
    let mut r = BufReader::new(stream.try_clone().ok()?);
    let mut first = String::new();
    r.read_line(&mut first).ok()?;
    let mut headers = String::new();
    loop {
        let mut line = String::new();
        if r.read_line(&mut line).ok()? == 0 || line == "\r\n" {
            break;
        }
        headers.push_str(&line);
    }
    let mut req = Request {
        method: first.split_whitespace().next()?.to_string(),
        headers,
        body: Vec::new(),
    };
    let len = req
        .header("content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    req.body = vec![0; len];
    r.read_exact(&mut req.body).ok()?;
    Some(req)
}

type Seen = Arc<Mutex<Vec<Request>>>;

/// Serves one request per answer, in order. An empty answer drops the connection.
fn fake_youtube(answers: Vec<String>) -> (String, Seen) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let seen: Seen = Arc::default();
    let (log, base) = (seen.clone(), origin.clone());
    std::thread::spawn(move || {
        for answer in answers {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            let Some(req) = read_request(&stream) else {
                continue;
            };
            log.lock().unwrap().push(req);
            let _ = stream.write_all(answer.replace("{base}", &base).as_bytes());
        }
    });
    (format!("{origin}/upload"), seen)
}

fn http(status: &str, headers: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

fn session() -> String {
    http("200 OK", "Location: {base}/session?id=1\r\n", "")
}

fn has(last: u64) -> String {
    http(
        "308 Resume Incomplete",
        &format!("Range: bytes=0-{last}\r\n"),
        "",
    )
}

fn done() -> String {
    http(
        "200 OK",
        "",
        r#"{"id":"vid1","status":{"privacyStatus":"private"}}"#,
    )
}

fn upload(
    answers: Vec<String>,
    size: usize,
    stop: bool,
) -> (Result<Outcome, UploadError>, Seen, Vec<u64>) {
    let tmp = Temp::new();
    let video = tmp.0.join("short.mp4");
    let bytes: Vec<u8> = (0..size).map(|n| n as u8).collect();
    fs::write(&video, bytes).unwrap();
    let (endpoint, seen) = fake_youtube(answers);
    let stop = AtomicBool::new(stop);
    let sent = Mutex::new(Vec::new());
    let result = Upload {
        client: client().unwrap(),
        endpoint: &endpoint,
        token: "tok",
        stop: &stop,
        chunk: 100,
        pause: Duration::from_millis(1),
    }
    .run(&video, &request_body(&package(), None), &|n, _| {
        sent.lock().unwrap().push(n)
    });
    (result, seen, sent.into_inner().unwrap())
}

#[test]
fn sends_the_file_in_pieces() {
    let (result, seen, progress) = upload(vec![session(), has(99), has(199), done()], 250, false);
    assert_eq!(
        result.unwrap(),
        Outcome {
            video_id: "vid1".into(),
            privacy: Some("private".into())
        }
    );
    assert_eq!(progress, [0, 100, 200, 250]);
    let seen = seen.lock().unwrap();
    assert_eq!(seen[0].method, "POST");
    assert_eq!(seen[0].header("x-upload-content-length"), Some("250"));
    let body: Value = serde_json::from_slice(&seen[0].body).unwrap();
    assert_eq!(body["status"]["privacyStatus"], "private");
    let ranges: Vec<_> = seen[1..]
        .iter()
        .map(|r| r.header("content-range").unwrap())
        .collect();
    assert_eq!(
        ranges,
        ["bytes 0-99/250", "bytes 100-199/250", "bytes 200-249/250"]
    );
    assert!(seen
        .iter()
        .all(|r| r.header("authorization") == Some("Bearer tok")));
    let whole: Vec<u8> = seen[1..].iter().flat_map(|r| r.body.clone()).collect();
    assert_eq!(whole, (0..250).map(|n| n as u8).collect::<Vec<u8>>());
}

#[test]
fn goes_on_after_a_drop_from_what_youtube_has() {
    let answers = vec![
        session(),
        has(99),
        String::new(),
        has(149),
        has(199),
        done(),
    ];
    let (result, seen, _) = upload(answers, 250, false);
    assert_eq!(result.unwrap().video_id, "vid1");
    let seen = seen.lock().unwrap();
    assert_eq!(seen[3].header("content-range"), Some("bytes */250"));
    assert_eq!(seen[4].header("content-range"), Some("bytes 150-249/250"));
}

#[test]
fn a_lost_last_answer_is_asked_again_instead_of_uploading_twice() {
    let (result, seen, _) = upload(vec![session(), String::new(), done()], 80, false);
    assert_eq!(result.unwrap().video_id, "vid1");
    assert_eq!(
        seen.lock()
            .unwrap()
            .iter()
            .filter(|r| r.method == "POST")
            .count(),
        1
    );
}

#[test]
fn no_answer_after_the_last_byte_is_unconfirmed() {
    let down = || http("503 Service Unavailable", "", "");
    let mut answers = vec![session()];
    answers.extend((0..10).map(|_| down()));
    assert_eq!(upload(answers, 80, false).0, Err(UploadError::Unconfirmed));
    // Before the last byte, nothing arrived: it's only a failed try.
    let mut answers = vec![session()];
    answers.extend((0..10).map(|_| down()));
    assert!(matches!(
        upload(answers, 250, false).0,
        Err(UploadError::Network(_))
    ));
}

#[test]
fn gives_youtubes_own_reason() {
    let quota = http(
        "403 Forbidden",
        "",
        r#"{"error":{"message":"Daily limit","errors":[{"reason":"uploadLimitExceeded"}]}}"#,
    );
    assert_eq!(
        upload(vec![quota], 80, false).0,
        Err(UploadError::Rejected(
            "Daily limit (uploadLimitExceeded)".into()
        ))
    );
    let signed_out = http("401 Unauthorized", "", "{}");
    assert_eq!(
        upload(vec![signed_out], 80, false).0,
        Err(UploadError::SignIn)
    );
}

#[test]
fn never_sends_the_file_to_another_host() {
    let elsewhere = http("200 OK", "Location: https://evil.example/x\r\n", "");
    let (result, seen, _) = upload(vec![elsewhere], 80, false);
    assert!(matches!(result, Err(UploadError::Network(_))));
    assert_eq!(seen.lock().unwrap().len(), 1);
}

#[test]
fn a_cancel_stops_before_the_file_goes_out() {
    let (result, seen, _) = upload(vec![session()], 80, true);
    assert_eq!(result, Err(UploadError::Cancelled));
    assert_eq!(seen.lock().unwrap().len(), 1);
}

/// A plain picture: the runtime's ffmpeg has no generator of its own.
fn bmp(w: u32, h: u32) -> Vec<u8> {
    let row = (w * 3).div_ceil(4) * 4;
    let mut out = b"BM".to_vec();
    for n in [
        54 + row * h,
        0,
        54,
        40,
        w,
        h,
        1 | 24 << 16,
        0,
        row * h,
        0,
        0,
        0,
        0,
    ] {
        out.extend(n.to_le_bytes());
    }
    out.resize((54 + row * h) as usize, 90);
    out
}

/// Real files through the runtime's ffmpeg. `NYXS_VIDEO_TOOLS_RUNTIME` is an installed runtime:
/// `cargo test --lib video::publish -- --ignored`.
#[test]
#[ignore]
fn reads_real_files() {
    let rt = PathBuf::from(std::env::var("NYXS_VIDEO_TOOLS_RUNTIME").expect("no runtime set"));
    let tmp = Temp::new();
    let make = |name: &str, size: &str, volume: &str| {
        let out = tmp.0.join(name);
        let (w, h) = size.split_once('x').unwrap();
        let frame = tmp.0.join("frame.bmp");
        fs::write(&frame, bmp(w.parse().unwrap(), h.parse().unwrap())).unwrap();
        let args: Vec<String> = format!(
            "ffmpeg -v error -loop 1 -framerate 10 -t 4 -i {} -f lavfi -i sine=frequency=440:duration=4 -af volume={volume} -c:v libx264 -pix_fmt yuv420p -c:a aac -y",
            frame.display()
        )
        .split_whitespace()
        .map(str::to_string)
        .chain([out.to_string_lossy().into_owned()])
        .collect();
        let cmd = super::super::env::toolchain().remotion(&rt, &args).unwrap();
        let res = super::super::env::run_capture(cmd, Duration::from_secs(60)).unwrap();
        assert!(res.ok(), "{}", res.tail());
        out
    };
    let good = make("good.mp4", "1080x1920", "1.5");
    let f = facts(&rt, &good).unwrap();
    println!("{f:?}");
    assert_eq!((f.width, f.height, f.has_audio), (1080, 1920, true));
    assert!((f.duration_secs - 4.0).abs() < 0.2 && f.picture_secs - f.read_secs < 0.4);
    assert!(
        !codes(&file_issues("good.mp4", &f)).contains(&"damaged"),
        "{f:?}"
    );
    assert!(f.loudness_lufs.is_some());

    let frames = tmp.0.join("frames");
    let picture = super::super::publish_check::frame(&rt, &frames, &good).unwrap();
    assert!(fs::metadata(&picture).unwrap().len() > 100);
    assert_eq!(
        super::super::publish_check::frame(&rt, &frames, &good).unwrap(),
        picture
    );

    let wide = facts(&rt, &make("wide.mp4", "1280x720", "0.5")).unwrap();
    println!("{wide:?}");
    let found = codes(&file_issues("wide.mp4", &wide));
    assert!(
        found.contains(&"notVertical") && found.contains(&"quiet"),
        "{found:?}"
    );

    // Cut at half. With the index at the end it can't even be opened; with the index first it
    // opens and says it's whole.
    let streamed = tmp.0.join("streamed.mp4");
    let args = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        &good.to_string_lossy(),
        "-c",
        "copy",
    ]
    .iter()
    .map(|s| s.to_string())
    .chain(["-movflags".into(), "+faststart".into()])
    .chain([streamed.to_string_lossy().into_owned()])
    .collect::<Vec<_>>();
    let cmd = super::super::env::toolchain().remotion(&rt, &args).unwrap();
    let res = super::super::env::run_capture(cmd, Duration::from_secs(60)).unwrap();
    assert!(res.ok(), "{}", res.tail());
    for whole in [&good, &streamed] {
        let bytes = fs::read(whole).unwrap();
        let cut = tmp.0.join("cut.mp4");
        fs::write(&cut, &bytes[..bytes.len() / 2]).unwrap();
        let c = facts(&rt, &cut).unwrap();
        println!("{c:?}");
        let found = file_issues("cut.mp4", &c);
        assert_eq!(found[0].code, "damaged", "{found:?}");
        assert_eq!(found[0].level, Level::Error);
    }
}
