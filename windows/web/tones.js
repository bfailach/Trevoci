// The tone check of a Chinese sentence: asks the program on this PC what the
// tones in a recording sounded like, and draws them beside the tutor's.

const HEADERS = { "content-type": "application/octet-stream", "x-trevoci": "1" };

/** Checks a recording against the sentence that was meant. */
export async function checkTones(recording, sentence, signal) {
  const response = await fetch(`/tones?sentence=${encodeURIComponent(sentence)}`, { method: "POST", headers: HEADERS, body: recording, signal });
  if (!response.ok) throw new Error(`the tone check failed: ${response.status}`);
  return response.json();
}

export const TONES = { 1: "high and level", 2: "rising", 3: "low", 4: "falling", 5: "light" };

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

const NOTES = {
  right: () => "",
  unsure: () => "unclear",
  missed: () => "not heard",
  wrong: ({ likely }) => `like tone ${likely}`,
};

const cell = (s) => `<li class="${s.verdict}"><svg viewBox="0 0 ${WIDTH} ${HEIGHT}" aria-hidden="true"><path class="model" d="${path(s.model)}"/><path class="own" d="${path(s.own ?? [])}"/></svg>
  <b lang="zh-CN">${esc(s.text)}</b><span class="pinyin">${esc(s.pinyin)}</span><span class="small">${NOTES[s.verdict](s)}</span></li>`;

const tell = ({ text, tone, likely }) => `<p><span lang="zh-CN">${esc(text)}</span> needs tone ${tone}, ${TONES[tone]}. Yours sounded like tone ${likely}, ${TONES[likely]}.</p>`;

/** The curves of every syllable, and what to change. `tutor` is the name to give the other line. */
export function tonesView({ syllables, spoken }, tutor) {
  const wrong = syllables.filter((s) => s.verdict === "wrong");
  const heard = syllables.some((s) => s.own);
  return `<div class="tones"><p class="tag">Tones</p>
    <ol>${syllables.map(cell).join("")}</ol>
    <p class="small soft">Solid line: your voice. Dashed line: ${spoken ? esc(tutor) : "the usual shape of the tone"}.</p>
    ${wrong.map(tell).join("")}${!wrong.length && heard ? "<p>No wrong tone found.</p>" : ""}</div>`;
}
