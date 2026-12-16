//! A session meta's top-level members, found without parsing their values. The session list needs a
//! few small fields and a save needs to keep the file history as it is, while a long session's meta
//! is mostly that history (375 of 488 KB): parsing it only to skip it or copy it cost more than the
//! rest. Strings are skipped, never decoded, so text that `JSON.parse` takes and serde refuses (a
//! lone surrogate in a title cut in the middle of an emoji) goes through as it is. Values aren't
//! validated: what the app parses afterwards still says whether they are JSON.

/// One member of the object: its key as written between the quotes, and the byte ranges of the
/// whole member (from the key's quote) and of its value.
pub(super) struct Member<'a> {
    pub key: &'a str,
    pub start: usize,
    pub value: usize,
    pub end: usize,
}

/// The members of `text`'s top-level object, in order; `None` when it isn't one object.
pub(super) fn members(text: &str) -> Option<Vec<Member<'_>>> {
    let b = text.as_bytes();
    let mut i = space(b, 0);
    if b.get(i) != Some(&b'{') {
        return None;
    }
    i = space(b, i + 1);
    let mut out = Vec::new();
    if b.get(i) == Some(&b'}') {
        return (space(b, i + 1) == b.len()).then_some(out);
    }
    loop {
        let start = i;
        let key_end = string_end(b, i)?;
        i = space(b, key_end);
        if b.get(i) != Some(&b':') {
            return None;
        }
        let value = space(b, i + 1);
        let end = value_end(b, value)?;
        out.push(Member {
            key: &text[start + 1..key_end - 1],
            start,
            value,
            end,
        });
        i = space(b, end);
        match b.get(i) {
            Some(b',') => i = space(b, i + 1),
            Some(b'}') => return (space(b, i + 1) == b.len()).then_some(out),
            _ => return None,
        }
    }
}

/// An object with only the members whose key `keep` takes, each as written. `None` when `text`
/// isn't an object.
pub(super) fn only(text: &str, keep: impl Fn(&str) -> bool) -> Option<String> {
    let kept: Vec<&str> = members(text)?
        .into_iter()
        .filter(|m| keep(m.key))
        .map(|m| &text[m.start..m.end])
        .collect();
    Some(format!("{{{}}}", kept.join(",")))
}

/// The value of `key` as written (the last one, as `JSON.parse` takes it).
pub(super) fn value_of<'a>(members: &[Member<'_>], text: &'a str, key: &str) -> Option<&'a str> {
    members
        .iter()
        .rev()
        .find(|m| m.key == key)
        .map(|m| &text[m.value..m.end])
}

/// `object` with `key` added at its end with `value`, JSON as written. `object` must be one.
pub(super) fn with_member(object: &str, key: &str, value: &str) -> String {
    let body = object.trim_end();
    let head = body[..body.len() - 1].trim_end();
    let comma = if head.ends_with('{') { "" } else { "," };
    format!("{head}{comma}\n  \"{key}\": {value}\n}}")
}

fn space(b: &[u8], mut i: usize) -> usize {
    while matches!(b.get(i), Some(b' ' | b'\t' | b'\n' | b'\r')) {
        i += 1;
    }
    i
}

/// Where the string that opens at `i` ends, past its closing quote.
fn string_end(b: &[u8], i: usize) -> Option<usize> {
    if b.get(i) != Some(&b'"') {
        return None;
    }
    let mut j = i + 1;
    loop {
        match *b.get(j)? {
            b'"' => return Some(j + 1),
            b'\\' => j += 2,
            _ => j += 1,
        }
    }
}

