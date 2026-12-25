// Recognizes spoken Mandarin on this PC, so that it does not depend on the
// browser's online service. One model finds the speech in a recording, because
// the other, which writes it down, invents words when it is given silence.

import { copyFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as voices from "./voices.mjs";

const MODEL = {
  name: "hearing",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
  size: 163002883,
  sum: "7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e",
};
const DETECTOR = "silero_vad.onnx";

const RATE = 16000; // samples a second
const WINDOW = 512; // the detector takes samples in portions of this size
const BEFORE = 0.3 * RATE; // kept before the first speech found, which is noticed late
const AFTER = 0.3 * RATE;

/** Call after `voices.prepare`, which chooses the working folder. */
export const prepare = (folder) => copyFile(fileURLToPath(new URL(DETECTOR, import.meta.url)), join(folder, DETECTOR));

/** "ready", "missing" or "unavailable". */
export const state = () => (!voices.speech ? "unavailable" : voices.installed(MODEL) ? "ready" : "missing");

export const install = (report, signal) => voices.install(report, signal, [MODEL]);

let engines;

const load = () =>
  (engines ??= (async () => {
    const recognizer = await voices.speech.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: RATE, featureDim: 80 },
      modelConfig: {
        // Numbers stay in characters, as the tutor writes them.
        senseVoice: { model: "hearing/model.int8.onnx", language: "zh", useInverseTextNormalization: 0 },
        tokens: "hearing/tokens.txt",
        numThreads: Math.min(Math.max(cpus().length >> 1, 1), 4),
        provider: "cpu",
      },
    });
    const detector = new voices.speech.Vad({
      sileroVad: { model: DETECTOR, threshold: 0.5, minSpeechDuration: 0.1, minSilenceDuration: 0.1, windowSize: WINDOW, maxSpeechDuration: 120 },
      sampleRate: RATE,
      numThreads: 1,
      provider: "cpu",
    }, 120);
    return { recognizer, detector };
  })().catch((error) => {
    engines = undefined;
    throw error;
  }));

/** Where speech begins and ends in a recording, in samples, or null if there is none. */
function findSpeech(detector, samples) {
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

/**
 * Writes down a recording: 16-bit samples, 16000 a second. `silence` is how many
 * milliseconds have passed since the last speech. An empty recording only loads
 * the models.
 */
export async function hear(recording) {
  const { recognizer, detector } = await load();
  const samples = Float32Array.from({ length: recording.length >> 1 }, (_, i) => recording.readInt16LE(i * 2) / 32768);
  const speech = findSpeech(detector, samples);
  if (!speech) return { text: "", silence: 0 };
  const stream = recognizer.createStream();
  stream.acceptWaveform({ samples: samples.slice(Math.max(speech[0] - BEFORE, 0), speech[1] + AFTER), sampleRate: RATE });
  const { text } = await recognizer.decodeAsync(stream);
  return { text: text.trim(), silence: Math.round(((samples.length - speech[1]) / RATE) * 1000) };
}
