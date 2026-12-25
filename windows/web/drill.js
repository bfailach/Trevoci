// Practice from a recorded mistake: first the learner's own sentence, put right, then
// new sentences that need the same point. Only the first try at each one counts.

import { sameWords } from "./compare.js";

const LEAST = 3; // exercises that make a practice

/** Starts with the learner's own sentence, if the record of it can be used. */
export function newDrill(mistake, id) {
  const { said, better } = mistake;
  const usable = said.trim() && better.trim() && !sameWords(said, better, id);
  return { mistake, items: usable ? [{ answer: better, mistake }] : [], written: false, at: 0, right: 0, tried: false, verdict: null };
}

/** Adds the exercises that the model wrote. Returns false if there are too few to practise. */
export function addExercises(drill, exercises, id) {
  const fresh = exercises.filter((x) => !drill.items.some((y) => sameWords(x.answer, y.answer, id)));
  if (drill.items.length + fresh.length < LEAST) return false;
  drill.items.push(...fresh.map((x) => ({ ...x, mistake: drill.mistake })));
  return (drill.written = true);
}

export const isOver = (drill) => drill.written && drill.at >= drill.items.length;

/** Passed with at most one sentence in five wrong. */
export const isPassed = (drill) => drill.right >= Math.ceil(drill.items.length * 0.8);

export function setVerdict(drill, verdict) {
  drill.verdict = verdict;
  if (!drill.tried && verdict.right) drill.right++;
  drill.tried = true;
}

export function nextExercise(drill) {
  Object.assign(drill, { at: drill.at + 1, tried: false, verdict: null });
}
