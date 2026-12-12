//! Finds keys, tokens and passwords written inside a text and masks them, so nothing recognisable
//! leaves this PC in what semantic search embeds (`rag.rs`) or ends up in a data export
//! (`data_export.rs`). `walk::is_secret_file` leaves whole files out by their name; this is for
//! the key someone wrote in `config.ts`.
//!
//! Only the value is replaced (`apiKey = "[redacted]"`), and line by line, so the text around it
//! stays searchable and every line keeps its number. Two kinds of rules:
//! - shapes that are a secret wherever they are: keys with a known prefix, PEM private keys,
//!   JWTs, the password of a URL;
//! - values assigned to a name such as `password` or `apiKey`, where the value also has to look
//!   like one: not a reference (`process.env.API_KEY`), a type, a label or an example.

use std::borrow::Cow;
use std::sync::OnceLock;

use regex::Regex;

pub(crate) const REDACTED: &str = "[redacted]";

/// Longer than any key written by hand: what goes on past this isn't read as one value.
const MAX_VALUE: usize = 4096;

/// Byte range of a secret in the text.
type Span = (usize, usize);

/// `text` without the secrets that have a shape of their own, whatever surrounds them.
pub(crate) fn mask_known_shapes(text: &str) -> Cow<'_, str> {
    let mut spans = Vec::new();
    known_shapes(text, &mut spans);
    mask(text, spans)
}

/// A project file without its secrets. It has the same lines as `text`, masked or not.
pub(crate) fn mask_file<'a>(rel: &str, text: &'a str) -> Cow<'a, str> {
    mask_all(text, syntax_of(rel))
}

/// A text that isn't a file (a search query) without its secrets.
pub(crate) fn mask_text(text: &str) -> Cow<'_, str> {
    mask_all(text, Syntax::Text)
}

fn mask_all(text: &str, syntax: Syntax) -> Cow<'_, str> {
    let mut spans = Vec::new();
    known_shapes(text, &mut spans);
    assigned(text, syntax, &mut spans);
    mask(text, spans)
}

fn known_shapes(text: &str, spans: &mut Vec<Span>) {
    tokens(text, spans);
    pem_keys(text, spans);
    url_passwords(text, spans);
}

/// Replaces each span, keeping the line breaks inside it.
fn mask(text: &str, mut spans: Vec<Span>) -> Cow<'_, str> {
    if spans.is_empty() {
        return Cow::Borrowed(text);
    }
    spans.sort_unstable();
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    let mut i = 0;
    while i < spans.len() {
        let (start, mut end) = spans[i];
        i += 1;
        while i < spans.len() && spans[i].0 <= end {
            end = end.max(spans[i].1);
            i += 1;
        }
        out.push_str(&text[at..start]);
        for line in text[start..end].split_inclusive('\n') {
            let body = line.trim_end_matches(['\r', '\n']);
            if body.trim().is_empty() {
                out.push_str(line);
                continue;
            }
            out.push_str(&body[..body.len() - body.trim_start().len()]);
            out.push_str(REDACTED);
            out.push_str(&line[body.len()..]);
        }
        at = end;
    }
    out.push_str(&text[at..]);
    Cow::Owned(out)
}

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid regex"))
}

fn has_digit(s: &str) -> bool {
    s.bytes().any(|b| b.is_ascii_digit())
}

fn has_letter(s: &str) -> bool {
    s.chars().any(char::is_alphabetic)
}

/// Keys and tokens known by their prefix, one alternative each.
const TOKEN_SHAPES: &[&str] = &[
    // OpenAI, Anthropic (sk-ant-), DeepSeek, OpenRouter (sk-or-) and other `sk-` keys.
    r"sk-[\w-]{20,}",
    // Stripe.
    r"[rs]k_(?:live|test)_[A-Za-z0-9]{10,}",
    r"whsec_[A-Za-z0-9+/=]{16,}",
    // xAI, Groq, Perplexity, NVIDIA, Replicate, Hugging Face, Tavily, Firecrawl.
    r"xai-[A-Za-z0-9]{20,}",
    r"gsk_[A-Za-z0-9]{30,}",
    r"pplx-[A-Za-z0-9]{30,}",
    r"nvapi-[\w-]{30,}",
    r"r8_[A-Za-z0-9]{30,}",
    r"hf_[A-Za-z0-9]{30,}",
    r"tvly-[\w-]{20,}",
    r"fc-[0-9a-f]{32}\b",
    // Google: API keys (both shapes), access tokens, OAuth client secrets.
    r"AIza[\w-]{35}",
    r"AQ\.[\w-]{30,}",
    r"ya29\.[\w-]{20,}",
    r"GOCSPX-[\w-]{20,}",
    // GitHub, GitLab, Atlassian, Linear, Notion, Figma, Postman.
    r"gh[pousr]_[A-Za-z0-9]{30,}",
    r"github_pat_\w{20,}",
    r"gl(?:pat|ptt|dt|rt|cbt|soat)-[\w-]{20,}",
    r"ATATT3[\w=-]{30,}",
    r"lin_(?:api|oauth)_[A-Za-z0-9]{30,}",
    r"ntn_[A-Za-z0-9]{30,}",
    r"secret_[A-Za-z0-9]{40,}",
    r"figd_[\w-]{20,}",
    r"PMAK-[0-9a-f]{24}-[0-9a-f]{34}",
    // Slack, Telegram bots, Twilio, SendGrid, Mailgun, Brevo.
    r"xox[a-z]-[A-Za-z0-9-]{10,}",
    r"xapp-\d-[A-Za-z0-9-]{10,}",
    r"\d{8,10}:AA[\w-]{32,}",
    r"SK[0-9a-f]{32}\b",
    r"SG\.[\w-]{16,}\.[\w-]{16,}",
    r"key-[0-9a-f]{32}\b",
    r"xkeysib-[0-9a-f]{64}-\w+",
    // AWS, DigitalOcean, Cloudflare, Supabase, Databricks, Tailscale.
    r"(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b",
    r"do[opr]_v1_[0-9a-f]{40,}",
    r"cf(?:ut|at)_[A-Za-z0-9]{30,}",
    r"sb[ps]_[0-9a-f]{40}",
    r"sb_secret_[\w-]{20,}",
    r"dapi[0-9a-f]{32}\b",
    r"tskey-[\w-]{16,}",
    // Package registries, vaults and other developer services.
    r"npm_[A-Za-z0-9]{36}",
    r"pypi-[\w-]{30,}",
    r"dckr_pat_[\w-]{20,}",
    r"hv[sb]\.[\w-]{24,}",
    r"dp\.(?:pt|st|ct|sa)\.[\w.-]{30,}",
    r"pul-[0-9a-f]{40}",
    r"glsa_\w{30,}",
    r"shp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}",
    r"sq0(?:csp|atp)-[\w-]{20,}",
    r"AGE-SECRET-KEY-1[0-9A-Z]{50,}",
    // JWT.
    r"eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}",
];

