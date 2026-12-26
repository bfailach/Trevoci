// "Say it again" check: which parts of a target sentence did the
// speech recognizer hear? This measures being understood, not accent.

const clean = (s) => s.normalize("NFC").toLowerCase().replace(/[’`]/g, "'");

export function units(sentence, id) {
  if (id === "zh") {
    return (clean(sentence).match(/\p{Script=Han}|[\p{L}\p{N}]+/gu) ?? []).map((u) => ({ show: u, key: u }));
  }
  return (sentence.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*['’]?/gu) ?? []).map((u) => ({ show: u, key: clean(u) }));
}

/** Marks each unit of the target as heard or not, by longest common subsequence. */
export function compare(target, heard, id) {
  const a = units(target, id);
  const b = units(heard, id);
  const best = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      best[i][j] = a[i].key === b[j].key ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    }
  }
  const result = a.map((u) => ({ text: u.show, heard: false }));
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i].key === b[j].key) {
      result[i].heard = true;
      i++;
      j++;
    } else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  }
  return result;
}

/** Same words, whatever the punctuation, capitals and accents typed by the recognizer. */
export function sameWords(a, b, id) {
  const plain = (s) => units(s, id).map((u) => u.key.normalize("NFD").replace(/\p{M}/gu, "")).join(" ");
  return plain(a) === plain(b);
}

const bare = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");

/**
 * What of a sentence that was only heard is in what the learner wrote down. Accents
 * do not count. Mandarin may be written in pinyin, with or without tones and spaces.
 * Returns the units of the sentence, or of its pinyin, as `compare` does.
 */
export function caught(sentence, pinyin, written, id) {
  if (id === "zh" && !/\p{Script=Han}/u.test(written)) {
    const letters = (s) => [...bare(s).toLowerCase().replace(/[^a-z]/g, "")].join(" ");
    const heard = compare(letters(pinyin), letters(written), "it").map((u) => u.heard);
    return units(pinyin, "it").map(({ show }) => ({ text: show, heard: heard.splice(0, letters(show).replaceAll(" ", "").length).every(Boolean) }));
  }
  const marks = compare(bare(sentence), bare(written), id);
  return units(sentence, id).map(({ show }, i) => ({ text: show, heard: marks[i].heard }));
}

/**
 * Puts a sentence and its correction into one line: the correction, with what it
 * replaces standing before what replaces it. Returns pieces of the kinds "kept",
 * "out" and "in", or null if the two have too little in common to be read that way.
 */
export function amend(said, better, id) {
  const old = compare(said, better, id);
  const units = compare(better, said, id);
  const common = (list) => list.filter((u) => u.heard).map((u) => clean(u.text));
  const kept = common(units);
  if (kept.join(" ") !== common(old).join(" ") || kept.length * 3 < units.length) return null;

  const space = id === "zh" ? "" : " ";
  const out = []; // what goes, by the number of kept units before it
  let before = 0;
  for (const { text, heard } of old) {
    if (heard) before++;
    else out[before] = out[before] ? out[before] + space + text : text;
  }

  const pieces = [];
  const add = (kind, text) => {
    if (!text) return;
    if (pieces.at(-1)?.kind === kind) pieces.at(-1).text += text;
    else pieces.push({ kind, text });
  };
  let at = 0;
  let passed = 0;
  for (const { text, heard } of units) {
    const start = better.toLowerCase().indexOf(text.toLowerCase(), at);
    if (start < 0) return null;
    add("kept", better.slice(at, start));
    if (out[passed]) {
      add("out", out[passed]);
      add("kept", space);
      delete out[passed];
    }
    at = start + text.length;
    add(heard ? "kept" : "in", better.slice(start, at));
    if (heard) passed++;
  }
  if (out[passed]) {
    add("kept", space);
    add("out", out[passed]);
  }
  add("kept", better.slice(at));
  return pieces;
}
