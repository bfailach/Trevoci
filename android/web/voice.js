// Speech in and out, through the Android shell. In a desktop browser there is
// no shell, and the app falls back to typing and silent text.

const native = window.Native;
export const hasVoice = Boolean(native);

const LISTEN_ERRORS = {
  "-1": "This phone has no speech recognition service. Install or enable Speech Services by Google.",
  1: "Speech recognition timed out on the network.",
  2: "Speech recognition needs the internet for this language.",
  3: "The microphone could not record. Another app may be using it.",
  6: "I heard nothing. Tap the microphone and try again.",
  7: "I could not make that out. Try once more.",
  9: "Trevoci may not use the microphone. Allow it in Android's app settings, or type instead.",
  12: "Your phone's speech recognition does not offer this language.",
  13: "Your phone still has to download this language for speech recognition.",
};

let listener = null;
let speaking = null;
let counter = 0;

/**
 * handlers: onListening, onPartial(text), onHeard(text), onError(message).
 * An empty message means the app went to the background.
 */
export function listen(language, handlers) {
  stopSpeaking();
  listener = handlers;
  native.listen(language);
}

export const finishListening = () => native?.finishListening();

export function cancelListening() {
  if (!listener) return;
  listener = null;
  native.cancelListening();
}

export const isListening = () => listener !== null;

/** Resolves "done", "stopped", "failed" or "missing" (no voice for the language). */
export function speak(text, language, rate, onStart = () => {}) {
  if (!native) return Promise.resolve("failed");
  settle("stopped");
  const id = String(++counter);
  return new Promise((resolve) => {
    speaking = { id, resolve, onStart };
    native.speak(id, text, language, rate);
  });
}

export function stopSpeaking() {
  if (!speaking) return;
  settle("stopped");
  native.stopSpeaking();
}

function settle(result) {
  const current = speaking;
  speaking = null;
  current?.resolve(result);
}

window.onNative = (name, data) => {
  switch (name) {
    case "listening":
      return listener?.onListening();
    case "partial":
      return listener?.onPartial(data.text);
    case "heard":
    case "speechError": {
      const current = listener;
      listener = null;
      if (name === "heard" && data.text) return current?.onHeard(data.text);
      return current?.onError(LISTEN_ERRORS[data.code ?? 7] ?? "Speech recognition stopped. Try again.");
    }
    case "speakStart":
      if (speaking?.id === data.id) speaking.onStart();
      return;
    case "speakEnd":
      if (speaking?.id === data.id) settle("done");
      return;
    case "speakStopped":
      if (speaking?.id === data.id) settle("stopped");
      return;
    case "speakFailed":
      if (speaking?.id === data.id) settle("failed");
      return;
    case "voiceMissing":
      if (speaking?.id === data.id) settle("missing");
      return;
    case "paused": {
      settle("stopped");
      if (data.askingPermission) return;
      const current = listener;
      listener = null;
      return current?.onError("");
    }
  }
};

export const loadKey = () => (native ? native.loadKey() : (sessionStorage.getItem("key") ?? ""));
export const saveKey = (key) => (native ? native.saveKey(key) : (sessionStorage.setItem("key", key), true));
export const openVoiceSettings = () => native?.openVoiceSettings();
export const share = (text) => (native ? native.share(text) : navigator.clipboard.writeText(text));