fn tokens(text: &str, spans: &mut Vec<Span>) {
    static SHAPES: OnceLock<Regex> = OnceLock::new();
    static CARRIED: OnceLock<Regex> = OnceLock::new();
    let shapes = SHAPES.get_or_init(|| {
        Regex::new(&format!(r"(?-u)\b(?:{})", TOKEN_SHAPES.join("|"))).expect("valid regex")
    });
    for m in shapes.find_iter(text) {
        // A long slug such as `sk-learn-notes-for-the-course` has no digit; an AWS key may not.
        let t = m.as_str();
        if has_digit(t) || t.get(1..4) == Some("KIA") || t.get(1..4) == Some("SIA") {
            spans.push((m.start(), m.end()));
        }
    }
    // What a header or a webhook address carries.
    let carried = re(
        &CARRIED,
        r#"(?i-u)(?:\bbearer\s+([\w.~+/-]{16,}=*)|\bauthorization\\?["']?\s*[:=,]\s*\\?["'`]?\s*basic\s+([A-Za-z0-9+/]{8,}=*)|\bhooks\.slack\.com/services/([\w/]{20,})|\bdiscord(?:app)?\.com/api/webhooks/(\d+/[\w-]{20,}))"#,
    );
    for c in carried.captures_iter(text) {
        for i in 1..=4 {
            if let Some(m) = c.get(i) {
                let t = m.as_str();
                // Base64 of `user:password` may have no digit.
                if (i == 2 || has_digit(t)) && !is_placeholder(t) {
                    spans.push((m.start(), m.end()));
                }
            }
        }
    }
}

/// A run of base64 as long as a key's lines. Code that only names the markers has none.
fn key_run(s: &str) -> bool {
    static RUN: OnceLock<Regex> = OnceLock::new();
    re(&RUN, r"(?-u)[A-Za-z0-9+/=]{32,}")
        .find_iter(s)
        .any(|m| has_digit(m.as_str()) || m.as_str().contains(['+', '/']))
}

/// The body of PEM private keys, on many lines or on one with `\n` written out. One with no end
/// marker (cut short) is masked as far as its lines look like a key.
fn pem_keys(text: &str, spans: &mut Vec<Span>) {
    static BEGIN: OnceLock<Regex> = OnceLock::new();
    static END: OnceLock<Regex> = OnceLock::new();
    const KIND: &str = r"[A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----";
    let begin = BEGIN.get_or_init(|| Regex::new(&format!("-----BEGIN {KIND}")).expect("valid"));
    let end = END.get_or_init(|| Regex::new(&format!("-----END {KIND}")).expect("valid"));
    let starts: Vec<regex::Match> = begin.find_iter(text).collect();
    for (i, m) in starts.iter().enumerate() {
        let next = starts.get(i + 1).map_or(text.len(), |n| n.start());
        let rest = &text[m.end()..next];
        if let Some(e) = end.find(rest) {
            if key_run(&rest[..e.start()]) {
                spans.push((m.end(), m.end() + e.start()));
            }
            continue;
        }
        let mut len = 0;
        for (n, line) in rest.split_inclusive('\n').enumerate() {
            let bare = line.trim();
            let last = !bare.is_empty()
                && bare.len() < 64
                && bare
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b));
            if key_run(bare) || (n == 0 && bare.len() < 4) {
                len += line.len();
            } else {
                if last && len > 0 {
                    len += line.len();
                }
                break;
            }
        }
        if key_run(&rest[..len]) {
            spans.push((m.end(), m.end() + len));
        }
    }
}

/// The password in `scheme://user:password@host`.
fn url_passwords(text: &str, spans: &mut Vec<Span>) {
    static URL: OnceLock<Regex> = OnceLock::new();
    static PORT: OnceLock<Regex> = OnceLock::new();
    // The second alternative is a password with an unescaped `/`, `?` or `#`.
    let url = re(
        &URL,
        r#"://[^\s:/@"'`<>]*:([^\s"'`<>/?#\\]+|[^\s"'`<>@\\]+)@"#,
    );
    // `http://localhost:1420/@scope`: a port and a path.
    let port = re(&PORT, r"^\d{1,5}(?:[/?#]|$)");
    for c in url.captures_iter(text) {
        if let Some(m) = c.get(1) {
            let v = m.as_str();
            let is_port = port.is_match(v) && v.contains(['/', '?', '#']);
            if !is_port && !is_reference(v, false) && !is_placeholder(v) {
                spans.push((m.start(), m.end()));
            }
        }
    }
}

/// What an unquoted value means in a file.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Syntax {
    /// `password = x` assigns the variable `x`: only strings and comments hold values.
    Code,
    /// `password: x` is the value, to the end of the line (YAML, INI, `.env.example`).
    Config,
    /// Like `Config`, but a value ends at the first space.
    Shell,
    /// Prose and everything else: an unquoted value has to look like a secret by itself.
    Text,
}

