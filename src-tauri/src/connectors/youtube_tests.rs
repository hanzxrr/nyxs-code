//! The YouTube sign-in against a Google of this computer.

use std::time::{Duration, Instant};

use serde_json::json;

use super::super::store::testing::Mem;
use super::super::store::Secrets;
use super::super::tests::{come_back, kit, kit_on, opened, reply, run, Fake, Kit, Reply, Request};
use super::*;

/// What the fake Google answers to `/token`, given the form it got.
type Grant = fn(&std::collections::HashMap<String, String>) -> Reply;

fn all() -> String {
    ALL_SCOPES.join(" ")
}

/// Full access by default, and only what is asked for when a scope is.
fn grant(form: &std::collections::HashMap<String, String>) -> Reply {
    let body = match form.get("scope") {
        Some(scope) => json!({ "access_token": "only-looks", "expires_in": 3600, "scope": scope }),
        None => {
            json!({ "access_token": "can-upload", "refresh_token": "r1", "expires_in": 3600, "scope": all() })
        }
    };
    reply(200, body)
}

fn google(k: &mut Kit, grant: Grant) -> Fake {
    let fake = Fake::new(move |r: &Request| {
        let path = r.path.split('?').next().unwrap_or("");
        match path {
            "/token" => grant(&r.form()),
            "/channels" => reply(
                200,
                json!({ "items": [{ "id": "UC1", "snippet": { "title": "Paper Tales" } }] }),
            ),
            "/videos" => reply(200, json!({ "items": [] })),
            "/reports" => reply(403, json!({ "error": { "message": "no" } })),
            _ => reply(200, "{}"),
        }
    });
    let at = |path: &str| format!("{}{path}", fake.url);
    k.c.youtube.google = Google {
        authorize: at("/auth"),
        token: at("/token"),
        revoke: at("/revoke"),
        data: at(""),
        analytics: at(""),
    };
    fake
}

/// A sign-in as the interface saved it, that lapses in `left` ms.
fn signed_in(k: &Kit, left: f64, scopes: &[&str]) {
    let saved = json!({
        "clientId": "1-a.apps.googleusercontent.com", "clientSecret": "shh", "accessToken": "saved",
        "refreshToken": "r0", "expiresAt": now_ms() + left, "scopes": scopes,
    });
    k.mem.set("youtube-publish", &saved.to_string()).unwrap();
}

const HOUR: f64 = 3_600_000.0;

fn connect(k: &Kit, back: impl Fn(&str) -> String + Sync) -> Result<Channel, CmdError> {
    std::thread::scope(|s| {
        s.spawn(|| {
            let started = Instant::now();
            while k.opened.lock().unwrap().is_empty() && started.elapsed().as_secs() < 10 {
                std::thread::sleep(Duration::from_millis(20));
            }
            let page = opened(k);
            come_back(&page["redirect_uri"], back(&page["state"]));
        });
        run(k.c.youtube_connect("f", "id".into(), "shh".into(), None))
    })
}

fn agree(state: &str) -> String {
    format!("code=c0de&state={state}")
}

fn tokens_sent(fake: &Fake) -> Vec<String> {
    fake.requests()
        .iter()
        .filter_map(|r| r.header("authorization").map(str::to_string))
        .collect()
}

#[test]
fn signs_in_in_the_browser_and_keeps_the_sign_in() {
    let mut k = kit();
    let fake = google(&mut k, grant);
    let channel = connect(&k, agree).unwrap();
    assert_eq!(
        (channel.id.as_str(), channel.title.as_str()),
        ("UC1", "Paper Tales")
    );
    let page = opened(&k);
    assert_eq!(page["scope"], all());
    assert_eq!(page["code_challenge_method"], "S256");
    assert_eq!(page["access_type"], "offline");
    assert!(!page.values().any(|v| v == "shh"));
    let form = fake.requests()[0].form();
    assert_eq!(form["code"], "c0de");
    assert_eq!(
        page["code_challenge"],
        URL_SAFE_NO_PAD.encode(Sha256::digest(form["code_verifier"].as_bytes()))
    );
    let saved = k.saved("youtube-publish");
    assert_eq!(saved["refreshToken"], "r1");
    assert_eq!(saved["clientSecret"], "shh");
    assert!(run(k.c.youtube_connected()).unwrap());
    assert!(run(k.c.youtube_can_read()).unwrap());
}

