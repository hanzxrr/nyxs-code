//! Where project files are cut into the chunks both indexes keep (`rag.rs`, `code_search.rs`):
//! at the start of functions, types, classes and test blocks, and at Markdown headings, so a
//! chunk holds whole definitions instead of fifty lines cut anywhere. The comments and
//! attributes right above a definition go with it. Small neighbours are joined up to
//! `TARGET_LINES`; only a piece longer than `MAX_LINES` (a huge function, a file with no
//! definitions) is cut into overlapping windows, as every file was before.

use std::sync::OnceLock;

use regex::Regex;

/// Neighbouring pieces are joined while the chunk stays this short.
pub(crate) const TARGET_LINES: usize = 60;
/// A piece longer than this is cut into windows.
pub(crate) const MAX_LINES: usize = 90;
/// The windows a long piece is cut into, and how many lines each shares with the one before.
pub(crate) const WINDOW_LINES: usize = 50;
pub(crate) const WINDOW_OVERLAP: usize = 10;
/// Definitions deeper than this (nested functions, a closure's body) don't start a chunk:
/// methods in a class or `impl` (2 or 4 spaces) still do.
const MAX_DEF_INDENT: usize = 4;
/// How many of a chunk's names its header names.
const HEADER_NAMES: usize = 6;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    Code,
    Markdown,
    Plain,
}

fn kind_of(rel: &str) -> Kind {
    let ext = rel
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "md" | "mdx" | "markdown" => Kind::Markdown,
        "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "mts" | "cts" | "rs" | "py" | "go" | "rb"
        | "php" | "kt" | "kts" | "swift" | "scala" | "lua" | "dart" | "vue" | "svelte"
        | "astro" | "ex" | "exs" | "jl" | "nim" | "zig" | "c" | "h" | "cc" | "cpp" | "hpp"
        | "cs" | "java" | "ps1" | "psm1" | "sh" | "bash" | "zsh" => Kind::Code,
        _ => Kind::Plain,
    }
}

/// The names defined in a text: functions, types and top-level constants in the usual
/// languages (`function x`, `fn x`, `class X`, `def x`, `func (r T) x`, `export const x`…).
pub(crate) fn defined_names(text: &str) -> Vec<&str> {
    static DEF: OnceLock<Regex> = OnceLock::new();
    let re = DEF.get_or_init(|| {
        Regex::new(
            r#"(?m)(?:\b(?:function\*?|fn|func(?:\s*\([^)]*\))?|def|class|struct|enum|interface|trait|type|impl|mod|module|macro_rules!)\s+|^(?:export\s+)?(?:pub(?:\([a-z]+\))?\s+)?(?:const|let|var|static)\s+)([A-Za-z_$][A-Za-z0-9_$]*)"#,
        )
        .expect("valid regex")
    });
    re.captures_iter(text)
        .filter_map(|c| c.get(1).map(|m| m.as_str()))
        .collect()
}

fn indent(line: &str) -> usize {
    line.chars()
        .take_while(|c| c.is_whitespace())
        .map(|c| if c == '\t' { 4 } else { 1 })
        .sum()
}

