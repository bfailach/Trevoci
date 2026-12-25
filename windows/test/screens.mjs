// Drives the real program in a browser, with stand-ins for Ollama and for the
// browser's speech services. Usage: node test/screens.mjs <output folder>
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
const [, , out] = process.argv;
const PAGE = "http://localhost:47813";

const TURNS = [
  { reply: "你好！我刚下班，饿死了。你今天吃了什么？", pinyin: "Nǐ hǎo! Wǒ gāng xiàbān, è sǐ le. Nǐ jīntiān chī le shénme?", translation: "Hi! I just got off work and I'm starving. What did you eat today?", hint: { text: "我吃了面条。", pinyin: "Wǒ chī le miàntiáo.", meaning: "I ate noodles." }, scene_done: false },
  { reply: "面条很好！辣不辣？", pinyin: "Miàntiáo hěn hǎo! Là bu là?", translation: "Noodles are great! Were they spicy?", hint: { text: "有一点辣。", pinyin: "Yǒu yìdiǎn là.", meaning: "A little spicy." }, scene_done: true },
];
const CHECK = { better: "我昨天吃了面条。", pinyin: "Wǒ zuótiān chī le miàntiáo.", why: "Time words go before the verb." };
const RECAP = { summary: "You talked about food with Lin Yue.", went_well: "You answered in a full sentence.", mistakes: [{ pattern: "Time word after the verb", said: "我吃面条昨天", better: "我昨天吃了面条。" }], facts: ["Likes noodles."], next_focus: "Put time words before the verb.", cards: [{ front: "面条", pinyin: "miàntiáo", back: "noodles", example: "我昨天吃了面条。" }] };

let installed = false;
let failNext = false;
let turn = 0;
const requests = [];
const ollama = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const say = (...parts) => parts.forEach((p) => response.write(JSON.stringify(p) + "\n"));
  if (request.url === "/api/version") say({ version: "test" });
  else if (request.url === "/api/ps") say({ models: [{ name: "gemma4:12b" }, { name: "someone-else:7b" }] });
  else if (request.url === "/api/tags") say({ models: installed ? [{ name: "gemma4:12b" }] : [] });
  else if (request.url === "/api/pull") {
    say({ status: "pulling", digest: "a", total: 8e9, completed: 3e9 });
    await new Promise((r) => setTimeout(r, 700));
    say({ status: "success" });
    installed = true;
  } else {
    const q = JSON.parse(body);
    requests.push({ url: request.url, origin: request.headers.origin, ...q });
    if (failNext && q.messages?.length) {
      failNext = false;
      response.statusCode = 500;
      say({ error: "out of memory" });
    } else if (q.format) {
      const fields = Object.keys(q.format.properties);
      const answer = fields.includes("cards") ? RECAP : fields.includes("better") ? CHECK : TURNS[turn++];
      for (const text of JSON.stringify(answer).match(/[\s\S]{1,9}/g)) say({ message: { content: text }, done: false });
      say({ message: { content: "" }, done: true, done_reason: "stop" });
    } else say({ done: true, done_reason: "load" });
  }
  response.end();
}).listen(11434, "127.0.0.1");

const home = mkdtempSync(join(tmpdir(), "trevoci-"));
const app = spawn(process.execPath, ["main.mjs"], { cwd: new URL("..", import.meta.url), stdio: "inherit", env: { ...process.env, APPDATA: home, LOCALAPPDATA: home, TREVOCI_NO_WINDOW: "1" } });
const ended = new Promise((resolve) => app.on("exit", resolve));
for (let i = 0; i < 50; i++) if (await fetch(`${PAGE}/status`).then(() => true, () => new Promise((r) => setTimeout(r, 100)))) break;

// Other websites must not reach the data or the model.
const { request } = await import("node:http");
const withHost = (host) => new Promise((resolve) => request({ host: "127.0.0.1", port: 47813, path: "/data", headers: { host } }, (r) => resolve(r.statusCode)).end());
assert.equal(await withHost("evil.example:47813"), 403);
assert.equal((await fetch(`${PAGE}/data`, { method: "PUT", body: "{}" })).status, 403);
assert.equal((await fetch(`${PAGE}/api/chat`, { method: "POST", body: "{}" })).status, 403);
assert.equal((await fetch(`${PAGE}/data`, { method: "PUT", body: "{half", headers: { "x-trevoci": "1" } })).status, 400);
assert.equal((await fetch(`${PAGE}/api/delete`, { method: "POST", body: "{}", headers: { "x-trevoci": "1" } })).status, 405);

const browser = await chromium.launch();
const problems = [];
const context = await browser.newContext({ viewport: { width: 1120, height: 740 } });
await context.addInitScript(() => {
  const list = [["zh-CN", "Google 普通话"], ["zh-TW", "Google 國語"], ["it-IT", "Google italiano"], ["it-IT", "Elsa Online (Natural)"], ["fr-FR", "Google français"]].map(([lang, name]) => ({ lang, name }));
  window.spoken = [];
  Object.defineProperty(window, "speechSynthesis", { value: Object.assign(new EventTarget(), {
    getVoices: () => list,
    cancel() {},
    speak(u) { spoken.push([u.text, u.voice.name]); window.utterance = u; setTimeout(() => u.onstart(), 20); },
  }) });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.webkitSpeechRecognition = window.SpeechRecognition = class {
    start() { window.recognition = this; setTimeout(() => this.onstart(), 20); }
    stop() { setTimeout(() => this.onend(), 20); }
    abort() { setTimeout(() => this.onend(), 20); }
  };
  window.hear = (...texts) => recognition.onresult({ results: texts.map((transcript) => [{ transcript }]) });
});
const page = await context.newPage();
page.on("pageerror", (e) => problems.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/500|speaking failed/.test(m.text()) && problems.push(m.text()));
const shot = (name, p = page) => p.screenshot({ path: `${out}/${name}.png` });
const tap = (name) => page.click(`[data-do="${name}"]`);

