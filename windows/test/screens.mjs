// Drives the real program in a browser, with stand-ins for Ollama and for the
// browser's speech services. Usage: node test/screens.mjs <output folder>
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
const [, , out] = process.argv;
const PAGE = "http://localhost:47813";

const TURNS = [
  { reply: "你好！我刚下班，饿死了。你今天吃了什么？", feeling: "happy", pinyin: "Nǐ hǎo! Wǒ gāng xiàbān, è sǐ le. Nǐ jīntiān chī le shénme?", translation: "Hi! I just got off work and I'm starving. What did you eat today?", hint: { text: "我吃了面条。", pinyin: "Wǒ chī le miàntiáo.", meaning: "I ate noodles." }, scene_done: false },
  { reply: "面条很好！辣不辣？", feeling: "surprised", pinyin: "Miàntiáo hěn hǎo! Là bu là?", translation: "Noodles are great! Were they spicy?", hint: { text: "有一点辣。", pinyin: "Yǒu yìdiǎn là.", meaning: "A little spicy." }, scene_done: true },
];
const CHECK = { better: "我昨天吃了面条。", pinyin: "Wǒ zuótiān chī le miàntiáo.", why: "Time words go before the verb." };
const ENCOUNTERS = [
  { title: "The Wrong Suitcase", situation: "You are at the baggage belt. Someone is walking away with your suitcase, and theirs is still going round.", role: "a hurried traveller who is sure of being right", goal: "Stop them, and describe your suitcase.", complication: "The tag has come off.", new_goal: "Prove that it is yours." },
  { title: "One <Umbrella>", situation: "It pours at the bus stop.", role: "a shy student", goal: "Offer to share, and ask where they are going.", complication: "The last bus has gone.", new_goal: "Find another way home." },
];
const EXERCISES = { exercises: [["I bought tea yesterday.", "我昨天买了茶。"], ["She comes today.", "她今天来。"], ["We ate at home yesterday.", "我们昨天在家吃了饭。"], ["I work <tomorrow>.", "我明天工作。"]].map(([english, answer]) => ({ english, answer, pinyin: "pīnyīn" })) };
const VERDICTS = { "我昨天买茶了": { better: "我昨天买茶了。", pinyin: "p", why: "", fits: true }, "她来今天": { better: "她今天来。", pinyin: "Tā jīntiān lái.", why: "Time words go before the verb.", fits: true }, "你好": { better: "你好。", pinyin: "p", why: "", fits: false } };
const RECAP = { summary: "You talked about food with Lin Yue.", went_well: "You answered in a full sentence.", mistakes: [{ pattern: "Time word after the verb", said: "我吃面条昨天", better: "我昨天吃了面条。" }], facts: ["Likes noodles."], next_focus: "Put time words before the verb.", cards: [{ front: "面条", pinyin: "miàntiáo", back: "noodles", example: "我昨天吃了面条。" }] };

let installed = false;
let failNext = false;
let turn = 0;
let invented = 0;
let holdReply = Promise.resolve(); // keeps the first reply half written until released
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
      const answer = fields.includes("cards") ? { ...RECAP, ...(fields.includes("memory") && { memory: "The learner shared an <umbrella> and promised to call." }) } : fields.includes("exercises") ? EXERCISES : fields.includes("fits") ? VERDICTS[q.messages[1].content.match(/The learner said: (.*)/)[1]] : fields.includes("better") ? CHECK : fields.includes("role") ? ENCOUNTERS[invented++ % 2] : TURNS[turn++];
      const parts = JSON.stringify(answer).match(/[\s\S]{1,9}/g);
      for (const [i, text] of parts.entries()) {
        if (answer.reply && i === 3) await holdReply;
        say({ message: { content: text }, done: false });
      }
      say({ message: { content: "" }, done: true, done_reason: "stop", eval_count: 80, eval_duration: 2e9 });
    } else say({ done: true, done_reason: "load" });
  }
  response.end();
}).listen(11434, "127.0.0.1");

