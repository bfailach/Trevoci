// All learning data, kept in one JSON file on this PC.

import { sameWords } from "./compare.js";
import { LANGUAGES } from "./languages.js";

const DAY = 86_400_000;
// Days until a card returns, by how many times in a row it was known.
const INTERVALS = [0, 1, 3, 7, 16, 35, 80];
/** Practices passed, each on a later day, after which a mistake counts as put right. */
export const PASSES = 3;

const emptyLanguage = () => ({
  level: null,
  goal: "",
  facts: [],
  mistakes: [], // { pattern, said, better }, and once practised: passed (how often), due
  settled: [], // mistakes put right by practice
  people: [], // met in encounters: { name, role, met: [{ at, title, memory }] }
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

const sameMistake = (a, b, id) => a.pattern.toLowerCase() === b.pattern.toLowerCase() || sameWords(a.better, b.better, id);

/** Takes over a newly written list of mistakes, with the practice already done on those that stay. */
export function updateMistakes(target, mistakes, id) {
  const old = target.mistakes;
  target.mistakes = mistakes.map((m) => {
    const { passed, due } = old.find((o) => sameMistake(o, m, id)) ?? {};
    return { ...m, ...(passed && { passed, due }) };
  });
}

export const dueMistakes = (target, now = Date.now()) => target.mistakes.filter((m) => (m.due ?? 0) <= now);

/**
 * Records a practice. Returns { counted, settled, passed, due }: it does not count before
 * the day it is due, and the mistake is settled, or put right, after enough passes.
 */
export function gradeMistake(target, mistake, passed, id, now = Date.now()) {
  // A recap may have written the list anew in the meantime.
  const mine = target.mistakes.find((m) => sameMistake(m, mistake, id));
  if (!mine || (mine.due ?? 0) > now) return { counted: false, settled: false };
  mine.passed = passed ? (mine.passed ?? 0) + 1 : 0;
  mine.due = passed ? dayStart(INTERVALS[mine.passed], now) : now;
  if (mine.passed < PASSES) return { counted: true, settled: false, passed: mine.passed, due: mine.due };
  target.mistakes.splice(target.mistakes.indexOf(mine), 1);
  target.settled.push({ pattern: mine.pattern, better: mine.better, at: now });
  return { counted: true, settled: true };
}

/** Keeps what a person met in an encounter knows about the learner. */
export function remember(target, { name, role }, meeting) {
  let person = target.people.find((p) => p.name === name);
  if (!person) target.people.push((person = { name, role, met: [] }));
  person.met.push(meeting);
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
