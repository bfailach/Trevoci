// The tutors' voices, which run on this PC. The voice models are downloaded
// once, from the releases of the speech library, sherpa-onnx, and checked
// against the checksums below.

import { createHash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Worker } from "node:worker_threads";
import { cpus } from "node:os";

const RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/";

const MODELS = [
  { name: "french", url: RELEASES + "vits-piper-fr_FR-upmc-medium.tar.bz2", size: 80422639, sum: "e9830a331a16f6cc5ef3116a287065e015d3495c3f56b974889a266da7f89a7f" },
  { name: "kokoro", url: RELEASES + "kokoro-multi-lang-v1_0.tar.bz2", size: 349886476, sum: "60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4" },
];

const kokoro = (settings) => ({
  kokoro: { model: "kokoro/model.onnx", voices: "kokoro/voices.bin", tokens: "kokoro/tokens.txt", dataDir: "kokoro/espeak-ng-data", ...settings },
});

const TUTORS = {
  it: { speaker: 35, model: kokoro({ lang: "it" }) },
  fr: { speaker: 1, model: { vits: { model: "french/fr_FR-upmc-medium.onnx", tokens: "french/tokens.txt", dataDir: "french/espeak-ng-data" } } },
  zh: {
    speaker: 47,
    model: kokoro({ lexicon: "kokoro/lexicon-us-en.txt,kokoro/lexicon-zh.txt" }),
    rules: "kokoro/date-zh.fst,kokoro/number-zh.fst,kokoro/phone-zh.fst",
  },
};

let folder;
export let speech; // the speech library, or undefined if it does not load here

/** The folder becomes the working folder, because the library cannot open paths with accents in them. */
export async function prepare(path) {
  folder = path;
  await mkdir(folder, { recursive: true });
  process.chdir(folder);
  try {
    speech = (await import("sherpa-onnx-node")).default;
  } catch (error) {
    console.error("The tutors' own voices are not available:", error.message);
  }
}

export const installed = ({ name }) => existsSync(join(folder, name));

/** "ready", "missing" or "unavailable". */
export const state = () => (!speech ? "unavailable" : MODELS.every(installed) ? "ready" : "missing");

export const has = (language) => Object.hasOwn(TUTORS, language) && state() === "ready";

// ---- Download ------------------------------------------------------------------

let installing = false;

export async function install(report, signal, models = MODELS) {
  if (installing) return report({ error: "another download is still running" });
  installing = true;
  try {
    const progress = (model, completed) => report({ digest: model.name, total: model.size, completed });
    for (const model of models) progress(model, installed(model) ? model.size : 0);
    for (const model of models) {
      if (!installed(model)) await fetchModel(model, model.url, (done) => progress(model, done), signal);
    }
  } finally {
    installing = false;
  }
}

export async function fetchModel({ name, sum }, url, onProgress, signal) {
  const archive = join(folder, `${name}.tar.bz2`);
  const partial = join(folder, `${name}.part`);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const hash = createHash("sha256");
  let done = 0;
  let shown = 0;
  await pipeline(
    Readable.fromWeb(response.body),
    async function* (parts) {
      for await (const part of parts) {
        hash.update(part);
        done += part.length;
        if (Date.now() - shown > 300) {
          shown = Date.now();
          onProgress(done);
        }
        yield part;
      }
    },
    createWriteStream(archive),
    { signal },
  );
  onProgress(done);
  const got = hash.digest("hex");
  try {
    if (got !== sum) throw new Error(`${url}: unexpected contents, checksum ${got}`);
    // Unpack beside the final place, and move there only once complete.
    await rm(partial, { recursive: true, force: true });
    await unpack(archive, partial);
    await rename(partial, join(folder, name));
  } finally {
    await rm(archive, { force: true });
  }
}

/** In a thread of its own, because it keeps a processor busy for about a minute. */
const unpack = (archive, to) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL("unpack.mjs", import.meta.url), { workerData: { archive, to } });
    worker.on("error", reject);
    worker.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("unpacking stopped"))));
  });

// ---- Speaking --------------------------------------------------------------------

const engines = {};

const engineFor = (language) =>
  (engines[language] ??= speech.OfflineTts.createAsync({
    // Leave half of the processor for the browser and the language model.
    model: { ...TUTORS[language].model, numThreads: Math.min(Math.max(cpus().length >> 1, 1), 8), provider: "cpu" },
    maxNumSentences: 1,
    ruleFsts: TUTORS[language].rules ?? "",
  }).catch((error) => {
    delete engines[language];
    throw error;
  }));

let turn = Promise.resolve();

/** Resolves a WAV file, or null if there was nothing to say or nobody is waiting any more. */
export function say(language, text, speed, isGone) {
  const mine = turn.then(async () => {
    if (isGone()) return null;
    const engine = await engineFor(language);
    if (!text || isGone()) return null;
    const { samples, sampleRate } = await engine.generateAsync({
      text,
      sid: TUTORS[language].speaker,
      speed: Math.min(Math.max(speed, 0.5), 1.5),
      enableExternalBuffer: false,
    });
    if (!samples.length) throw new Error("the voice produced nothing");
    return wav(samples, sampleRate);
  });
  turn = mine.catch(() => {});
  return mine;
}

export function wav(samples, rate) {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write("RIFF", 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20); // plain samples
  file.writeUInt16LE(1, 22); // mono
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => file.writeInt16LE(Math.trunc(Math.min(Math.max(s, -1), 1) * 32767), 44 + i * 2));
  return file;
}
