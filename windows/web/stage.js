// The mask: one glass face that speaks for all three tutors. Its four pictures
// were rendered beforehand, so moving it costs the graphics card next to nothing.

const PICTURES = ["rest", "half", "open", "pixels"];

/** `mood` is idle, thinking, listening or talking. styles.css shows the pictures that belong to it. */
export const stage = (mood = "idle") =>
  `<div class="stage ${mood}" id="stage" aria-hidden="true"><div class="mask">${PICTURES.map((name) => `<img class="${name}" src="mask/${name}.webp" alt="" decoding="sync">`).join("")}</div></div>`;

/**
 * Cuts a sentence into pieces, `off` where its units are not heard. The units
 * come from `compare`, which leaves out spaces and punctuation.
 */
export function mark(sentence, units) {
  const pieces = [];
  const lower = sentence.toLowerCase();
  let done = 0; // up to here the sentence is in `pieces`
  let at = 0;
  for (const { text, heard } of units) {
    const start = lower.indexOf(text.toLowerCase(), at);
    if (start < 0) continue;
    at = start + text.length;
    if (heard) continue;
    if (start > done) pieces.push({ text: sentence.slice(done, start), off: false });
    if (start === done && pieces.at(-1)?.off) pieces.at(-1).text += sentence.slice(start, at);
    else pieces.push({ text: sentence.slice(start, at), off: true });
    done = at;
  }
  if (done < sentence.length) pieces.push({ text: sentence.slice(done), off: false });
  return pieces;
}
