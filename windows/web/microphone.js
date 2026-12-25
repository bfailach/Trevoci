// Records the microphone and has it written down on this PC, again and again
// while the learner speaks, so that the words appear as they are said.

const RATE = 16000; // samples a second, as the recognizer wants them
const BETWEEN = 250; // milliseconds from one answer to the next question
const NOTHING = 8000; // gives up when nothing was said for this long
const LONGEST = 60_000;

/** Sends a recording, as 16-bit samples. An empty one only loads the recognizer. */
export async function writeDown(language, recording, signal) {
  const response = await fetch(`/hear?language=${language}`, { method: "POST", headers: { "content-type": "application/octet-stream", "x-trevoci": "1" }, body: recording, signal });
  if (!response.ok) throw new Error(`listening failed: ${response.status}`);
  return response.json();
}

/**
 * Starts at once, and resolves with what was said, or "" if nothing was, as
 * `text`, and the `recording` it was in. It
 * ends `pause` milliseconds after the last word, or when `finish` is aborted.
 * `cancel` stops it without a result. Rejects if the microphone cannot be used.
 */
export async function takeDown(language, pause, { cancel, finish, onListening, onPartial }) {
  const microphone = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  let context;
  try {
    cancel.throwIfAborted();
    context = new AudioContext({ sampleRate: RATE });
    await context.audioWorklet.addModule("recorder.js");
    cancel.throwIfAborted();
    const parts = [];
    let length = 0;
    const recorder = new AudioWorkletNode(context, "recorder", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    recorder.port.onmessage = ({ data }) => {
      parts.push(Int16Array.from(data, (s) => Math.max(-1, Math.min(1, s)) * 32767));
      length += data.length;
    };
    context.createMediaStreamSource(microphone).connect(recorder);
    await context.resume();
    onListening();

    for (;;) {
      await wait(BETWEEN, cancel, finish);
      const ending = finish.aborted;
      const lasted = (length / RATE) * 1000;
      const recording = new Blob(parts);
      const { text, silence } = await writeDown(language, recording, cancel);
      if (text) onPartial(text);
      if (ending || lasted > LONGEST || (text ? silence >= pause : lasted > NOTHING)) return { text, recording };
    }
  } finally {
    microphone.getTracks().forEach((track) => track.stop());
    context?.close();
  }
}

/** Waits, but not once `finish` is aborted. Rejects when `cancel` is. */
const wait = (time, cancel, finish) =>
  new Promise((resolve, reject) => {
    if (finish.aborted) return resolve();
    const timer = setTimeout(resolve, time);
    finish.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
    cancel.addEventListener("abort", () => (clearTimeout(timer), reject(cancel.reason)), { once: true });
  });
