import test from "node:test";
import assert from "node:assert/strict";
import { FRAMES, RATE, align, follow, pitch, syllables } from "../tones.mjs";
import { path, tonesView } from "../web/tones.js";

/** A voice-like sound, rich in overtones, whose pitch follows `hz(second)`. */
function voice(seconds, hz) {
  let phase = 0;
  return Float32Array.from({ length: seconds * RATE }, (_, i) => {
    phase += (2 * Math.PI * hz(i / RATE)) / RATE;
    return [1, 2, 3, 4, 5].reduce((sum, n) => sum + Math.sin(n * phase) / n, 0) * 0.2;
  });
}

test("the pitch is followed up and down, for low and high voices, and silence has none", () => {
  for (const [from, to] of [[90, 160], [300, 180], [220, 220], [380, 200]]) {
    const at = (t) => from + (to - from) * t;
    const { hz } = pitch(voice(1, at));
    for (let i = 10; i < 90; i++) assert.ok(Math.abs(12 * Math.log2(hz[i] / at(i / FRAMES))) < 0.5, `${from} to ${to} at ${i}: ${hz[i]}`);
  }
  assert.ok(pitch(new Float32Array(RATE)).hz.every((h) => h === 0));
  assert.equal(pitch(new Float32Array(0)).hz.length, 0);
});

test("tones are those that are spoken, not those of the dictionary", () => {
  const tones = (text) => syllables(text).map((s) => s.tone).join("");
  assert.equal(tones("你好"), "23");
  assert.equal(tones("不对"), "24");
  assert.equal(tones("一个"), "24");
  assert.equal(tones("你，好"), "33"); // a pause keeps the third tone
  assert.equal(syllables("我吃了3个 pizza。").length, 4);
});

test("syllables are found again behind other characters, and missing ones are not", () => {
  const found = (a, b) => align(syllables(a), syllables(b));
  assert.deepEqual(found("我想买书", "我想卖书"), [0, 1, 2, 3]);
  assert.deepEqual(found("我想买书", "我买书"), [0, -1, 1, 2]);
  assert.deepEqual(found("我想买书", ""), [-1, -1, -1, -1]);
});

test("each syllable gets its own part of the pitch, and one that was not heard gets none", () => {
  const samples = voice(1, (t) => (t < 0.5 ? 200 : 300 - 200 * (t - 0.5)));
  const [first, second, third] = follow({ samples, characters: [["妈", 0.1], ["去", 0.5]] }, syllables("妈去吗"));
  assert.ok(Math.max(...first) - Math.min(...first) < 0.5);
  assert.ok(second[0] - second.at(-1) > 4 && second[0] > first[0]);
  assert.equal(third, null);
});

test("curves break where there is no voice, and names are escaped", () => {
  assert.equal(path([null, 0, 0, null, 0]).match(/M/g).length, 2);
  assert.equal(path([]), "");
  const s = { text: "<", pinyin: "x", tone: 3, own: [1, 2], model: [1, 2] };
  const html = tonesView({ syllables: [s], spoken: true }, "Lin Yue");
  assert.match(html, /Dashed line: Lin Yue/);
  assert.match(tonesView({ syllables: [{ ...s, model: null }], spoken: false }, "Lin Yue"), /download the tutors' own voices/);
  assert.ok(!html.includes("><<"));
});
