// Checks the tones of spoken Mandarin: follows the pitch of the voice, finds
// where each syllable of a known sentence was said, and has a small network,
// trained on native speakers, say which tone each one sounds like. The network
// hears only pitch, loudness and timing, never which syllable or word it is.

import { readFileSync } from "node:fs";
import { pinyin } from "pinyin-pro";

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
 * a third tone before another becomes a second. `tones` holds every tone that
 * is right there, 5 being the neutral one.
 */
export function syllables(text) {
  const all = [];
  let joined = false; // no punctuation since the last syllable
  for (const { origin, pinyin: spoken, isZh, num } of pinyin(text, { type: "all" })) {
    if (!isZh) {
      if (origin.trim()) joined = false;
      continue;
    }
    all.push({ text: origin, pinyin: spoken, base: plain(spoken), tones: [num || 5], joined });
    joined = true;
  }
  const lexical = pinyin(text, { type: "all", toneSandhi: false }).filter((s) => s.isZh);
  all.forEach((s, i) => {
    const next = all[i + 1];
    if (s.tones[0] === 3 && next?.joined && lexical[i + 1].num === 3) s.tones = [2, 3];
    // Many syllables may be said with or without their full tone.
    if (s.tones[0] === 5) s.tones = [...new Set([5, ...readings(s.text)])];
  });
  return all;
}

const plain = (spoken) => spoken.normalize("NFD").replace(/[\u0300\u0301\u0304\u030c]/g, "").normalize("NFC");
const readings = (character) => pinyin(character, { type: "all", multiple: true }).map((s) => s.num || 5);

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

// ---- Judging -------------------------------------------------------------------

const CHANNELS = 48;
const REACH = [1, 2, 4, 8, 1]; // how far apart each layer of the network looks
const INPUTS = 5;
const LATER = 6; // frames from the recognizer's mark to where the answer is read
const MARGIN = 10;

/** What the network is given: pitch around the speaker's middle, voice, clearness, loudness and where syllables are. */
export function features({ hz, clear, level }, marks) {
  const count = hz.length + 2 * MARGIN;
  const input = Array.from({ length: INPUTS }, () => new Float32Array(count));
  const middle = middlePitch(hz);
  const loudest = level.reduce((a, b) => Math.max(a, b), -Infinity);
  input[3].fill(-1);
  hz.forEach((h, i) => {
    const at = i + MARGIN;
    input[0][at] = h && (semitones(h) - middle) / 5;
    input[1][at] = h ? 1 : 0;
    input[2][at] = clear[i];
    input[3][at] = Math.max((level[i] - loudest) / 20, -2) + 1;
  });
  for (const mark of marks) input[4].fill(1, mark + MARGIN, Math.min(mark + 6, hz.length) + MARGIN);
  return input;
}

const semitones = (hz) => 12 * Math.log2(hz);

function middlePitch(hz) {
  const all = Array.from(hz).filter(Boolean).map(semitones).sort((a, b) => a - b);
  return all.length ? (all[(all.length - 1) >> 1] + all[all.length >> 1]) / 2 : 0;
}

/** Reads the weights: for each layer the kernel (outputs, inputs, width), then the offsets. */
export function readNetwork(file) {
  const numbers = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  let at = 0;
  const layer = (inputs, outputs, width, reach, stride = 1) => {
    const kernel = numbers.subarray(at, (at += inputs * outputs * width));
    const offsets = numbers.subarray(at, (at += outputs));
    return { inputs, outputs, width, reach, stride, kernel, offsets };
  };
  const layers = [layer(INPUTS, CHANNELS, 5, 1, 2), ...REACH.map((reach) => layer(CHANNELS, CHANNELS, 5, reach)), layer(CHANNELS, 5, 1, 1)];
  if (at !== numbers.length) throw new Error("the tone network has an unexpected size");
  return layers;
}

function apply({ inputs, outputs, width, reach, stride, kernel, offsets }, input) {
  const count = Math.ceil(input[0].length / stride);
  return Array.from({ length: outputs }, (_, o) => {
    const out = new Float32Array(count).fill(offsets[o]);
    for (let i = 0; i < inputs; i++) {
      for (let w = 0; w < width; w++) {
        const weight = kernel[(o * inputs + i) * width + w];
        const shift = (w - (width >> 1)) * reach;
        const from = input[i];
        for (let t = 0; t < count; t++) {
          const at = t * stride + shift;
          if (at >= 0 && at < from.length) out[t] += weight * from[at];
        }
      }
    }
    return out;
  });
}

/** For each mark, the likelihood of the tones 1 to 4 and the neutral one. */
export function likelihoods(network, sound, marks) {
  let x = features(sound, marks);
  network.forEach((layer, n) => {
    const y = apply(layer, x);
    if (n === network.length - 1) return (x = y);
    x = y.map((channel, c) => channel.map((v, t) => Math.max(v, 0) + (n ? x[c][t] : 0)));
  });
  return marks.map((mark) => {
    const at = Math.min((mark + MARGIN + LATER) >> 1, x[0].length - 1); // the first layer halves the rate
    const powers = x.map((channel) => Math.exp(channel[at]));
    const sum = powers.reduce((a, b) => a + b);
    return powers.map((p) => p / sum);
  });
}

// ---- Checking a sentence ---------------------------------------------------------

let network;
const load = () => (network ??= readNetwork(readFileSync(new URL("tones.bin", import.meta.url))));

const STEPS = 12; // points of each syllable's curve
const REACHES = 0.45; // seconds that a syllable's curve may last

/**
 * Follows a known sentence through a recording. Gives, for each syllable, the
 * likelihoods of the tones and the curve of the pitch, in semitones from the
 * speaker's middle and null where there is no voice. A syllable that was not
 * recognized has neither.
 */
export function follow({ samples, characters }, wanted) {
  const heard = syllables(characters.map(([character]) => character).join(""));
  const places = align(wanted, heard);
  const sound = pitch(samples);
  const marks = characters.map(([, second]) => Math.round(second * FRAMES));
  const said = characters.length ? likelihoods(load(), sound, marks) : [];
  const middle = middlePitch(sound.hz);
  return places.map((place) => {
    if (place < 0) return null;
    const from = marks[place];
    const to = Math.min(marks[place + 1] ?? Infinity, from + REACHES * FRAMES, sound.hz.length);
    return { said: said[place], curve: curve(sound.hz.subarray(from, to), middle) };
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
