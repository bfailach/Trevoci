// Orbish for Windows: its window, its place in the Start menu, and the server
// that runs beside it for as long as the window is open.

import { app, BrowserWindow, dialog, Menu, session, shell, utilityProcess } from "electron";
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { local, roaming } from "./folders.mjs";

const PAGE = "http://localhost:47813";
const ID = "Orbish"; // what Windows groups the window and its shortcut by
const ICON = fileURLToPath(new URL("icon.ico", import.meta.url));
const FOLDER = join(local, "Orbish");
const LOG = join(FOLDER, "log.txt");
const SIZE = join(FOLDER, "window.json");
const STRIP = 32; // pixels at the top, for moving and closing the window
const ABORTED = -3; // how the engine calls a page that was replaced before it was complete
const STOPPING = 8000; // milliseconds that the server has to finish

let window;
let server;
let log;
let closing = false;
let openAgain = false; // Orbish was started once more while it was closing

// The window engine's own files stay apart from the learning data.
app.setPath("userData", join(FOLDER, "window"));
app.setAppUserModelId(ID);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (closing) openAgain = true;
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on("window-all-closed", finish);
  app.whenReady().then(begin).catch((error) => {
    dialog.showErrorBox("Orbish could not start", String(error?.message ?? error));
    app.exit(1);
  });
}

async function begin() {
  mkdirSync(FOLDER, { recursive: true });
  log = createWriteStream(LOG);
  addToStartMenu();
  allowOnlyWhatIsNeeded();
  // Not shown, but its keys work: Ctrl with +, - and 0 for the size of the text, and F11.
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: "View", submenu: [{ role: "zoomIn" }, { role: "zoomIn", accelerator: "CommandOrControl+=" }, { role: "zoomOut" }, { role: "resetZoom" }, { role: "togglefullscreen" }] }]));
  if (await serve()) openWindow();
}

// ---- The server ----------------------------------------------------------------

/** Starts the server. Resolves what went wrong, or undefined once it answers. */
function startServer() {
  const mine = utilityProcess.fork(fileURLToPath(new URL("server.mjs", import.meta.url)), [], { serviceName: "Orbish server", stdio: "pipe" });
  mine.stdout.pipe(log, { end: false });
  mine.stderr.pipe(log, { end: false });
  server = mine;
  return new Promise((resolve) => {
    let running = false;
    mine.on("message", ({ problem }) => {
      running = !problem;
      resolve(problem);
    });
    mine.on("exit", () => {
      if (server === mine) server = undefined;
      resolve(`Orbish could not start. The reason is in ${LOG}`);
      if (running && !closing) stopped();
    });
  });
}

/** Starts the server, again if it fails and the learner wants to. Resolves whether it runs. */
async function serve() {
  for (;;) {
    const problem = await startServer();
    if (!problem) return true;
    if (!ask(problem)) {
      closing = true;
      app.quit();
      return false;
    }
  }
}

const ask = (message) => dialog.showMessageBoxSync({ type: "warning", title: "Orbish", message, buttons: ["Try again", "Close"], defaultId: 0, cancelId: 1, noLink: true }) === 0;

/** The server ended by itself. What was learned is saved after every change, so it can start anew. */
async function stopped() {
  if (!ask(`Part of Orbish stopped unexpectedly. The reason may be in ${LOG}`)) return window?.close();
  if (await serve()) window?.reload();
}

/** Lets the server save and free the graphics card before the program ends. */
async function finish() {
  closing = true;
  const last = server;
  if (last) {
    await new Promise((resolve) => {
      last.on("exit", resolve);
      setTimeout(resolve, STOPPING);
      last.postMessage("stop");
    });
  }
  if (openAgain) app.relaunch();
  app.exit(0);
}

// ---- The window ------------------------------------------------------------------

function readSize() {
  try {
    const { width, height, maximized } = JSON.parse(readFileSync(SIZE, "utf8"));
    if (width > 0 && height > 0) return { width, height, maximized };
  } catch {
    // The first start, or a damaged file.
  }
  return { width: 1280, height: 820, maximized: false };
}

function openWindow() {
  const { width, height, maximized } = readSize();
  window = new BrowserWindow({
    width,
    height,
    minWidth: 420,
    minHeight: 560,
    show: false,
    title: "Orbish",
    icon: ICON,
    backgroundColor: "#000000",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#000000", symbolColor: "#a9abb3", height: STRIP },
    webPreferences: { spellcheck: false },
  });
  window.once("ready-to-show", () => (maximized ? window.maximize() : window.show()));
  window.on("close", () => {
    try {
      const { width, height } = window.getNormalBounds();
      writeFileSync(SIZE, JSON.stringify({ width, height, maximized: window.isMaximized() }));
    } catch (error) {
      console.warn("The size of the window was not kept:", error.message);
    }
  });
  window.on("closed", () => (window = undefined));

  // The window shows Orbish and nothing else. Links open in the usual browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => {
    if (new URL(event.url).origin !== PAGE) event.preventDefault();
  });
  window.webContents.on("did-fail-load", (_, code, description, __, isPage) => {
    if (!isPage || code === ABORTED || closing || !server) return;
    if (ask(`Orbish could not be shown (${description}).`)) window.loadURL(PAGE);
    else window.close();
  });
  window.loadURL(PAGE).catch(() => {}); // told above
}

/** The microphone, and copying a backup or a report. Never the camera. */
function allowOnlyWhatIsNeeded() {
  session.defaultSession.setSpellCheckerEnabled(false); // it would fetch dictionaries
  const isOurs = (address) => URL.canParse(address) && new URL(address).origin === PAGE;
  const isNeeded = (permission, types) => permission === "clipboard-sanitized-write" || (permission === "media" && !types.includes("video"));
  session.defaultSession.setPermissionRequestHandler((_, permission, allow, { requestingUrl, mediaTypes = [] }) => allow(isOurs(requestingUrl) && isNeeded(permission, mediaTypes)));
  session.defaultSession.setPermissionCheckHandler((_, permission, origin, { mediaType }) => isOurs(origin) && isNeeded(permission, [mediaType]));
}

/** Kept up to date at every start, in case the folder was moved. */
function addToStartMenu() {
  if (process.platform !== "win32" || basename(process.execPath).toLowerCase() !== "orbish.exe") return;
  const shortcut = join(roaming, "Microsoft", "Windows", "Start Menu", "Programs", "Orbish.lnk");
  const added = shell.writeShortcutLink(shortcut, "create", {
    target: process.execPath,
    cwd: dirname(process.execPath),
    description: "Your language tutor",
    icon: ICON,
    iconIndex: 0,
    appUserModelId: ID,
  });
  if (!added) log.write("Orbish could not be added to the Start menu.\n");
}
