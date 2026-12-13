//! Cron expressions of the scheduled tasks: five fields, local time. `src/lib/cron.ts` reads the
//! same ones for the form; both are tested against `src/lib/__tests__/fixtures/cron.json`.
//!
//! Daylight saving changes: a task at a set hour runs once on both days. In the hour the clocks
//! repeat it takes the first one, and in the one they skip it runs as soon as they have jumped. A
//! task of every hour just follows the real time.

use chrono::{DateTime, Datelike, Days, Duration, NaiveDate, NaiveDateTime, TimeZone, Timelike};

/// How far ahead a run is looked for: 29 February can be eight years away (1896, 1904).
const MAX_DAYS: u64 = 366 * 8;

#[derive(Debug, Clone, PartialEq)]
pub struct Cron {
    minutes: Vec<u32>,
    hours: Vec<u32>,
    days: Vec<u32>,
    months: Vec<u32>,
    weekdays: Vec<u32>,
    any_day: bool,
    any_weekday: bool,
}

fn number(text: &str) -> Option<u32> {
    (!text.is_empty() && text.bytes().all(|b| b.is_ascii_digit()))
        .then(|| text.parse().ok())
        .flatten()
}

/// One field's values, in order: `*`, `5`, `1-5`, `*/15`, `1-10/2`, and lists of them.
fn field(text: &str, min: u32, max: u32) -> Option<Vec<u32>> {
    let mut out = std::collections::BTreeSet::new();
    for part in text.split(',') {
        let (range, step) = match part.split_once('/') {
            Some((range, step)) => (range, number(step).filter(|s| *s > 0)?),
            None => (part, 1),
        };
        let (lo, hi) = if range == "*" {
            (min, max)
        } else if let Some((a, b)) = range.split_once('-') {
            (number(a)?, number(b)?)
        } else {
            let n = number(range)?;
            (n, n)
        };
        if lo < min || hi > max || lo > hi {
            return None;
        }
        out.extend((lo..=hi).step_by(step as usize));
    }
    Some(out.into_iter().collect())
}

impl Cron {
    pub fn parse(text: &str) -> Option<Self> {
        let fields: Vec<&str> = text.split_whitespace().collect();
        let [minute, hour, day, month, weekday] = fields[..] else {
            return None;
        };
        Some(Self {
            minutes: field(minute, 0, 59)?,
            hours: field(hour, 0, 23)?,
            days: field(day, 1, 31)?,
            months: field(month, 1, 12)?,
            weekdays: field(weekday, 0, 6)?,
            any_day: day == "*",
            any_weekday: weekday == "*",
        })
    }

    /// With both a day of the month and a weekday set, either one is enough.
    fn runs_on(&self, date: NaiveDate) -> bool {
        if !self.months.contains(&date.month()) {
            return false;
        }
        let day = self.days.contains(&date.day());
        let weekday = self
            .weekdays
            .contains(&date.weekday().num_days_from_sunday());
        match (self.any_day, self.any_weekday) {
            (true, _) => weekday,
            (_, true) => day,
            _ => day || weekday,
        }
    }

    fn every_hour(&self) -> bool {
        self.hours.len() == 24
    }

    /// The real moments of a time of the local clock: none, one or two on the days it changes.
    fn moments<Tz: TimeZone>(&self, tz: &Tz, local: NaiveDateTime) -> Vec<DateTime<Tz>> {
        use chrono::LocalResult;
        match tz.from_local_datetime(&local) {
            LocalResult::Single(at) => vec![at],
            LocalResult::Ambiguous(first, second) if self.every_hour() => vec![first, second],
            LocalResult::Ambiguous(first, _) => vec![first],
            LocalResult::None if self.every_hour() => vec![],
            // The clocks skip this time: the first minute after the jump.
            LocalResult::None => (1..=180)
                .find_map(|m| {
                    tz.from_local_datetime(&(local + Duration::minutes(m)))
                        .earliest()
                })
                .into_iter()
                .collect(),
        }
    }

    /// The first run at `from` or later.
    pub fn next<Tz: TimeZone>(&self, from: &DateTime<Tz>) -> Option<DateTime<Tz>> {
        let tz = from.timezone();
        let local = from.naive_local();
        // A time of the local clock this far back can't be a later moment, changes included.
        let floor = local - Duration::hours(3);
        (0..MAX_DAYS)
            .filter_map(|n| local.date().checked_add_days(Days::new(n)))
            .filter(|date| self.runs_on(*date))
            .find_map(|date| {
                self.hours
                    .iter()
                    .flat_map(|h| self.minutes.iter().map(move |m| (*h, *m)))
                    .filter_map(|(h, m)| date.and_hms_opt(h, m, 0))
                    .filter(|at| *at >= floor)
                    .flat_map(|at| self.moments(&tz, at))
                    .filter(|at| at >= from)
                    .min()
            })
    }
}

/// The start of the minute `at` is in.
pub fn minute_of<Tz: TimeZone>(at: &DateTime<Tz>) -> DateTime<Tz> {
    let past = i64::from(at.second()) * 1_000_000_000 + i64::from(at.nanosecond());
    at.clone() - Duration::nanoseconds(past)
}

