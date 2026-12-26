// Speech in, through the browser's own service or a recognizer that
// runs on this PC, and speech out, through the
// browser's natural voices or, failing those, voices that run on this PC.

import { LANGUAGES } from "./languages.js";
import { takeDown, writeDown } from "./microphone.js";

const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const canListen = Boolean(Recognition);


const ERRORS = {
  "no-speech": "I heard nothing. Try again.",
  "audio-capture": "No microphone was found. Check it in Windows Settings, Sound.",
  "in-use": "Another program is using the microphone. Close it and try again.",
  "failed-here": "Listening on this PC failed. Close Orbish, wait a minute and start it again. You can still type.",
  "not-allowed": "Orbish may not use the microphone. Click the icon at the left of the address or title bar and allow it.",
  "service-not-allowed": "This browser does not recognize speech here. Choose the other browser in Settings.",
  network: "The browser's speech recognition needs the internet. You can still type.",
  "language-not-supported": "This browser does not recognize this language. Choose the other browser in Settings.",
};

let session = null; // { stop, abort } while listening
let here = {}; // "ready" for each language that is recognized on this PC
export const useOwnHearing = (states) => (here = states);
const hearsHere = (id) => here[id] === "ready";

/** How the last attempt to listen ended, for the performance report. */
export let lastListening = "";

/** Loads the recognizer on this PC ahead of the first answer, if it is the one in use. */
export function prepareListening(id) {
  if (hearsHere(id)) writeDown(id, new Blob()).catch((error) => console.warn(error));
}

/**
 * Records one utterance, which ends `pause` milliseconds after the last word.
 * handlers: onListening, onPartial(text), onHeard(text, recording), onError(message).
 * Only a recognizer on this PC gives the recording.
 */
export function listen(id, pause, handlers) {
  stopSpeaking();
  cancelListening();
  const [name, start] = hearsHere(id) ? ["on this PC", listenHere] : ["by the browser", listenInBrowser];
  const mine = {};
  const ifMine = (act) => (value) => session === mine && act(value);
  session = mine;
  start(id, pause, mine, {
    onListening: ifMine(handlers.onListening),
    onPartial: ifMine(handlers.onPartial),
    onEnd: (heard, problem, recording) => {
      if (session !== mine) return;
      session = null;
      lastListening = `${id}, ${name}: ${heard ? "understood" : problem}`;
      if (heard) handlers.onHeard(heard, recording);
      else handlers.onError(ERRORS[problem] ?? `Speech recognition stopped (${problem}). Try again.`);
    },
  });
}

function listenInBrowser(id, pause, mine, { onListening, onPartial, onEnd }) {
  const recognition = new Recognition();
  mine.stop = () => recognition.stop();
  mine.abort = () => recognition.abort();
  let heard = "";
  let problem = "no-speech";
  let ending;

  recognition.lang = LANGUAGES[id].speech;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onstart = onListening;
  recognition.onresult = (event) => {
    heard = Array.from(event.results, (r) => r[0].transcript.trim()).join(id === "zh" ? "" : " ").trim();
    onPartial(heard);
    clearTimeout(ending);
    ending = setTimeout(() => recognition.stop(), pause);
  };
  recognition.onerror = (event) => (problem = event.error);
  recognition.onend = () => {
    clearTimeout(ending);
    onEnd(heard, problem);
  };
  recognition.start();
}

const MICROPHONE = { NotAllowedError: "not-allowed", NotFoundError: "audio-capture", NotReadableError: "in-use" };

function listenHere(id, pause, mine, { onListening, onPartial, onEnd }) {
  const cancel = new AbortController();
  const finish = new AbortController();
  mine.stop = () => finish.abort();
  mine.abort = () => cancel.abort();
  takeDown(id, pause, { cancel: cancel.signal, finish: finish.signal, onListening, onPartial }).then(
    ({ text, recording }) => onEnd(text, "no-speech", recording),
    (error) => {
      if (!cancel.signal.aborted) console.warn(error);
      onEnd("", MICROPHONE[error.name] ?? "failed-here");
    },
  );
}

export const finishListening = () => session?.stop();

export function cancelListening() {
  const old = session;
  session = null;
  old?.abort();
}

export const isListening = () => session !== null;

// ---- Speaking ----------------------------------------------------------------

const normal = (tag) => tag.replace("_", "-").toLowerCase();

// Edge's "Natural" voices sound the most human. They run on Microsoft's servers,
// free and without a key. These suit the tutors best, in this order.
const isNatural = (v) => /natural/i.test(v.name) && !/undefined/i.test(v.name);
const SUITED = { it: ["Isabella", "Elsa"], fr: ["Remy", "Henri"], zh: ["Xiaoxiao", "Xiaoyi"] };

/** What stands for the tutors' voices on this PC in the saved settings: the app's first name. */
export const OWN = "Trevoci";
let own = false;
export const useOwnVoices = (ready) => (own = ready);

