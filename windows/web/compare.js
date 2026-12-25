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