fn syntax_of(rel: &str) -> Syntax {
    let name = rel
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(rel)
        .to_ascii_lowercase();
    if name.starts_with(".env") || name.ends_with(".env") {
        return Syntax::Config;
    }
    if name.starts_with("dockerfile") || name == "containerfile" || name == "makefile" {
        return Syntax::Shell;
    }
    match name.rsplit_once('.').map_or("", |(_, e)| e) {
        "yaml" | "yml" | "ini" | "cfg" | "conf" | "config" | "properties" | "toml" | "tf"
        | "tfvars" | "hcl" | "service" => Syntax::Config,
        "sh" | "bash" | "zsh" | "fish" | "bat" | "cmd" => Syntax::Shell,
        "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "mts" | "cts" | "rs" | "py" | "go" | "rb"
        | "php" | "kt" | "kts" | "swift" | "scala" | "lua" | "dart" | "vue" | "svelte"
        | "astro" | "ex" | "exs" | "jl" | "nim" | "zig" | "c" | "h" | "cc" | "cpp" | "hpp"
        | "cs" | "java" | "ps1" | "psm1" | "gradle" | "groovy" => Syntax::Code,
        _ => Syntax::Text,
    }
}

/// How much a name says its value is secret.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Family {
    /// `password`, `clientSecret`: any plain value is one, also a word.
    Strong,
    /// `pass`: a password, but also a render pass.
    Pass,
    /// `token`, `apiKey`: the value has to look random; `token` names many other things.
    Weak,
}

/// The kind of secret a name holds, by how it ends: `DB_PASSWORD`, `stripeSecretKey2`,
/// `api-key-prod`, but not `tokenCount`, `passwordLabel` or `maxTokens`.
fn family(name: &str) -> Option<Family> {
    const SUFFIXES: &[&str] = &[
        "value",
        "production",
        "prod",
        "development",
        "dev",
        "staging",
        "test",
        "live",
        "local",
        "old",
        "new",
        "hash",
        "base64",
        "b64",
    ];
    const STRONG: &[&str] = &[
        "password",
        "passwd",
        "passphrase",
        "passcode",
        "pwd",
        "secret",
        "secretkey",
        "privatekey",
        "encryptionkey",
        "masterkey",
        "signingkey",
    ];
    const WEAK: &[&str] = &[
        "token",
        "apikey",
        "accesskey",
        "authkey",
        "accountkey",
        "sharedkey",
        "servicekey",
        "rolekey",
        "licensekey",
        "appkey",
        "clientkey",
        "credential",
        "credentials",
        "authorization",
    ];
    let lower: String = name
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_lowercase())
        .collect();
    let mut base = lower.as_str();
    loop {
        let shorter = base.trim_end_matches(|c: char| c.is_ascii_digit());
        let shorter = SUFFIXES
            .iter()
            .find_map(|s| shorter.strip_suffix(s))
            .unwrap_or(shorter);
        if shorter.len() == base.len() {
            break;
        }
        base = shorter;
    }
    if STRONG.iter().any(|t| base.ends_with(t)) {
        return Some(Family::Strong);
    }
    if WEAK.iter().any(|t| base.ends_with(t)) {
        return Some(Family::Weak);
    }
    // A word of its own, not the end of `bypass`.
    let name = name.trim_end_matches(|c: char| c.is_ascii_digit() || c == '_' || c == '-');
    let own_word = ["_pass", "-pass", "_PASS", "-PASS", "Pass"]
        .iter()
        .any(|s| name.ends_with(s));
    (own_word || name.eq_ignore_ascii_case("pass")).then_some(Family::Pass)
}

/// The quote still open at the end of `before`, the part of a line before a name.
fn open_quote(before: &str) -> Option<char> {
    let mut open = None;
    let mut prev = ' ';
    let mut escaped = false;
    for c in before.chars() {
        if escaped {
            escaped = false;
        } else if c == '\\' {
            escaped = true;
        } else if open == Some(c) {
            open = None;
        } else if open.is_none() && (c == '"' || c == '`' || (c == '\'' && !prev.is_alphanumeric()))
        {
            open = Some(c);
        }
        prev = c;
    }
    open
}

fn in_comment(before: &str) -> bool {
    let line = before.trim_start();
    ["//", "#", "*", "/*", "--", "<!--", ";"]
        .iter()
        .any(|p| line.starts_with(p))
        || before.contains(" // ")
        || before.contains(" # ")
}

/// The line up to `at`, or its last few hundred bytes: a minified file is one line.
fn line_before(text: &str, at: usize) -> &str {
    let mut from = at.saturating_sub(400);
    while !text.is_char_boundary(from) {
        from += 1;
    }
    let part = &text[from..at];
    part.rfind('\n').map_or(part, |i| &part[i + 1..])
}