await page.goto(PAGE);
await page.waitForSelector("text=Download the language model");
await shot("1-setup");
await tap("download");
await page.waitForSelector("text=3.0 of 8.0 GB");
await shot("2-downloading");
await tap("skipVoices");
await page.waitForSelector("text=Ciao!");
for (const id of ["it", "fr", "zh"]) {
  await page.click(`.languages [data-arg="${id}"]`);
  await page.click("text=/^Meet /");
  await shot(`3-home-${id}`);
}

failNext = true;
await page.click('.scenes [data-arg="free"]');
await page.waitForSelector("text=out of memory");
await tap("retry");
await page.waitForSelector(".tutor .links");
await page.waitForSelector("#stage.talking");
assert.deepEqual(await page.evaluate(() => spoken.at(-1)), ["你好！", "Google 普通话"]);
await shot("4-talking");

// The learner interrupts with the space bar and pauses mid-sentence.
await page.keyboard.press("Space");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => hear("我吃面条", "昨天"));
await shot("5-listening");
await page.waitForSelector(".fix", { timeout: 6000 }); // ends by itself after silence
await page.waitForSelector("#stage.talking");
while (await page.evaluate(() => document.querySelector("#stage").classList.contains("talking"))) {
  await page.evaluate(() => utterance.onend());
  await page.waitForTimeout(40);
}

await tap("tryFix");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => { hear("我昨天吃面条"); recognition.stop(); });
await page.waitForSelector(".unit.missed");
assert.equal(await page.textContent(".unit.missed"), "了");
await tap("hint");
await shot("6-correction");

await tap("leave");
await page.waitForSelector("text=New cards");
await shot("7-recap");
await page.click('.tabs [data-arg="review"]');
await tap("show");
await shot("8-review");
await page.click('[data-arg="yes"]');
await page.waitForSelector("text=Nothing due");
await page.click('.tabs [data-arg="progress"]');
await shot("9-progress");
await page.click('.tabs [data-arg="settings"]');
await page.click('.languages [data-arg="it"]');
assert.equal(await page.inputValue("#voice"), "Elsa Online (Natural)");
await shot("10-settings");

const saved = JSON.parse(readFileSync(join(home, "Trevoci", "data.json"), "utf8"));
assert.deepEqual(saved.languages.zh.facts, ["Likes noodles."]);
assert.equal(saved.languages.zh.sessions.length, 1);
turn = 0;
await page.reload();
await tap("skipVoices");
await page.click('.languages [data-arg="zh"]');
await page.click('.scenes [data-arg="order"]');
await page.waitForSelector(".tutor .links");
const chats = requests.filter((r) => r.format);
assert.match(chats.at(-1).messages[0].content, /Likes noodles/);
// The check starts exactly like the turn before it, so the model need not reread.
const at = chats.findIndex((r) => r.format.properties.better);
assert.deepEqual(chats[at].messages.slice(0, -1), chats[at - 1].messages.slice(0, -1));
assert.ok(requests.every((r) => r.origin === undefined));

// The tutors' own voices: offered when missing, then used instead of the browser's.
let voices = "missing";
const asked = [];
const wav = Buffer.alloc(44 + 8000);
wav.write("RIFF"); wav.writeUInt32LE(36 + 8000, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
[1, 1].forEach((v, i) => wav.writeUInt16LE(v, 20 + 2 * i)); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(8000, 40);
let voiceFails = false;
await context.route("**/status", (route) => route.fulfill({ json: { ollama: "running", voices } }));
await context.route("**/voices", (route) => {
  voices = "ready";
  return route.fulfill({ body: '{"digest":"a","total":5e8,"completed":2e8}\n' });
});
await context.route("**/speak", (route) => {
  const ask = route.request().postDataJSON();
  asked.push(ask);
  if (voiceFails) return route.fulfill({ status: 500 });
  return ask.text ? route.fulfill({ body: wav, contentType: "audio/wav" }) : route.fulfill({ status: 204 });
});
turn = 0;
await page.reload();
await page.waitForSelector("text=Download the tutors' voices");
await shot("12-voices");
await tap("downloadVoices");
await page.click('.languages [data-arg="zh"]');
await page.click('.scenes [data-arg="free"]');
await page.waitForSelector("#stage.talking");
await page.waitForSelector("#stage.idle");
assert.deepEqual(asked.filter((a) => a.text).map((a) => a.text), ["你好！我刚下班，饿死了。", "你今天吃了什么？"]);
assert.deepEqual(await page.evaluate(() => spoken), []);
await page.click('[data-do="replay"]');
await page.waitForSelector("#stage.talking");
await page.keyboard.press("Space");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => recognition.abort());
voiceFails = true;
await page.click('[data-do="replay"]');
await page.waitForFunction(() => spoken.length > 0); // falls back to the browser
await tap("leave");

const small = await context.newPage();
await small.setViewportSize({ width: 420, height: 700 });
await small.emulateMedia({ colorScheme: "dark" });
await small.goto(PAGE);
await small.waitForSelector(".scenes");
await shot("11-narrow-dark", small);
for (const p of [page, small]) assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
assert.deepEqual(problems, []);
await browser.close();
if (process.env.WAIT_FOR_END) {
  // With no window left the program unloads its own model and ends.
  await ended;
  assert.deepEqual(requests.filter((r) => r.url === "/api/generate").map((r) => [r.model, r.keep_alive]), [["gemma4:12b", 0]]);
}
app.kill();
ollama.close();
console.log("Screen checks passed");
