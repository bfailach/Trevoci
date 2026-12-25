// Short glass sounds, made here from pure tones: two rising notes when something is
// right, two soft falling ones when it is not, and a run of four when an aim is reached.

const GLASS = [[1, 1, 1], [2.76, 0.22, 0.45], [5.4, 0.07, 0.2]]; // the partials of a struck glass: pitch, loudness, length
const DULL = [[1, 1, 1], [2, 0.12, 0.5]];

// Notes: when each starts and how long it rings, in seconds, and its pitch in hertz.
const SOUNDS = {
  right: { tone: GLASS, volume: 0.13, notes: [[0, 0.3, 784], [0.09, 0.42, 1175]] },
  wrong: { tone: DULL, volume: 0.15, notes: [[0, 0.2, 330], [0.12, 0.34, 262]] },
  done: { tone: GLASS, volume: 0.13, notes: [[0, 0.35, 587], [0.1, 0.35, 784], [0.2, 0.4, 988], [0.3, 0.8, 1568]] },
};

let context = null;
let output = null; // the sound that is playing

const lengthOf = (sound) => Math.max(...sound.notes.map(([start, length]) => start + length));

/** Plays a sound and resolves when it has ended. */
export async function play(name) {
  hush();
  context ??= new AudioContext();
  if (context.state === "suspended") await context.resume();
  const sound = SOUNDS[name];
  const mine = (output = context.createGain());
  mine.gain.value = sound.volume;
  mine.connect(context.destination);
  const begin = context.currentTime + 0.02;
  for (const [start, length, pitch] of sound.notes) {
    for (const [times, loudness, share] of sound.tone) {
      const tone = context.createOscillator();
      const fade = context.createGain();
      const at = begin + start;
      tone.frequency.value = pitch * times;
      fade.gain.setValueAtTime(0, at);
      fade.gain.linearRampToValueAtTime(loudness, at + 0.006);
      fade.gain.exponentialRampToValueAtTime(0.0008, at + length * share);
      tone.connect(fade).connect(mine);
      tone.start(at);
      tone.stop(at + length * share + 0.02);
    }
  }
  await new Promise((resolve) => setTimeout(resolve, (lengthOf(sound) + 0.05) * 1000));
  if (output === mine) hush();
}

/** Silences the sound at once, for instance because the microphone opens. */
export function hush() {
  output?.disconnect();
  output = null;
}
