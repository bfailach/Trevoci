// Drives the built interface at phone size with a stand-in for the Android
// shell and for Claude. Run after build.sh: node test/screens.mjs <output folder>
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");

const out = process.argv[2];
const ORIGIN = "https://appassets.androidplatform.net";
const WWW = new URL("../app/src/main/assets/www", import.meta.url).pathname;
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2" };

const TURNS = {
  zh: [
    { reply: "你好！我刚下班，饿死了。你今天吃了什么？", pinyin: "Nǐ hǎo! Wǒ gāng xiàbān, è sǐ le. Nǐ jīntiān chī le shénme?", translation: "Hi! I just got off work and I'm starving. What did you eat today?", corrections: [], hint: { text: "我吃了面条。", pinyin: "Wǒ chī le miàntiáo.", meaning: "I ate noodles." }, scene_done: false },
    { reply: "面条很好！辣不辣？", pinyin: "Miàntiáo hěn hǎo! Là bu là?", translation: "Noodles are great! Were they spicy?", corrections: [{ said: "我吃面条昨天", better: "我昨天吃了面条。", pinyin: "Wǒ zuótiān chī le miàntiáo.", why: "Time words go before the verb." }], hint: { text: "有一点辣。", pinyin: "Yǒu yìdiǎn là.", meaning: "A little spicy." }, scene_done: true },
  ],
};
const RECAP = { summary: "You talked about food with Lin Yue.", went_well: "You answered in a full sentence.", mistakes: [{ pattern: "Time word after the verb", said: "我吃面条昨天", better: "我昨天吃了面条。" }], facts: ["Likes noodles."], next_focus: "Put time words before the verb.", cards: [{ front: "面条", pinyin: "miàntiáo", back: "noodles", example: "我昨天吃了面条。" }] };

function sse(value) {
  const json = JSON.stringify(value);
  const events = [
    ["message_start", { message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 1 } } }],
    ["content_block_start", { index: 0, content_block: { type: "text", text: "" } }],
    ...json.match(/[\s\S]{1,9}/g).map((t) => ["content_block_delta", { index: 0, delta: { type: "text_delta", text: t } }]),
    ["content_block_stop", { index: 0 }],
    ["message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 300 } }],
    ["message_stop", {}],
  ];
  return events.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`).join("");
}

const browser = await chromium.launch();
const problems = [];
async function open(options, voice = true) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1.5, ...options })).newPage();
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("401") && problems.push(m.text()));
  await page.route(`${ORIGIN}/**`, (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/favicon.ico") return r.fulfill({ status: 204 });
    return r.fulfill({ body: readFileSync(WWW + path), contentType: TYPES[path.split(".").pop()] });
  });
  if (voice) {
    await page.addInitScript(() => {
      const emit = (n, d) => setTimeout(() => window.onNative(n, d), 30);
      window.calls = [];
      window.Native = {
        listen: (l) => { calls.push(["listen", l]); emit("listening", {}); },
        finishListening: () => emit("heard", { text: window.nextHeard }),
        cancelListening: () => calls.push(["cancel"]),
        speak: (id, text, l) => { calls.push(["speak", text, l]); window.lastSpeech = id; emit("speakStart", { id }); },
        stopSpeaking: () => {},
        loadKey: () => localStorage.getItem("testkey") ?? "",
        saveKey: (k) => (localStorage.setItem("testkey", k), true),
        openVoiceSettings() {}, share() {},
      };
    });
  }
  await page.goto(`${ORIGIN}/index.html`);
  return page;
}

const page = await open({});
const requests = [];
let mode = "ok";
let turn = 0;
await page.route("https://api.anthropic.com/**", async (r) => {
  if (r.request().method() === "OPTIONS") return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
  const body = r.request().postDataJSON();
  requests.push(body);
  const headers = { "access-control-allow-origin": "*", "content-type": "text/event-stream" };
  if (mode === "401") return r.fulfill({ status: 401, headers: { ...headers, "content-type": "application/json" }, body: '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}' });
  const isRecap = body.system.startsWith("You keep the learning record");
  return r.fulfill({ status: 200, headers, body: sse(isRecap ? RECAP : TURNS.zh[turn++]) });
});
const shot = (name, p = page) => p.screenshot({ path: `${out}/${name}.png` });
const tap = (name) => page.click(`[data-do="${name}"]`);

await shot("1-first");
for (const id of ["it", "fr", "zh"]) {
  await page.click(`.languages [data-arg="${id}"]`);
  await page.click("text=/^Meet /");
  await shot(`2-home-${id}`);
}
await page.click('.scenes [data-arg="free"]');
await page.fill("#apiKey", "sk-ant-test");
await shot("3-settings");
await page.click("text=Save key");
await page.click('.tabs [data-arg="home"]');

mode = "401";
await page.click('.scenes [data-arg="free"]');
await page.waitForSelector(".problem");
await shot("4-error");
mode = "ok";
await tap("retry");
await page.waitForSelector(".tutor .links");
assert.deepEqual(await page.evaluate(() => calls.at(-1)), ["speak", TURNS.zh[0].reply, "zh-CN"]);
await page.waitForSelector("#stage.talking");
await shot("5-talking");

// The learner interrupts the tutor and answers aloud.
await tap("mic");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => window.onNative("partial", { text: "我吃面条" }));
await shot("6-listening");
await page.evaluate(() => (window.nextHeard = "我吃面条昨天"));
await tap("mic");
await page.waitForSelector(".fix");
await page.evaluate(() => window.onNative("speakEnd", { id: window.lastSpeech }));
await page.waitForSelector("#stage.idle");

// Say the corrected sentence, missing one word.
await tap("tryFix");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => (window.nextHeard = "我昨天吃面条"));
await tap("mic");
await page.waitForSelector(".unit.missed");
assert.equal(await page.textContent(".unit.missed"), "了");
assert.ok(await page.evaluate(() => {
  const mark = document.querySelector(".unit.missed").getBoundingClientRect();
  const lines = document.querySelector("#lines").getBoundingClientRect();
  return mark.top >= lines.top && mark.bottom <= lines.bottom;
}), "the result of the drill is in view");
await tap("hint");
await shot("7-correction");

// Leaving the app while listening must not leave the microphone stuck on.
await tap("mic");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => window.onNative("paused", { askingPermission: false }));
await page.waitForSelector("#stage:not(.listening)");

await tap("leave");
await page.waitForSelector("text=New cards");
await shot("8-recap");
await page.click('.tabs [data-arg="review"]');
await tap("show");
await shot("9-review");
await page.click('[data-arg="yes"]');
await page.waitForSelector("text=Nothing due");
await page.click('.tabs [data-arg="progress"]');
await shot("10-progress");
await page.reload();
await page.waitForSelector("text=Put time words before the verb.");
assert.equal(await page.evaluate(() => window.handleBack()), false);

// The next conversation starts from what was learned.
turn = 0;
await page.click('.scenes [data-arg="order"]');
await page.waitForSelector(".tutor .links");
assert.match(requests.at(-1).system, /Likes noodles/);
assert.match(requests.at(-1).system, /Time word after the verb/);
assert.equal(requests[0].model, "claude-opus-5-6");
assert.equal(await page.evaluate(() => window.handleBack()), true);
await page.waitForSelector(".scenes");

const dark = await open({ colorScheme: "dark", viewport: { width: 360, height: 640 } }, false);
await dark.click("text=/^Meet /");
await shot("11-dark-small", dark);
for (const p of [page, dark]) {
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
}
assert.deepEqual(problems, []);
await browser.close();
console.log("Interface checks passed");
