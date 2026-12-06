//! What the `profile` browser tool tells the agent about a CPU profile of a page or of one of
//! its frames: where the main thread's time went, by function and by file, how much of it was
//! idle, the longest stretch it worked without a break, and the frames the page drew.
//!
//! The profile is the DevTools protocol's (`Profiler.stop`): a call tree (`nodes`) and, every
//! sampling interval, the node the thread was in (`samples`, `timeDeltas`). A sample counts until
//! the next one, as DevTools counts it. Plain logic, tested on every OS; only WebView2 records
//! profiles (preview_devtools.rs).

#![cfg_attr(not(windows), allow(dead_code))]

use std::collections::HashMap;

use serde_json::Value;

/// Rows per table.
const TOP: usize = 15;
/// A stretch of work shorter than this is a normal frame's, not worth reporting.
const LONG_STRETCH_MS: f64 = 50.0;

/// One function of the profile, as the tables group it: by name and place in its file.
#[derive(Clone, PartialEq, Eq, Hash)]
struct Func {
    name: String,
    url: String,
    line: i64,
}

impl Func {
    /// The browser's own entries: no code of the page ran in them.
    fn meta(&self) -> bool {
        self.url.is_empty()
            && matches!(
                self.name.as_str(),
                "(root)" | "(program)" | "(idle)" | "(garbage collector)"
            )
    }

    fn label(&self) -> String {
        let name = if self.name.is_empty() {
            "(anonymous)"
        } else {
            &self.name
        };
        if self.url.is_empty() {
            return format!("{name}  (native)");
        }
        format!("{name}  {}:{}", short_file(&self.url), self.line + 1)
    }
}

/// A script's address as the tables show it: its path without origin or query, kept to the
/// last two parts ("assets/three.module.js").
pub fn short_file(url: &str) -> String {
    let no_query = url.split(['?', '#']).next().unwrap_or(url);
    let path = match no_query.find("://") {
        Some(i) => no_query[i + 3..]
            .find('/')
            .map(|j| &no_query[i + 3 + j..])
            .unwrap_or(""),
        None => no_query,
    };
    let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    match parts.len() {
        0 => no_query.to_string(),
        n => parts[n.saturating_sub(2)..].join("/"),
    }
}

/// The profile, flattened: each node's function and the functions on its stack (each once),
/// and each sample's node, start and length in ms from the profile's start.
pub struct Profile {
    funcs: Vec<Func>,
    /// Per node: its function's index.
    node_func: Vec<usize>,
    /// Per node: the functions on its stack, root to leaf, each once, without the meta ones.
    node_stack: Vec<Vec<usize>>,
    /// (node index, start ms, length ms)
    samples: Vec<(usize, f64, f64)>,
    pub total_ms: f64,
}