function browserVoices(id) {
  const suited = (v) => (SUITED[id].findIndex((name) => v.name.includes(name)) + 1 || 9);
  const rank = (v) => (isNatural(v) ? suited(v) : /google/i.test(v.name) ? 10 : 11);
  return speechSynthesis
    .getVoices()
    .filter((v) => normal(v.lang ?? "") === normal(LANGUAGES[id].speech) && !/undefined/i.test(v.name))
    .sort((a, b) => rank(a) - rank(b));
}

/** The names of the voices for a language, best first. */
export function voiceNames(id) {
  const all = browserVoices(id);
  return [...all.filter(isNatural).map((v) => v.name), ...(own ? [OWN] : []), ...all.filter((v) => !isNatural(v)).map((v) => v.name)];
}

/** Whether this browser has a natural voice for every language. */
export async function hasNaturalVoices() {
  await loaded;
  return Object.keys(LANGUAGES).every((id) => browserVoices(id).some(isNatural));
}

/** Calls back whenever the browser's list of voices changes; it loads late. */
export const onVoices = (update) => speechSynthesis.addEventListener("voiceschanged", update);

// A browser's first list is always empty: asking for it is what loads the voices.
const LOADING = 3000;
const loaded = new Promise((resolve) => {
  if (speechSynthesis.getVoices().length) return resolve();
  speechSynthesis.addEventListener("voiceschanged", resolve, { once: true });
  setTimeout(resolve, LOADING);
});

/** Loads the tutor's own voice ahead of the first sentence, if it is the one in use. */
export async function prepareVoice(id, voiceName) {
  await loaded;
  if (choices(id, voiceName)[0] === OWN) askHere({ language: id, text: "" }).catch((error) => console.warn(error));
}

