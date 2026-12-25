// Recognizes speech on this PC, so that it does not depend on the browser's
// online service. One model finds the speech in a recording, because those that
// write it down invent words when they are given silence.

import { copyFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as voices from "./voices.mjs";

const RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/";

const CHINESE = {
  name: "hearing",
  url: RELEASES + "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
  size: 163002883,
  sum: "7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e",
  settings: {
    // Numbers stay in characters, as the tutor writes them.
    senseVoice: { model: "hearing/model.int8.onnx", language: "zh", useInverseTextNormalization: 0 },
    tokens: "hearing/tokens.txt",
  },
};
// Knows 25 European languages and cannot be told which one it hears.
const EUROPEAN = {
  name: "hearing-european",
  url: RELEASES + "sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8.tar.bz2",
  size: 487805035,
  sum: "daf0c8a415d98707b4d0815387d9fce02449725710f7447062578a5dd823d50b",
  settings: {
    transducer: { encoder: "hearing-european/encoder.int8.onnx", decoder: "hearing-european/decoder.int8.onnx", joiner: "hearing-european/joiner.int8.onnx" },
    tokens: "hearing-european/tokens.txt",
    modelType: "nemo_transducer",
  },
};
const MODELS = { it: EUROPEAN, fr: EUROPEAN, zh: CHINESE };
const DETECTOR = "silero_vad.onnx";

const RATE = 16000; // samples a second
const WINDOW = 512; // the detector takes samples in portions of this size
const BEFORE = 0.3 * RATE; // kept before the first speech found, which is noticed late
const AFTER = 0.3 * RATE;

/** Call after `voices.prepare`, which chooses the working folder. */
export const prepare = (folder) => copyFile(fileURLToPath(new URL(DETECTOR, import.meta.url)), join(folder, DETECTOR));

export const knows = (language) => Object.hasOwn(MODELS, language);

/** "ready", "missing" or "unavailable", for each language. */
export const states = () =>
  Object.fromEntries(Object.entries(MODELS).map(([language, model]) => [language, !voices.speech ? "unavailable" : voices.installed(model) ? "ready" : "missing"]));

export const install = (language, report, signal) => voices.install(report, signal, [MODELS[language]]);

let detector;
let recognizer; // a promise of the one in use; the other is let go, to save memory
let loaded;

function recognizerFor(language) {
  const model = MODELS[language];
  if (loaded === model) return recognizer;
  loaded = model;
  const mine = voices.speech.OfflineRecognizer.createAsync({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { ...model.settings, numThreads: Math.min(Math.max(cpus().length >> 1, 1), 4), provider: "cpu" },
  });
  recognizer = mine;
  mine.catch(() => {
    if (recognizer === mine) loaded = undefined;
  });
  return mine;
}

const makeDetector = () =>
  new voices.speech.Vad({
    sileroVad: { model: DETECTOR, threshold: 0.5, minSpeechDuration: 0.1, minSilenceDuration: 0.1, windowSize: WINDOW, maxSpeechDuration: 120 },
    sampleRate: RATE,
    numThreads: 1,
    provider: "cpu",
  }, 120);

/** Where speech begins and ends in a recording, in samples, or null if there is none. */
function findSpeech(samples) {
  detector ??= makeDetector();
  detector.reset();
  let first = -1;
  let last = -1;
  for (let at = 0; at + WINDOW <= samples.length; at += WINDOW) {
    detector.acceptWaveform(samples.subarray(at, at + WINDOW));
    if (!detector.isDetected()) continue;
    if (first < 0) first = at;
    last = at + WINDOW;
  }
  detector.clear();
  return first < 0 ? null : [first, last];
}

const samplesOf = (recording) => Float32Array.from({ length: recording.length >> 1 }, (_, i) => recording.readInt16LE(i * 2) / 32768);

/** What the recognizer makes of the speech in some sound, and where it lies: `from` and `to`, in samples. Null without speech. */
async function recognize(samples, language) {
  const recognizer = await recognizerFor(language);
  const speech = findSpeech(samples);
  if (!speech) return null;
  const from = Math.max(speech[0] - BEFORE, 0);
  const stream = recognizer.createStream();
  stream.acceptWaveform({ samples: samples.slice(from, speech[1] + AFTER), sampleRate: RATE });
  return { ...(await recognizer.decodeAsync(stream)), from, to: speech[1] };
}

/**
 * Writes down a recording: 16-bit samples, 16000 a second. `silence` is how many
 * milliseconds have passed since the last speech. An empty recording only loads
 * the model.
 */
export async function hear(recording, language) {
  const samples = samplesOf(recording);
  const heard = await recognize(samples, language);
  if (!heard) return { text: "", silence: 0 };
  return { text: isForeign(heard.text, language) ? "" : heard.text.trim(), silence: Math.round(((samples.length - heard.to) / RATE) * 1000) };
}

/** The Chinese characters in a recording, as [character, second], beside its sound from just before the first to just after the last. */
export async function hearCharacters(recording) {
  const samples = samplesOf(recording);
  const heard = await recognize(samples, "zh");
  if (!heard) return { samples: new Float32Array(0), characters: [] };
  const characters = heard.tokens.flatMap((token, i) => (token.match(/\p{Script=Han}/gu) ?? []).map((character) => [character, heard.timestamps[i]]));
  return { samples: samples.slice(heard.from, heard.to + AFTER), characters };
}

// A short, unclear word can come out in another alphabet. With more to go on, the same speech usually does not.
export const isForeign = (text, language) => language !== "zh" && /[^\P{L}\p{Script=Latin}]/u.test(text);
