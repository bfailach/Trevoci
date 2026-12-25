// All learning data, kept in one JSON file on this PC.

import { LANGUAGES } from "./languages.js";

const DAY = 86_400_000;
// Days until a card returns, by how many times in a row it was known.
const INTERVALS = [0, 1, 3, 7, 16, 35, 80];

const emptyLanguage = () => ({
  level: null,
  goal: "",
  facts: [],
  mistakes: [],
  focus: "",
  cards: [],
  sessions: [],
  pending: null, // a finished conversation whose recap has not been written yet
});

const empty = () => ({
  version: 1,
  current: "it",
  model: "gemma4:12b",
  rate: 0.9,
  handsFree: false,
  sounds: true, // for right and wrong answers
  motion: true, // the light and outline of the orb
  pause: 1500, // milliseconds of silence that end an answer
  browser: "edge", // where the program opens its window
  translations: true,
  voices: {}, // chosen voice name by language
  languages: Object.fromEntries(Object.keys(LANGUAGES).map((id) => [id, emptyLanguage()])),
});

function merge(saved) {
  const base = empty();
  const state = { ...base, ...saved, languages: base.languages };
  for (const id of Object.keys(LANGUAGES)) {
    state.languages[id] = { ...emptyLanguage(), ...saved.languages?.[id] };
  }
  return state;
}

export let state = empty();

export async function load() {
  const response = await fetch("/data");
  if (!response.ok) throw new Error("the data file could not be read");
  if (response.status !== 204) state = merge(await response.json());
}

let onSaveError = () => {};
export const whenSaveFails = (handler) => (onSaveError = handler);

let saving = Promise.resolve();

/** Saves in order, so an older state never replaces a newer one. */
export function save() {
  const body = JSON.stringify(state);
  saving = saving
    .then(() => fetch("/data", { method: "PUT", headers: { "x-trevoci": "1" }, body }))
    .then((response) => {
      if (!response.ok) throw new Error(`saving failed: ${response.status}`);
    })
    .catch((error) => {
      console.warn(error);
      onSaveError();
    });
}
export const lang = () => state.languages[state.current];

export const exportData = () => JSON.stringify(state);

export function importData(text) {
  const data = JSON.parse(text);
  if (data?.version !== 1 || !data.languages) throw new Error("not a Trevoci backup");
  state = merge(data);
  save();
}

export function reset() {
  state = empty();
  save();
}

export function localDay(time = Date.now()) {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Midnight at the start of the local day, `days` from now. */
function dayStart(days, now) {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
}

export function addCards(target, cards, now = Date.now()) {
  const known = new Set(target.cards.map((c) => c.front));
  for (const card of cards) {
    if (!card.front || known.has(card.front)) continue;
    known.add(card.front);
    target.cards.push({ ...card, id: `${now}-${target.cards.length}`, streak: 0, due: now });
  }
}

export const dueCards = (target, now = Date.now()) =>
  target.cards.filter((c) => c.due <= now).sort((a, b) => a.due - b.due);

export function gradeCard(card, knew, now = Date.now()) {
  card.streak = knew ? Math.min(card.streak + 1, INTERVALS.length - 1) : 0;
  card.due = knew ? dayStart(INTERVALS[card.streak], now) : now;
}

/** Days in a row with a conversation, in any language, up to today or yesterday. */
export function streak(now = Date.now()) {
  const days = new Set(
    Object.values(state.languages).flatMap((l) => l.sessions.map((s) => localDay(s.at))),
  );
  let offset = days.has(localDay(now)) ? 0 : -1;
  let count = 0;
  while (days.has(localDay(dayStart(offset, now)))) {
    count += 1;
    offset -= 1;
  }
  return count;
}

export const minutesSince = (target, days, now = Date.now()) =>
  Math.round(target.sessions.filter((s) => s.at >= now - days * DAY).reduce((n, s) => n + s.minutes, 0));
