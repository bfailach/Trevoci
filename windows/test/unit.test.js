import test from "node:test";
import assert from "node:assert/strict";
import * as store from "../web/store.js";
import { compare, sameWords } from "../web/compare.js";
import { partialField, recent, systemPrompt } from "../web/tutor.js";
import { FEELINGS, mark, stage } from "../web/stage.js";
import { SCENES } from "../web/languages.js";
import { ingredients } from "../web/encounters.js";
import { placement } from "../placement.mjs";

// voice.js asks the browser for its voices as soon as it is loaded.
globalThis.window = {};
globalThis.speechSynthesis = Object.assign(new EventTarget(), {
  getVoices: () => [["it-IT", "Google italiano"], ["it-IT", "Microsoft undefined Online (Natural) - undefined"], ["it-IT", "Microsoft Elsa Online (Natural) - Italian (Italy)"], ["it-IT", "Microsoft Isabella Online (Natural) - Italian (Italy)"]].map(([lang, name]) => ({ lang, name })),
});
const voice = await import("../web/voice.js");

test("a reply is readable at every cut of the stream", () => {
  const said = 'Dit "où"\n你好 \\ fin';
  const full = JSON.stringify({ reply: said, pinyin: "" }).replace("ù", "\\u00f9");
  for (let i = 0; i <= full.length; i++) {
    const field = partialField(full.slice(0, i), "reply");
    if (field?.complete) assert.equal(field.value, said);
    else if (field) assert.ok(said.startsWith(field.value));
  }
  assert.equal(partialField(full, "reply").complete, true);
});

test("comparison marks only the missing words", () => {
  const marks = (t, h, id) => compare(t, h, id).filter((u) => !u.heard).map((u) => u.text);
  assert.deepEqual(marks("Vorrei un caffè, per favore.", "vorrei caffè per favore", "it"), ["un"]);
  assert.deepEqual(marks("J’ai mangé à l’école.", "j'ai mangé à l'école", "fr"), []);
  assert.deepEqual(marks("我想喝咖啡。", "我要喝咖啡", "zh"), ["想"]);
});

test("only the words that a correction changes are out of focus", () => {
  const off = (said, better, id) => mark(said, compare(said, better, id)).map((p) => (p.off ? `[${p.text}]` : p.text)).join("");
  assert.equal(off("Ieri ho andato al mercato.", "Ieri sono andato al mercato.", "it"), "Ieri [ho] andato al mercato.");
  assert.equal(off("我有两个猫，个个可爱。", "我有两只猫，个个可爱。", "zh"), "我有两[个]猫，个个可爱。");
  assert.equal(off("Un café, un thé", "Un café, du thé", "fr"), "Un café, [un] thé");
  assert.equal(off("我吃面条昨天", "我昨天吃面条", "zh"), "我吃面条[昨天]");
  assert.equal(off("我买苹果", "我买了苹果", "zh"), "我买苹果");
});

test("punctuation, capitals and accents are not mistakes, words are", () => {
  assert.ok(sameWords("ciao come stai", "Ciao, come stai?", "it"));
  assert.ok(sameWords("ou est la gare", "Où est la gare ?", "fr"));
  assert.ok(!sameWords("ho andato", "sono andato", "it"));
  assert.ok(!sameWords("我有两个本书", "我有两本书。", "zh"));
});

test("a long conversation keeps its newest lines and starts with the learner", () => {
  const all = Array.from({ length: 101 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: String(i) }));
  for (let n = 1; n <= 101; n += 2) {
    const kept = recent(all.slice(0, n));
    assert.equal(kept[0].role, "user");
    assert.equal(kept.at(-1).content, String(n - 1));
    assert.ok(kept.length <= 41);
  }
});