impl Profile {
    pub fn parse(p: &Value) -> Result<Profile, String> {
        let nodes = p["nodes"]
            .as_array()
            .ok_or("The profile has no call tree.")?;
        let mut index: HashMap<i64, usize> = HashMap::new();
        let mut funcs: Vec<Func> = Vec::new();
        let mut func_index: HashMap<Func, usize> = HashMap::new();
        let mut node_func = Vec::with_capacity(nodes.len());
        for (i, n) in nodes.iter().enumerate() {
            index.insert(n["id"].as_i64().unwrap_or(-1), i);
            let cf = &n["callFrame"];
            let f = Func {
                name: cf["functionName"].as_str().unwrap_or("").to_string(),
                url: cf["url"].as_str().unwrap_or("").to_string(),
                line: cf["lineNumber"].as_i64().unwrap_or(0),
            };
            let at = *func_index.entry(f.clone()).or_insert_with(|| {
                funcs.push(f);
                funcs.len() - 1
            });
            node_func.push(at);
        }
        let mut parent: Vec<Option<usize>> = vec![None; nodes.len()];
        for (i, n) in nodes.iter().enumerate() {
            for c in n["children"].as_array().into_iter().flatten() {
                if let Some(&ci) = c.as_i64().and_then(|id| index.get(&id)) {
                    parent[ci] = Some(i);
                }
            }
        }
        let node_stack = (0..nodes.len())
            .map(|i| {
                let mut stack = Vec::new();
                let mut at = Some(i);
                // A broken tree (a cycle) mustn't loop forever.
                let mut left = nodes.len();
                while let (Some(n), true) = (at, left > 0) {
                    let f = node_func[n];
                    if !funcs[f].meta() && !stack.contains(&f) {
                        stack.push(f);
                    }
                    at = parent[n];
                    left -= 1;
                }
                stack.reverse();
                stack
            })
            .collect();
        let ids = p["samples"]
            .as_array()
            .ok_or("The profile has no samples.")?;
        let deltas = p["timeDeltas"].as_array().cloned().unwrap_or_default();
        let start = p["startTime"].as_f64().unwrap_or(0.0);
        let end = p["endTime"].as_f64().unwrap_or(start);
        // Sample times in µs from the start; each lasts until the next (the last until the end).
        let mut times = Vec::with_capacity(ids.len());
        let mut t = start;
        for i in 0..ids.len() {
            t += deltas.get(i).and_then(Value::as_f64).unwrap_or(0.0);
            times.push(t);
        }
        let mut samples = Vec::with_capacity(ids.len());
        for (i, id) in ids.iter().enumerate() {
            let Some(&node) = id.as_i64().and_then(|id| index.get(&id)) else {
                continue;
            };
            let next = times.get(i + 1).copied().unwrap_or(end.max(times[i]));
            let len = (next - times[i]).max(0.0) / 1000.0;
            samples.push((node, (times[i] - start) / 1000.0, len));
        }
        Ok(Profile {
            funcs,
            node_func,
            node_stack,
            samples,
            total_ms: ((end - start) / 1000.0).max(0.0),
        })
    }

    fn is(&self, node: usize, name: &str) -> bool {
        let f = &self.funcs[self.node_func[node]];
        f.url.is_empty() && f.name == name
    }

    /// Own and total time per function, and own time per file, of the samples starting
    /// within [from, to) ms.
    fn rank(&self, from: f64, to: f64) -> Ranks {
        let mut own: HashMap<usize, f64> = HashMap::new();
        let mut total: HashMap<usize, f64> = HashMap::new();
        let mut files: HashMap<&str, f64> = HashMap::new();
        for &(node, at, len) in &self.samples {
            if at < from || at >= to {
                continue;
            }
            let f = self.node_func[node];
            if !self.funcs[f].meta() {
                *own.entry(f).or_default() += len;
                let url = self.funcs[f].url.as_str();
                *files.entry(url).or_default() += len;
            }
            for &s in &self.node_stack[node] {
                *total.entry(s).or_default() += len;
            }
        }
        let sorted = |m: HashMap<usize, f64>| {
            let mut v: Vec<(usize, f64)> = m.into_iter().collect();
            v.sort_by(|a, b| b.1.total_cmp(&a.1));
            v
        };
        let mut files: Vec<(String, f64)> = files
            .into_iter()
            .map(|(u, t)| {
                let name = if u.is_empty() {
                    "(native: the browser's own functions)".to_string()
                } else {
                    short_file(u)
                };
                (name, t)
            })
            .collect();
        files.sort_by(|a, b| b.1.total_cmp(&a.1));
        Ranks {
            own: sorted(own),
            total: sorted(total),
            files,
        }
    }

    /// Time spent in a meta entry ("(idle)", "(program)", "(garbage collector)").
    fn time_in(&self, name: &str) -> f64 {
        self.samples
            .iter()
            .filter(|(n, _, _)| self.is(*n, name))
            .map(|(_, _, l)| l)
            // Not `sum()`: an empty f64 sum is -0.0, shown as "-0%".
            .fold(0.0, |a, b| a + b)
    }

