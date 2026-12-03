//! What a narration would cost on the voice services, worked out before anything is made: the
//! characters that aren't in the cache, the credits they take, the ones left, and what would stop it
//! or make it unusable (a plan, a voice about to be taken away). Asking for this spends nothing.

use serde::Serialize;
use serde_json::Value;

use super::voice_services::{self as services, Access, Service};

/// What one service is asked for.
#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub service: Service,
    pub voice: String,
    pub model: String,
    pub characters: usize,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Bill {
    pub services: Vec<ServiceBill>,
    /// Of every service together.
    pub credits: u64,
    /// Why it can't be made as it is.
    pub blocked: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ServiceBill {
    pub service: &'static str,
    pub characters: usize,
    pub credits: u64,
    pub models: Vec<ModelBill>,
    /// None when the service or the key doesn't say.
    pub left: Option<i64>,
    /// When the credits come back, as a date.
    pub resets: Option<String>,
    pub tier: Option<String>,
}

/// What each model of a service takes.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelBill {
    pub model: String,
    pub characters: usize,
    pub credits: u64,
    pub price: Price,
}

/// Where a model's price comes from.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Price {
    /// The service said it for this account.
    Account,
    /// The service's public price list.
    Published,
    Unknown,
}

/// A unix time as `2026-12-31` (UTC).
pub fn date_of(unix: i64) -> String {
    let days = unix.div_euclid(86_400) + 719_468;
    let era = days.div_euclid(146_097);
    let doe = days.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (
        doy - (153 * mp + 2) / 5 + 1,
        if mp < 10 { mp + 3 } else { mp - 9 },
    );
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

pub fn bill(
    accesses: &[Access],
    items: &[Item],
    commercial: bool,
    now: i64,
) -> Result<Bill, String> {
    let mut out = Bill::default();
    for access in accesses {
        let mine: Vec<&Item> = items
            .iter()
            .filter(|i| i.service == access.service)
            .collect();
        if mine.is_empty() {
            continue;
        }
        let bill = match access.service {
            Service::Cartesia => cartesia(&mine, &mut out),
            Service::ElevenLabs => eleven(access, &mine, commercial, now, &mut out)?,
        };
        if bill.left.is_some_and(|left| left < bill.credits as i64) {
            out.blocked.push(format!(
                "{} has {} credits left and this takes about {}.{}",
                access.service.name(),
                bill.left.unwrap_or(0).max(0),
                bill.credits,
                bill.resets
                    .as_ref()
                    .map_or_else(String::new, |d| format!(" They come back on {d}."))
            ));
        }
        out.credits += bill.credits;
        out.services.push(bill);
    }
    Ok(out)
}

fn cartesia(items: &[&Item], out: &mut Bill) -> ServiceBill {
    let characters = items.iter().map(|i| i.characters).sum();
    let mut models: Vec<ModelBill> = Vec::new();
    for i in items {
        add_model(
            &mut models,
            &i.model,
            i.characters,
            i.characters as f64,
            Price::Published,
        );
    }
    out.warnings.push(
        "Cartesia doesn't tell Nyxs the plan or the credits left: commercial use needs its Pro plan or a higher one."
            .into(),
    );
    ServiceBill {
        service: Service::Cartesia.id(),
        characters,
        credits: characters as u64,
        models,
        left: None,
        resets: None,
        tier: None,
    }
}

fn add_model(all: &mut Vec<ModelBill>, model: &str, characters: usize, credits: f64, price: Price) {
    let credits = credits.ceil() as u64;
    match all.iter_mut().find(|m| m.model == model) {
        Some(m) => {
            m.characters += characters;
            m.credits += credits;
        }
        None => all.push(ModelBill {
            model: model.to_string(),
            characters,
            credits,
            price,
        }),
    }
}

/// The plan of an ElevenLabs account, when its key may read it.
pub fn eleven_tier(access: &Access) -> Option<String> {
    services::get_json(access, "/v1/user/subscription").ok()?["tier"]
        .as_str()
        .map(str::to_string)
}

fn eleven(
    access: &Access,
    items: &[&Item],
    commercial: bool,
    now: i64,
    out: &mut Bill,
) -> Result<ServiceBill, String> {
    // Optional: a key that may only speak and read voices still works, with less known.
    let subscription = services::get_json(access, "/v1/user/subscription").ok();
    let models = services::get_json(access, "/v1/models").ok();
    let tier = subscription
        .as_ref()
        .and_then(|s| s["tier"].as_str())
        .map(str::to_string);
    let free = tier.as_deref() == Some("free");
    let left = subscription
        .as_ref()
        .and_then(|s| Some(s["character_limit"].as_i64()? - s["character_count"].as_i64()?));
    if subscription.is_none() {
        out.warnings.push(
            "The ElevenLabs key can't read the account (permission user_read), so the plan and the credits left aren't known."
                .into(),
        );
    }
    if free && commercial {
        out.warnings.push(
            "The ElevenLabs account is on the Free plan, whose terms only allow non-commercial use: a video that earns money needs Starter or a higher plan."
                .into(),
        );
    }
    out.warnings.push(
        "The ElevenLabs key may have its own credit limit, and ElevenLabs doesn't tell Nyxs what it is or what's left of it: the user should check that it covers this."
            .into(),
    );
    let mut by_model: Vec<ModelBill> = Vec::new();
    let mut seen: Vec<&str> = Vec::new();
    let mut rates: Vec<(String, f64)> = Vec::new();
    for item in items {
        if !seen.contains(&item.voice.as_str()) {
            seen.push(&item.voice);
            let voice = services::get_json(access, &format!("/v1/voices/{}", item.voice))?;
            let rate = look_at_voice(&voice, tier.as_deref(), now, out);
            rates.push((item.voice.clone(), rate));
        }
        let rate = rates
            .iter()
            .find(|(v, _)| *v == item.voice)
            .map_or(1.0, |r| r.1);
        let (cost, price) = model_cost(models.as_ref(), &item.model);
        add_model(
            &mut by_model,
            &item.model,
            item.characters,
            item.characters as f64 * cost * rate,
            price,
        );
    }
    for m in by_model.iter().filter(|m| m.price == Price::Unknown) {
        out.blocked.push(format!(
            "What {} costs isn't known for this account, so no limit on the spending can be kept. Use eleven_multilingual_v2 or another model with a known price.",
            m.model
        ));
    }
    Ok(ServiceBill {
        service: Service::ElevenLabs.id(),
        characters: items.iter().map(|i| i.characters).sum(),
        credits: by_model.iter().map(|m| m.credits).sum(),
        models: by_model,
        left,
        resets: subscription
            .as_ref()
            .and_then(|s| s["next_character_count_reset_unix"].as_i64())
            .map(date_of),
        tier,
    })
}

/// Credits for each character of a model, as the service says, or as its price list does (read on
/// 2026-12-03: 10,000 free characters of v4, v3 and Multilingual v2, and 20,000 of the turbo ones,
/// for the same 10,000 credits).
fn model_cost(models: Option<&Value>, model: &str) -> (f64, Price) {
    let said = models
        .and_then(Value::as_array)
        .and_then(|all| all.iter().find(|m| m["model_id"] == model))
        .and_then(|m| m["model_rates"]["character_cost_multiplier"].as_f64())
        .filter(|c| *c > 0.0);
    if let Some(cost) = said {
        return (cost, Price::Account);
    }
    match model {
        "eleven_v4" | "eleven_v3" | "eleven_multilingual_v2" => (1.0, Price::Published),
        "eleven_v4_turbo" | "eleven_flash_v2_5" | "eleven_flash_v2" | "eleven_turbo_v2_5"
        | "eleven_turbo_v2" => (0.5, Price::Published),
        _ => (1.0, Price::Unknown),
    }
}

/// Why a plan can't use a voice from here, if it can't.
pub fn plan_problem(voice: &Value, tier: &str) -> Option<String> {
    let library = voice["sharing"].is_object()
        && voice["is_owner"].as_bool() != Some(true)
        && voice["category"].as_str() != Some("premade");
    if tier == "free" && library {
        return Some(
            "a library voice, and ElevenLabs doesn't let the Free plan use those from other apps: it needs Starter or a higher plan"
                .into(),
        );
    }
    let tiers = voice["available_for_tiers"].as_array()?;
    (!tiers.is_empty() && !tiers.iter().any(|t| t == tier))
        .then(|| format!("not included in the account's ElevenLabs plan ({tier})"))
}

/// Notes what a voice's own conditions mean for this narration; gives its credit multiplier.
fn look_at_voice(voice: &Value, tier: Option<&str>, now: i64, out: &mut Bill) -> f64 {
    let name = voice["name"].as_str().unwrap_or("The voice");
    let sharing = &voice["sharing"];
    if let Some(at) = sharing["disable_at_unix"].as_i64().filter(|t| *t > 0) {
        let date = date_of(at);
        if at <= now {
            out.blocked.push(format!(
                "{name} was taken out of the ElevenLabs library on {date}: choose another voice with the user."
            ));
        } else {
            out.warnings.push(format!(
                "{name} will be taken out of the ElevenLabs library on {date}. What's made before stays usable; after that its voice can't be used any more."
            ));
        }
    }
    if let Some(days) = sharing["notice_period"].as_i64().filter(|d| *d > 0) {
        out.warnings.push(format!(
            "{name}'s owner gives {days} days' notice before taking it away."
        ));
    }
    if let Some(why) = tier.and_then(|t| plan_problem(voice, t)) {
        out.blocked.push(format!("{name} is {why}."));
    }
    let rate = sharing["rate"]
        .as_f64()
        .filter(|r| *r > 0.0)
        .unwrap_or(1.0)
        .max(1.0);
    if rate > 1.0 {
        out.warnings.push(format!(
            "{name} takes {rate} times the credits of other voices."
        ));
    }
    rate
}

#[cfg(test)]
mod tests {
    use super::super::voice_services::tests::serve_paths;
    use super::*;
    use serde_json::json;
    use std::sync::atomic::AtomicBool;

    const NOW: i64 = 1_796_169_600; // 2026-12-02

    fn plan(routes: Vec<(&'static str, u16, Value)>, characters: usize) -> Result<Bill, String> {
        plan_with("eleven_multilingual_v2", routes, characters)
    }

    /// Without the warning that every plan has.
    fn plan_with(
        model: &str,
        routes: Vec<(&'static str, u16, Value)>,
        characters: usize,
    ) -> Result<Bill, String> {
        let (base, _) = serve_paths(routes);
        let off = AtomicBool::new(false);
        let access = Access {
            service: Service::ElevenLabs,
            key: "sk_secret".into(),
            base,
            cancelled: &off,
        };
        let item = Item {
            service: Service::ElevenLabs,
            voice: "VOICE".into(),
            model: model.into(),
            characters,
        };
        let mut b = bill(&[access], &[item], true, NOW)?;
        let all = b.warnings.len();
        b.warnings.retain(|w| !w.contains("own credit limit"));
        assert_eq!(b.warnings.len() + 1, all, "the key's limit is always said");
        Ok(b)
    }

    #[test]
    fn says_each_models_price_and_where_it_comes_from() {
        let of = |model: &str, list: Value| {
            let routes = vec![
                account("starter", 0, 30_000),
                ("/v1/models", 200, list),
                voice(json!({})),
            ];
            let b = plan_with(model, routes, 1196).unwrap();
            let m = b.services[0].models[0].clone();
            (m.model, m.credits, m.price, b.blocked.len())
        };
        let v4 =
            json!([{"model_id": "eleven_v4", "model_rates": {"character_cost_multiplier": 1.5}}]);
        assert_eq!(
            of("eleven_v4", v4),
            ("eleven_v4".into(), 1794, Price::Account, 0)
        );
        assert_eq!(
            of("eleven_v4", json!([])),
            ("eleven_v4".into(), 1196, Price::Published, 0)
        );
        assert_eq!(of("eleven_flash_v2_5", json!([])).1, 598);
        // No figure to keep to: it isn't made.
        let (_, _, price, blocked) = of("eleven_v9", json!([]));
        assert_eq!((price, blocked), (Price::Unknown, 1));
    }

    #[test]
    fn knows_what_a_plan_can_use() {
        let library = json!({"category": "professional", "sharing": {"rate": 1.0}});
        assert!(plan_problem(&library, "free").unwrap().contains("Starter"));
        assert_eq!(plan_problem(&library, "starter"), None);
        assert_eq!(plan_problem(&json!({"category": "premade"}), "free"), None);
        assert_eq!(
            plan_problem(&json!({"category": "premade", "sharing": {}}), "free"),
            None
        );
        let pro = json!({"available_for_tiers": ["pro"]});
        assert!(plan_problem(&pro, "starter").is_some());
    }

    fn account(tier: &str, used: i64, limit: i64) -> (&'static str, u16, Value) {
        (
            "/v1/user/subscription",
            200,
            json!({"tier": tier, "character_count": used, "character_limit": limit, "next_character_count_reset_unix": 1_798_761_600}),
        )
    }

    fn voice(extra: Value) -> (&'static str, u16, Value) {
        let mut v = json!({"name": "Mark", "category": "professional", "is_owner": false, "sharing": {"rate": 1.0}});
        for (k, x) in extra.as_object().unwrap() {
            v[k] = x.clone();
        }
        ("/v1/voices/VOICE", 200, v)
    }

    fn models(cost: f64) -> (&'static str, u16, Value) {
        (
            "/v1/models",
            200,
            json!([{"model_id": "eleven_multilingual_v2", "model_rates": {"character_cost_multiplier": cost}}]),
        )
    }

    #[test]
    fn says_what_it_takes_and_what_is_left() {
        let b = plan(
            vec![
                account("starter", 1000, 30_000),
                models(1.0),
                voice(json!({})),
            ],
            900,
        )
        .unwrap();
        assert_eq!(
            (b.credits, b.services[0].left, b.services[0].characters),
            (900, Some(29_000), 900)
        );
        assert_eq!(b.services[0].resets.as_deref(), Some("2027-01-01"));
        assert!(b.blocked.is_empty() && b.warnings.is_empty(), "{b:?}");
    }

    #[test]
    fn stops_when_the_credits_dont_reach() {
        let b = plan(
            vec![
                account("starter", 29_500, 30_000),
                models(1.0),
                voice(json!({})),
            ],
            900,
        )
        .unwrap();
        assert!(b.blocked[0].contains("500 credits left") && b.blocked[0].contains("2027-01-01"));
    }

    #[test]
    fn the_free_plan_cant_use_library_voices_nor_earn_money() {
        let b = plan(
            vec![account("free", 0, 10_000), models(1.0), voice(json!({}))],
            900,
        )
        .unwrap();
        assert!(b.blocked[0].contains("Starter"), "{b:?}");
        assert!(b.warnings[0].contains("non-commercial"), "{b:?}");
    }

    #[test]
    fn says_when_a_voice_goes_away_and_what_it_multiplies() {
        let sharing = json!({"sharing": {"rate": 2.0, "disable_at_unix": 1_798_761_600, "notice_period": 730}});
        let b = plan(
            vec![account("starter", 0, 30_000), models(0.5), voice(sharing)],
            1000,
        )
        .unwrap();
        assert_eq!(b.credits, 1000);
        let all = b.warnings.join(" ");
        assert!(
            all.contains("2027-01-01") && all.contains("730 days") && all.contains("2 times"),
            "{all}"
        );
        let gone = json!({"sharing": {"disable_at_unix": 1_700_000_000}});
        let b = plan(
            vec![account("starter", 0, 30_000), models(1.0), voice(gone)],
            10,
        )
        .unwrap();
        assert!(b.blocked[0].contains("2023-11-14"), "{b:?}");
    }

    #[test]
    fn a_voice_outside_the_plan_is_blocked() {
        let b = plan(
            vec![
                account("starter", 0, 30_000),
                models(1.0),
                voice(json!({"available_for_tiers": ["creator", "pro"]})),
            ],
            10,
        )
        .unwrap();
        assert!(b.blocked[0].contains("starter"), "{b:?}");
    }

    #[test]
    fn a_limited_key_still_gets_an_estimate() {
        let denied =
            json!({"detail": {"type": "authorization_error", "code": "insufficient_permissions"}});
        let b = plan(
            vec![
                ("/v1/user/subscription", 403, denied.clone()),
                ("/v1/models", 403, denied),
                voice(json!({})),
            ],
            900,
        )
        .unwrap();
        assert_eq!((b.credits, b.services[0].left), (900, None));
        assert!(b.warnings[0].contains("user_read"));
    }

    #[test]
    fn a_voice_that_isnt_there_stops_it() {
        let e = plan(
            vec![
                account("starter", 0, 30_000),
                models(1.0),
                (
                    "/v1/voices/VOICE",
                    404,
                    json!({"detail": {"code": "voice_not_found"}}),
                ),
            ],
            10,
        )
        .unwrap_err();
        assert!(e.contains("no such voice"), "{e}");
    }

    #[test]
    fn reads_dates() {
        assert_eq!(date_of(0), "1970-01-01");
        assert_eq!(date_of(1_709_164_800), "2024-02-29");
        assert_eq!(date_of(NOW), "2026-12-02");
    }
}
