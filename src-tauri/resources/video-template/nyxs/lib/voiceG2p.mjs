// How written English becomes the phonemes the local voice (Kokoro) reads. The word lists and the
// rules for suffixes and weak forms follow misaki (https://github.com/hexgrad/misaki, Apache-2.0),
// the front end the voice was trained with. Its part-of-speech model is replaced by the words
// around, and its fallback by spelling rules: whatever those had to guess is reported, so the agent
// can respell it.

const VOWELS = new Set("AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ");
const CONSONANTS = new Set("bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ");
const TAUS = new Set("AIOWYiuæɑəɛɪɹʊʌ");
const PRIMARY = "ˈ";
const SECONDARY = "ˌ";

const hasVowel = (ps) => [...ps].some((c) => VOWELS.has(c));

/** Puts a leading stress mark right before the vowel it belongs to. */
function beforeVowel(mark, ps) {
  const chars = [...ps];
  const i = chars.findIndex((c) => VOWELS.has(c));
  return i < 0 ? ps : [...chars.slice(0, i), mark, ...chars.slice(i)].join("");
}

export function applyStress(ps, stress) {
  if (stress === null || stress === undefined || !ps) return ps;
  const primary = ps.includes(PRIMARY);
  const secondary = ps.includes(SECONDARY);
  if (stress < -1) return ps.replaceAll(PRIMARY, "").replaceAll(SECONDARY, "");
  if (stress === -1 || (stress <= 0 && primary)) return ps.replaceAll(SECONDARY, "").replaceAll(PRIMARY, SECONDARY);
  if (stress >= 0 && stress <= 1 && !primary && !secondary) return hasVowel(ps) ? beforeVowel(SECONDARY, ps) : ps;
  if (stress >= 1 && !primary && secondary) return ps.replaceAll(SECONDARY, PRIMARY);
  if (stress > 1 && !primary && !secondary) return hasVowel(ps) ? beforeVowel(PRIMARY, ps) : ps;
  return ps;
}

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion", "quadrillion"];
const ORDINAL = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };

export function cardinal(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${cardinal(n % 100)}` : ""}`;
  const parts = [];
  for (let scale = 0, rest = n; rest > 0 && scale < SCALES.length; scale++, rest = Math.floor(rest / 1000)) {
    if (rest % 1000) parts.unshift(`${cardinal(rest % 1000)} ${SCALES[scale]}`.trim());
  }
  return parts.join(" ");
}

