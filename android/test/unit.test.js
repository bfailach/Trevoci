import test from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage = {
  data: {},
  getItem(k) { return this.data[k] ?? null; },
  setItem(k, v) { this.data[k] = v; },
};
const store = await import("../web/store.js");
const { compare } = await import("../web/compare.js");
const { partialField, systemPrompt, cost } = await import("../web/tutor.js");
const { SCENES } = await import("../web/languages.js");

test("a reply is readable at every cut of the stream", () => {
  const full = JSON.stringify({ reply: 'Dit "où"\n你好 \\ fin', pinyin: "" }).replace("ù", "\\u00f9");
  for (let i = 0; i <= full.length; i++) {
    const field = partialField(full.slice(0, i), "reply");
    if (field?.complete) assert.equal(field.value, 'Dit "où"\n你好 \\ fin');
    else if (field) assert.ok('Dit "où"\n你好 \\ fin'.startsWith(field.value));
  }
  assert.equal(partialField(full, "reply").complete, true);
});

test("comparison marks only the missing words", () => {
  const marks = (t, h, id) => compare(t, h, id).filter((u) => !u.heard).map((u) => u.text);
  assert.deepEqual(marks("Vorrei un caffè, per favore.", "vorrei caffè per favore", "it"), ["un"]);
  assert.deepEqual(marks("J’ai mangé à l’école.", "j'ai mangé à l'école", "fr"), []);
  assert.deepEqual(marks("我想喝咖啡。", "我要喝咖啡", "zh"), ["想"]);
  assert.deepEqual(marks("Un po' di pane", "", "it"), ["Un", "po'", "di", "pane"]);
});

test("cards come back later when known and at once when not", () => {
  const l = { cards: [] };
  const now = new Date(2026, 11, 25, 22, 0).getTime();
  store.addCards(l, [{ front: "ciao" }, { front: "ciao" }, { front: "" }], now);
  assert.equal(l.cards.length, 1);
  store.gradeCard(l.cards[0], true, now);
  assert.equal(store.localDay(l.cards[0].due), "2026-12-26");
  assert.equal(store.dueCards(l, now).length, 0);
  store.gradeCard(l.cards[0], true, l.cards[0].due);
  assert.equal(store.localDay(l.cards[0].due), "2026-12-29");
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

test("prompt carries memory and keeps Chinese to simplified characters", () => {
  const p = { level: "A1", goal: "work", focus: "past tense", facts: ["Has a dog."], mistakes: [] };
  const zh = systemPrompt("zh", p, SCENES[1]);
  assert.match(zh, /simplified characters only/);
  assert.match(zh, /Has a dog/);
  assert.doesNotMatch(systemPrompt("fr", p, SCENES[0]), /simplified/);
});

test("a damaged backup changes nothing", () => {
  const before = store.exportData();
  assert.throws(() => store.importData("{}"));
  assert.throws(() => store.importData("nonsense"));
  assert.equal(store.exportData(), before);
  store.importData(before);
  assert.equal(store.exportData(), before);
});

test("cost uses list prices", () => {
  assert.equal(cost("claude-opus-5-6", { input_tokens: 1e6, output_tokens: 1e6 }), 24);
});
