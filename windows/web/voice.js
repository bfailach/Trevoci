// Speech in, through the browser's own service, and speech out, through the
// voices that Trevoci runs on this PC or, failing those, the browser's.

import { LANGUAGES } from "./languages.js";

const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const canListen = Boolean(Recognition);

// Learners pause mid-sentence, so wait this long after the last word.
const SILENCE = 2200;

const ERRORS = {
  "no-speech": "I heard nothing. Try again.",
  "audio-capture": "No microphone was found. Check it in Windows Settings, Sound.",
  "not-allowed": "Trevoci may not use the microphone. Click the icon at the left of the address or title bar and allow it.",
  "service-not-allowed": "This browser does not allow speech recognition here. Try Chrome.",
  network: "The browser's speech recognition needs the internet. You can still type.",
  "language-not-supported": "This browser cannot recognize this language. Try Chrome.",
};

let session = null;

/** handlers: onListening, onPartial(text), onHeard(text), onError(message) */
export function listen(language, handlers) {
  stopSpeaking();
  cancelListening();
  const recognition = new Recognition();
  const mine = (session = { recognition });
  let heard = "";
  let problem = "no-speech";
  let silence;

  recognition.lang = language;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onstart = () => session === mine && handlers.onListening();
  recognition.onresult = (event) => {
    if (session !== mine) return;
    const joint = language.startsWith("zh") ? "" : " ";
    heard = Array.from(event.results, (r) => r[0].transcript.trim()).join(joint).trim();
    handlers.onPartial(heard);
    clearTimeout(silence);
    silence = setTimeout(() => recognition.stop(), SILENCE);
  };
  recognition.onerror = (event) => (problem = event.error);
  recognition.onend = () => {
    clearTimeout(silence);
    if (session !== mine) return;
    session = null;
    if (heard) handlers.onHeard(heard);
    else handlers.onError(ERRORS[problem] ?? "Speech recognition stopped. Try again.");
  };
  recognition.start();
}

export const finishListening = () => session?.recognition.stop();

export function cancelListening() {
  const old = session;
  session = null;
  old?.recognition.abort();
}

export const isListening = () => session !== null;

// ---- Speaking ----------------------------------------------------------------

const normal = (tag) => tag.replace("_", "-").toLowerCase();

// Edge marks its best voices "Natural"; Chrome's own are named "Google".
const rank = (v) => (/natural/i.test(v.name) ? 0 : /google/i.test(v.name) ? 1 : 2);

/** The name of the tutors' own voices, which run on this PC. */
export const OWN = "Trevoci";
let own = false;
export const useOwnVoices = (ready) => (own = ready);

/** The names of the voices for a language, best first. */
export const voiceNames = (id) => [...(own ? [OWN] : []), ...browserVoices(id).map((v) => v.name)];

const browserVoices = (id) =>
  speechSynthesis
    .getVoices()
    .filter((v) => normal(v.lang) === normal(LANGUAGES[id].speech))
    .sort((a, b) => rank(a) - rank(b));

/** Calls back whenever the browser's list of voices changes; it loads late. */
export const onVoices = (update) => speechSynthesis.addEventListener("voiceschanged", update);

let turn = 0;
let settle = null;

// By sentence, because the first can be heard while the next is prepared, and
// because Chrome cuts off its online voices after about 14 seconds.
export const sentences = (text) => text.match(/[^.!?。！？…]+[.!?。！？…]*["'”’»]?\s*/g) ?? [text];

// A browser's first list is always empty: asking for it is what loads the voices.
const LOADING = 3000;
const loaded = new Promise((resolve) => {
  if (speechSynthesis.getVoices().length) return resolve();
  speechSynthesis.addEventListener("voiceschanged", resolve, { once: true });
  setTimeout(resolve, LOADING);
});

/** Resolves "done", "stopped", "failed" or "missing" (no voice for the language). */
export async function speak(text, id, { rate, voiceName, onStart = () => {} }) {
  stopSpeaking();
  const mine = ++turn;
  if (voiceName && voiceName !== OWN) await loaded;
  if (turn !== mine) return "stopped";
  if (own && !browserVoices(id).some((v) => v.name === voiceName)) {
    const result = await speakHere(text, id, rate, mine, onStart);
    if (result !== "failed") return result;
  }
  await loaded;
  if (turn !== mine) return "stopped";
  const available = browserVoices(id);
  const voice = available.find((v) => v.name === voiceName) ?? available[0];
  if (!voice) return "missing";
  return new Promise((resolve) => {
    settle = resolve;
    const queue = sentences(text);
    let started = false;
    const next = () => {
      if (turn !== mine) return;
      const part = queue.shift();
      if (!part) return finish("done");
      const u = new SpeechSynthesisUtterance(part);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = rate;
      u.onstart = () => {
        if (turn !== mine || started) return;
        started = true;
        onStart();
      };
      u.onend = next;
      u.onerror = () => turn === mine && finish("failed");
      speak.current = u; // Chrome forgets utterances that nothing refers to
      speechSynthesis.speak(u);
    };
    next();
  });
}

const ask = (body, signal) =>
  fetch("/speak", { method: "POST", headers: { "content-type": "application/json", "x-trevoci": "1" }, body: JSON.stringify(body), signal });

/** Loads the tutor's voice ahead of the first sentence. */
export function prepareVoice(id) {
  if (own) ask({ language: id, text: "" }).catch((error) => console.warn(error));
}

/** Joins a very short sentence, such as a greeting, to the next: alone it sounds clipped. */
export function phrases(text) {
  const parts = [];
  let short = "";
  for (const sentence of sentences(text)) {
    short += sentence;
    if (short.trim().length < (/\p{Script=Han}/u.test(short) ? 5 : 10)) continue;
    parts.push(short);
    short = "";
  }
  if (short.trim()) parts.length ? (parts[parts.length - 1] += short) : parts.push(short);
  return parts;
}

let player = null;
let making = null;

async function speakHere(text, id, rate, mine, onStart) {
  const { signal } = (making = new AbortController());
  const make = async (part) => {
    const response = await ask({ language: id, text: part, speed: rate }, signal);
    if (!response.ok) throw new Error(`speaking failed: ${response.status}`);
    return response.blob();
  };
  const parts = phrases(text);
  try {
    let next = make(parts[0]);
    for (let i = 0; i < parts.length; i++) {
      const sound = await next;
      if (turn !== mine) return "stopped";
      if (i + 1 < parts.length) {
        next = make(parts[i + 1]);
        next.catch(() => {}); // reported when it is awaited
      }
      await play(sound, () => i === 0 && turn === mine && onStart());
      if (turn !== mine) return "stopped";
    }
    return "done";
  } catch (error) {
    if (turn !== mine) return "stopped";
    console.warn(error);
    return "failed";
  }
}

function play(sound, onPlaying) {
  const url = URL.createObjectURL(sound);
  return new Promise((resolve, reject) => {
    player = new Audio(url);
    player.onplaying = onPlaying;
    player.onended = player.onpause = resolve;
    player.onerror = () => reject(new Error("the sound could not be played"));
    player.play().catch(reject);
  }).finally(() => URL.revokeObjectURL(url));
}

function finish(result) {
  const resolve = settle;
  settle = null;
  resolve?.(result);
}

export function stopSpeaking() {
  turn++;
  making?.abort();
  player?.pause();
  speechSynthesis.cancel();
  finish("stopped");
}