const launch = (folder) => spawn(process.execPath, ["main.mjs"], { cwd: new URL("..", import.meta.url), stdio: "inherit", env: { ...process.env, APPDATA: folder, LOCALAPPDATA: folder, ORBISH_NO_WINDOW: "1" } });
async function answering() {
  for (let i = 0; i < 50; i++) if (await fetch(`${PAGE}/status`).then(() => true, () => new Promise((r) => setTimeout(r, 100)))) return;
}

// What was kept under the former name, Trevoci, comes along.
const former = mkdtempSync(join(tmpdir(), "orbish-former-"));
mkdirSync(join(former, "Trevoci", "voices", "some-voice"), { recursive: true });
writeFileSync(join(former, "Trevoci", "data.json"), '{"version":1,"languages":{}}');
const moved = launch(former);
await answering();
assert.equal(await fetch(`${PAGE}/data`).then((r) => r.text()), '{"version":1,"languages":{}}');
assert.ok(existsSync(join(former, "Trevoci", "data.json")));
assert.ok(existsSync(join(former, "Orbish", "voices", "some-voice")));
assert.ok(!existsSync(join(former, "Trevoci", "voices")));
moved.kill();
await new Promise((resolve) => moved.on("exit", resolve));

const home = mkdtempSync(join(tmpdir(), "orbish-"));
// The helper model's lines come last, and must not hide that the main one is split.
mkdirSync(join(home, "Ollama"));
writeFileSync(join(home, "Ollama", "server.log"), ["srv    load_model: loading model 'x'", "load_tensors: offloaded 20/49 layers to GPU", "load_tensors: offloaded 5/5 layers to GPU"].join("\r\n"));
const app = launch(home);
const ended = new Promise((resolve) => app.on("exit", resolve));
await answering();

// Other websites must not reach the data or the model.
const { request } = await import("node:http");
const withHost = (host) => new Promise((resolve) => request({ host: "127.0.0.1", port: 47813, path: "/data", headers: { host } }, (r) => resolve(r.statusCode)).end());
assert.equal(await withHost("evil.example:47813"), 403);
assert.equal((await fetch(`${PAGE}/data`, { method: "PUT", body: "{}" })).status, 403);
assert.equal((await fetch(`${PAGE}/api/chat`, { method: "POST", body: "{}" })).status, 403);
assert.equal((await fetch(`${PAGE}/data`, { method: "PUT", body: "{half", headers: { "x-orbish": "1" } })).status, 400);
assert.equal((await fetch(`${PAGE}/api/delete`, { method: "POST", body: "{}", headers: { "x-orbish": "1" } })).status, 405);