/// A time zone for the tests that doesn't depend on the PC's: New York in 2026, where the clocks
/// jump from 2:00 to 3:00 on 8 March and go back from 2:00 to 1:00 on 1 November.
#[cfg(test)]
pub mod new_york {
    use chrono::{
        DateTime, FixedOffset, LocalResult, NaiveDate, NaiveDateTime, NaiveTime, TimeZone,
    };

    #[derive(Clone, Copy, Debug)]
    pub struct NewYork;

    fn winter() -> FixedOffset {
        FixedOffset::west_opt(5 * 3600).unwrap()
    }
    fn summer() -> FixedOffset {
        FixedOffset::west_opt(4 * 3600).unwrap()
    }
    fn day(m: u32, d: u32, h: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, m, d)
            .unwrap()
            .and_hms_opt(h, 0, 0)
            .unwrap()
    }

    impl TimeZone for NewYork {
        type Offset = FixedOffset;
        fn from_offset(_: &FixedOffset) -> Self {
            NewYork
        }
        fn offset_from_local_date(&self, local: &NaiveDate) -> LocalResult<FixedOffset> {
            self.offset_from_local_datetime(&local.and_time(NaiveTime::MIN))
        }
        fn offset_from_local_datetime(&self, local: &NaiveDateTime) -> LocalResult<FixedOffset> {
            if *local >= day(3, 8, 2) && *local < day(3, 8, 3) {
                LocalResult::None
            } else if *local >= day(11, 1, 1) && *local < day(11, 1, 2) {
                LocalResult::Ambiguous(summer(), winter())
            } else if *local >= day(3, 8, 3) && *local < day(11, 1, 1) {
                LocalResult::Single(summer())
            } else {
                LocalResult::Single(winter())
            }
        }
        fn offset_from_utc_date(&self, utc: &NaiveDate) -> FixedOffset {
            self.offset_from_utc_datetime(&utc.and_time(NaiveTime::MIN))
        }
        fn offset_from_utc_datetime(&self, utc: &NaiveDateTime) -> FixedOffset {
            if *utc >= day(3, 8, 7) && *utc < day(11, 1, 6) {
                summer()
            } else {
                winter()
            }
        }
    }

    /// A local time of 2026; the first of the two on the hour that repeats.
    pub fn at(month: u32, d: u32, h: u32, m: u32) -> DateTime<NewYork> {
        NewYork
            .with_ymd_and_hms(2026, month, d, h, m, 0)
            .earliest()
            .unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::new_york::at;
    use super::*;

    fn runs(cron: &str, from: DateTime<new_york::NewYork>, n: usize) -> Vec<String> {
        let cron = Cron::parse(cron).unwrap();
        let mut from = from;
        (0..n)
            .map(|_| {
                let run = cron.next(&from).unwrap();
                from = run + Duration::minutes(1);
                run.format("%m-%d %H:%M %z").to_string()
            })
            .collect()
    }

    /// The cases `cron.ts` is tested with too.
    #[test]
    fn reads_the_same_expressions_as_the_form() {
        #[derive(serde::Deserialize)]
        struct Next {
            cron: String,
            from: String,
            next: String,
        }
        #[derive(serde::Deserialize)]
        struct Cases {
            invalid: Vec<String>,
            next: Vec<Next>,
        }
        let cases: Cases =
            serde_json::from_str(include_str!("../../src/lib/__tests__/fixtures/cron.json"))
                .unwrap();
        for text in &cases.invalid {
            assert_eq!(Cron::parse(text), None, "{text:?}");
        }
        let parse = |t: &str| {
            NaiveDateTime::parse_from_str(t, "%Y-%m-%d %H:%M")
                .unwrap()
                .and_utc()
        };
        for c in &cases.next {
            let next = Cron::parse(&c.cron).unwrap().next(&parse(&c.from));
            assert_eq!(next, Some(parse(&c.next)), "{} from {}", c.cron, c.from);
        }
        assert_eq!(
            Cron::parse("0 0 30 2 *")
                .unwrap()
                .next(&parse("2026-01-01 00:00")),
            None
        );
    }

    #[test]
    fn a_task_at_a_set_hour_runs_once_when_the_clocks_change() {
        assert_eq!(
            runs("30 1 * * *", at(10, 31, 12, 0), 2),
            ["11-01 01:30 -0400", "11-02 01:30 -0500"]
        );
        assert_eq!(
            runs("30 2 * * *", at(3, 7, 12, 0), 2),
            ["03-08 03:00 -0400", "03-09 02:30 -0400"]
        );
    }

    #[test]
    fn a_task_of_every_hour_follows_the_real_time() {
        assert_eq!(
            runs("30 * * * *", at(11, 1, 0, 45), 3),
            [
                "11-01 01:30 -0400",
                "11-01 01:30 -0500",
                "11-01 02:30 -0500"
            ]
        );
        assert_eq!(
            runs("30 * * * *", at(3, 8, 1, 0), 2),
            ["03-08 01:30 -0500", "03-08 03:30 -0400"]
        );
    }

    #[test]
    fn minute_of_drops_seconds_and_less() {
        let now = at(5, 4, 9, 7) + Duration::milliseconds(59_999);
        assert_eq!(minute_of(&now), at(5, 4, 9, 7));
    }
}