const sentences = (text) => text.match(/[^.!?。！？…]+[.!?。！？…]*["'”’»]?\s*/g) ?? [text];

/**
 * Splits text into parts to be spoken one after another, so that the first can
 * be heard while the rest is prepared. A very short sentence, such as a
 * greeting, joins the next: alone it sounds clipped. While the text is still
 * arriving, only the parts that can no longer change are returned.
 */
export function phrases(text, complete = true) {
  const all = sentences(text);
  if (!complete) all.pop();
  const parts = [];
  let short = "";
  for (const sentence of all) {
    short += sentence;
    if (short.trim().length < (/\p{Script=Han}/u.test(short) ? 5 : 10)) continue;
    parts.push(short);
    short = "";
  }
  if (complete && short.trim()) parts.length ? (parts[parts.length - 1] += short) : parts.push(short);
  return parts;
}

// How long a browser voice's utterance may be, in letters. Longer ones are cut off by some voices.
const LONGEST = 180;

/** How many parts from `from` on fit into one utterance. Spoken together they have no gaps between them. */
export function together(parts, from) {
  const weight = (text) => text.length * (/\p{Script=Han}/u.test(text) ? 3 : 1);
  let count = 1;
  for (let size = weight(parts[from]); from + count < parts.length; count++) {
    size += weight(parts[from + count]);
    if (size > LONGEST) break;
  }
  return count;
}

// ---- The mouth ---------------------------------------------------------------

let shape = null; // tells how far the mouth is open while a voice sounds

/** How far the tutor's mouth is open now, from 0 to 1. */
export const openness = () => (shape ? Math.min(1, Math.max(0, shape())) : 0);

/** Follows the loudness of a WAV file that `player` plays. */
export function loudness(file, player) {
  const FRAME = 0.02;
  const view = new DataView(file);
  const rate = view.getUint32(24, true);
  const step = Math.round(rate * FRAME);
  const loud = [];
  for (let at = 44; at + 2 * step <= view.byteLength; at += 2 * step) {
    let sum = 0;
    for (let i = 0; i < step; i++) sum += view.getInt16(at + 2 * i, true) ** 2;
    loud.push(Math.sqrt(sum / step));
  }
  const full = [...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.95)] || 1;
  return () => (loud[Math.floor(player.currentTime / FRAME)] ?? 0) / full;
}

/**
 * A browser voice does not give its sound, but the natural ones tell when each
 * word begins. Until the first word is told, the mouth moves in a likely rhythm.
 */
function rhythm(rate) {
  const began = performance.now();
  const syllable = 0.2 / rate;
  let word = null; // { at, syllables }
  const move = () => {
    if (!word) {
      const t = ((performance.now() - began) / 1000) * rate;
      return Math.sin(2 * Math.PI * 0.45 * t + 1) < -0.93 ? 0 : 0.5 + 0.5 * Math.sin(2 * Math.PI * 4.4 * t + 1.4 * Math.sin(3.1 * t));
    }
    const at = (performance.now() - word.at) / 1000 / syllable;
    if (at >= word.syllables) return 0;
    // Every syllable opens the mouth, the first of a word the most.
    return 0.2 + 0.8 * Math.sin(Math.PI * (at % 1)) * (at < 1 ? 1 : 0.75);
  };
  const onWord = (text) => {
    const count = /\p{Script=Han}/u.test(text) ? text.length : (text.match(/[aeiouyàâæèéêëìîïòôœùûü]+/gi)?.length ?? 1);
    word = { at: performance.now(), syllables: Math.max(1, count) };
  };
  return { move, onWord };
}

let turn = 0;
let silence = () => {}; // stops whatever is sounding now
let making = null;

export function stopSpeaking() {
  turn++;
  making?.abort();
  shape = null;
  speechSynthesis.cancel();
  silence();
}

/** The voices to try, in order: the chosen one, then the best of the others. */
function choices(id, voiceName) {
  const names = voiceNames(id);
  return names.includes(voiceName) ? [voiceName, ...names.filter((name) => name !== voiceName)] : names;
}

/** Speaks a whole text. Resolves as `startSpeaking` does. */
export function speak(text, id, options) {
  const speech = startSpeaking(id, options);
  speech.update(text, true);
  return speech.result;
}

/**
 * Speaks a text that may still be arriving. Call `update` with all of the text
 * so far. `result` resolves "done", "stopped", "failed" or "missing" (no voice
 * for the language).
 */
export function startSpeaking(id, { rate, voiceName, onStart = () => {} }) {
  stopSpeaking();
  const mine = turn;
  const { signal } = (making = new AbortController());
  const parts = [];
  let taken = 0;
  let complete = false;
  let wake = () => {};

  const update = (text, isComplete = false) => {
    if (complete || turn !== mine) return;
    for (const part of phrases(text.slice(taken), isComplete)) {
      parts.push(part);
      taken += part.length;
    }
    complete = isComplete;
    wake();
  };
  /** Waits for a part to be known. Resolves undefined after the last. */
  const partAt = async (i) => {
    while (i >= parts.length && !complete && turn === mine) await new Promise((resolve) => (wake = resolve));
    return parts[i];
  };
  signal.addEventListener("abort", () => wake());

  let started = false;
  const starts = () => {
    if (started || turn !== mine) return;
    started = true;
    onStart();
  };

  const run = async () => {
    await loaded;
    const names = choices(id, voiceName);
    if (!names.length) return "missing";
    for (let i = 0; ; ) {
      const part = await partAt(i);
      if (turn !== mine) return "stopped";
      if (part === undefined) return "done";
      let count = 1;
      try {
        if (names[0] === OWN) await playHere(part, id, rate, signal, starts, parts[i + 1]);
        else {
          count = together(parts, i);
          await playInBrowser(parts.slice(i, i + count).join(""), browserVoices(id).find((v) => v.name === names[0]), rate, starts);
        }
        i += count;
      } catch (error) {
        if (turn !== mine) return "stopped";
        // An online voice fails without the internet, so carry on with the next.
        console.warn(names[0], error);
        names.shift();
        if (!names.length) return "failed";
      }
      if (turn !== mine) return "stopped";
    }
  };
  return { update, result: run() };
}

// How long a browser voice may take before it makes a sound.
const PATIENCE = 6000;

const playInBrowser = (text, voice, rate, onPlaying) =>
  new Promise((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    const late = setTimeout(() => {
      speechSynthesis.cancel();
      reject(new Error("the voice did not start"));
    }, PATIENCE);
    const over = (settle) => (value) => {
      clearTimeout(late);
      shape = null;
      settle(value);
    };
    u.onstart = () => {
      clearTimeout(late);
      const { move, onWord } = rhythm(rate);
      shape = move;
      u.onboundary = (event) => event.name === "word" && onWord(text.substr(event.charIndex, event.charLength || text.slice(event.charIndex).search(/\s|$/)));
      onPlaying();
    };
    u.onend = over(resolve);
    u.onerror = over((event) => reject(new Error(event?.error ?? "the voice failed")));
    silence = over(resolve);
    playInBrowser.current = u; // Chrome forgets utterances that nothing refers to
    speechSynthesis.speak(u);
  });

const askHere = (body, signal) =>
  fetch("/speak", { method: "POST", headers: { "content-type": "application/json", "x-orbish": "1" }, body: JSON.stringify(body), signal });

let ahead = null; // { key, sound }: the next part, prepared while this one plays

async function playHere(text, id, rate, signal, onPlaying, following) {
  const make = async (part) => {
    const response = await askHere({ language: id, text: part, speed: rate }, signal);
    if (!response.ok) throw new Error(`speaking failed: ${response.status}`);
    return response.blob();
  };
  const key = (part) => JSON.stringify([id, rate, part]);
  const sound = await (ahead?.key === key(text) ? ahead.sound : make(text));
  ahead = null;
  if (signal.aborted) return;
  if (following) {
    ahead = { key: key(following), sound: make(following) };
    ahead.sound.catch(() => {}); // reported when it is awaited
  }
  const url = URL.createObjectURL(sound);
  const player = new Audio(url);
  const move = await sound.arrayBuffer().then((file) => loudness(file, player)).catch(() => rhythm(rate).move);
  if (signal.aborted) return URL.revokeObjectURL(url);
  try {
    await new Promise((resolve, reject) => {
      player.onplaying = () => {
        shape = move;
        onPlaying();
      };
      player.onended = resolve;
      player.onerror = () => reject(new Error("the sound could not be played"));
      silence = () => {
        player.pause();
        resolve();
      };
      player.play().catch(reject);
    });
  } finally {
    if (shape === move) shape = null;
    URL.revokeObjectURL(url);
  }
}