/// Values assigned to a name like `password`, `secret`, `token` or `apiKey`.
fn assigned(text: &str, syntax: Syntax, spans: &mut Vec<Span>) {
    static NAME: OnceLock<Regex> = OnceLock::new();
    static TYPED: OnceLock<Regex> = OnceLock::new();
    static SEP: OnceLock<Regex> = OnceLock::new();
    static VALUE_FIELD: OnceLock<Regex> = OnceLock::new();
    static ELEMENT: OnceLock<Regex> = OnceLock::new();
    let name_re = re(
        &NAME,
        r"(?i-u)[a-z0-9_-]*(?:pass|pwd|secret|token|key|credential|authorization)[a-z0-9_-]*",
    );
    // `password: string = "…"`, `API_KEY: &str = "…"`, `password string = "…"`.
    let typed = re(
        &TYPED,
        r#"^[?!]?(?:\s*:\s*[&A-Za-z_][\w&'<>\[\]|.?: ]{0,60}?|[ \t]+(?:string|String))\s*(?:=|:=)\s*"#,
    );
    let sep_re = re(
        &SEP,
        r#"^(\\{0,3}["'`])?\]?(?:\[\d*\])?[?!]?(\s*)(===|==|!==|!=|=>|:=|:-|=|:|,|\|\||\?\?|or\b)(\s*)"#,
    );
    // `key="Password" value="…"`, and `- name: API_KEY` with `value: …` on the next line.
    let value_field = re(
        &VALUE_FIELD,
        r#"^["']?\s*,?\s*["']?\b[vV]alue["']?\s*[:=]\s*"#,
    );
    let element = re(&ELEMENT, r"^>\s*([^<\n]+)</");

    for m in name_re.find_iter(text) {
        let name = m.as_str();
        let Some(family) = family(name) else {
            continue;
        };
        let rest = &text[m.end()..];
        let before = line_before(text, m.start());

        if before.ends_with('<') || before.ends_with(':') {
            if let Some(v) = element.captures(rest).and_then(|c| c.get(1)) {
                if is_secret_value(v.as_str(), family, true, true) {
                    spans.push((m.end() + v.start(), m.end() + v.end()));
                }
                continue;
            }
        }
        if let Some(t) = typed.find(rest) {
            let at = m.end() + t.end();
            if let Some(q) = quoted_value(text, at) {
                q.push_if_secret(text, family, true, spans);
                continue;
            }
        }
        if let Some(f) = value_field.find(rest) {
            let at = m.end() + f.end();
            match quoted_value(text, at) {
                Some(q) => q.push_if_secret(text, family, true, spans),
                None if syntax == Syntax::Config => {
                    push_unquoted(text, at, Unquoted::Line, family, true, spans)
                }
                None => {}
            }
            continue;
        }

        let Some(sep) = sep_re.captures(rest) else {
            // `--password hunter2`, `PASSWORD 'hunter2'`.
            let gap = rest.len() - rest.trim_start_matches([' ', '\t']).len();
            let at = m.end() + gap;
            if gap > 0 && (name.starts_with("--") || text[at..].starts_with('\'')) {
                match quoted_value(text, at) {
                    Some(q) => q.push_if_secret(text, family, false, spans),
                    None => push_unquoted(text, at, Unquoted::Token, family, false, spans),
                }
            }
            continue;
        };
        let at = m.end() + sep[0].len();
        let closes = sep.get(1).is_some();
        let op = &sep[3];
        let tight = sep[2].is_empty() && sep[4].is_empty();
        // `login(password, "x")` passes another argument; `set("password", "x")` the value.
        if op == "," && !closes {
            continue;
        }
        let string = if closes { None } else { open_quote(before) };
        // `"password=" + x`: the quote that follows ends the string the name is in.
        if string.is_some_and(|q| text[at..].starts_with(q)) {
            continue;
        }
        let assigns = !matches!(op, "," | "==" | "===" | "!=" | "!==");
        // In a sentence: `"password" or "confirm"`.
        let plain = assigns && !op.eq_ignore_ascii_case("or");
        if let Some(q) = quoted_value(text, at) {
            q.push_if_secret(text, family, plain, spans);
            continue;
        }
        if !assigns || sep[4].contains('\n') {
            continue;
        }
        let comment = in_comment(before);
        let (until, plain) = match syntax {
            _ if string.is_some() => (Unquoted::Token, tight),
            _ if comment => (Unquoted::Token, tight),
            Syntax::Code => continue,
            Syntax::Config if op != ":-" => (Unquoted::Line, true),
            Syntax::Config | Syntax::Shell => (Unquoted::Token, true),
            Syntax::Text => (Unquoted::Token, tight),
        };
        push_unquoted(text, at, until, family, plain, spans);
    }
}

/// A quoted value and whether it is passed to a call (`getItem("…")`), which makes it less
/// likely to be the secret itself.
struct Quoted {
    start: usize,
    end: usize,
    in_call: bool,
}

impl Quoted {
    fn push_if_secret(&self, text: &str, family: Family, plain: bool, spans: &mut Vec<Span>) {
        let v = &text[self.start..self.end];
        if is_secret_value(v, family, plain && !self.in_call, true) {
            spans.push((self.start, self.end));
        }
    }
}

/// The string literal at `at`, also inside a call or an escaped string (`\"…\"`).
fn quoted_value(text: &str, at: usize) -> Option<Quoted> {
    static OPEN: OnceLock<Regex> = OnceLock::new();
    let open = re(
        &OPEN,
        r#"^((?:new\s+)?(?:[A-Za-z_][\w.:]*!?\(\s*)*)[rbfuRBFUL@$]{0,2}#{0,2}(\\{0,3})(["'`])"#,
    );
    let c = open.captures(&text[at..])?;
    let start = at + c[0].len();
    let quote = c[3].chars().next()?;
    let in_call = !c[1].is_empty();
    let rest = &text[start..];
    let triple: String = [quote; 2].iter().collect();
    if c[2].is_empty() && rest.starts_with(&triple) {
        let start = start + triple.len();
        let len = text[start..].find(&format!("{quote}{triple}"))?;
        return (len <= MAX_VALUE).then_some(Quoted {
            start,
            end: start + len,
            in_call,
        });
    }
    let close = format!("{}{quote}", &c[2]);
    let mut escaped = false;
    for (i, ch) in rest.char_indices() {
        if i > MAX_VALUE || (ch == '\n' && quote != '`') {
            return None;
        }
        if c[2].is_empty() && escaped {
            escaped = false;
        } else if rest[i..].starts_with(&close) {
            return Some(Quoted {
                start,
                end: start + i,
                in_call,
            });
        } else if ch == '\\' {
            escaped = true;
        }
    }
    None
}

#[derive(Clone, Copy, PartialEq)]
enum Unquoted {
    /// To the end of the line, without its comment.
    Line,
    /// To the first space, quote or separator.
    Token,
}

fn push_unquoted(
    text: &str,
    at: usize,
    until: Unquoted,
    family: Family,
    plain: bool,
    spans: &mut Vec<Span>,
) {
    let rest = &text[at..];
    let line = &rest[..rest.find('\n').unwrap_or(rest.len())];
    let token = &line[..line
        .find(|c: char| c.is_whitespace() || "\"'`;&,<>|)}\\".contains(c))
        .unwrap_or(line.len())];
    let value = match until {
        Unquoted::Token => token,
        Unquoted::Line => line[..line.find(" #").unwrap_or(line.len())]
            .trim_end()
            .trim_end_matches([',', '}', ' ']),
    };
    // `PASSWORD=abc123 OTHER=x` on one line: the first word decides for all of it.
    let judged = if text[..at].ends_with('=') {
        value.split_whitespace().next().unwrap_or("")
    } else {
        value
    };
    if value.len() <= MAX_VALUE && is_secret_value(judged, family, plain, false) {
        spans.push((at, at + value.len()));
    }
}