test("cards come back later when known and at once when not", () => {
  const l = { cards: [] };
  const now = new Date(2026, 11, 25, 22).getTime();
  store.addCards(l, [{ front: "ciao" }, { front: "ciao" }, { front: "" }], now);
  assert.equal(l.cards.length, 1);
  store.gradeCard(l.cards[0], true, now);
  assert.equal(store.localDay(l.cards[0].due), "2026-12-26");
  assert.equal(store.dueCards(l, now).length, 0);
  store.gradeCard(l.cards[0], false, now);
  assert.equal(store.dueCards(l, now).length, 1);
});

test("streak survives until the end of the next day", () => {
  const at = (d) => ({ at: new Date(2026, 11, d, 12).getTime(), minutes: 5 });
  store.state.languages.it.sessions = [at(22), at(24)];
  store.state.languages.zh.sessions = [at(23)];
  assert.equal(store.streak(new Date(2026, 11, 25, 9).getTime()), 3);
  assert.equal(store.streak(new Date(2026, 11, 26, 9).getTime()), 0);
});

test("the prompt carries memory, and pinyin only for Chinese", () => {
  const p = { level: "A1", goal: "work", focus: "past tense", facts: ["Has a dog."], mistakes: [] };
  assert.match(systemPrompt("zh", p, SCENES[1]), /simplified characters[\s\S]*Has a dog/);
  assert.doesNotMatch(systemPrompt("fr", p, SCENES[0]), /pinyin/);
});

test("every feeling has its own face, and an unknown one is calm", () => {
  const drawn = FEELINGS.map((face) => stage("idle", face).replace(face, ""));
  assert.equal(new Set(drawn).size, FEELINGS.length);
  assert.ok(drawn.every((html) => !html.includes("NaN")));
  assert.equal(stage("idle", "constructor"), stage("idle", "calm"));
});

test("a random encounter is told to the tutor, and its ingredients do not repeat", () => {
  const p = { level: "A1", goal: "", focus: "", facts: [], mistakes: [] };
  const scene = { id: "random", title: "Wrong Bag", situation: "You have the wrong bag.", role: "a tired cyclist", goal: "Swap the bags." };
  assert.match(systemPrompt("it", p, scene), /You have the wrong bag[\s\S]*a tired cyclist[\s\S]*Swap the bags/);
  assert.equal(new Set(Array.from({ length: 30 }, () => ingredients().where)).size, 30);
});

test("a damaged backup changes nothing", () => {
  const before = store.exportData();
  assert.throws(() => store.importData("{}"));
  assert.throws(() => store.importData("nonsense"));
  assert.equal(store.exportData(), before);
});

test("natural voices come first, then the tutor's own", () => {
  voice.useOwnVoices(true);
  assert.deepEqual(voice.voiceNames("it").map((name) => name.split(" ")[1] ?? name), ["Isabella", "Elsa", voice.OWN, "italiano"]);
});

test("a reply is cut into the same phrases however it arrives", () => {
  const text = "Ciao! Come stai oggi? Io sono stanca... Ho lavorato fino a tardi. E tu?";
  assert.deepEqual(voice.phrases(text), ["Ciao! Come stai oggi? ", "Io sono stanca... ", "Ho lavorato fino a tardi. E tu?"]);
  const spoken = [];
  let taken = 0;
  for (let end = 1; end <= text.length; end++) {
    for (const part of voice.phrases(text.slice(taken, end), false)) {
      spoken.push(part);
      taken += part.length;
    }
  }
  spoken.push(...voice.phrases(text.slice(taken)));
  assert.equal(spoken.join(""), text);
  assert.equal(spoken[0], "Ciao! Come stai oggi? ");
});

test("the log tells where the main model runs, not its helper", () => {
  const load = (main) => `srv    load_model: loading model 'a'\r\nload_tensors: offloaded ${main}/49 layers to GPU\r\nload_tensors: offloaded 5/5 layers to GPU\r\n`;
  assert.deepEqual(placement(load(49) + load(20)).layers, [20, 49]);
  assert.deepEqual(placement(load(20) + load(49)).layers, [49, 49]);
  assert.equal(placement("").layers, null);
});
