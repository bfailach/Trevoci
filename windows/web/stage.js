// The tutor's face: glowing pixels on a black glass orb. The orb is one picture that
// was rendered beforehand and the pixels are plain shapes, so the face costs the
// graphics card next to nothing.

// Each part is drawn on a grid of 15 columns, from the row given first.
const PARTS = {
  "eyes open": [3, "..##.......##..", "..##.......##..", "..##.......##..", "..##.......##.."],
  "eyes shut": [5, "..##.......##.."],
  "eyes wide": [2, "..##.......##..", "..##.......##..", "..##.......##..", "..##.......##..", "..##.......##.."],
  "eyes up": [2, "...##.......##.", "...##.......##.", "...##.......##."],
  "mouth smile": [10, "..#.........#..", "...##.....##...", ".....#####....."],
  "mouth small": [11, ".....#...#.....", "......###......"],
  "mouth half": [10, "...#########...", "....#.....#....", ".....#####....."],
  "mouth full": [9, "...#########...", "...#.......#...", "....#.....#....", ".....#####....."],
  "mouth round": [9, "......###......", ".....#...#.....", ".....#...#.....", "......###......"],
  "dot one": [11, "...##.........."],
  "dot two": [11, "......##......."],
  "dot three": [11, ".........##...."],
};

// The camera and the orb of the rendered picture, which shows the middle 84% of the frame.
const RADIUS = 1.6;
const CAMERA = { distance: Math.hypot(11, 0.3), tilt: Math.atan2(0.3, 11), zoom: 95 / 36 / 0.84 };
const CELL = 0.135;
const ASIDE = 0.12; // the face looks slightly to the right, clear of the reflections

/** Where a point on the front of the orb, `x` to the right and `z` up, is in the picture (0 to 1000). */
function project(x, z) {
  const y = Math.sqrt(RADIUS ** 2 - x ** 2 - z ** 2);
  const up = z * Math.cos(CAMERA.tilt) - y * Math.sin(CAMERA.tilt);
  const near = y * Math.cos(CAMERA.tilt) + z * Math.sin(CAMERA.tilt);
  const scale = (CAMERA.zoom / (CAMERA.distance - near)) * 1000;
  return `${(500 + x * scale).toFixed(1)} ${(500 - up * scale).toFixed(1)}`;
}

/** The outline of every lit cell of a part, curved with the glass. */
function outline([top, ...rows]) {
  const half = CELL * 0.42;
  return rows.flatMap((row, y) => [...row].map((cell, x) => {
    if (cell !== "#") return "";
    const cx = (x - 7) * CELL + ASIDE;
    const cz = (7 - top - y) * CELL;
    return `M${[[-half, half], [half, half], [half, -half], [-half, -half]].map(([dx, dz]) => project(cx + dx, cz + dz)).join("L")}Z`;
  })).join("");
}

const FACE = Object.entries(PARTS).map(([name, part]) => `<svg class="${name}" viewBox="0 0 1000 1000"><path d="${outline(part)}"/></svg>`).join("");

/** `mood` is idle, thinking, listening or talking. styles.css shows the parts that belong to it. */
export const stage = (mood = "idle") =>
  `<div class="stage ${mood}" id="stage" aria-hidden="true"><div class="orb"><img src="orb.webp" alt="" decoding="sync">${FACE}</div></div>`;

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
