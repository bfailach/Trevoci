// Orbish for Windows. A small server for a browser window on this PC: it holds
// the interface, keeps the learning data in a file, passes requests to the
// language model in Ollama, and speaks for the tutors. Nothing here listens
// beyond this PC.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import http from "node:http";
import { homedir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as hearing from "./hearing.mjs";
import { placement } from "./placement.mjs";
import * as tones from "./tones.mjs";
import * as voices from "./voices.mjs";

const VERSION = "0.14.1";
const PORT = 47813;
const PAGE = `http://localhost:${PORT}`;
const OLLAMA = "http://127.0.0.1:11434";
const MAX_DATA = 20 << 20;
const MAX_RECORDING = 4 << 20; // two minutes
// How long the program waits for its first window, and outlives its last one.
const OPENING = 120_000;
const LINGERING = 30_000;

const WEB = fileURLToPath(new URL("web", import.meta.url));
const roaming = process.env.APPDATA ?? join(homedir(), ".config");
const local = process.env.LOCALAPPDATA ?? join(homedir(), ".cache");
const DATA = join(roaming, "Orbish", "data.json");
const FORMER = "Trevoci"; // the app's name up to 0.13

// ---- Web server --------------------------------------------------------------

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const routes = {
  "GET /data": readData,
  "PUT /data": writeData,
  "GET /status": status,
  "GET /window": holdWindow,
  "GET /performance": performance,
  "POST /browser": switchBrowser,
  "GET /api/tags": passToOllama,
  "POST /api/chat": passToOllama,
  "POST /api/pull": passToOllama,
  "POST /voices": (_, response) => downloadSpeech(response, voices.install, "the voices"),
  "POST /hearing": downloadHearing,
  "POST /hear": hear,
  "POST /speak": speak,
  "POST /tones": compareTones,
};

function answer(response, code, body, type = "text/plain; charset=utf-8") {
  response.writeHead(code, body === undefined ? {} : { "Content-Type": type });
  response.end(body);
}

const json = (response, value) => answer(response, 200, JSON.stringify(value), "application/json");

/**
 * Keeps other websites open in the browser away from the learning data and the
 * model. A page elsewhere can neither use this host name nor add the custom
 * header without permission, which is never given.
 */
async function handle(request, response) {
  await ready;
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(request.headers.host)) return answer(response, 403, "unknown host");
  if (request.method !== "GET" && !request.headers["x-orbish"]) return answer(response, 403, "missing header");
  response.setHeader("X-Orbish", VERSION);
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Security-Policy", "default-src 'self'; media-src blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");

  const { pathname } = new URL(request.url, PAGE);
  const route = routes[`${request.method} ${pathname}`];
  if (route) return route(request, response);
  if (request.method !== "GET") return answer(response, 405, "not allowed");
  return sendFile(pathname, response);
}

async function sendFile(pathname, response) {
  let path;
  try {
    path = normalize(join(WEB, decodeURIComponent(pathname === "/" ? "/index.html" : pathname)));
  } catch {
    return answer(response, 400, "not a valid address");
  }
  const type = TYPES[extname(path)];
  if (!path.startsWith(WEB + sep) || !type || !existsSync(path)) return answer(response, 404, "not found");
  // Pictures and fonts are asked for on every screen, and must not flicker.
  if (/^(image\/webp|font)/.test(type)) response.setHeader("Cache-Control", "private, max-age=3600");
  answer(response, 200, await readFile(path), type);
}

/** Reads a request's body, or resolves undefined if there is too much. */
async function readBody(request, limit) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size <= limit) parts.push(part);
  }
  return size > limit ? undefined : Buffer.concat(parts);
}

/** Reads a request's JSON, or resolves undefined if there is too much or it is not valid. */
async function readJSON(request, limit) {
  try {
    return JSON.parse((await readBody(request, limit)).toString("utf8"));
  } catch {
    return undefined;
  }
}

async function readData(_, response) {
  try {
    answer(response, 200, await readFile(DATA), "application/json");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    answer(response, 204);
  }
}

let saving = Promise.resolve();

async function writeData(request, response) {
  const data = await readJSON(request, MAX_DATA);
  if (data === undefined) return answer(response, 400, "not valid data");
  // Write beside the old file, then swap, so a crash never leaves half a file.
  const save = saving.then(async () => {
    await writeFile(`${DATA}.new`, JSON.stringify(data));
    await rename(`${DATA}.new`, DATA);
  });
  saving = save.catch(() => {});
  await save;
  answer(response, 204);
}

let windows = 0;
let closing = setTimeout(quit, OPENING);

/** Stays open for as long as a Orbish window does. When the last one has been gone for a while, the program ends. */
function holdWindow(_, response) {
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  response.flushHeaders();
  windows++;
  clearTimeout(closing);
  response.on("close", () => {
    windows--;
    if (windows === 0) closing = setTimeout(quit, LINGERING);
  });
}