    /// The longest run of samples with no idle one among them: (start ms, length ms).
    pub fn longest_busy(&self) -> Option<(f64, f64)> {
        let mut best: Option<(f64, f64)> = None;
        let mut run: Option<(f64, f64)> = None;
        for &(node, at, len) in &self.samples {
            if self.is(node, "(idle)") {
                run = None;
                continue;
            }
            let (from, _) = *run.get_or_insert((at, 0.0));
            let span = at + len - from;
            run = Some((from, span));
            if best.is_none_or(|(_, b)| span > b) {
                best = Some((from, span));
            }
        }
        best
    }

    fn table(&self, rows: &[(usize, f64)], of: f64, top: usize) -> String {
        rows.iter()
            .take(top)
            .map(|&(f, t)| {
                format!(
                    "  {:>5.1}%  {:>7}  {}",
                    pct(t, of),
                    ms(t),
                    self.funcs[f].label()
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    }
}

struct Ranks {
    own: Vec<(usize, f64)>,
    total: Vec<(usize, f64)>,
    files: Vec<(String, f64)>,
}

fn pct(part: f64, of: f64) -> f64 {
    if of > 0.0 {
        part * 100.0 / of
    } else {
        0.0
    }
}

fn ms(t: f64) -> String {
    format!("{} ms", t.round() as i64)
}

fn secs(t: f64) -> String {
    format!("{:.2} s", t / 1000.0)
}

/// The report of a profile of `what` ("the page", "the embedded page at …"), with `frames`, the
/// times in ms from the profile's start when the page began a frame, if they were recorded.
pub fn summarize(p: &Value, what: &str, frames: Option<&[f64]>) -> Result<String, String> {
    let prof = Profile::parse(p)?;
    let total = prof.total_ms;
    if prof.samples.is_empty() || total <= 0.0 {
        return Ok(format!(
            "The profile of {what} has no samples: its thread didn't run while it was recorded."
        ));
    }
    let idle = prof.time_in("(idle)");
    let program = prof.time_in("(program)");
    let gc = prof.time_in("(garbage collector)");
    let scripts = (total - idle - program - gc).max(0.0);
    let interval = total / prof.samples.len() as f64;
    let mut out = format!(
        "CPU profile of {what} over {} ({} samples, one every {:.1} ms).\n\
         Idle {:.0}%, busy {:.0}%: page code {:.0}%, the browser's own work outside it (\"(program)\": layout, paint, GPU calls) {:.0}%, garbage collection {:.0}%.\n",
        secs(total),
        prof.samples.len(),
        interval,
        pct(idle, total),
        pct(total - idle, total),
        pct(scripts, total),
        pct(program, total),
        pct(gc, total),
    );
    let all = prof.rank(0.0, f64::INFINITY);
    if all.own.is_empty() {
        out.push_str("\nNo code of the page ran.\n");
    } else {
        out.push_str(&format!(
            "\nHeaviest functions by own time (% of the {}):\n{}\n",
            secs(total),
            prof.table(&all.own, total, TOP)
        ));
        out.push_str(&format!(
            "\nHeaviest by total time (with what they called):\n{}\n",
            prof.table(&all.total, total, 10)
        ));
        out.push_str("\nOwn time by file:\n");
        for (name, t) in all.files.iter().take(8) {
            out.push_str(&format!(
                "  {:>5.1}%  {:>7}  {name}\n",
                pct(*t, total),
                ms(*t)
            ));
        }
    }
    match prof.longest_busy() {
        Some((from, len)) if len >= LONG_STRETCH_MS => {
            let inside = prof.rank(from, from + len);
            // Busy without a break isn't frozen while frames keep coming: say how many did.
            let drawn = frames.map(|f| {
                let n = f
                    .iter()
                    .filter(|t| **t >= from && **t <= from + len)
                    .count();
                format!(" ({n} frames began in it)")
            });
            out.push_str(&format!(
                "\nLongest stretch without a break: {} from {} to {}{}. Inside it, by own time:\n{}\n",
                ms(len),
                secs(from),
                secs(from + len),
                drawn.unwrap_or_default(),
                if inside.own.is_empty() {
                    "  only the browser's own work (\"(program)\") and garbage collection".into()
                } else {
                    prof.table(&inside.own, len, 8)
                }
            ));
            if !inside.total.is_empty() {
                out.push_str(&format!(
                    "And by total time:\n{}\n",
                    prof.table(&inside.total, len, 6)
                ));
            }
        }
        Some((_, len)) => out.push_str(&format!(
            "\nThe thread never worked {} in a row (the longest stretch: {}).\n",
            ms(LONG_STRETCH_MS),
            ms(len)
        )),
        None => out.push_str("\nThe thread was idle the whole time.\n"),
    }
    if let Some(frames) = frames {
        out.push('\n');
        out.push_str(&frames_report(&prof, frames));
    }
    Ok(out.trim_end().to_string())
}

/// The frames the page began (requestAnimationFrame), with its slowest gaps between two and
/// what ran most during each.
fn frames_report(prof: &Profile, frames: &[f64]) -> String {
    if frames.len() < 2 {
        return "Frames: the page drew no frames while it was recorded (a still page, or one not on screen: a hidden page gets none).".into();
    }
    let span = frames[frames.len() - 1] - frames[0];
    let mut gaps: Vec<(f64, f64)> = frames.windows(2).map(|w| (w[0], w[1] - w[0])).collect();
    let mut sorted: Vec<f64> = gaps.iter().map(|g| g.1).collect();
    sorted.sort_by(f64::total_cmp);
    let median = sorted[sorted.len() / 2];
    let slow = (2.0 * median).max(LONG_STRETCH_MS);
    let fps = if span > 0.0 {
        (frames.len() - 1) as f64 * 1000.0 / span
    } else {
        0.0
    };
    let mut out = format!(
        "Frames (each requestAnimationFrame the page got): {} in {}, {:.0} fps, usually {:.1} ms apart.",
        frames.len(),
        secs(span),
        fps,
        median
    );
    gaps.retain(|g| g.1 >= slow);
    if gaps.is_empty() {
        out.push_str(&format!(" No gap of {} or more.", ms(slow)));
        return out;
    }
    let count = gaps.len();
    gaps.sort_by(|a, b| b.1.total_cmp(&a.1));
    out.push_str(&format!(
        " {count} gap{} of {} or more (stutters), slowest first:",
        if count == 1 { "" } else { "s" },
        ms(slow)
    ));
    for (at, len) in gaps.iter().take(5) {
        let inside = prof.rank(*at, at + len);
        let busy = inside.own.iter().fold(0.0, |a, r| a + r.1);
        let top: Vec<String> = inside
            .own
            .iter()
            .take(3)
            .map(|&(f, t)| format!("{} {}", prof.funcs[f].label().replace("  ", " "), ms(t)))
            .collect();
        out.push_str(&format!(
            "\n  - {} at {}: page code ran {}{}",
            ms(*len),
            secs(*at),
            ms(busy),
            if top.is_empty() {
                String::new()
            } else {
                format!(", most in {}", top.join(", "))
            }
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn node(id: i64, name: &str, url: &str, line: i64, children: &[i64]) -> Value {
        json!({ "id": id, "callFrame": { "functionName": name, "url": url, "lineNumber": line }, "children": children })
    }

    /// (root) → render (three.js) → texSubImage2D (native); (root) → (idle), (program), (gc).
    fn sample_profile(samples: &[i64]) -> Value {
        json!({
            "nodes": [
                node(1, "(root)", "", -1, &[2, 5, 6, 7]),
                node(2, "render", "http://127.0.0.1:5173/node_modules/three/build/three.module.js?v=1", 28111, &[3]),
                node(3, "texSubImage2D", "", -1, &[]),
                node(4, "unused", "x.js", 0, &[]),
                node(5, "(idle)", "", -1, &[]),
                node(6, "(program)", "", -1, &[]),
                node(7, "(garbage collector)", "", -1, &[]),
            ],
            "startTime": 0,
            "endTime": samples.len() as f64 * 1000.0,
            "samples": samples,
            "timeDeltas": vec![1000; samples.len()].iter().enumerate().map(|(i, d)| if i == 0 { 0 } else { *d }).collect::<Vec<_>>(),
        })
    }

    #[test]
    fn shortens_script_addresses() {
        assert_eq!(
            short_file("http://127.0.0.1:5173/node_modules/three/build/three.module.js?v=1"),
            "build/three.module.js"
        );
        assert_eq!(short_file("http://localhost:3000/main.js"), "main.js");
        assert_eq!(
            short_file("http://localhost:3000/"),
            "http://localhost:3000/"
        );
    }

    #[test]
    fn counts_own_and_total_time_and_idle() {
        // 4 ms idle, 3 ms in render itself, 2 in texSubImage2D, 1 program.
        let p = sample_profile(&[5, 5, 2, 2, 2, 3, 3, 6, 5, 5]);
        let out = summarize(&p, "the page", None).unwrap();
        assert!(out.contains("Idle 40%, busy 60%"), "{out}");
        assert!(
            out.contains("30.0%     3 ms  render  build/three.module.js:28112"),
            "{out}"
        );
        assert!(
            out.contains("20.0%     2 ms  texSubImage2D  (native)"),
            "{out}"
        );
        // render's total takes in texSubImage2D under it.
        assert!(out.contains("50.0%     5 ms  render"), "{out}");
        assert!(!out.contains("unused"), "{out}");
        // No garbage collection at all reads 0%, not -0%.
        let out = summarize(&sample_profile(&[5, 2]), "the page", None).unwrap();
        assert!(out.contains("garbage collection 0%"), "{out}");
    }

    #[test]
    fn finds_the_longest_stretch_without_idle() {
        let mut s = vec![5; 10];
        s.extend(vec![2; 60]);
        s.extend(vec![3; 20]);
        s.extend(vec![5; 10]);
        let p = sample_profile(&s);
        let prof = Profile::parse(&p).unwrap();
        let (from, len) = prof.longest_busy().unwrap();
        assert_eq!((from.round(), len.round()), (10.0, 80.0));
        let out = summarize(&p, "the page", None).unwrap();
        assert!(
            out.contains("Longest stretch without a break: 80 ms from 0.01 s to 0.09 s. Inside"),
            "{out}"
        );
        let out = summarize(&p, "the page", Some(&[5.0, 20.0, 40.0, 95.0])).unwrap();
        assert!(
            out.contains("from 0.01 s to 0.09 s (2 frames began in it)."),
            "{out}"
        );
    }

    #[test]
    fn reports_frame_gaps_and_what_ran_in_them() {
        let mut s = vec![5; 100];
        s.splice(40..60, vec![3; 20]);
        let p = sample_profile(&s);
        let frames: Vec<f64> = vec![0.0, 16.0, 32.0, 100.0, 116.0];
        let out = summarize(&p, "the page", Some(&frames)).unwrap();
        assert!(out.contains("5 in 0.12 s"), "{out}");
        assert!(out.contains("1 gap of 50 ms or more"), "{out}");
        assert!(
            out.contains(
                "68 ms at 0.03 s: page code ran 20 ms, most in texSubImage2D (native) 20 ms"
            ),
            "{out}"
        );
    }

    #[test]
    fn says_when_no_frames_were_drawn() {
        let p = sample_profile(&[5, 5]);
        let out = summarize(&p, "the page", Some(&[])).unwrap();
        assert!(out.contains("drew no frames"), "{out}");
    }
}