/// Where the value that starts at `i` ends. Brackets must match, kind for kind.
fn value_end(b: &[u8], i: usize) -> Option<usize> {
    match *b.get(i)? {
        b'"' => string_end(b, i),
        open @ (b'{' | b'[') => {
            let mut stack = vec![open];
            let mut j = i + 1;
            while let Some(&inner) = stack.last() {
                match *b.get(j)? {
                    b'"' => {
                        j = string_end(b, j)?;
                        continue;
                    }
                    c @ (b'{' | b'[') => stack.push(c),
                    b'}' if inner == b'{' => {
                        stack.pop();
                    }
                    b']' if inner == b'[' => {
                        stack.pop();
                    }
                    b'}' | b']' => return None,
                    _ => {}
                }
                j += 1;
            }
            Some(j)
        }
        b',' | b'}' | b']' | b':' => None,
        _ => Some(
            b[i..]
                .iter()
                .position(|c| matches!(c, b',' | b'}' | b']' | b' ' | b'\t' | b'\n' | b'\r'))
                .map_or(b.len(), |n| i + n),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(text: &str) -> Option<Vec<String>> {
        members(text).map(|m| m.iter().map(|m| m.key.to_string()).collect())
    }

    #[test]
    fn finds_the_top_level_members_whatever_their_values_hold() {
        let text = "{\n  \"title\": \"a \\\"}\\\\\",\n  \"fileHistory\": {\"snapshots\": [{\"x\": \"]}\"}, [1, {}]]},\n  \"n\": -1.5e3, \"ok\": true, \"none\": null, \"e\": {}, \"l\": []\n}\n";
        assert_eq!(
            keys(text).unwrap(),
            ["title", "fileHistory", "n", "ok", "none", "e", "l"]
        );
        let m = members(text).unwrap();
        assert_eq!(value_of(&m, text, "n"), Some("-1.5e3"));
        assert_eq!(
            value_of(&m, text, "fileHistory"),
            Some("{\"snapshots\": [{\"x\": \"]}\"}, [1, {}]]}")
        );
        let left = only(text, |k| k != "fileHistory").unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&left).unwrap();
        let mut all: serde_json::Value = serde_json::from_str(text).unwrap();
        all.as_object_mut().unwrap().remove("fileHistory");
        assert_eq!(parsed, all);
        assert_eq!(keys("{}"), Some(vec![]));
        assert_eq!(only(" { } ", |_| true).as_deref(), Some("{}"));
    }

    #[test]
    fn anything_but_one_object_is_none() {
        for bad in [
            "",
            "[]",
            "null",
            "{",
            "{\"a\":1",
            "{\"a\" 1}",
            "{\"a\":}",
            "{\"a\":[1}",
            "{\"a\":{]}",
            "{\"a\":\"x}",
            "{\"a\":1}{}",
            "{\"a\":1,}",
            "{a:1}",
        ] {
            assert!(members(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn strings_serde_refuses_go_through_untouched() {
        // A title cut in the middle of an emoji: JSON.stringify writes the lone half escaped.
        let text = "{\"title\":\"cut \\ud83d\",\"fileHistory\":{\"a\":\"ñ 日本\"}}";
        assert!(serde_json::from_str::<serde_json::Value>(text).is_err());
        assert_eq!(
            only(text, |k| k == "title").as_deref(),
            Some("{\"title\":\"cut \\ud83d\"}")
        );
        let m = members(text).unwrap();
        assert_eq!(
            value_of(&m, text, "fileHistory"),
            Some("{\"a\":\"ñ 日本\"}")
        );
    }

    #[test]
    fn a_member_is_added_at_the_end() {
        let pretty = "{\n  \"title\": \"t\"\n}";
        let added = with_member(pretty, "fileHistory", "{\"a\":[1]}");
        assert_eq!(
            added,
            "{\n  \"title\": \"t\",\n  \"fileHistory\": {\"a\":[1]}\n}"
        );
        assert_eq!(with_member("{}", "k", "1"), "{\n  \"k\": 1\n}");
        assert_eq!(
            keys(&with_member(" {\"a\":1} \n", "k", "2")).unwrap(),
            ["a", "k"]
        );
    }
}