export function ordinal(n) {
  const words = cardinal(n).split(" ");
  const last = words.pop();
  words.push(ORDINAL[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`));
  return words.join(" ");
}

export function year(n) {
  const hi = Math.floor(n / 100);
  const lo = n % 100;
  if (n % 1000 < 10 && n >= 2000) return cardinal(n);
  if (lo === 0) return hi % 10 === 0 ? cardinal(n) : `${cardinal(hi)} hundred`;
  return `${cardinal(hi)} ${lo < 10 ? `oh ${ONES[lo]}` : cardinal(lo)}`;
}

const digits = (s) => [...s].map((c) => ONES[Number(c)]).join(" ");

function decimal(text) {
  const [whole, part] = text.replaceAll(",", "").split(".");
  const head = whole ? cardinal(Number(whole)) : "zero";
  return part ? `${head} point ${digits(part)}` : head;
}

const CURRENCY = { $: ["dollar", "cent"], "£": ["pound", "penny"], "€": ["euro", "cent"] };
const SUFFIX = { k: "thousand", m: "million", b: "billion", t: "trillion", mm: "million", bn: "billion" };

/** A written number (with its currency, unit or ending) as words, or null when it isn't one. */
export function numberWords(text, { next = "" } = {}) {
  let m = /^([$£€])((?:\d[\d,]*)?(?:\.\d+)?)(k|m|b|t|mm|bn)?$/i.exec(text);
  if (m && m[2]) {
    const [unit, cents] = CURRENCY[m[1]];
    const plural = (n, u) => (n === 1 ? u : u === "penny" ? "pence" : `${u}s`);
    const scale = m[3] ? SUFFIX[m[3].toLowerCase()] : /^(thousand|million|billion|trillion)$/i.test(next) ? "" : null;
    // "$5 million" reads its unit after the scale, which the caller moves.
    if (scale !== null) return { words: scale ? `${decimal(m[2])} ${scale} ${plural(2, unit)}` : decimal(m[2]), unitAfter: scale ? null : plural(2, unit) };
    const [whole, part] = m[2].replaceAll(",", "").split(".");
    const n = Number(whole || 0);
    const c = part ? Number(part.padEnd(2, "0").slice(0, 2)) : 0;
    const out = [];
    if (n || !c) out.push(`${cardinal(n)} ${plural(n, unit)}`);
    if (c) out.push(`${cardinal(c)} ${plural(c, cents)}`);
    return { words: out.join(" and ") };
  }
  m = /^(\d{1,2}):(\d{2})(am|pm)?$/i.exec(text);
  if (m) {
    const min = Number(m[2]);
    const tail = m[3] ? ` ${m[3].toUpperCase().split("").join(" ")}` : "";
    return { words: `${cardinal(Number(m[1]))}${min ? ` ${min < 10 ? `oh ${ONES[min]}` : cardinal(min)}` : tail ? "" : " o'clock"}${tail}` };
  }
  m = /^(\d[\d,]*)(st|nd|rd|th)$/i.exec(text);
  if (m) return { words: ordinal(Number(m[1].replaceAll(",", ""))) };
  m = /^(\d{4})s$/.exec(text);
  if (m) return { words: `${year(Number(m[1]))}s`.replace(/ys$/, "ies") };
  m = /^'?(\d0)s$/.exec(text);
  if (m) return { words: `${cardinal(Number(m[1])).replace(/y$/, "ies")}${Number(m[1]) < 20 ? "s" : ""}` };
  m = /^(-?)(\d[\d,]*(?:\.\d+)?|\.\d+)(%|k|m|b|bn|am|pm|x|°)?$/i.exec(text);
  if (!m) return null;
  const bare = m[2];
  const end = (m[3] ?? "").toLowerCase();
  let words;
  if (!end && !m[1] && /^\d{4}$/.test(bare) && Number(bare) >= 1100 && Number(bare) < 2100) words = year(Number(bare));
  else if (/^0\d+$/.test(bare)) words = digits(bare);
  else words = decimal(bare);
  if (end === "%") words += " percent";
  else if (end === "x") words += " times";
  else if (end === "°") words += " degrees";
  else if (end === "am" || end === "pm") words += ` ${end.toUpperCase().split("").join(" ")}`;
  else if (SUFFIX[end]) words += ` ${SUFFIX[end]}`;
  return { words: m[1] ? `minus ${words}` : words };
}

const DETERMINERS = new Set("the a an this that these those my your his her its our their some any no every each".split(" "));
const BEFORE_VERB = new Set("to will would can could should must may might shall don't doesn't didn't won't wouldn't can't couldn't shouldn't i you we they he she who let's not never always i'll you'll we'll they'll he'll she'll i'd you'd we'd they'd he'd she'd people".split(" "));
const OBJECTS = new Set("the a an my your his her its our their it them him me us you this that these those".split(" "));
const HAVE_BE = new Set("have has had having i've you've we've they've was were is are be been being am it's he's she's".split(" "));
const LIVES_NEXT = new Set("in with there here on at near together forever alone inside under by".split(" "));

/** Which reading of a word the words around it ask for: the tags the word lists use. */
export function readingOf(word, prev, next, line) {
  const w = word.toLowerCase();
  if (w === "used") return next === "to" ? "VBD" : null;
  if (w === "read") {
    if (HAVE_BE.has(prev)) return "VBN";
    const past = line.some((x) => /^(was|were|had|did|yesterday|ago|then|said|saw|went|found|got)$/.test(x) || (/ed$/.test(x) && x.length > 4));
    return past && !BEFORE_VERB_BASE.has(prev) ? "VBD" : null;
  }
  if ((w === "live" || w === "lives") && (BEFORE_VERB.has(prev) || LIVES_NEXT.has(next))) return "VERB";
  if (DETERMINERS.has(prev)) return "NOUN";
  if (BEFORE_VERB.has(prev)) return "VERB";
  if (OBJECTS.has(next)) return "VERB";
  return null;
}
const BEFORE_VERB_BASE = new Set("to will would can could should must may might don't doesn't didn't won't let's".split(" "));

export class Lexicon {
  /** `gold` and `silver` are misaki's word lists, as parsed from their JSON: American or British. */
  constructor(gold, silver, { british = false } = {}) {
    this.british = british;
    this.weak = british ? "ɪ" : "ᵻ";
    this.gold = Lexicon.grow(gold);
    this.silver = Lexicon.grow(silver);
  }

  static grow(d) {
    const extra = {};
    for (const [k, v] of Object.entries(d)) {
      if (k.length < 2) continue;
      const lower = k.toLowerCase();
      const cap = lower[0].toUpperCase() + lower.slice(1);
      if (k === lower && k !== cap) extra[cap] = v;
      else if (k === cap) extra[lower] = v;
    }
    return new Map(Object.entries({ ...extra, ...d }));
  }

  entry(word, tag, ctx) {
    let ps = this.gold.get(word) ?? this.silver.get(word);
    if (ps && typeof ps === "object") {
      const atEnd = ctx && ctx.futureVowel === null && ps.None ? ps.None : null;
      ps = atEnd ?? (tag && ps[tag]) ?? ps.DEFAULT;
    }
    return ps || null;
  }

  known(word) {
    return this.gold.has(word) || this.silver.has(word);
  }

  /** A word's letters read one by one: FBI. */
  spell(word) {
    const letters = [...word].filter((c) => /[a-z]/i.test(c)).map((c) => this.entry(c.toUpperCase()));
    if (!letters.length || letters.some((p) => !p)) return null;
    const ps = applyStress(letters.join(""), 0);
    const i = ps.lastIndexOf(SECONDARY);
    return i < 0 ? ps : ps.slice(0, i) + PRIMARY + ps.slice(i + 1);
  }

  suffixS(stem) {
    if (!stem) return null;
    const last = stem.at(-1);
    if ("ptkfθ".includes(last)) return `${stem}s`;
    return "szʃʒʧʤ".includes(last) ? `${stem}${this.weak}z` : `${stem}z`;
  }

  suffixEd(stem) {
    if (!stem) return null;
    const last = stem.at(-1);
    if ("pkfθʃsʧ".includes(last)) return `${stem}t`;
    if (last === "d") return `${stem}${this.weak}d`;
    if (last !== "t") return `${stem}d`;
    return !this.british && TAUS.has(stem.at(-2)) ? `${stem.slice(0, -1)}ɾᵻd` : `${stem}${this.weak}d`;
  }

  suffixIng(stem) {
    if (!stem) return null;
    // The r the British leave out of "hear" comes back in "hearing".
    if (this.british) return `${stem}${"əː".includes(stem.at(-1)) ? "ɹ" : ""}ɪŋ`;
    if (stem.length > 1 && stem.at(-1) === "t" && TAUS.has(stem.at(-2))) return `${stem.slice(0, -1)}ɾɪŋ`;
    return `${stem}ɪŋ`;
  }

  stemmed(word, tag, ctx) {
    const find = (w) => (this.known(w) ? this.entry(w, tag, ctx) : null);
    if (word.length >= 3 && word.endsWith("s")) {
      const stem = (!word.endsWith("ss") && find(word.slice(0, -1)))
        || (word.endsWith("'s") && find(word.slice(0, -2)))
        || (word.length > 4 && word.endsWith("es") && !word.endsWith("ies") && find(word.slice(0, -2)))
        || (word.length > 4 && word.endsWith("ies") && find(`${word.slice(0, -3)}y`));
      if (stem) return this.suffixS(stem);
    }
    if (word.length >= 4 && word.endsWith("d")) {
      const stem = (!word.endsWith("dd") && word.endsWith("ed") && find(word.slice(0, -1)))
        || (word.length > 4 && word.endsWith("ied") && find(`${word.slice(0, -3)}y`))
        || (word.length > 4 && word.endsWith("ed") && !word.endsWith("eed") && find(word.slice(0, -2)))
        || (/([bdgklmnprt])\1ed$/.test(word) && find(word.slice(0, -3)));
      if (stem) return this.suffixEd(stem);
    }
    if (word.length >= 5 && word.endsWith("ing")) {
      const stem = (word.length > 5 && find(word.slice(0, -3)))
        || find(`${word.slice(0, -3)}e`)
        || (/([bcdgklmnprstvxz])\1ing$|cking$/.test(word) && find(word.slice(0, -4)));
      if (stem) return this.suffixIng(applyStress(stem, 0.5));
    }
    if (word.length >= 5 && word.endsWith("in'")) {
      const stem = find(`${word.slice(0, -3)}ing`);
      if (stem) return stem.replace(/ŋ$/, "n");
    }
    if (word.length > 5 && word.endsWith("ly")) {
      const stem = find(word.slice(0, -2));
      if (stem) return `${stem}li`;
    }
    if (word.length > 4 && word.endsWith("er")) {
      const stem = find(word.slice(0, -2)) || find(word.slice(0, -1));
      if (stem) return `${stem}${this.british ? "ə" : "əɹ"}`;
    }
    return null;
  }

  /** Two known words written as one: "stickman". */
  compound(word) {
    for (let i = word.length - 3; i >= 3; i--) {
      const a = word.slice(0, i);
      const b = word.slice(i);
      if (!this.gold.has(a) || !this.gold.has(b)) continue;
      const pa = this.entry(a);
      const pb = this.entry(b);
      if (pa && pb) return applyStress(pa, 2) + applyStress(pb, -0.5);
    }
    return null;
  }

  /** A word's phonemes and whether they were a guess from its spelling. */
  word(raw, { tag = null, ctx = {}, alone = false } = {}) {
    const word = raw;
    const lower = word.toLowerCase();
    if (lower === "a") return { ps: alone || word === "A" && ctx.futureVowel === null ? "ˈA" : "ɐ" };
    if (lower === "an") return { ps: "ɐn" };
    if (lower === "the") return { ps: ctx.futureVowel ? "ði" : "ðə" };
    if (lower === "to") return { ps: ctx.futureVowel === null || ctx.futureVowel === undefined ? this.entry("to") ?? "tu" : ctx.futureVowel ? "tʊ" : "tə" };
    if (word === "I") return { ps: "ˌI" };
    if (word === "in" || word === "In") return { ps: ctx.futureVowel === null ? "ˈɪn" : "ɪn" };
    if (word === "am" && ctx.futureVowel !== null) return { ps: "ɐm" };
    if (word.includes(".") && /^(?:[A-Za-z]{1,2}\.)+[A-Za-z]{0,2}$/.test(word)) {
      const ps = this.spell(word);
      if (ps) return { ps };
    }
    const plural = /^([A-Z]{2,})('?s)$/.exec(word);
    if (plural) {
      const stem = this.word(plural[1], { tag, ctx });
      return { ps: this.suffixS(stem.ps), guessed: stem.guessed };
    }
    const caps = word !== lower && word === word.toUpperCase() && word.length > 1;
    const stress = word === lower ? null : caps ? 2 : 0.5;
    const tries = word === lower ? [word] : caps ? [word, lower] : [word, lower];
    for (const w of tries) {
      // An acronym that is also a word in the small list only ("IRS") is still spelled out.
      if (caps && w === lower && !this.gold.has(lower)) break;
      const ps = this.entry(w, tag, ctx);
      if (ps) return { ps: applyStress(ps, stress) };
    }
    if (caps && /^[A-Z]{2,4}s?$/.test(word) && !this.gold.has(lower)) {
      const ps = this.spell(word);
      if (ps) return { ps };
    }
    const ps = this.stemmed(lower, tag, ctx) ?? this.entry(lower, tag, ctx)
      ?? (lower.endsWith("'") ? this.entry(lower.slice(0, -1), tag, ctx) : null)
      ?? this.compound(lower);
    if (ps) return { ps: applyStress(ps, stress) };
    if (caps && word.length <= 5) {
      const letters = this.spell(word);
      if (letters) return { ps: letters };
    }
    return { ps: this.british ? toBritish(spellingRules(lower)) : spellingRules(lower), guessed: true };
  }
}

// Longest match first. `_` marks what must be the end of the word.
const RULES = [
  ["tion_", "ʃən"], ["sion_", "ʒən"], ["cious_", "ʃəs"], ["tious_", "ʃəs"], ["ough", "O"], ["augh", "ɔ"], ["eigh", "A"],
  ["igh", "I"], ["tch", "ʧ"], ["dge", "ʤ"], ["sch", "sk"], ["ture_", "ʧəɹ"], ["ous_", "əs"], ["age_", "ɪʤ"], ["eur", "ɜɹ"],
  ["eer", "ɪɹ"], ["ear", "ɪɹ"], ["air", "ɛɹ"], ["are_", "ɛɹ"], ["ire_", "Iəɹ"], ["ore", "ɔɹ"], ["our", "ɔɹ"], ["oor", "ɔɹ"],
  ["ph", "f"], ["sh", "ʃ"], ["ch", "ʧ"], ["th", "θ"], ["wh", "w"], ["ck", "k"], ["ng_", "ŋ"], ["nk", "ŋk"], ["qu", "kw"],
  ["kn", "n"], ["wr", "ɹ"], ["gh", "ɡ"], ["ss", "s"], ["ll", "l"], ["ff", "f"], ["zz", "z"], ["tt", "t"], ["pp", "p"], ["bb", "b"],
  ["dd", "d"], ["gg", "ɡ"], ["mm", "m"], ["nn", "n"], ["rr", "ɹ"], ["cc", "k"], ["kk", "k"],
  ["ee", "i"], ["ea", "i"], ["oo", "u"], ["ou", "W"], ["ow_", "O"], ["ow", "W"], ["oi", "Y"], ["oy", "Y"], ["ai", "A"], ["ay", "A"],
  ["au", "ɔ"], ["aw", "ɔ"], ["ei", "A"], ["ey_", "i"], ["ey", "A"], ["ie_", "i"], ["ie", "i"], ["oa", "O"], ["oe_", "O"], ["ue_", "u"],
  ["ui", "u"], ["ew", "u"], ["ar", "ɑɹ"], ["er", "əɹ"], ["ir", "ɜɹ"], ["or", "ɔɹ"], ["ur", "ɜɹ"], ["yr", "ɪɹ"],
  ["ce", "s*"], ["ci", "s*"], ["cy", "s*"], ["ge_", "ʤ"], ["le_", "ᵊl"],
  ["a_", "ə"], ["i_", "i"], ["o_", "O"], ["u_", "u"], ["y_", "i"], ["x", "ks"],
  ["b", "b"], ["c", "k"], ["d", "d"], ["f", "f"], ["g", "ɡ"], ["h", "h"], ["j", "ʤ"], ["k", "k"], ["l", "l"], ["m", "m"], ["n", "n"],
  ["p", "p"], ["q", "k"], ["r", "ɹ"], ["s", "s"], ["t", "t"], ["v", "v"], ["w", "w"], ["z", "z"],
];
const SHORT = { a: "æ", e: "ɛ", i: "ɪ", o: "ɑ", u: "ʌ", y: "ɪ" };
const LONG = { a: "A", e: "i", i: "I", o: "O", u: "u", y: "I" };

/** The rules' sounds as a British voice has them: no r but before a vowel, and its own vowels. */
export function toBritish(ps) {
  return ps
    .replace(/ɜɹ/g, "ɜː").replace(/ɑɹ/g, "ɑː").replace(/ɔɹ/g, "ɔː").replace(/ɛɹ/g, "ɛː").replace(/ɪɹ/g, "ɪə")
    .replace(/əɹ(?![AIOQWYæɑəɛɪiɔuʊʌɜaɒ])/g, "ə")
    .replaceAll("O", "Q").replaceAll("æ", "a").replace(/ɑ(?!ː)/g, "ɒ").replace(/ɔ(?!ː)/g, "ɔː")
    .replace(/([ˈˌ][^ˈˌAIOQWYæɑəɛɪiɔuʊʌɜaɒ]*[iu])(?!ː)/g, "$1ː");
}

/** A guess at a word no list has (a name, a made-up word), from how it's spelled. */
export function spellingRules(word) {
  const w = word.normalize("NFD").replace(/[^a-z]/g, "");
  let out = "";
  let i = 0;
  while (i < w.length) {
    const c = w[i];
    if (c === "y" && i === 0 && w.length > 1) {
      out += "j";
      i++;
      continue;
    }
    const rule = RULES.find(([g]) => (g.endsWith("_") ? w.slice(i) === g.slice(0, -1) : w.startsWith(g, i)));
    if (rule && !(i === 0 && rule[0].endsWith("_") && rule[0].length > 2)) {
      const [g, p] = rule;
      // `*`: only the first letter is taken (the soft c), its vowel is read next.
      out += p.replace("*", "");
      i += p.endsWith("*") ? 1 : g.replace("_", "").length;
      continue;
    }
    if (SHORT[c]) {
      // Silent e: "bake". A single vowel ending a syllable before another is long: "robo".
      if (/^[bcdfgklmnprstvz]e$/.test(w.slice(i + 1))) {
        out += LONG[c] + spellingRules(w[i + 1]);
        i = w.length;
        continue;
      }
      if (c === "e" && i === w.length - 1 && hasVowel(out)) break;
      out += SHORT[c];
    }
    i++;
  }
  return hasVowel(out) && !out.includes(PRIMARY) ? beforeVowel(PRIMARY, out) : out;
}

const PUNCT = { "–": "—", "—": "—", "...": "…", "…": "…", "“": "“", "”": "”", '"': '"' };
const SYMBOL = { "&": "and", "+": "plus", "@": "at", "=": "equals", "%": "percent", "#": "number", "/": "slash", "°": "degrees" };

/** Splits a written token into its opening marks, its core and its closing marks. */
function peel(token) {
  const m = /^([("“'‘[]*)(.*?)([)"”\]’',.!?;:…—]*)$/s.exec(token);
  let [, open, core, close] = m;
  // The dots of "U.S." and the apostrophe of "cause'" or "runnin'" belong to the word.
  if (/^(?:[A-Za-z]\.)+[A-Za-z]$/.test(core) && close.startsWith(".")) {
    core += ".";
    close = close.slice(1);
  }
  if (/in$/.test(core) && /^['’]/.test(close)) {
    core += "'";
    close = close.slice(1);
  }
  if (/^\d0s$/.test(core) && /['‘’]$/.test(open)) open = open.slice(0, -1);
  return { open, core, close };
}

const marks = (s) => [...s.replaceAll("...", "…")].map((c) => PUNCT[c] ?? (";:,.!?()".includes(c) ? c : "")).join("");

/**
 * A line's phonemes and, for each written word, which stretch of them it is.
 * `words` are the written words; `say` maps one (lowercase, without its punctuation) to how to say
 * it: another spelling, or phonemes between slashes.
 */
export function phonemize(words, lexicon, say = {}) {
  const guessed = new Set();
  // Every written word as one or more spoken ones.
  const spoken = words.map((token, i) => {
    const text = token.replace(/[‘’]/g, "'").replace(/[‐‑]/g, "-");
    const { open, core, close } = peel(text);
    const asked = say[core.toLowerCase()] ?? say[core];
    if (asked && /^\/.+\/$/.test(asked)) return { open, close, parts: [{ ipa: asked.slice(1, -1) }] };
    const source = asked ?? core;
    const next = words[i + 1] ? peel(words[i + 1]).core : "";
    const number = numberWords(source, { next });
    const pieces = number
      ? number.words.split(" ")
      : source.split(/[\s\-–—_/]+|(?<=[a-z]{2})(?=[A-Z])/).flatMap((p) => {
          if (!p) return [];
          const n = numberWords(p);
          if (n) return n.words.split(" ");
          if (SYMBOL[p]) return [SYMBOL[p]];
          // "B2B", "GPT4", "R&B": letters and digits apart.
          return /[a-z]/i.test(p) && /[\d&+@]/.test(p) ? p.match(/[a-z']+|\d+|[&+@]/gi).flatMap((q) => numberWords(q)?.words.split(" ") ?? [SYMBOL[q] ?? q]) : [p];
        });
    return { open, close, parts: pieces.map((t) => ({ text: t.replace(/[^\p{L}\p{M}'.]/gu, "") })).filter((p) => p.text), unitAfter: number?.unitAfter ?? null };
  });
  // "$5 million" is said "five million dollars".
  spoken.forEach((w, i) => {
    if (w.unitAfter && spoken[i + 1]) spoken[i + 1].parts.push({ text: w.unitAfter });
  });

  const flat = spoken.flatMap((w, wi) => w.parts.map((p, pi) => ({ p, wi, last: pi === w.parts.length - 1 })));
  const line = flat.map((f) => (f.p.text ?? "").toLowerCase());
  let ctx = { futureVowel: null };
  for (let k = flat.length - 1; k >= 0; k--) {
    const { p, wi, last } = flat[k];
    if (last && marks(spoken[wi].close)) ctx = { futureVowel: null };
    if (p.ipa) p.ps = p.ipa;
    else {
      const prevBreak = k === 0 || (flat[k - 1].last && marks(spoken[flat[k - 1].wi].close));
      const tag = readingOf(p.text, prevBreak ? "" : line[k - 1], ctx.futureVowel === null ? "" : line[k + 1] ?? "", line);
      const r = lexicon.word(p.text, { tag, ctx, alone: flat.length === 1 });
      p.ps = r.ps;
      if (r.guessed) guessed.add(p.text);
    }
    const first = [...p.ps].find((c) => VOWELS.has(c) || CONSONANTS.has(c));
    if (first) ctx = { futureVowel: VOWELS.has(first) };
  }

  let out = "";
  const ranges = [];
  spoken.forEach((w, i) => {
    const said = w.parts.map((p) => p.ps).filter(Boolean).join(" ").replaceAll("ɾ", "T").replaceAll("ʔ", "t");
    if (i > 0 && out && !out.endsWith(" ")) out += " ";
    out += marks(w.open);
    const start = [...out].length;
    out += said;
    ranges.push([start, [...out].length]);
    out += marks(w.close);
  });
  // A written word with nothing to say ("—" on its own) is only its mark.
  return { phonemes: out.trimEnd(), ranges, guessed: [...guessed] };
}

/** Where to cut a line whose phonemes don't fit the model, in words: at the marks nearest to even parts. */
export function splitWords(words, parts) {
  if (parts <= 1 || words.length < parts) return [words];
  const out = [];
  let from = 0;
  for (let p = 1; p < parts; p++) {
    const ideal = Math.round((words.length * p) / parts);
    let best = ideal;
    for (let d = 0; d < Math.ceil(words.length / parts / 2); d++) {
      const hit = [ideal - d, ideal + d].find((i) => i > from && i < words.length && /[,;:.!?—…]$/.test(words[i - 1]));
      if (hit) {
        best = hit;
        break;
      }
    }
    if (best > from) out.push(words.slice(from, best));
    from = Math.max(from, best);
  }
  out.push(words.slice(from));
  return out;
}