// ---- Voices and listening ----------------------------------------------------

/** Reports progress in the same form as Ollama does for its models. */
async function downloadSpeech(response, install, what) {
  const stopped = new AbortController();
  response.on("close", () => stopped.abort());
  response.writeHead(200, { "Content-Type": "application/x-ndjson" });
  const report = (line) => response.write(JSON.stringify(line) + "\n");
  try {
    await install(report, stopped.signal);
  } catch (error) {
    if (!stopped.signal.aborted) {
      console.error("Download:", error);
      report({ error: `${what} could not be downloaded. Check the internet connection and the free disk space` });
    }
  }
  response.end();
}

/** Downloads the recognizer of one language. */
async function downloadHearing(request, response) {
  const { language } = (await readJSON(request, 1 << 10)) ?? {};
  if (!hearing.knows(language)) return answer(response, 400, "not a known language");
  return downloadSpeech(response, (...report) => hearing.install(language, ...report), "the recognizer");
}

/** Answers with a WAV file. With no text it only loads the voice. */
async function speak(request, response) {
  const ask = await readJSON(request, 64 << 10);
  if (!ask) return answer(response, 400, "not a valid request");
  if (!voices.has(ask.language)) return answer(response, 404, "no such voice");
  const sound = await voices.say(ask.language, String(ask.text ?? "").trim(), Number(ask.speed) || 1, () => response.destroyed);
  if (sound) answer(response, 200, sound, "audio/wav");
  else answer(response, 204);
}

/** Writes down a recording, in the language that the address names. An empty one only loads the recognizer. */
async function hear(request, response) {
  const recording = await readBody(request, MAX_RECORDING);
  if (!recording) return answer(response, 413, "too long");
  const language = new URL(request.url, PAGE).searchParams.get("language");
  if (!hearing.knows(language) || hearing.states()[language] !== "ready") return answer(response, 404, "not downloaded");
  json(response, await hearing.hear(recording, language));
}

/** Compares the tones in a recording with those of the Chinese sentence in the address. */
async function compareTones(request, response) {
  const recording = await readBody(request, MAX_RECORDING);
  if (!recording) return answer(response, 413, "too long");
  if (hearing.states().zh !== "ready") return answer(response, 404, "not downloaded");
  const sentence = new URL(request.url, PAGE).searchParams.get("sentence") ?? "";
  json(response, await tones.compare(recording, sentence));
}

// ---- Ollama --------------------------------------------------------------------

function passToOllama(request, response) {
  const { "content-type": type = "application/json" } = request.headers;
  const onward = http.request(OLLAMA + request.url, { method: request.method, headers: { "content-type": type } }, (from) => {
    response.writeHead(from.statusCode, { "Content-Type": from.headers["content-type"] ?? "application/json" });
    from.pipe(response);
    from.on("error", () => response.destroy());
  });
  onward.on("error", (error) => {
    if (response.destroyed) return;
    console.error("Ollama:", error.message);
    if (response.headersSent) response.destroy();
    else answer(response, 502);
  });
  response.on("close", () => onward.destroy());
  request.pipe(onward);
}

async function status(_, response) {
  let ollama = "running";
  if (!(await ollamaAnswers())) {
    ollama = findOllama() ? "stopped" : "missing";
    if (ollama === "stopped") startOllama();
  }
  json(response, { ollama, voices: voices.state(), hearing: hearing.states() });
}

/** What the interface needs to tell whether the model runs on the graphics card. */
async function performance(_, response) {
  const get = (path) => fetch(OLLAMA + path, { signal: AbortSignal.timeout(3000) }).then((r) => r.json());
  const [{ models }, { version }, log] = await Promise.all([get("/api/ps"), get("/api/version"), readLog()]);
  json(response, { loaded: models.map((m) => m.name), version, ...log });
}

/**
 * What Ollama's log says about the last model it loaded. The figures of
 * /api/ps cannot be used: a model with a helper ("draft") model beside it is
 * listed with the helper's size and its share of the graphics card.
 */
async function readLog() {
  try {
    const file = await open(join(local, "Ollama", "server.log"));
    try {
      const { size } = await file.stat();
      const length = Math.min(size, 8 << 20);
      const { buffer } = await file.read(Buffer.alloc(length), 0, length, size - length);
      return placement(buffer.toString("utf8"));
    } finally {
      await file.close();
    }
  } catch {
    return placement("");
  }
}

const ollamaAnswers = () =>
  fetch(`${OLLAMA}/api/version`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);

function findOllama() {
  const file = process.platform === "win32" ? "ollama.exe" : "ollama";
  const folders = [join(local, "Programs", "Ollama"), ...(process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":")];
  return folders.filter(Boolean).map((folder) => join(folder, file)).find(existsSync);
}