const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--enable-unsafe-swiftshader"] });
const problems = [];
const context = await browser.newContext({ viewport: { width: 1120, height: 740 } });
context.setDefaultTimeout(12000);
await context.addInitScript(() => {
  const list = [["zh-CN", "Google 普通话"], ["zh-TW", "Google 國語"], ["it-IT", "Google italiano"], ["it-IT", "Elsa Online (Natural)"], ["fr-FR", "Google français"]].map(([lang, name]) => ({ lang, name }));
  window.spoken = [];
  // Every sound effect, with what the tutor was doing when it began.
  window.sounded = [];
  const createGain = AudioContext.prototype.createGain;
  AudioContext.prototype.createGain = function () {
    const mood = document.querySelector("#stage")?.className.split(" ")[1];
    if (performance.now() - (window.soundedAt ?? -100) > 50) sounded.push(mood);
    window.soundedAt = performance.now();
    return createGain.call(this);
  };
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
page.on("console", (m) => m.type() === "error" && !/500|speaking failed|listening failed|reading the tones failed/.test(m.text()) && problems.push(m.text()));
// Every picture and font must arrive.
page.on("response", (r) => r.status() === 404 && problems.push(r.url()));
const shot = (name, p = page) => p.screenshot({ path: `${out}/${name}.png` });
const tap = (name) => page.click(`[data-do="${name}"]`);
/** Chooses a situation on the first screen and starts it. */
const begin = async (id, p = page) => {
  await p.click(`.picks [data-arg="${id}"]`);
  await p.click("#start");
};
const answer = async (text, p = page) => {
  if (!(await p.locator("#typed").count())) await p.click('[data-do="typing"]');
  await p.fill("#typed", text);
  await p.press("#typed", "Enter");
};

await page.goto(PAGE);
await page.waitForSelector("text=Download the language model");
await shot("1-setup");
await tap("download");
await page.waitForSelector("text=3.0 of 8.0 GB");
await shot("2-downloading");
await tap("skipVoices");
await page.waitForSelector("text=Ciao!");
await page.waitForFunction(() => document.querySelector(".orb.live canvas").width > 100);
// At rest its light moves, while the face stands still.
await page.waitForTimeout(1500);
const resting = async () => [await page.locator(".orb").screenshot(), await page.locator(".face").getAttribute("style")];
const [light, place] = await resting();
await page.waitForTimeout(700);
const [later, samePlace] = await resting();
assert.ok(!light.equals(later));
assert.equal(place, samePlace);
for (const id of ["it", "fr", "zh"]) {
  await page.click(`.languages [data-arg="${id}"]`);
  await page.click("text=/^Meet /");
  await shot(`3-home-${id}`);
}

// The arrows go round the situations, and the orb stays where it is.
await page.evaluate(() => (window.orb = document.querySelector("#stage")));
await page.keyboard.press("ArrowLeft");
assert.equal(await page.textContent("#title"), "Tell what happened");
await page.keyboard.press("ArrowRight");
await page.keyboard.press("ArrowRight");
assert.equal(await page.textContent("#title"), "Random encounter");
await page.click('.start [aria-label="Next situation"]');
assert.equal(await page.textContent("#title"), "Listening practice");
await page.click('.picks [data-arg="room"]');
await page.waitForTimeout(500);
await shot("3-home-room");
assert.ok(await page.evaluate(() => orb === document.querySelector("#stage")));

assert.match(await page.textContent(".notice"), /only 20 of the language model's 49 layers/);

failNext = true;
let releaseReply;
holdReply = new Promise((resolve) => (releaseReply = resolve));
await begin("free");
await page.waitForSelector("text=out of memory");
assert.ok(await page.locator("#stage.broken").count());
await tap("retry");
// The first sentence is spoken although the reply is only half written.
await page.waitForSelector("#stage.talking");
assert.deepEqual(await page.evaluate(() => spoken), [["你好！我刚下班，饿死了。", "Google 普通话"]]);
assert.equal(await page.locator(".tutor.ready").count(), 0);
releaseReply();
await page.waitForSelector("#lines > .tutor.ready");
await page.waitForSelector("#stage.talking.happy");
await page.evaluate(() => utterance.onend());
await page.waitForFunction(() => spoken.length === 2);
assert.equal(await page.evaluate(() => spoken[1][0]), "你今天吃了什么？");
await shot("4-talking");

// The learner interrupts with the space bar and pauses mid-sentence.
await page.keyboard.press("Space");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => hear("我吃面条", "昨天"));
await shot("5-listening");
await page.waitForSelector(".fix", { timeout: 6000 }); // ends by itself after silence
assert.equal(await page.textContent(".fix .better"), "我昨天吃了面条昨天。");
assert.equal(await page.textContent(".fix del"), "昨天");
await page.waitForSelector("#stage.talking");
while (await page.evaluate(() => document.querySelector("#stage").classList.contains("talking"))) {
  await page.evaluate(() => utterance.onend());
  await page.waitForTimeout(40);
}

// The mistake is signalled only now that the tutor is silent.
await page.waitForFunction(() => sounded.length === 1);
assert.equal(await page.evaluate(() => sounded[0]), "idle");

await tap("tryFix");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => { hear("我昨天吃面条"); recognition.stop(); });
await page.waitForSelector(".unit.missed");
await page.waitForSelector("#stage.wink");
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
await page.uncheck("#motion");
assert.equal(await page.evaluate(() => sounded.some((mood) => mood === "talking" || mood === "listening")), false);
await page.click('.tabs [data-arg="home"]');
assert.equal(await page.locator(".orb canvas").count(), 0);
await page.click('.tabs [data-arg="settings"]');
await page.check("#motion");
await page.waitForSelector("text=Only 20 of the language model's 49 layers");
await page.waitForSelector("text=40 tokens a second");
await context.grantPermissions(["clipboard-read", "clipboard-write"]);
await tap("report");
await page.waitForSelector("text=Report copied");
assert.match(await page.evaluate(() => navigator.clipboard.readText()), /20\/49 layers[\s\S]*offloaded 20\/49/);
await shot("10-settings");
await page.locator("#browser").scrollIntoViewIfNeeded();
await shot("10-settings-more");

const saved = JSON.parse(readFileSync(join(home, "Orbish", "data.json"), "utf8"));
assert.deepEqual(saved.languages.zh.facts, ["Likes noodles."]);
assert.equal(saved.languages.zh.sessions.length, 1);
turn = 0;
await page.reload();
await tap("skipVoices");
await page.click('.languages [data-arg="zh"]');
await begin("order");
await page.waitForSelector("#lines > .tutor.ready");
const chats = requests.filter((r) => r.format);
assert.match(chats.at(-1).messages[0].content, /Likes noodles/);
// The check starts exactly like the turn before it, so the model need not reread.
const at = chats.findIndex((r) => r.format.properties.better);
assert.deepEqual(chats[at].messages.slice(0, -1), chats[at - 1].messages.slice(0, -1));
assert.ok(requests.every((r) => r.origin === undefined));

// A random encounter can be exchanged, is played as it was told, and reaches the recap.
await tap("leave");
turn = 0;
await begin("surprise");
await page.waitForSelector("text=The Wrong Suitcase");
await shot("13-encounter");
await tap("another");
await page.waitForSelector("text=One <Umbrella>");
await tap("meet");
await page.waitForSelector("#lines > .tutor.ready");
assert.match(requests.at(-1).messages[0].content, /It pours at the bus stop[\s\S]*a shy student/);
await answer("我吃了面条");
await page.waitForSelector("text=面条很好");
// The first aim is reached early, which brings the complication and not yet the end.
await page.waitForSelector("#lines > .tutor.ready:last-child");
assert.equal(await page.locator("#stage.proud").count(), 0);
turn = 1;
await answer("我们一起走吧");
await page.waitForSelector("#aim >> text=Find another way home.");
await page.waitForFunction(() => document.querySelectorAll(".tutor.ready").length === 3);
await shot("14-complication");
const sprung = requests.filter((r) => r.format?.properties.reply).at(-1).messages.at(-1).content;
assert.match(sprung, /^我们一起走吧\n[\s\S]*The last bus has gone/);
// The note does not reach the correction or the recap.
assert.doesNotMatch(requests.at(-1).messages.at(-1).content, /last bus/);
assert.equal(await page.locator("#stage.proud").count(), 0);
turn = 1;
await answer("我叫出租车");
await page.waitForSelector("#stage.proud"); // now the aim is reached
await shot("14-aim-reached");
await tap("leave");
await page.waitForSelector("text=New cards");
await page.waitForSelector("text=You shared an <umbrella> and promised to call");
assert.match(requests.at(-1).messages[1].content, /Scene: One <Umbrella>/);
assert.doesNotMatch(requests.at(-1).messages[1].content, /last bus/);

// That person can be met again, and remembers.
await page.click('.tabs [data-arg="progress"]');
await shot("16-people");
await tap("meetAgain");
await page.waitForSelector("text=/You meet .+ again/");
await shot("17-meet-again");
assert.match(requests.at(-1).messages[1].content, /What happened before: The learner shared an <umbrella>/);
turn = 0;
await tap("meet");
await page.waitForSelector("#lines > .tutor.ready");
assert.match(requests.at(-1).messages[0].content, /met the learner before[\s\S]*promised to call/);
await tap("leave");

// A mistake is practised: first the learner's own sentence, then new ones.
await tap("practise");
await page.waitForSelector("text=1 of 5");
await shot("18-practise-own");
await page.fill("#exercise", "我吃面条昨天");
await page.press("#exercise", "Enter");
await page.waitForSelector(".fix .better");
await shot("19-practise-wrong");
await tap("repeatExercise");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => { hear("我昨天吃了面条"); recognition.stop(); });
await page.waitForSelector(".fix >> text=Right");
await page.keyboard.press("Enter"); // Next has the focus
await page.waitForSelector("text=I bought tea yesterday.");
await shot("20-practise-new");
for (const [said, verdict] of [["我昨天买茶了", "Right"], ["她今天来", "Right"], ["我们昨天在家吃了饭", "Right"], ["我明天工作", "Right"]]) {
  await page.fill("#exercise", said);
  await page.press("#exercise", "Enter");
  await page.waitForSelector(`.fix >> text=${verdict}`);
  await tap("nextExercise");
}
await page.waitForSelector("text=4 of 5 right");
await page.waitForSelector("text=Passed 1 of 3 times");
await shot("21-practised");
await tap("useIt");
await page.waitForSelector("text=Your aim");
assert.match(requests.at(-1).messages[1].content, /To practise: Time word after the verb/);
await tap("go");
assert.equal(await page.locator('[data-do="practise"]').count(), 0); // not due before tomorrow
await page.click('.tabs [data-arg="progress"]');
await tap("practiseThis");
await page.waitForSelector("text=1 of 5");
await tap("go");