/// Whether a value given to a secret's name is one. `plain` is for a direct assignment, where a
/// password may be any word; elsewhere (a comparison, a comment) it needs a digit or a symbol.
fn is_secret_value(value: &str, family: Family, plain: bool, quoted: bool) -> bool {
    let v = value.trim();
    if v.is_empty() || v.len() > MAX_VALUE || is_reference(v, quoted) || is_placeholder(v) {
        return false;
    }
    // A sentence (a label, a hint) unless one of its words is clearly a key.
    if v.contains(char::is_whitespace) {
        return v.split_whitespace().any(|w| {
            let w = w.trim_matches(|c: char| "\"'`()[]{}<>.,:;!?".contains(c));
            w.is_ascii() && has_digit(w) && looks_random(w)
        });
    }
    if family == Family::Weak {
        return looks_random(v);
    }
    // `current-password`, `client_secret`, `accessToken`: the name of a secret, not one.
    let only_words = v
        .chars()
        .all(|c| c.is_alphabetic() || matches!(c, '-' | '_' | '.'));
    if only_words && names_a_secret(v) {
        return false;
    }
    if plain && family == Family::Strong {
        return v.chars().count() >= 4 && !is_label(v);
    }
    let separated = v.contains(['-', '_', '.', '/', ':']);
    let symbol = v
        .chars()
        .any(|c| c.is_ascii_punctuation() && !"-_./:".contains(c));
    v.len() >= 6
        && has_letter(v)
        && (has_digit(v) || symbol)
        && (!separated || !v.split(['-', '_', '.', '/', ':']).all(is_wordy))
}

/// An identifier of several words with one that names a secret.
fn names_a_secret(v: &str) -> bool {
    let lower = v.to_ascii_lowercase();
    let camel = v
        .as_bytes()
        .windows(2)
        .any(|w| w[0].is_ascii_lowercase() && w[1].is_ascii_uppercase());
    (camel || v.contains(['-', '_', '.']))
        && ["password", "secret", "token", "key", "credential"]
            .iter()
            .any(|t| lower.contains(t))
}

/// "Contraseña", "Passwort", "パスワード": what a form calls its field.
fn is_label(v: &str) -> bool {
    let mut chars = v.chars();
    let title = chars.next().is_some_and(char::is_uppercase) && chars.all(char::is_lowercase);
    let letters = v.chars().all(char::is_alphabetic);
    // Vowel signs (Hindi) aren't letters, so other scripts are told by what they don't have.
    let other_script =
        !v.is_ascii() && !has_digit(v) && !v.contains(|c: char| c.is_ascii_punctuation());
    (letters && title) || other_script
}

/// A part of an ordinary name: a word, a short number, or a word with a number (`sha256`, `2xl`).
fn is_wordy(part: &str) -> bool {
    let letters = part.chars().filter(|c| c.is_alphabetic()).count();
    let digits = part.bytes().filter(u8::is_ascii_digit).count();
    if letters + digits != part.chars().count() {
        return false;
    }
    if digits == 0 {
        // Random letters change case far more often than `camelCaseWords` do.
        let rises = part
            .as_bytes()
            .windows(2)
            .filter(|w| w[0].is_ascii_lowercase() && w[1].is_ascii_uppercase())
            .count();
        return letters < 16 || rises * 9 <= letters * 2;
    }
    if letters == 0 {
        return digits <= 8;
    }
    let tail = part.trim_start_matches(char::is_alphabetic);
    let head = part.trim_start_matches(|c: char| c.is_ascii_digit());
    (digits <= 3 && tail.len() == digits)
        || (digits <= 3 && letters <= 2 && head.chars().count() == letters)
}

/// A value like the ones keys are made of, rather than a name, a version or a number.
fn looks_random(v: &str) -> bool {
    static PLAIN: OnceLock<Regex> = OnceLock::new();
    // Versions (`^4.0.0`), hashes with their algorithm (`sha512-…`), and addresses.
    let ordinary = re(
        &PLAIN,
        r"(?i)^(?:[\^~<>=v]*\d+(?:\.\d+)+(?:[-+.][\w.+-]*)?$|sha\d+[-:]|md5[-:]|[a-z][a-z0-9+.-]*://)",
    );
    if v.len() < 8 || is_label(v) || ordinary.is_match(v) {
        return false;
    }
    v.split(['-', '_', '.', '/', ':'])
        .filter(|p| !p.is_empty() && !is_wordy(p))
        .any(|p| p.len() >= 6 || (v.len() >= 16 && has_digit(p)))
}

/// A value taken from somewhere else (a variable, the environment, a vault, a file) instead of
/// written here.
fn is_reference(v: &str, quoted: bool) -> bool {
    static REF: OnceLock<Regex> = OnceLock::new();
    static CALL: OnceLock<Regex> = OnceLock::new();
    static PATH: OnceLock<Regex> = OnceLock::new();
    if ["${", "$(", "{{", "#{", "<%", "%(", "{%"]
        .iter()
        .any(|p| v.contains(p))
    {
        return true;
    }
    let reference = re(
        &REF,
        r"(?x)^(?:
            \$(?:env:)?(?:[A-Za-z_]+|[A-Z0-9_]+)$          # $password, $DB_PASSWORD_2
          | [@:%][A-Za-z_]+%?$                             # :password, @password, %PASSWORD%, %s
          | \{[^{}]*\}$ | <[^<>]*>$ | \[[^\[\]]*\]$        # {token}, <your token>, [token]
          | [*&][A-Za-z_][A-Za-z_-]*$ | ![A-Za-z]+(?:\s|$) # YAML anchors and tags
          | (?:process\.env|os\.environ|import\.meta|Deno\.env|System\.|ENV\[|env\.|var\.|local\.
              |data\.|module\.|secrets\.|config\.|settings\.|self\.|this\.|request\.|req\.)
          | (?:op|vault|env|file|ref|keychain|keyring|ssm|arn|aws|gcp|azure|secret|data|https?):
          | [A-Za-z_$][A-Za-z_]*(?:\??\.[A-Za-z_]+)+$      # user.password, login.form.password
          | (?:sha\d+|md5)[-:]
          | [\^~<>=v]*\d+(?:\.\d+)+(?:[-+.][\w.+-]*)?$     # a package's version
        )",
    );
    if reference.is_match(v) {
        return true;
    }
    let call = re(&CALL, r"^[A-Za-z_$][\w$.:]*\(");
    if call.is_match(v) && (!quoted || v.ends_with(')')) {
        return true;
    }
    let path = re(&PATH, r"^(?:~|\.{1,2})?/|^[A-Za-z]:[\\/]");
    path.is_match(v) && v.split(['/', '\\', '.', '-', '_', ':', '~']).all(is_wordy)
}