/// A line that starts a definition worth a chunk of its own.
fn starts_code_unit(line: &str) -> bool {
    static STRONG: OnceLock<Regex> = OnceLock::new();
    static TOP: OnceLock<Regex> = OnceLock::new();
    static METHOD: OnceLock<Regex> = OnceLock::new();
    static TESTS: OnceLock<Regex> = OnceLock::new();
    let depth = indent(line);
    if depth > MAX_DEF_INDENT || line.trim().is_empty() {
        return false;
    }
    let strong = STRONG.get_or_init(|| {
        Regex::new(
            r#"^\s*(?:(?:export|default|declare|abstract|async|unsafe|extern(?:\s+"[^"]*")?|pub(?:\([^)]*\))?|public|private|protected|internal|static|final|override|sealed|data|open)\s+)*(?:function\*?|fn|func|def|class|struct|enum|interface|trait|type|impl|mod|module|namespace|macro_rules!|object)\b"#,
        )
        .expect("valid regex")
    });
    if strong.is_match(line) {
        return true;
    }
    // A constant, variable or export at the top level (`export const useX = () => …`).
    let top = TOP.get_or_init(|| {
        Regex::new(r"^(?:export\s+(?:default\s+)?)?(?:pub(?:\([^)]*\))?\s+)?(?:const|let|var|static)\s+[A-Za-z_$]|^export\s+default\b|^module\.exports\b")
            .expect("valid regex")
    });
    if depth == 0 && top.is_match(line) {
        return true;
    }
    // A method in a class body: a name, its parameters and the opening brace on one line.
    let method = METHOD.get_or_init(|| {
        Regex::new(
            r"^\s+(?:(?:public|private|protected|static|async|override|readonly|get|set)\s+)*\*?([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\(.*\)\s*(?::\s*[^{;=]+)?\{\s*$",
        )
        .expect("valid regex")
    });
    if let Some(name) = method.captures(line).and_then(|c| c.get(1)) {
        const NOT_METHODS: &[&str] = &[
            "if", "for", "while", "switch", "catch", "return", "else", "do", "try", "with",
            "function", "await", "new", "typeof", "until", "unless", "foreach", "elif",
        ];
        if !NOT_METHODS.contains(&name.as_str()) {
            return true;
        }
    }
    let tests = TESTS.get_or_init(|| {
        Regex::new(r"^\s{0,4}(?:describe|it|test|suite)(?:\.\w+)?\(").expect("valid regex")
    });
    tests.is_match(line)
}

fn starts_unit(line: &str, kind: Kind) -> bool {
    match kind {
        Kind::Code => starts_code_unit(line),
        Kind::Markdown => {
            let t = line.trim_start_matches('#');
            t.len() < line.len() && line.len() - t.len() <= 6 && t.starts_with(' ')
        }
        Kind::Plain => false,
    }
}

/// A comment, doc comment, attribute or decorator, which belongs to the definition below it.
fn belongs_below(line: &str) -> bool {
    let t = line.trim_start();
    ["//", "/*", "*", "#", "@", "--", "\"\"\"", "'''"]
        .iter()
        .any(|p| t.starts_with(p))
}

/// Overlapping windows over `[start, end)`.
fn windows(start: usize, end: usize, out: &mut Vec<(usize, usize)>) {
    let step = WINDOW_LINES.saturating_sub(WINDOW_OVERLAP).max(1);
    let mut s = start;
    loop {
        let e = (s + WINDOW_LINES).min(end);
        out.push((s, e));
        if e == end {
            break;
        }
        s += step;
    }
}

/// Where a file's chunks go: line ranges `[start, end)`, 0-based, in order.
pub(crate) fn ranges(rel: &str, lines: &[&str]) -> Vec<(usize, usize)> {
    let n = lines.len();
    if n == 0 {
        return Vec::new();
    }
    let kind = kind_of(rel);
    let mut starts = vec![0];
    for (i, line) in lines.iter().enumerate().skip(1) {
        if !starts_unit(line, kind) {
            continue;
        }
        let last = *starts.last().unwrap_or(&0);
        let mut s = i;
        // Back to the previous start at most: then the comments are all it had, and they join.
        while s > last && belongs_below(lines[s - 1]) {
            s -= 1;
        }
        if s > last {
            starts.push(s);
        }
    }
    let mut out = Vec::new();
    let mut open: Option<(usize, usize)> = None;
    for (k, &s) in starts.iter().enumerate() {
        let e = starts.get(k + 1).copied().unwrap_or(n);
        if e - s > MAX_LINES {
            out.extend(open.take());
            windows(s, e, &mut out);
            continue;
        }
        open = match open {
            Some((os, _)) if e - os <= TARGET_LINES => Some((os, e)),
            Some(done) => {
                out.push(done);
                Some((s, e))
            }
            None => Some((s, e)),
        };
    }
    out.extend(open);
    out
}