#[test]
fn keeps_nothing_when_something_is_missing() {
    let cases: [(&str, Grant); 3] = [
        ("missingScope", |_| {
            reply(
                200,
                json!({ "access_token": "a", "refresh_token": "r", "scope": SCOPE_UPLOAD }),
            )
        }),
        ("noRefreshToken", |_| {
            reply(200, json!({ "access_token": "a", "scope": all() }))
        }),
        ("google", |_| reply(500, json!({ "error": "backend" }))),
    ];
    for (code, grant) in cases {
        let mut k = kit();
        let _fake = google(&mut k, grant);
        assert_eq!(connect(&k, agree).unwrap_err().code, code);
        assert!(k.mem.items.lock().unwrap().is_empty());
    }
    let mut k = kit();
    let _fake = google(&mut k, grant);
    let refused = connect(&k, |state| format!("error=access_denied&state={state}")).unwrap_err();
    assert_eq!(
        (refused.code, refused.message.as_str()),
        ("google", "access_denied")
    );

    let mut broken = kit_on(Mem {
        broken: true,
        ..Default::default()
    });
    let _fake = google(&mut broken, grant);
    assert_eq!(connect(&broken, agree).unwrap_err().code, "notSaved");
}

#[test]
fn works_without_the_results_when_the_user_unticks_them() {
    let mut k = kit();
    let _fake = google(&mut k, |_| {
        reply(
            200,
            json!({ "access_token": "a", "refresh_token": "r", "expires_in": 3600, "scope": REQUIRED_SCOPES.join(" ") }),
        )
    });
    connect(&k, agree).unwrap();
    assert!(run(k.c.youtube_connected()).unwrap());
    assert!(!run(k.c.youtube_can_read()).unwrap());
}

#[test]
fn calling_it_off_ends_the_wait() {
    let mut k = kit();
    let _fake = google(&mut k, grant);
    let started = Instant::now();
    let err = std::thread::scope(|s| {
        s.spawn(|| {
            std::thread::sleep(Duration::from_millis(300));
            k.c.sign_in_cancel("f");
        });
        run(k.c.youtube_connect("f", "id".into(), "s".into(), None)).unwrap_err()
    });
    assert_eq!(err.code, "cancelled");
    assert!(started.elapsed() < Duration::from_secs(10));
    assert!(k.c.flows().is_empty());
}

#[test]
fn renews_the_upload_token_once_when_its_about_to_lapse() {
    let mut k = kit();
    let fake = google(&mut k, grant);
    signed_in(&k, HOUR, &ALL_SCOPES);
    assert_eq!(run(k.c.youtube_full_token()).unwrap(), "saved");
    assert!(fake.requests().is_empty());

    signed_in(&k, 10_000.0, &ALL_SCOPES);
    std::thread::scope(|s| {
        for _ in 0..3 {
            s.spawn(|| assert_eq!(run(k.c.youtube_full_token()).unwrap(), "can-upload"));
        }
    });
    assert_eq!(fake.requests().len(), 1);
    let saved = k.saved("youtube-publish");
    assert_eq!(
        (&saved["accessToken"], &saved["refreshToken"]),
        (&json!("can-upload"), &json!("r0"))
    );
}

#[test]
fn says_when_google_took_the_permission_back_or_there_is_none() {
    let mut k = kit();
    let _fake = google(&mut k, |_| reply(400, json!({ "error": "invalid_grant" })));
    assert_eq!(
        run(k.c.youtube_full_token()).unwrap_err().code,
        "notConnected"
    );
    signed_in(&k, 0.0, &ALL_SCOPES);
    assert_eq!(
        run(k.c.youtube_full_token()).unwrap_err().code,
        "signInExpired"
    );
}

