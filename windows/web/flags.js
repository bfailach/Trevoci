// The flags of the languages, drawn in pixels like the face of the orb.

/** One path for the filled pixels, a run of neighbours in a row at a time. */
function path(rows, isFilled) {
  let d = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!isFilled(row[x])) continue;
      const from = x;
      while (x + 1 < row.length && isFilled(row[x + 1])) x++;
      d += `M${from} ${y}h${x - from + 1}v1h-${x - from + 1}z`;
    }
  });
  return d;
}

const bands = (...colours) => Array.from({ length: 12 }, () => colours.map((c) => c.repeat(6)).join(""));

const FLAGS = {
  it: bands("g", "w", "r"),
  fr: bands("b", "w", "r"),
  zh: `
rrrrrrrrrrrrrrrrrr
rrrrrrrryrrrrrrrrr
rrryrrrrrryrrrrrrr
ryyyyyrrrrrrrrrrrr
rryyyrrrrryrrrrrrr
rryryrrryrrrrrrrrr
rrrrrrrrrrrrrrrrrr
rrrrrrrrrrrrrrrrrr
rrrrrrrrrrrrrrrrrr
rrrrrrrrrrrrrrrrrr
rrrrrrrrrrrrrrrrrr
rrrrrrrrrrrrrrrrrr`.trim().split("\n"),
};

const COLOURS = { g: "#1fa463", w: "#ffffff", r: "#e5323f", b: "#2f55d4", y: "#ffd84a" };

/** Lets the flag wave: its middle stands a pixel higher. */
function waving(rows) {
  const lift = (x) => (x >= 6 && x < 12 ? 0 : 1);
  return Array.from({ length: rows.length + 1 }, (_, y) =>
    Array.from(rows[0], (_, x) => rows[y - lift(x)]?.[x] ?? ".").join(""));
}

const flags = Object.fromEntries(Object.entries(FLAGS).map(([id, rows]) => {
  const cloth = waving(rows);
  const parts = Object.entries(COLOURS).map(([key, colour]) => [colour, path(cloth, (c) => c === key)]).filter(([, d]) => d);
  return [id, `<svg class="flag" viewBox="0 0 18 13" aria-hidden="true">${parts.map(([colour, d]) => `<path fill="${colour}" d="${d}"/>`).join("")}</svg>`];
}));

/** The flag of a language, by its id in languages.js. */
export const flag = (id) => flags[id] ?? "";