/// What goes before a chunk's text when it is embedded: where it is and what it defines, which
/// its own lines may not say (a method's class, the file it lives in).
pub(crate) fn header(rel: &str, text: &str) -> String {
    let mut names: Vec<&str> = Vec::new();
    for name in defined_names(text) {
        if !names.contains(&name) {
            names.push(name);
            if names.len() == HEADER_NAMES {
                break;
            }
        }
    }
    if names.is_empty() {
        rel.to_string()
    } else {
        format!("{rel} · {}", names.join(", "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cut(rel: &str, text: &str) -> Vec<(usize, usize)> {
        let lines: Vec<&str> = text.lines().collect();
        ranges(rel, &lines)
    }

    /// A function of `body` lines, with a doc comment above it.
    fn function(name: &str, body: usize) -> String {
        let mut s = format!("/** {name} does things. */\nexport function {name}() {{\n");
        for i in 0..body {
            s.push_str(&format!("  const v{i} = {i};\n"));
        }
        s.push_str("}\n");
        s
    }

    #[test]
    fn cuts_at_definitions_with_their_comments() {
        let text = format!(
            "import x from 'y';\n\n{}\n{}",
            function("a", 40),
            function("b", 40)
        );
        let chunks = cut("src/a.ts", &text);
        // The import joins `a`; `b` starts at its doc comment.
        assert_eq!(chunks.len(), 2);
        let lines: Vec<&str> = text.lines().collect();
        assert!(lines[chunks[1].0].starts_with("/** b"));
        assert_eq!(chunks[0], (0, chunks[1].0));
        assert_eq!(chunks[1].1, lines.len());
    }

    #[test]
    fn joins_small_definitions() {
        let text = (0..10)
            .map(|i| function(&format!("f{i}"), 3))
            .collect::<String>();
        let chunks = cut("src/a.ts", &text);
        // Ten 6-line functions: one chunk while it stays within TARGET_LINES.
        assert_eq!(chunks, vec![(0, 60)]);
    }

    #[test]
    fn cuts_a_long_piece_into_windows() {
        let text = function("big", 200);
        let chunks = cut("src/a.ts", &text);
        assert!(chunks.len() > 2);
        assert_eq!(chunks[0], (0, WINDOW_LINES));
        assert_eq!(chunks[1].0, WINDOW_LINES - WINDOW_OVERLAP);
        let plain = (0..120).map(|i| format!("line {i}\n")).collect::<String>();
        assert_eq!(cut("notes.txt", &plain)[1].0, WINDOW_LINES - WINDOW_OVERLAP);
    }

    #[test]
    fn knows_methods_rust_impls_tests_and_markdown() {
        assert!(starts_code_unit(
            "  async loadAll(id: string): Promise<void> {"
        ));
        assert!(starts_code_unit(
            "    pub(crate) fn rag_dir(workspace: &str) -> PathBuf {"
        ));
        assert!(starts_code_unit("impl Index {"));
        assert!(starts_code_unit("describe(\"the store\", () => {"));
        assert!(starts_code_unit("  it(\"saves\", async () => {"));
        assert!(starts_code_unit("def load(self):"));
        assert!(starts_code_unit("func (s *Server) Start() error {"));
        assert!(!starts_code_unit("  if (ready) {"));
        assert!(!starts_code_unit("  const local = 1;"));
        assert!(!starts_code_unit("        fn nested() {}"));
        assert!(!starts_code_unit("  useEffect(() => {"));
        assert!(starts_unit("## Install", Kind::Markdown));
        assert!(!starts_unit("#hashtag", Kind::Markdown));
        let md = format!(
            "# Title\n{}## Part\n{}",
            "text\n".repeat(50),
            "more\n".repeat(50)
        );
        assert_eq!(cut("README.md", &md), vec![(0, 51), (51, 102)]);
    }

    #[test]
    fn heads_a_chunk_with_its_path_and_names() {
        assert_eq!(
            header(
                "src/store.ts",
                "export function normalizeProject() {}\nclass Store {}\n"
            ),
            "src/store.ts · normalizeProject, Store"
        );
        assert_eq!(header("notes.txt", "just words"), "notes.txt");
    }
}
