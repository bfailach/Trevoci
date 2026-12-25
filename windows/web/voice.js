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
  "failed-here": "Listening on this PC failed. Close Trevoci, wait a minute and start it again. You can still type.",
  "not-allowed": "Trevoci may not use the microphone. Click the icon at the left of the address or title bar and allow it.",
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

/** The name of the tutors' voices that run on this PC. */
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

let turn = 0;
let silence = () => {}; // stops whatever is sounding now
let making = null;

export function stopSpeaking() {
  turn++;
  making?.abort();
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
      try {
        if (names[0] === OWN) await playHere(part, id, rate, signal, starts, parts[i + 1]);
        else await playInBrowser(part, browserVoices(id).find((v) => v.name === names[0]), rate, starts);
        i++;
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
      settle(value);
    };
    u.onstart = over(onPlaying);
    u.onend = over(resolve);
    u.onerror = over((event) => reject(new Error(event?.error ?? "the voice failed")));
    silence = over(resolve);
    playInBrowser.current = u; // Chrome forgets utterances that nothing refers to
    speechSynthesis.speak(u);
  });

const askHere = (body, signal) =>
  fetch("/speak", { method: "POST", headers: { "content-type": "application/json", "x-trevoci": "1" }, body: JSON.stringify(body), signal });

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
  try {
    await new Promise((resolve, reject) => {
      player.onplaying = onPlaying;
      player.onended = resolve;
      player.onerror = () => reject(new Error("the sound could not be played"));
      silence = () => {
        player.pause();
        resolve();
      };
      player.play().catch(reject);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
