// Speech in and out, through the browser's own services. No key is needed.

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

/** The voices for a language, best first. */
export const voices = (id) =>
  speechSynthesis
    .getVoices()
    .filter((v) => normal(v.lang) === normal(LANGUAGES[id].speech))
    .sort((a, b) => rank(a) - rank(b));

/** Calls back whenever the browser's list of voices changes; it loads late. */
export const onVoices = (update) => speechSynthesis.addEventListener("voiceschanged", update);

let turn = 0;
let settle = null;

// Chrome cuts off its online voices after about 14 seconds, so speak by sentence.
export const sentences = (text) => text.match(/[^.!?。！？…]+[.!?。！？…]*["'”’»]?\s*/g) ?? [text];

/** Resolves "done", "stopped", "failed" or "missing" (no voice for the language). */
export function speak(text, id, { rate, voiceName, onStart = () => {} }) {
  stopSpeaking();
  const available = voices(id);
  const voice = available.find((v) => v.name === voiceName) ?? available[0];
  if (!voice) return Promise.resolve("missing");
  const mine = ++turn;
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

function finish(result) {
  const resolve = settle;
  settle = null;
  resolve?.(result);
}

export function stopSpeaking() {
  turn++;
  speechSynthesis.cancel();
  finish("stopped");
}
