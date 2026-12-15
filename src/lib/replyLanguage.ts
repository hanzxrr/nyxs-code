interface LanguageCues {
  name: string;
  /** Common words, matched whole. A word several languages share counts for each of them. */
  words: string[];
  /** Letters or words only this language uses among the app's: they weigh more, and seen next to
   *  another language's win they make the message too mixed to call. */
  marks?: RegExp;
}

// The app's languages written in Latin letters; Japanese, Korean and Hindi go by their script.
const LATIN_LANGUAGES: LanguageCues[] = [
  {
    name: "Spanish",
    words: [
      "el", "la", "los", "las", "de", "del", "que", "por", "para", "con", "un", "una", "es", "en", "y",
      "su", "al", "no", "ya", "pero", "porque", "cuando", "esto", "este", "esta", "también", "haz",
      "hola", "ahora", "sí", "puedes", "hay", "cómo", "como", "qué", "muy", "lo", "está", "mi", "tu",
      "gracias", "dime", "cambia", "arregla", "revisa", "añade", "quita", "pon", "mira", "busca",
      "explica", "prueba", "borra", "otro", "otra", "deja", "empieza",
    ],
    // "las"/"los" are Spanish only among these languages (Portuguese says "as"/"os"), and people
    // often type without accents, so they're what tells it from Portuguese.
    marks: /[ñ¿¡]| las | los /,
  },
  {
    name: "English",
    words: [
      "the", "and", "for", "with", "what", "please", "to", "you", "your", "is", "are", "of", "on",
      "this", "it", "can", "fix", "add", "make", "why", "how", "when", "should", "does", "i", "we",
      "in", "not", "no", "now", "that", "run", "tell", "me",
    ],
  },
  {
    name: "Portuguese",
    words: [
      "o", "os", "as", "de", "do", "da", "dos", "das", "que", "por", "para", "com", "um", "uma", "é",
      "em", "e", "no", "na", "não", "mas", "porque", "quando", "isso", "este", "esta", "também", "faz",
      "olá", "agora", "sim", "pode", "você", "como", "muito", "está", "meu", "minha", "obrigado", "erro",
      "corrija", "mude", "adicione", "verifique", "faça", "explique", "remova",
    ],
    marks: /[ãõ]| você | isso | também | obrigad[oa] /,
  },
  {
    name: "French",
    words: [
      "le", "la", "les", "de", "des", "du", "que", "qui", "pour", "avec", "un", "une", "est", "et", "en",
      "pas", "ne", "je", "tu", "vous", "nous", "ce", "cette", "mais", "quand", "aussi", "merci",
      "bonjour", "peux", "fais", "maintenant", "comment", "pourquoi", "il", "sur", "dans", "au", "mon",
      "erreur", "corrige", "ajoute", "vérifie", "explique", "supprime", "lance",
    ],
    marks: /œ| vous | avec | je | c est | pourquoi | merci /,
  },
  {
    name: "Italian",
    words: [
      "il", "lo", "la", "gli", "le", "di", "del", "della", "che", "per", "con", "un", "una", "è", "e",
      "non", "sono", "questo", "questa", "anche", "quando", "perché", "ma", "nel", "nella", "puoi",
      "fai", "ciao", "ora", "adesso", "grazie", "mio", "errore", "correggi", "aggiungi", "controlla",
      "spiega", "rimuovi", "esegui",
    ],
    marks: /[ìò]| che | perché | della | nella | questo | questa | sono | gli /,
  },
  {
    name: "German",
    words: [
      "der", "die", "das", "und", "ist", "nicht", "ich", "du", "wir", "ein", "eine", "mit", "für",
      "auf", "zu", "den", "dem", "es", "bitte", "warum", "wie", "kannst", "mach", "jetzt", "auch",
      "aber", "wenn", "oder", "diese", "dieser", "datei", "fehler", "habe", "ändere", "füge", "prüfe",
      "erkläre", "lösche",
    ],
    marks: /[ßäöü]| und | nicht | ich | ist /,
  },
  {
    name: "Indonesian",
    words: [
      "yang", "dan", "di", "ini", "itu", "untuk", "dengan", "tidak", "saya", "kamu", "anda", "ada",
      "bisa", "tolong", "apa", "kenapa", "bagaimana", "sudah", "akan", "dari", "ke", "juga", "karena",
      "jika", "buat", "perbaiki", "sekarang", "terima", "kasih", "coba", "tambahkan", "ubah", "hapus",
      "jelaskan", "jalankan",
      // How people write to the agent day to day. "ya" is Spanish too: with no other word, a short
      // "ya, kirim" was called Spanish and the whole reply came in Spanish.
      "ya", "aku", "kok", "oke", "lanjut", "lanjutkan", "lagi", "mau", "jangan", "lupa", "pakai",
      "dong", "gak", "nggak", "ga", "udah", "belum", "kalau", "kalo", "tapi", "aja", "saja", "lebih",
      "dalam", "kirim", "siapkan", "cek", "baca", "gimana", "sama", "masih", "biar",
    ],
    marks: / yang | tidak | dengan | tolong /,
  },
];

// Enough to tip a close count, not to win alone: a Spanish message quoting one Portuguese word
// isn't Portuguese.
const MARK_WEIGHT = 2;

