// Everything that talks to Claude: the live tutor turn and the recap that
// turns a finished conversation into memory for the next one.

import Anthropic from "@anthropic-ai/sdk";
import { LANGUAGES, LEVELS } from "./languages.js";

// US dollars per million tokens, from Anthropic's list prices in December 2026.
export const MODELS = {
  "claude-opus-5-6": { name: "Opus 5.6", note: "Best tutor", input: 4, output: 20, read: 0.2, write: 5, fallback: true },
  "claude-sonnet-5-6": { name: "Sonnet 5.6", note: "Half the price", input: 2, output: 10, read: 0.1, write: 2.5, fallback: true },
  "claude-haiku-5-5": { name: "Haiku 5.5", note: "Cheapest", input: 0.1, output: 0.5, read: 0.01, write: 0.125, fallback: false },
};

const text = { type: "string" };
const object = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const list = (items) => ({ type: "array", items });

// `reply` comes first so it can be spoken while the rest is still arriving.
const TURN = object({
  reply: text,
  pinyin: text,
  translation: text,
  corrections: list(object({ said: text, better: text, pinyin: text, why: text })),
  hint: object({ text, pinyin: text, meaning: text }),
  scene_done: { type: "boolean" },
});

const RECAP = object({
  summary: text,
  went_well: text,
  mistakes: list(object({ pattern: text, said: text, better: text })),
  facts: list(text),
  next_focus: text,
  cards: list(object({ front: text, pinyin: text, back: text, example: text })),
});

const LEVEL_RULES = {
  A0: "Use only the most common words, in sentences of at most five words. Mix in English freely to explain. Ask for one-word or two-word answers.",
  A1: "Use present tense and very common words, one short sentence plus one short question. Add a few English words when a new word matters.",
  A2: "Use simple past and future, common words, at most two short sentences and a question. Stay in the target language.",
  B1: "Speak naturally but plainly, at most three sentences. Introduce one useful expression now and then.",
  B2: "Speak naturally, with idioms that a patient friend would use. Push for reasons and details.",
  C1: "Speak as you would to a native speaker. Challenge opinions, use register and nuance.",
};

export function systemPrompt(id, profile, scene) {
  const l = LANGUAGES[id];
  const chinese = id === "zh";
  const lines = [
    `You are ${l.persona} You are helping one adult, whose support language is English, learn to speak ${chinese ? "Mandarin Chinese" : l.name}.`,
    `Their level is ${profile.level} (${LEVELS[profile.level]}). ${LEVEL_RULES[profile.level]}`,
    scene.id === "free" || scene.id === "story"
      ? `Talk as yourself. The aim: ${scene.goal}`
      : `Play a scene set in ${l.place}. You play ${scene.role}. The learner's aim: ${scene.goal} Set scene_done to true once they have achieved it.`,
    "The learner should do most of the talking. Keep replies short, ask one question at a time, and react to what they said before asking.",
    "Your reply is read aloud. Write only spoken words: no emoji, markup, stage directions or lists.",
    chinese
      ? "Write Chinese in simplified characters only. Fill every pinyin field with tone-marked pinyin for its text. Never use Japanese or traditional forms."
      : "Leave every pinyin field empty.",
    "translation is a natural English version of your reply.",
    "The learner's words usually come from speech recognition. Ignore punctuation, capitals and spelling. If a word is odd but sounds like a sensible one, assume they said the sensible one. If a message makes no sense, ask them to say it again.",
    "corrections holds at most one entry: the mistake most worth fixing in their latest message, or nothing if it was fine or only a matter of taste. said quotes them, better is the whole corrected sentence, why is one short English sentence. Do not mention the correction in your reply; at most, use the right form naturally.",
    "hint is one answer the learner could give next, at their level, with its English meaning.",
    "Do not invent facts about real people, places or prices as if they were certain.",
  ];
  if (profile.goal) lines.push(`Why they are learning: ${profile.goal}`);
  if (profile.focus) lines.push(`Work this into the conversation without announcing it: ${profile.focus}`);
  if (profile.facts.length) lines.push(`You remember about them: ${profile.facts.join(" ")}`);
  if (profile.mistakes.length) {
    lines.push(`Mistakes they keep making: ${profile.mistakes.map((m) => `${m.pattern} ("${m.said}" for "${m.better}")`).join("; ")}`);
  }
  return lines.join("\n");
}