#[test]
fn a_renewal_that_ends_after_disconnecting_doesnt_bring_it_back() {
    let mut k = kit();
    let _fake = google(&mut k, |form| {
        std::thread::sleep(Duration::from_millis(500));
        grant(form)
    });
    signed_in(&k, 0.0, &ALL_SCOPES);
    std::thread::scope(|s| {
        let renewal = s.spawn(|| run(k.c.youtube_full_token()));
        std::thread::sleep(Duration::from_millis(200));
        let token = run(k.c.youtube_forget()).unwrap();
        assert_eq!(token.as_deref(), Some("r0"));
        assert_eq!(renewal.join().unwrap().unwrap_err().code, "notConnected");
    });
    assert!(k.mem.items.lock().unwrap().is_empty());
}

#[test]
fn reads_only_with_a_token_that_can_only_look() {
    let mut k = kit();
    let fake = google(&mut k, grant);
    signed_in(&k, HOUR, &ALL_SCOPES);
    run(k.c.youtube_channel(true)).unwrap();
    let params = BTreeMap::from([("id".to_string(), "a,b c".to_string())]);
    let videos = run(k.c.youtube_read(Report::Videos, &params)).unwrap();
    assert_eq!((videos.status, videos.body), (200, json!({ "items": [] })));
    // A refusal goes to the interface as it came, which knows how to explain it.
    let numbers = run(k.c.youtube_read(Report::Analytics, &params)).unwrap();
    assert_eq!(numbers.status, 403);
    assert_eq!(numbers.body["error"]["message"], "no");

    assert_eq!(tokens_sent(&fake), vec!["Bearer only-looks"; 3]);
    let asked: Vec<String> = fake.requests().iter().map(|r| r.path.clone()).collect();
    assert_eq!(asked.iter().filter(|p| *p == "/token").count(), 1);
    assert!(
        asked.contains(&"/videos?id=a%2Cb+c".to_string()),
        "{asked:?}"
    );
    assert_eq!(fake.requests()[0].form()["scope"], READ_SCOPES.join(" "));
    assert!(!k
        .saved("youtube-publish")
        .to_string()
        .contains("only-looks"));
    // The publish dialog's is still the other one.
    run(k.c.youtube_channel(false)).unwrap();
    assert_eq!(tokens_sent(&fake).last().unwrap(), "Bearer saved");
}

#[test]
fn refuses_a_reading_token_that_could_do_more() {
    let wide: [Grant; 3] = [
        |_| reply(200, json!({ "access_token": "wide", "scope": all() })),
        |_| {
            reply(
                200,
                json!({ "access_token": "wide", "scope": "https://www.googleapis.com/auth/youtube" }),
            )
        },
        |_| reply(200, json!({ "access_token": "wide" })),
    ];
    for grant in wide {
        let mut k = kit();
        let fake = google(&mut k, grant);
        signed_in(&k, HOUR, &ALL_SCOPES);
        assert_eq!(run(k.c.youtube_channel(true)).unwrap_err().code, "google");
        assert!(tokens_sent(&fake).is_empty());
    }
    // And there's no falling back to the full one when reading wasn't allowed.
    let mut k = kit();
    let fake = google(&mut k, grant);
    signed_in(&k, HOUR, &[SCOPE_UPLOAD]);
    assert_eq!(
        run(k.c.youtube_channel(true)).unwrap_err().code,
        "missingScope"
    );
    assert!(fake.requests().is_empty());
}

#[test]
fn disconnecting_forgets_both_tokens_and_tells_google() {
    let mut k = kit();
    let fake = google(&mut k, grant);
    signed_in(&k, HOUR, &ALL_SCOPES);
    run(k.c.youtube_read_token()).unwrap();
    let token = run(k.c.youtube_forget()).unwrap().unwrap();
    assert!(run(k.c.youtube_revoke(&token)));
    let told = fake.requests().last().unwrap().clone();
    assert_eq!(
        (told.path.as_str(), told.form()["token"].as_str()),
        ("/revoke", "r0")
    );
    assert_eq!(
        run(k.c.youtube_read_token()).unwrap_err().code,
        "notConnected"
    );
    k.c.youtube.google.revoke = "http://127.0.0.1:1/revoke".into();
    assert!(!run(k.c.youtube_revoke(&token)));
    assert_eq!(run(k.c.youtube_forget()).unwrap(), None);
}