let ollama = null; // set when this program started Ollama itself

async function startOllama() {
  const path = findOllama();
  if (!path || ollama || (await ollamaAnswers()) || ollama) return;
  ollama = spawn(path, ["serve"], { stdio: "ignore", windowsHide: true });
  ollama.on("error", (error) => {
    console.error("Could not start Ollama:", error.message);
    ollama = null;
  });
  ollama.on("exit", () => (ollama = null));
}

/** Frees the graphics card. Ollama itself is only closed if this program was the one that opened it. */
async function stopOllama() {
  try {
    const signal = AbortSignal.timeout(5000);
    const { models } = await (await fetch(`${OLLAMA}/api/ps`, { signal })).json();
    for (const { name } of models.filter((m) => m.name.startsWith("gemma4:"))) {
      await fetch(`${OLLAMA}/api/generate`, { method: "POST", body: JSON.stringify({ model: name, keep_alive: 0 }), signal });
    }
  } catch {
    // Ollama is not running, so there is nothing to free.
  }
  ollama?.kill();
}

// ---- Start and finish --------------------------------------------------------------

async function quit() {
  await saving;
  await stopOllama();
  process.exit(0);
}

/** Opens Orbish in the other browser now, as chosen in Settings. */
async function switchBrowser(request, response) {
  const ask = await readJSON(request, 1 << 10);
  if (!Object.hasOwn(BROWSERS, ask?.browser)) return answer(response, 400, "not a known browser");
  openWindow(ask.browser);
  answer(response, 204);
}

const BROWSERS = {
  edge: "Microsoft\\Edge\\Application\\msedge.exe",
  chrome: "Google\\Chrome\\Application\\chrome.exe",
};

const chosenBrowser = () => readFile(DATA, "utf8").then((data) => JSON.parse(data).browser, () => undefined);

/** Both browsers recognize speech. Edge comes first, because it also has natural voices. */
function openWindow(chosen) {
  if (process.env.ORBISH_NO_WINDOW || process.platform !== "win32") return console.log(`Open ${PAGE}`);
  const start = (path, ...args) => spawn(path, args, { detached: true, stdio: "ignore" }).on("error", (error) => console.error(`Open ${PAGE} in Edge or Chrome.`, error.message)).unref();
  const roots = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].map((name) => process.env[name]).filter(Boolean);
  const browser = (chosen === "chrome" ? [BROWSERS.chrome, BROWSERS.edge] : [BROWSERS.edge, BROWSERS.chrome])
    .flatMap((file) => roots.map((root) => join(root, file)))
    .find(existsSync);
  if (browser) start(browser, `--app=${PAGE}`, "--window-size=1280,820");
  else start("rundll32", "url.dll,FileProtocolHandler", PAGE);
}

async function alreadyRunning() {
  const running = await fetch(`${PAGE}/status`, { signal: AbortSignal.timeout(3000) }).then((r) => r.headers.get("x-orbish") ?? r.headers.get(`x-${FORMER}`), () => null);
  if (running === VERSION) {
    openWindow(await chosenBrowser());
    process.exit(0);
  }
  console.error(running
    ? "Another version of Orbish, or Trevoci, is still open. Close its window, wait a minute, then start this one again."
    : `Orbish could not start, because another program is using port ${PORT}.`);
  process.exit(1);
}

/** Takes over what was kept under the former name. The learning data is copied, and the large voices are moved. */
async function moveIn() {
  await mkdir(join(roaming, "Orbish"), { recursive: true });
  const data = join(roaming, FORMER, "data.json");
  if (!existsSync(DATA) && existsSync(data)) {
    await copyFile(data, `${DATA}.part`);
    await rename(`${DATA}.part`, DATA);
  }
  const speech = join(local, "Orbish", "voices");
  const former = join(local, FORMER, "voices");
  if (existsSync(speech) || !existsSync(former)) return speech;
  try {
    await mkdir(join(local, "Orbish"), { recursive: true });
    await rename(former, speech);
    return speech;
  } catch (error) {
    console.warn("The voices stay in their former folder for now.", error.message);
    return former;
  }
}

/** Everything the requests need. It starts once the port is ours, so that no other version is running. */
async function prepare() {
  const speech = await moveIn();
  await voices.prepare(speech);
  await hearing.prepare(speech);
}

let begin;
const ready = new Promise((resolve) => (begin = resolve)).then(prepare);

const server = http.createServer((request, response) => {
  handle(request, response).catch((error) => {
    console.error(error);
    if (response.headersSent) response.destroy();
    else answer(response, 500, "it did not work");
  });
});
server.on("error", (error) => {
  if (error.code === "EADDRINUSE") return alreadyRunning();
  throw error;
});
server.listen(PORT, "127.0.0.1", async () => {
  begin();
  await ready;
  startOllama();
  openWindow(await chosenBrowser());
});