const LOCALE_NAMES: Record<string, string> = {
  de: "German",
  en: "English",
  es: "Spanish",
  fr: "French",
  hi: "Hindi",
  id: "Indonesian",
  it: "Italian",
  ja: "Japanese",
  ko: "Korean",
  pt: "Portuguese",
};

function proseOf(text: string): string {
  return text
    // What isn't the user's own words: notices the app writes in English (a background command
    // that finished, another session's message header) and lines they quoted ("> …", often a
    // reply of the agent's they want in their language).
    .replace(/<(task-notification|monitor-event|team-room|system-reminder|attached-file|pasted-text)\b[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/^(?:Message|Reply) from the session "[^\n]*$/gm, " ")
    // What the app puts around the message: a page element picked in the browser (its text is the
    // page's, often English: a Spanish question about an English email was answered in English),
    // the video editor's selection, the note on an open artifact.
    .replace(/^(?:Elemento|Ruta|Texto|Estilos calculados): .*$/gm, " ")
    .replace(/^(?:Hermanos:|\[\d+\/\d+\]|\((?:Se adjunta una captura|Captura adjunta)[^\n]*\))\s*$/gm, " ")
    .replace(/^(?:Video editor selection|Clips|Point|Marker|Comment|Playhead|In\/out): .*$/gm, " ")
    .replace(/^\[Nyxs: .*\]$/gm, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\S*[\\/]\S*/g, " ")
    .replace(/\S+\.\w{1,5}\b/g, " ");
}

/** The language of the user's message, or null when it can't be told for sure: a wrong guess
 *  would order the model to answer in a language the user didn't write in. */
export function detectReplyLanguage(text: string): string | null {
  // A `/goal` message wraps the user's words in English instructions: only the goal is theirs.
  const goal = /<goal>([\s\S]*?)<\/goal>/.exec(text);
  const prose = proseOf(goal ? goal[1] : text);
  if (/[぀-ヿ]/.test(prose)) return "Japanese";
  if (/[가-힯]/.test(prose)) return "Korean";
  if (/[ऀ-ॿ]/.test(prose)) return "Hindi";
  const lower = prose.toLowerCase().replace(/[.,;:!?()[\]{}"'’«»-]/g, " ");
  const padded = ` ${lower.replace(/\s+/g, " ")} `;
  const scored = LATIN_LANGUAGES.map((lang) => {
    const marked = lang.marks?.test(padded) ?? false;
    const hits = lang.words.filter((w) => padded.includes(` ${w} `)).length;
    return { name: lang.name, marked, score: hits + (marked ? MARK_WEIGHT : 0) };
  }).sort((a, b) => b.score - a.score);
  const [top, second] = scored;
  if (!top.score || top.score < 2 * second.score) return null;
  if (scored.some((s) => s !== top && s.marked)) return null;
  return top.name;
}

export function languageName(locale: string): string {
  const code = locale.trim().toLowerCase().split(/[-_]/)[0];
  return LOCALE_NAMES[code] ?? locale.trim();
}

export function languageCheckNote(language: string): string {
  return `<system-reminder>Language check: the user's latest message is in ${language}. Write your ENTIRE reply — your reasoning, the opening message, every progress update, the final summary and anything you send to another session — in ${language}, regardless of the language of earlier messages, the text in attached images or pasted content, tool results, files, memory or these instructions. File, function and library names do NOT change this.</system-reminder>`;
}

/** The language to answer `message` in: its own, or when it names none (a bare "ok", a number, a
 *  path) the one of the latest earlier user message that does. Never a fixed one: the user can
 *  switch at any message. */
export function replyLanguageFor(message: string, earlier: { role: string; content: string }[] = []): string | null {
  const own = detectReplyLanguage(message);
  if (own) return own;
  for (let i = earlier.length - 1; i >= 0; i--) {
    if (earlier[i].role !== "user") continue;
    const lang = detectReplyLanguage(earlier[i].content);
    if (lang) return lang;
  }
  return null;
}

/**
 * The language check an agent CLI's message ends with, or "" when no language can be told. It goes
 * with every message: sent only when the language changed, it ended up dozens of tool calls back
 * in a long session, and the replies drifted into the language of the tools and files (a user
 * asking "habla en español" got no note, as the message before was Spanish too).
 */
export function cliLanguageNote(message: string, prior?: { role: string; content: string }[]): string {
  const lang = replyLanguageFor(message, prior);
  return lang ? `\n\n${languageCheckNote(lang)}` : "";
}

const NOTE_RE = /<system-reminder>Language check: the user's latest message is in ([^.<]+)\./;

/** The language a message's languageCheckNote names, or null when it has none. */
export function languageOfNote(text: string): string | null {
  return NOTE_RE.exec(text)?.[1] ?? null;
}

/** The short reminder put after a tool result partway through a long turn, in the language of the
 *  user's latest message (see claudeCodeProcesses' language hook). */
export function midTurnLanguageNote(language: string): string {
  return `Language check: the user's latest message is in ${language}. Keep your reasoning and every line you write for the user in ${language} — progress updates, the final summary, anything for another session — even though the tool results, files and scripts around you are in another language.`;
}
