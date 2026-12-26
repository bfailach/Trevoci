// Opens the real window, with a stand-in for Ollama, and closes it again.
// Usage: node test/window.mjs <output folder>, with a display and Electron installed.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const { _electron } = require(process.env.PLAYWRIGHT ?? "playwright");
const electron = process.env.ELECTRON ?? require("electron");
const [, , out] = process.argv;
const PAGE = "http://localhost:47813";
const folder = fileURLToPath(new URL("..", import.meta.url));

const freed = [];
const ollama = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  if (request.url === "/api/generate") freed.push(JSON.parse(body));
  const answers = { "/api/version": { version: "test" }, "/api/tags": { models: [{ name: "gemma4:12b" }] }, "/api/ps": { models: [{ name: "gemma4:12b" }, { name: "someone-else:7b" }] } };
  response.end(JSON.stringify(answers[request.url] ?? { done: true }) + "\n");
}).listen(11434, "127.0.0.1");

const home = mkdtempSync(join(tmpdir(), "orbish-window-"));
const env = { ...process.env, APPDATA: home, LOCALAPPDATA: home };
const args = [...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), "--use-fake-device-for-media-stream", folder];
const open = async () => {
  const app = await _electron.launch({ executablePath: electron, args, env });
  const page = await app.firstWindow();
  await page.waitForSelector("text=Download the tutors' voices");
  return [app, page];
};
const close = async (app) => {
  const ended = new Promise((resolve) => app.process().on("exit", resolve));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await ended;
  assert.ok(await fetch(PAGE).then(() => false, () => true), "the server ends with the window");
};

let [app, page] = await open();
assert.equal(new URL(page.url()).origin, PAGE);
await page.screenshot({ path: `${out}/window.png` });

// The microphone and copying are allowed, the camera is not.
const media = (what) => page.evaluate((w) => navigator.mediaDevices.getUserMedia(w).then((s) => s.getTracks().length, (e) => e.name), what);
assert.equal(await media({ audio: true }), 1);
assert.equal(await media({ video: true }), "NotAllowedError");
await page.evaluate(() => navigator.clipboard.writeText("copied"));
assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), "copied");

// A second start shows the window that is there.
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
await new Promise((resolve) => spawn(electron, args, { env, stdio: "ignore" }).on("exit", resolve));
assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isMinimized())), [false]);

// If the server ends by itself, it can be started again.
await app.evaluate(({ app, dialog }) => {
  dialog.showMessageBoxSync = () => 0; // Try again
  process.kill(app.getAppMetrics().find((p) => p.name === "Orbish server").pid);
});
await page.waitForEvent("load");
await page.waitForSelector("text=Download the tutors' voices");

// What was changed just before closing is kept, and so is the size.
await page.click('[data-do="skipVoices"]');
await page.click('.languages [data-arg="fr"]');
await page.waitForSelector("text=/^Meet /");
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 700));
await page.waitForTimeout(300);
await close(app);
assert.deepEqual(freed, [{ model: "gemma4:12b", keep_alive: 0 }]);
assert.equal(JSON.parse(readFileSync(join(home, "Orbish", "data.json"), "utf8")).current, "fr");

[app, page] = await open();
assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize()), [1000, 700]);
// The window does not leave Orbish.
await page.evaluate(() => void (location.href = "http://127.0.0.1:11434/api/version"));
await page.waitForTimeout(300);
assert.equal(await app.evaluate(({ BrowserWindow }) => new URL(BrowserWindow.getAllWindows()[0].webContents.getURL()).origin), PAGE);
await close(app);
ollama.close();
console.log("Window checks passed");
