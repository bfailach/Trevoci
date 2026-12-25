// Shows the tones of spoken Mandarin: follows the pitch of a voice, and finds
// where each syllable of a known sentence was said, so that the learner can
// compare the curves with the tutor's. It does not judge them. A network that did
// was tried and was wrong too often, see the README.

import { pinyin } from "pinyin-pro";
import { hearCharacters } from "./hearing.mjs";
import * as voices from "./voices.mjs";

export const RATE = 16000; // samples a second
export const FRAMES = 100; // pitch measurements a second

// ---- Pitch ---------------------------------------------------------------------

const LOW = 60; // Hz
const HIGH = 500;
const HALF = RATE / 2; // the pitch is sought at half the rate, which is plenty
const SPAN = 0.04 * HALF; // samples compared for each measurement
const UNVOICED = 0.45; // how alike two periods must be to count as voice
const JUMP = 0.35; // the price of a leap of one octave
const SWITCH = 0.14; // the price of turning the voice on or off

function halve(samples) {
  const out = new Float32Array(samples.length >> 1);
  const at = (i) => samples[Math.min(Math.max(i, 0), samples.length - 1)];
  for (let i = 0; i < out.length; i++) {
    const c = i * 2;
    out[i] = 0.4 * at(c) + 0.25 * (at(c - 1) + at(c + 1)) + 0.05 * (at(c - 2) + at(c + 2));
  }
  return out;
}

/** The likeliest periods at one moment, as [Hz, likeness], and the loudness there. */
function periods(sound, start) {
  const shortest = Math.floor(HALF / HIGH);
  const longest = Math.ceil(HALF / LOW);
  const length = SPAN + longest + 1;
  const part = new Float32Array(length);
  let mean = 0;
  for (let i = 0; i < length; i++) mean += part[i] = sound[start + i] ?? 0;
  mean /= length;
  let first = 1e-9;
  for (let i = 0; i < length; i++) {
    part[i] -= mean;
    if (i < SPAN) first += part[i] ** 2;
  }
  const alike = new Float32Array(longest + 2);
  let second = first;
  for (let lag = 1; lag <= longest + 1; lag++) {
    second += (part[lag + SPAN - 1] ?? 0) ** 2 - part[lag - 1] ** 2;
    if (lag < shortest - 1) continue;
    let sum = 0;
    for (let i = 0; i < SPAN && i + lag < length; i++) sum += part[i] * part[i + lag];
    alike[lag] = sum / Math.sqrt(first * Math.max(second, 1e-9));
  }
  const found = [];
  for (let lag = shortest; lag <= longest; lag++) {
    const [a, b, c] = [alike[lag - 1], alike[lag], alike[lag + 1]];
    if (b < 0.3 || b < a || b <= c) continue;
    const shift = (0.5 * (a - c)) / (a - 2 * b + c || 1);
    // Twice the period fits as well, so the shorter one gets a small advantage.
    const hz = HALF / (lag + shift);
    found.push([hz, Math.min(b, 1) + 0.03 * Math.log2(hz / LOW)]);
  }
  found.sort((a, b) => b[1] - a[1]);
  return { found: found.slice(0, 6), level: 10 * Math.log10(first / SPAN + 1e-10) };
}

/**
 * Follows the pitch through a recording. For each hundredth of a second: `hz`,
 * 0 where there is no voice, `clear`, how periodic the sound is, and `level` in dB.
 */
export function pitch(samples) {
  const sound = halve(samples);
  const count = Math.floor((sound.length / HALF) * FRAMES);
  const moments = Array.from({ length: count }, (_, i) => periods(sound, Math.round((i * HALF) / FRAMES - SPAN / 2)));
  const loudest = moments.reduce((most, m) => Math.max(most, m.level), -100);

  // The best path through the candidates, where leaps and interruptions cost.
  const paths = [];
  let before = [{ hz: 0, score: 0 }];
  for (const { found, level } of moments) {
    const quiet = Math.max(0, (loudest - 35 - level) / 20);
    const now = [[0, UNVOICED + quiet], ...found].map(([hz, value]) => {
      let score = -Infinity;
      let from = 0;
      before.forEach((b, i) => {
        const price = hz && b.hz ? JUMP * Math.abs(Math.log2(hz / b.hz)) : hz || b.hz ? SWITCH : 0;
        if (b.score - price > score) [score, from] = [b.score - price, i];
      });
      return { hz, score: score + value, from };
    });
    paths.push(now);
    before = now;
  }
  const hz = new Float32Array(count);
  let at = before.reduce((best, b, i) => (b.score > before[best].score ? i : best), 0);
  for (let i = count - 1; i >= 0; i--) {
    hz[i] = paths[i][at].hz;
    at = paths[i][at].from;
  }
  return {
    hz,
    clear: Float32Array.from(moments, (m) => m.found[0]?.[1] ?? 0),
    level: Float32Array.from(moments, (m) => m.level),
  };
}

// ---- Syllables -----------------------------------------------------------------

/**
 * The syllables of a text, as they are spoken: 一 and 不 change their tone, and
 * a third tone before another becomes a second. 5 is the neutral tone.
 */
export function syllables(text) {
  const all = [];
  let joined = false; // no punctuation since the last syllable
  for (const { origin, pinyin: spoken, isZh, num } of pinyin(text, { type: "all" })) {
    if (isZh) all.push({ text: origin, pinyin: spoken, base: plain(spoken), tone: num || 5, joined });
    if (isZh || origin.trim()) joined = isZh;
  }
  const third = all.map((s) => s.tone === 3);
  all.forEach((s, i) => {
    if (third[i] && third[i + 1] && all[i + 1].joined) s.tone = 2;
  });
  return all;
}