// In listening practice the words stay hidden until they are written down or answered.
turn = 0;
await begin("listening");
await page.waitForSelector(".heard");
assert.doesNotMatch(await page.textContent("#lines"), /你好|starving|Nǐ hǎo/);
await shot("22-listening-hidden");
await page.fill("#heard", "ni hao wo gang xiaban ni jintian chi le shenme");
await page.press("#heard", "Enter");
await page.waitForSelector(".dictation");
assert.deepEqual(await page.locator(".dictation .missed").allTextContents(), ["è", "sǐ", "le"]);
await shot("23-listening-written");
await answer("我吃了面条");
await page.waitForSelector(".unread");
await page.waitForSelector(".heard");
assert.match(await page.textContent("#lines"), /你好/);
await tap("hide");
assert.match(await page.textContent("#lines"), /面条很好/);
await tap("leave");
await page.waitForSelector("text=New cards");
await page.click('.tabs [data-arg="home"]');
await shot("24-home");

// The tutors' own voices: offered when missing, then used instead of the browser's.
let voices = "missing";
const asked = [];
const wav = Buffer.alloc(44 + 8000);
wav.write("RIFF"); wav.writeUInt32LE(36 + 8000, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
[1, 1].forEach((v, i) => wav.writeUInt16LE(v, 20 + 2 * i)); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(8000, 40);
let voiceFails = false;
const hearing = { it: "missing", fr: "missing", zh: "missing" };
let hearingFails = false;
await context.route("**/status", (route) => route.fulfill({ json: { ollama: "running", voices, hearing } }));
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
await begin("free");
await page.waitForSelector("#stage.talking");
await page.waitForSelector("#stage.idle");
assert.deepEqual(asked.filter((a) => a.text).map((a) => a.text), ["你好！我刚下班，饿死了。", "你今天吃了什么？"]);
assert.deepEqual(await page.evaluate(() => spoken), []); // the own voice is preferred to one that is not natural
await page.click('[data-do="replay"]');
await page.waitForSelector("#stage.talking");
await page.keyboard.press("Space");
await page.waitForSelector("#stage.listening");
await page.evaluate(() => recognition.abort());
voiceFails = true;
await page.click('[data-do="replay"]');
await page.waitForFunction(() => spoken.length > 0); // falls back to the browser
await tap("leave");

// Speech is recognized on this PC once that is downloaded, from the microphone's own sound.
await context.grantPermissions(["microphone"]);
await context.route("**/hearing", (route) => {
  const { language } = route.request().postDataJSON();
  for (const id of language === "zh" ? ["zh"] : ["it", "fr"]) hearing[id] = "ready";
  return route.fulfill({ body: '{"digest":"hearing","total":163000000,"completed":80000000}\n' });
});
const heard = [];
const heardIn = new Set();
let heardText = "我吃了面条";
await context.route("**/hear?*", (route) => {
  heardIn.add(new URL(route.request().url()).searchParams.get("language"));
  const size = route.request().postDataBuffer()?.length ?? 0;
  if (size) heard.push(size);
  if (hearingFails) return route.fulfill({ status: 500 });
  return route.fulfill({ json: { text: size ? heardText : "", silence: heard.length < 4 ? 100 : 1600 } });
});
await page.reload();
await page.waitForSelector(".notice");
await shot("15-chinese-listening");
await tap("downloadHearing");
await page.waitForSelector(".languages");
assert.equal(await page.locator(".notice >> text=Download listening").count(), 0);
turn = 0;
await begin("free");
await page.waitForSelector("#lines > .tutor.ready");
await page.keyboard.press("Space");
await page.waitForSelector("#live >> text=我吃了面条");
await page.waitForSelector("text=面条很好"); // ends by itself after silence
assert.equal(heard.length, 4);
assert.deepEqual([...heardIn], ["zh"]);
assert.ok(heard.every((size, i) => i === 0 || size > heard[i - 1]), "each recording holds all of the answer so far");
await page.waitForSelector("#lines > .tutor.ready");

// The tones are drawn for a correction that is said again, and for a sentence that needed none.
const toned = [];
let tonesFail = false;
await context.route("**/tones?*", (route) => {
  if (tonesFail) return route.fulfill({ status: 500 });
  const sentence = new URL(route.request().url()).searchParams.get("sentence");
  toned.push([sentence, route.request().postDataBuffer().length > 0]);
  const fall = Array.from({ length: 12 }, (_, i) => 6 - i);
  const syllables = [["我", "wǒ", 3], ["昨", "zuó", 2], ["天", "tiān", 1], ["吃", "chī", 1], ["了", "le", 5], ["面", "miàn", 4], ["条", "tiáo", 2]]
    .map(([text, pinyin, tone], i) => ({ text, pinyin, tone, own: i === 2 ? null : fall, model: fall.toReversed() }));
  return route.fulfill({ json: { spoken: true, syllables } });
});
await page.waitForSelector(".fix");
await tap("tryFix");
await page.waitForSelector(".fix .tones >> text=not heard");
assert.equal(await page.locator(".tones li").count(), 7);
await page.locator(".tones").scrollIntoViewIfNeeded();
await shot("16-tones");
heardText = "我昨天吃了面条";
turn = 1;
await page.keyboard.press("Space");
await page.click("text=Compare my tones");
await page.waitForSelector(".mine + .tones");
assert.deepEqual(toned, [["我昨天吃了面条。", true], ["我昨天吃了面条", true]]);
tonesFail = true;
// The correction is no longer on screen: earlier lines come back when asked for.
assert.equal(await page.locator('[data-do="tryFix"]').isVisible(), false);
await tap("history");
await tap("tryFix");
await page.waitForSelector("text=The tones could not be read");
await page.waitForSelector("#stage.idle");
hearingFails = true;
await page.keyboard.press("Space");
await page.waitForSelector("text=Listening on this PC failed");
hearingFails = false;
await tap("leave");
await page.click('.tabs [data-arg="home"]');
await page.click('.languages [data-arg="fr"]');
await page.click(".notice >> text=Download listening for this PC, 490 MB");
await page.waitForSelector(".languages");
await page.click('.languages [data-arg="it"]'); // one download serves both
assert.equal(await page.locator(".notice >> text=Download listening").count(), 0);

const small = await context.newPage();
await small.setViewportSize({ width: 420, height: 700 });
await small.emulateMedia({ colorScheme: "dark" });
await small.goto(PAGE);
await small.waitForSelector(".picks");
await shot("11-narrow-dark", small);
// An answer given while the reply is still being written waits for it.
turn = 0;
holdReply = new Promise((resolve) => (releaseReply = resolve));
await small.click('.languages [data-arg="zh"]');
await begin("free", small);
await small.waitForSelector("#stage.talking");
await answer("我吃了面条", small);
await small.waitForSelector("#stage.thinking");
const before = requests.length;
await small.waitForTimeout(200);
assert.equal(requests.length, before);
releaseReply();
await small.waitForSelector("text=面条很好");
const answered = requests.slice(before).find((r) => r.format?.properties.reply);
assert.deepEqual(answered.messages.slice(-2).map((m) => m.role), ["assistant", "user"]);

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