/// An example, a type or an empty value: what documentation and templates put in place of one.
fn is_placeholder(v: &str) -> bool {
    const WORDS: &[&str] = &[
        "password",
        "passwd",
        "pass",
        "pwd",
        "passphrase",
        "secret",
        "token",
        "key",
        "apikey",
        "credentials",
        "user",
        "username",
        "test",
        "testing",
        "foo",
        "bar",
        "baz",
        "foobar",
        "string",
        "str",
        "text",
        "number",
        "boolean",
        "bool",
        "object",
        "any",
        "unknown",
        "hidden",
        "required",
        "optional",
        "none",
        "null",
        "undefined",
        "nil",
        "true",
        "false",
        "default",
        "empty",
        "missing",
        "invalid",
        "disabled",
        "enabled",
        "bearer",
        "basic",
    ];
    const PARTS: &[&str] = &[
        "example",
        "changeme",
        "change-me",
        "change_me",
        "placeholder",
        "dummy",
        "redacted",
        "replace",
        "insert",
        "todo",
        "xxxx",
        "...",
        "…",
        "your-",
        "your_",
        "yourpass",
        "yoursecret",
        "yourtoken",
        "yourkey",
        "yourapi",
    ];
    let lower = v.trim().to_lowercase();
    let mut chars = lower.chars();
    let first = chars.next();
    WORDS.contains(&lower.as_str())
        || PARTS.iter().any(|p| lower.contains(p))
        // `****`, `••••`, `0000`.
        || (first.is_some() && chars.all(|c| Some(c) == first))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Every key here is made up, and put together from parts so that no scanner takes this file
    // for a leak.
    const BODY: &str = "Zx9Kq2Lm7Pw4Rt8Vn3Bc6Yd1Hf5Gj0SaQwErTyUi";

    fn hidden(rel: &str, text: &str, secret: &str) -> String {
        assert!(text.contains(secret), "the test has no {secret} in {text}");
        let out = mask_file(rel, text);
        assert!(!out.contains(secret), "{secret} left in {rel}: {out}");
        assert!(out.contains(REDACTED));
        assert_eq!(out.lines().count(), text.lines().count());
        out.into_owned()
    }

    fn kept(rel: &str, text: &str) {
        assert_eq!(mask_file(rel, text), text, "{rel} should stay as it is");
    }

    #[test]
    fn masks_keys_with_a_known_prefix_anywhere() {
        let hex = "0123456789abcdef".repeat(4);
        let keys = [
            format!("sk-{}", BODY),
            format!("sk-{}-api03-{BODY}", "ant"),
            format!("sk_{}_{BODY}", "live"),
            format!("gh{}_{BODY}", "p"),
            format!("github_{}_{BODY}", "pat"),
            format!("gl{}-{BODY}", "pat"),
            format!("AI{}{}", "za", &BODY[..35]),
            format!("GOC{}-{BODY}", "SPX"),
            format!("AK{}ABCDEFGH12345678", "IA"),
            format!("AK{}ABCDEFGHIJKLMNOP", "IA"),
            format!("xo{}-123456789012-{BODY}", "xb"),
            format!("hf{}{BODY}", "_"),
            format!("np{}_{}", "m", &BODY[..36]),
            format!("S{}.{}.{BODY}", "G", &BODY[..22]),
            format!("shp{}_{}", "at", &hex[..32]),
            format!("12345678:{}{BODY}", "AA"),
            format!("eyJ{}.eyJ{BODY}.{BODY}", &BODY[..20]),
        ];
        for k in &keys {
            let out = hidden("src/a.ts", &format!("call(x, \"{k}\"); // the key\n"), k);
            assert_eq!(out, format!("call(x, \"{REDACTED}\"); // the key\n"));
            hidden("notes.md", &format!("Use {k} here.\n"), k);
            assert!(!mask_text(&format!("who uses {k}?")).contains(k.as_str()));
        }
        hidden("a.ts", &format!("h = `Bearer {BODY}`\n"), BODY);
        let basic = "dXNlcjpodW50ZXI";
        hidden("a.txt", &format!("Authorization: Basic {basic}=\n"), basic);
        let hook = format!("T00000000/B00000000/{}", &BODY[..24]);
        let url = format!("https://hooks.{}.com/services/{hook}", "slack");
        hidden("a.ts", &format!("post(\"{url}\")\n"), &hook);
    }

    fn pem(kind: &str, lines: usize) -> String {
        let body = format!("{}{}\n", BODY, &BODY[..24]).repeat(lines);
        format!(
            "-----BEGIN {kind}PRIVATE {0}-----\n{body}c2hvcnQ=\n-----END {kind}PRIVATE {0}-----",
            "KEY"
        )
    }

    #[test]
    fn masks_private_keys_whole_cut_short_or_on_one_line() {
        for kind in ["", "RSA ", "EC ", "OPENSSH ", "ENCRYPTED "] {
            let text = format!("const k = `{}`;\nconst after = 1;\n", pem(kind, 26));
            let out = hidden("src/k.ts", &text, &BODY[..20]);
            assert!(!out.contains("c2hvcnQ="), "{out}");
            assert!(out.contains("const k = `-----BEGIN") && out.contains("const after = 1;"));
        }
        let one_line = pem("", 3).replace('\n', "\\n");
        let out = hidden(
            "sa.json",
            &format!("{{\"private_key\": \"{one_line}\"}}\n"),
            &BODY[..20],
        );
        assert!(!out.contains("c2hvcnQ="), "{out}");
        // Its end marker is missing.
        let key = pem("", 3);
        let cut = format!(
            "{}\n\nplain text after\n",
            &key[..key.find("-----END").unwrap()]
        );
        let out = hidden("notes.txt", &cut, &BODY[..20]);
        assert!(
            out.contains("plain text after") && !out.contains("c2hvcnQ="),
            "{out}"
        );
        // CRLF files keep their line ends.
        let crlf = pem("", 2).replace('\n', "\r\n");
        assert!(hidden("a.txt", &crlf, &BODY[..20]).contains(&format!("{REDACTED}\r\n")));
    }

    #[test]
    fn code_that_only_names_the_pem_markers_stays() {
        let (b, e) = ("-----BEGIN PRIVATE KEY-----", "-----END PRIVATE KEY-----");
        kept(
            "a.ts",
            &format!("if (s.includes(\"{b}\")) {{\n  parse(s);\n}}\n"),
        );
        kept(
            "a.ts",
            &format!("const p = \"{b}\\n\" + wrap(body, 64) + \"\\n{e}\";\n"),
        );
        kept("a.md", &format!("It starts with {b}\nand ends with {e}.\n"));
        let cert = pem("", 2).replace("PRIVATE KEY", "CERTIFICATE");
        kept("a.txt", &cert);
    }

    #[test]
    fn masks_the_password_of_a_connection_url() {
        for (url, secret) in [
            ("postgres://app:hunter2@db.local:5432/app", "hunter2"),
            (
                "mongodb+srv://app:p%40ss-w0rd@c.example.net/x?w=1",
                "p%40ss-w0rd",
            ),
            ("redis://:hunter2@localhost:6379", "hunter2"),
            ("amqp://app:p@ssw0rd@mq/vhost", "p@ssw0rd"),
            ("mysql://root:pa/ss#word@localhost/db", "pa/ss#word"),
            ("https://me:letmein@git.example.com/r.git", "letmein"),
        ] {
            let out = hidden("src/db.ts", &format!("connect(\"{url}\")\n"), secret);
            assert!(out.contains(&format!(":{REDACTED}@")), "{out}");
            hidden("docs/db.md", &format!("Run it with {url} now\n"), secret);
        }
        for url in [
            "postgres://${user}:${pass}@${host}/db",
            "postgres://user:password@localhost/db",
            "postgres://$USER:$DB_PASSWORD@localhost/db",
            "https://user:<password>@host",
            "http://localhost:1420/@scope/pkg",
            "http://localhost:3000/a?mail=me@example.com",
            "https://example.com/a:b@c",
            "git@github.com:nyxs-code/nyxs-code.git",
        ] {
            kept("src/db.ts", &format!("connect(`{url}`)\n"));
        }
    }

    #[test]
    fn masks_values_assigned_to_a_secrets_name() {
        for (rel, text, secret) in [
            ("a.ts", "const password = \"hunter2\";", "hunter2"),
            ("a.ts", "const password: string = 'letmein';", "letmein"),
            (
                "a.ts",
                "const x = { dbPassword: `tr0ub4dor` };",
                "tr0ub4dor",
            ),
            ("a.ts", "const p = { pass: \"hunter2\" };", "hunter2"),
            ("a.ts", "clientSecret: \"a8f5f167f44f\",", "a8f5f167f44f"),
            (
                "a.ts",
                "this.apiKey = 'a8f5f167f44f4964';",
                "a8f5f167f44f4964",
            ),
            (
                "a.ts",
                "const key = process.env.API_KEY ?? \"a8f5f167f44f\";",
                "a8f5f167f44f",
            ),
            (
                "a.ts",
                "headers.set(\"X-Api-Key\", \"a8f5f167f44f4964\");",
                "a8f5f167f44f4964",
            ),
            (
                "a.ts",
                "localStorage[\"token\"] = \"550e8400-e29b-41d4-a716-446655440000\";",
                "550e8400",
            ),
            (
                "a.ts",
                "open(\"Server=x;Password=letmein;Port=1\")",
                "letmein",
            ),
            (
                "a.ts",
                "fetch(`/api?token=a8f5f167f44f4964&x=1`)",
                "a8f5f167f44f4964",
            ),
            (
                "a.ts",
                "const s = \"{\\\"password\\\":\\\"hunter2\\\"}\";",
                "hunter2",
            ),
            ("a.ts", "// password: hunter2", "hunter2"),
            ("a.ts", "const password =\n  \"hunter2\";", "hunter2"),
            (
                "a.ts",
                "const password = \"it's 4 $ecret9x word\";",
                "$ecret9x",
            ),
            (
                "a.rs",
                "const API_KEY: &str = \"a8f5f167f44f4964\";",
                "a8f5f167f44f4964",
            ),
            (
                "a.rs",
                "let password = String::from(\"hunter2\");",
                "hunter2",
            ),
            ("a.go", "var password string = \"hunter2\"", "hunter2"),
            ("a.py", "SECRET_KEY = r'dj@ngo+key'", "dj@ngo+key"),
            ("a.py", "os.getenv(\"DB_PASSWORD\", \"hunter2\")", "hunter2"),
            ("a.py", "password = \"\"\"hunter2\"\"\"", "hunter2"),
            ("a.php", "'password' => 'hunter2',", "hunter2"),
            ("a.php", "define('DB_PASSWORD', 'hunter2');", "hunter2"),
            ("a.json", "{\"db\": {\"password\": \"letmein\"}}", "letmein"),
            ("a.xml", "<password>letmein</password>", "letmein"),
            (
                "a.xml",
                "<add key=\"ApiKey\" value=\"a8f5f167f44f4964\" />",
                "a8f5f167f44f4964",
            ),
            ("a.yaml", "password: letmein", "letmein"),
            ("a.yaml", "- name: DB_PASSWORD\n  value: letmein", "letmein"),
            ("a.yaml", "password: p@ss;w0rd(1) # main", "p@ss;w0rd(1)"),
            ("a.yaml", "x: ${DB_PASSWORD:-letmein}", "letmein"),
            ("a.toml", "secret = 'letmein'", "letmein"),
            (
                ".env.example",
                "API_TOKEN=a8f5f167f44f4964",
                "a8f5f167f44f4964",
            ),
            (".env.example", "DB_PASSWORD=correct horse battery", "horse"),
            ("a.sh", "export DB_PASSWORD=letmein", "letmein"),
            ("a.sh", "mysql --password hunter2 -u root", "hunter2"),
            (
                "a.sql",
                "CREATE ROLE app LOGIN PASSWORD 'hunter2';",
                "hunter2",
            ),
            ("a.md", "The password: hunter2 is for staging", "hunter2"),
            (
                "a.ts",
                "AWS_SECRET_ACCESS_KEY: \"wJa1rXUtnFEMI/K7MDENG/bPxRfiCY\"",
                "K7MDENG",
            ),
        ] {
            hidden(rel, &format!("{text}\n"), secret);
        }
        // Only the value goes: the rest is still there to search.
        assert_eq!(
            mask_file("a.ts", "export const dbPassword = \"hunter2\"; // main DB"),
            "export const dbPassword = \"[redacted]\"; // main DB"
        );
        assert!(!mask_text("where is password=hunter2 used").contains("hunter2"));
    }

    #[test]
    fn leaves_references_types_labels_and_examples() {
        for text in [
            "const apiKey = process.env.API_KEY;",
            "const apiKey = process.env[\"API_KEY\"];",
            "const { password, token } = req.body;",
            "login(user.password, newPassword2);",
            "interface A { password: string; token?: string | null; apiKey: Secret2 }",
            "function f(password: string, token = token2, secret = defaultSecret) {}",
            "const password = passwordInput2.value;",
            "const token = await getToken2(session);",
            "const token = localStorage.getItem(\"nyxs.auth.token\");",
            "const token = t(\"settings.apiKey2\");",
            "password: \"Contraseña\",",
            "password: \"Passwort\",",
            "password: \"パスワード\",",
            "password: \"Enter at least 8 characters\",",
            "apiKey: \"Clave API\",",
            "clientSecret: \"OAuth client secret (optional)\",",
            "noToken: \"{service} wasn't connected: its server didn't send a token.\",",
            "noToken: \"{service} に接続できませんでした。もう一度接続してください。\",",
            "askPassword: \"पासवर्ड\", authorization: \"प्राधिकरण\",",
            "const AMPERSAND_TOKEN = \"<<:AMPERSAND_TOKEN:>>\";",
            "/// \"password\", \"passphrase\" or \"confirm\" (a question).",
            "passwordLabel: \"hunter2\", tokenCount: \"a8f5f167f44f\",",
            "maxTokens: \"a8f5f167f44f4964\",",
            "<input type=\"password\" autoComplete=\"current-password\" />",
            "<Password>{value}</Password>",
            "type: show ? \"text\" : \"password\", name: \"password\"",
            "if (token === \"identifier\" || token === \"eof\") return;",
            "token: \"color-gray-100\", accessToken: \"access_token\",",
            "credentials: \"same-origin\",",
            "renderPass: \"shadow\", bypass: \"hunter2\",",
            "apiKey: \"your-api-key-123\", password: \"changeme\", secret: \"xxxxxxxx1\",",
            "password: \"********\", token: \"<token>\", secret: \"${SECRET}\",",
            "url = \"/login?token=\" + a8f5f167f44f;",
            "`/login?token=${a8f5f167f44f4964}`",
            "\"token-types\": \"^4.0.0\", \"csrf-token\": \"^1.22.333\",",
            "\"integrity\": \"sha512-Zx9Kq2Lm7Pw4Rt8Vn3Bc6Yd1Hf5Gj0SaQwErTyUi==\",",
            "\"resolved\": \"https://registry.npmjs.org/js-tokens/-/js-tokens-4.0.0.tgz\",",
            "commit 3f786850e387550fdab836ed7e6dc881de23001b",
            "tokenFile: \"/run/secrets/db_password\", password: \"/run/secrets/db_password\",",
            "use sk-learn-notes-for-the-course and task-1234567890abcdefghijk",
            "fn f<'a>(token: &'a str, password: &'static str, x: &'static str) {}",
        ] {
            kept("src/a.ts", &format!("{text}\n"));
        }
        for text in [
            "password: ${DB_PASSWORD}",
            "password: ${{ secrets.DB_PASSWORD }}",
            "password: {{ .Values.db.password }}",
            "password: !vault db/password",
            "password: *db_password",
            "password: string",
            "password: # set it yourself",
            "password:\n  minLength: 12",
            "token: $GITHUB_TOKEN",
        ] {
            kept("deploy.yaml", &format!("{text}\n"));
        }
        kept("a.tf", "password = var.db_password\n");
        kept(
            "a.sh",
            "TOKEN=$(cat token.txt)\nPASSWORD=\"$DB_PASSWORD\"\n",
        );
        kept(
            "README.md",
            "Set the token: it is required. The password: 8 characters.\n",
        );
        assert_eq!(
            mask_text("where is the api key validated, and the token refreshed?"),
            "where is the api key validated, and the token refreshed?"
        );
    }

    #[test]
    fn keeps_lines_and_text_around_several_secrets() {
        let text = "a\r\npassword = \"hunter2\"\r\n\r\ntoken = 'a8f5f167f44f4964'; ñ\r\nend";
        assert_eq!(
            mask_file("a.py", text),
            "a\r\npassword = \"[redacted]\"\r\n\r\ntoken = '[redacted]'; ñ\r\nend"
        );
        // A minified file is one long line, with letters of several bytes.
        let long = format!("{}password:\"hunter2\"", "ñ,".repeat(2000));
        assert!(mask_file("a.min.js", &long).ends_with("password:\"[redacted]\""));
    }
}