const plain = (spoken) => spoken.normalize("NFD").replace(/[\u0300\u0301\u0304\u030c]/g, "").normalize("NFC");

const START = /^([zcs]h|[bpmfdtnlgkhjqxrzcsyw])?/;
const unlike = (a, b) => {
  if (a.text === b.text || a.base === b.base) return 0;
  const [x, y] = [a, b].map(({ base }) => [base.match(START)[0], base.replace(START, "")]);
  return x[0][0] === y[0][0] || x[1] === y[1] ? 0.6 : 1.1;
};

/**
 * Finds the syllables of the sentence among those that were recognized, which
 * may be written with other characters. Gives the index of each, or -1.
 */
export function align(wanted, heard) {
  const cost = Array.from({ length: wanted.length + 1 }, (_, i) => Array.from({ length: heard.length + 1 }, (_, j) => (i ? 0 : j) + (j ? 0 : i)));
  for (let i = 1; i <= wanted.length; i++) {
    for (let j = 1; j <= heard.length; j++) {
      cost[i][j] = Math.min(cost[i - 1][j - 1] + unlike(wanted[i - 1], heard[j - 1]), cost[i - 1][j] + 1, cost[i][j - 1] + 1);
    }
  }
  const found = new Array(wanted.length).fill(-1);
  for (let i = wanted.length, j = heard.length; i && j; ) {
    const price = unlike(wanted[i - 1], heard[j - 1]);
    if (cost[i][j] === cost[i - 1][j - 1] + price) {
      i--;
      j--;
      if (price < 1) found[i] = j;
    } else if (cost[i][j] === cost[i - 1][j] + 1) i--;
    else j--;
  }
  return found;
}

// ---- Comparing a sentence -------------------------------------------------------

const semitones = (hz) => 12 * Math.log2(hz);

function middlePitch(hz) {
  const all = Array.from(hz).filter(Boolean).map(semitones).sort((a, b) => a - b);
  return all.length ? (all[(all.length - 1) >> 1] + all[all.length >> 1]) / 2 : 0;
}

const STEPS = 12; // points of each syllable's curve
const REACHES = 0.45; // seconds that a syllable's curve may last

/**
 * Follows a known sentence through a recording. Gives the pitch curve of each
 * syllable, in semitones from the speaker's middle and null where there is no
 * voice. A syllable that was not recognized has no curve.
 */
export function follow({ samples, characters }, wanted) {
  const places = align(wanted, syllables(characters.map(([character]) => character).join("")));
  const { hz } = pitch(samples);
  const marks = characters.map(([, second]) => Math.round(second * FRAMES));
  const middle = middlePitch(hz);
  return places.map((place) => {
    if (place < 0) return null;
    const from = marks[place];
    return curve(hz.subarray(from, Math.min(marks[place + 1] ?? Infinity, from + REACHES * FRAMES, hz.length)), middle);
  });
}

/** The voiced part of a syllable, stretched to the same number of points for everybody. */
function curve(hz, middle) {
  const first = hz.findIndex(Boolean);
  if (first < 0) return new Array(STEPS).fill(null);
  const part = hz.subarray(first, hz.findLastIndex(Boolean) + 1);
  return Array.from({ length: STEPS }, (_, i) => {
    const h = part[Math.round((i / (STEPS - 1)) * (part.length - 1))];
    return h ? Math.round((semitones(h) - middle) * 10) / 10 : null;
  });
}

const RECENT = 20;
const spoken = new Map(); // how the tutor says the last few sentences

/** Follows the tutor's own voice through a sentence, or resolves null if it is not on this PC. */
function followTutor(sentence, wanted) {
  if (!voices.has("zh")) return null;
  if (!spoken.has(sentence)) {
    if (spoken.size >= RECENT) spoken.delete(spoken.keys().next().value);
    const following = voices.say("zh", sentence, 0.85, () => false).then(async (file) => file && follow(await hearCharacters(slower(file)), wanted));
    spoken.set(sentence, following);
    following.catch(() => spoken.delete(sentence));
  }
  return spoken.get(sentence);
}

/** The samples of a WAV file from `voices.wav`, at the rate that is used here. */
function slower(file) {
  const step = file.readUInt32LE(24) / RATE;
  const count = (file.length - 44) >> 1;
  const at = (i) => file.readInt16LE(44 + 2 * Math.min(i, count - 1));
  const out = Buffer.alloc(Math.floor(count / step) * 2);
  for (let i = 0; i < out.length / 2; i++) {
    const place = i * step;
    const before = Math.floor(place);
    out.writeInt16LE(Math.round(at(before) + (at(before + 1) - at(before)) * (place - before)), i * 2);
  }
  return out;
}

/**
 * The curves of a recording of a known sentence, beside the tutor's. Without the
 * tutor's voice there is nothing to compare with: in a real sentence even a right
 * tone is far from its shape in a textbook. `spoken` tells whether there is.
 */
export async function compare(recording, sentence) {
  const wanted = syllables(sentence);
  const own = follow(await hearCharacters(recording), wanted);
  const tutor = await Promise.resolve(followTutor(sentence, wanted)).catch((error) => console.error("The tutor's tones:", error));
  return {
    spoken: Boolean(tutor),
    syllables: wanted.map(({ text, pinyin, tone }, i) => ({ text, pinyin, tone, own: own[i], model: tutor?.[i] ?? null })),
  };
}