/** Reads a string field out of JSON that may still be arriving. */
export function partialField(json, field) {
  const start = json.match(new RegExp(`"${field}"\\s*:\\s*"`));
  if (!start) return null;
  const rest = json.slice(start.index + start[0].length);
  const body = rest.match(/^(?:[^"\\]|\\u[0-9a-fA-F]{4}|\\[^u])*/)[0];
  return { value: JSON.parse(`"${body}"`), complete: rest[body.length] === '"' };
}

export class TutorError extends Error {}

function explain(error) {
  if (error instanceof TutorError || error instanceof Anthropic.APIUserAbortError) return error;
  if (error instanceof Anthropic.AuthenticationError) return new TutorError("Claude rejected the API key. Check it in Settings.");
  if (error instanceof Anthropic.PermissionDeniedError) return new TutorError("This API key may not use the selected model.");
  if (error instanceof Anthropic.RateLimitError) return new TutorError("Too many requests. Wait a moment, then try again.");
  if (error instanceof Anthropic.APIConnectionError) return new TutorError("No connection to Claude. Check the internet and try again.");
  if (error instanceof Anthropic.APIError) return new TutorError(`Claude could not answer: ${error.message}`);
  return error;
}

/** Estimated cost in dollars of one response. */
export function cost(model, usage) {
  const p = MODELS[model];
  return (
    ((usage.input_tokens ?? 0) * p.input +
      (usage.output_tokens ?? 0) * p.output +
      (usage.cache_read_input_tokens ?? 0) * p.read +
      (usage.cache_creation_input_tokens ?? 0) * p.write) /
    1e6
  );
}

async function ask({ apiKey, model, effort, system, messages, schema, signal, onText, onCost }) {
  // The key belongs to the phone's owner and stays on their phone, so calling
  // from the web view exposes it to nobody else.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const request = {
    model,
    max_tokens: 16000,
    cache_control: { type: "ephemeral" },
    system,
    messages,
    output_config: { effort, format: { type: "json_schema", schema } },
  };
  if (MODELS[model].fallback) {
    request.betas = ["server-side-fallback-2026-07-01"];
    request.fallbacks = "default";
  }
  try {
    const stream = client.beta.messages.stream(request, { signal });
    if (onText) stream.on("text", (_, whole) => onText(whole));
    const message = await stream.finalMessage();
    onCost(cost(model, message.usage));
    if (message.stop_reason === "refusal") throw new TutorError("Claude declined to answer that. Try saying something else.");
    if (message.stop_reason !== "end_turn") throw new TutorError("The answer was cut off. Try again.");
    const raw = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return { raw, value: JSON.parse(raw) };
  } catch (error) {
    throw explain(error);
  }
}

export const OPENING = "(The learner has just arrived. Greet them in one short line and start.)";

export const tutorTurn = (options) => ask({ ...options, effort: "low", schema: TURN });

export async function writeRecap({ id, profile, scene, turns, ...options }) {
  const l = LANGUAGES[id];
  const system = [
    `You keep the learning record of one adult who is learning ${id === "zh" ? "Mandarin Chinese (simplified characters)" : l.name} at level ${profile.level}. Their support language is English.`,
    "You receive the current record and the transcript of a conversation with their tutor. The learner's lines come from speech recognition, so ignore punctuation, capitals, spelling and likely mishearings.",
    "Write all explanations in English. Judge only what the transcript shows.",
    "summary: one or two sentences on what they managed to say, addressed to them. went_well: one specific thing they did well, quoting them.",
    "mistakes: the full updated list of recurring patterns, most important first, at most six. Merge duplicates, and drop a pattern they now get right.",
    "facts: the full updated list of lasting facts the learner stated about themselves, at most twelve short English sentences. Leave out health, finances and other sensitive matters.",
    "next_focus: one concrete thing to practise next time.",
    `cards: three to six words or phrases from this conversation worth remembering, that are not trivial for their level. front is in the target language, back is English, example is a short sentence in the target language. ${id === "zh" ? "pinyin is tone-marked pinyin for front." : "Leave pinyin empty."}`,
  ].join("\n");
  const record = JSON.stringify({ mistakes: profile.mistakes, facts: profile.facts, focus: profile.focus });
  const transcript = turns.map((t) => `${t.who === "tutor" ? "Tutor" : "Learner"}: ${t.text}`).join("\n");
  const { value } = await ask({
    ...options,
    effort: "medium",
    schema: RECAP,
    system,
    messages: [{ role: "user", content: `<record>\n${record}\n</record>\n<scene>${scene.title}: ${scene.goal}</scene>\n<transcript>\n${transcript}\n</transcript>` }],
  });
  return value;
}
