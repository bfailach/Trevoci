// The tones of a Chinese sentence: asks the program on this PC for the pitch in
// a recording, and draws it beside the tutor's.

const HEADERS = { "content-type": "application/octet-stream", "x-trevoci": "1" };

/** Follows the pitch of a recording of a known sentence. */
export async function readTones(recording, sentence, signal) {
  const response = await fetch(`/tones?sentence=${encodeURIComponent(sentence)}`, { method: "POST", headers: HEADERS, body: recording, signal });
  if (!response.ok) throw new Error(`reading the tones failed: ${response.status}`);
  return response.json();
}

const TONES = { 1: "high, level", 2: "rising", 3: "low", 4: "falling", 5: "light" };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const WIDTH = 72;
const HEIGHT = 56;
const RANGE = 10; // semitones above and below the speaker's middle

/** A line through the points, broken where there is no voice. */
export function path(curve) {
  let open = false;
  return curve.map((value, i) => {
    if (value === null) return (open = false), "";
    const x = 6 + (i / (curve.length - 1)) * (WIDTH - 12);
    const y = HEIGHT / 2 - (Math.max(-RANGE, Math.min(RANGE, value)) / RANGE) * (HEIGHT / 2 - 4);
    const step = `${open ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    open = true;
    return step;
  }).join("");
}

const cell = (s) => `<li><svg viewBox="0 0 ${WIDTH} ${HEIGHT}" aria-hidden="true"><path class="model" d="${path(s.model ?? [])}"/><path class="own" d="${path(s.own ?? [])}"/></svg>
  <b lang="zh-CN">${esc(s.text)}</b><span class="pinyin">${esc(s.pinyin)}</span><span class="small soft">${s.own ? TONES[s.tone] : "not heard"}</span></li>`;

/** The curves of every syllable, for the learner to compare. `tutor` is the name to give the other line. */
export const tonesView = ({ syllables, spoken }, tutor) => `<div class="tones"><p class="tag">Tones</p>
  <ol>${syllables.map(cell).join("")}</ol>
  <p class="small soft">Solid line: your voice. ${spoken ? `Dashed line: ${esc(tutor)}.` : `To see ${esc(tutor)}'s line beside it, download the tutors' own voices in Settings.`} Trevoci only draws the pitch. It does not judge it.</p></div>`;
