import Anthropic from "@anthropic-ai/sdk";
import { LANGUAGES, LEVELS, SCENES } from "./languages.js";
import * as store from "./store.js";
import { MODELS, OPENING, TutorError, partialField, systemPrompt, tutorTurn, writeRecap } from "./tutor.js";
import { compare } from "./compare.js";
import * as voice from "./voice.js";
import { stage } from "./stage.js";

const app = document.getElementById("app");
const toastBox = document.getElementById("toast");
const $ = (selector) => app.querySelector(selector);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const MIC = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;

let view = "home";
let talk = null; // the conversation in progress
let recap = null; // { busy, error, result } for the conversation just finished
let review = null; // { shown } while going through cards

let toastTimer;
function toast(message) {
  if (!message) return;
  toastBox.textContent = message;
  toastBox.className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastBox.className = ""), 4500);
}

const current = () => LANGUAGES[store.state.current];

function addSpend(dollars) {
  const month = store.localDay().slice(0, 7);
  store.state.spend[month] = (store.state.spend[month] ?? 0) + dollars;
  store.save();
}

const request = (signal) => ({
  apiKey: voice.loadKey(),
  model: store.state.model,
  signal,
  onCost: addSpend,
});

function go(next) {
  view = next;
  render();
}

// ---- Screens ---------------------------------------------------------------

const nav = () => `<nav class="tabs">${[
  ["home", "Talk"],
  ["review", `Review${store.dueCards(store.lang()).length ? ` (${store.dueCards(store.lang()).length})` : ""}`],
  ["progress", "Progress"],
  ["settings", "Settings"],
].map(([id, label]) => `<button data-do="go" data-arg="${id}" ${view === id ? 'aria-current="page"' : ""}>${label}</button>`).join("")}</nav>`;

const languageBar = () => `<div class="languages">${Object.entries(LANGUAGES).map(([id, l]) =>
  `<button data-do="language" data-arg="${id}" aria-pressed="${id === store.state.current}">${l.name}</button>`).join("")}</div>`;

const levelOptions = (chosen) => Object.entries(LEVELS).map(([id, label]) =>
  `<option value="${id}" ${id === chosen ? "selected" : ""}>${id} · ${label}</option>`).join("");

function home() {
  const l = current();
  const p = store.lang();
  const start = !p.level
    ? `<form class="stack" data-submit="begin">
        <label>Your ${l.name} level<select id="level" name="level">${levelOptions("A1")}</select></label>
        <label>Why are you learning it? (optional)<input id="goal" name="goal" maxlength="200" autocomplete="off"></label>
        <button class="primary">Meet ${l.tutor}</button></form>`
    : `${p.pending ? `<div class="stack"><p>Your last conversation has no recap yet.</p><button class="quiet" data-do="finishRecap">Write the recap</button></div>` : ""}
      ${p.focus ? `<p><b>Next to practise:</b> ${esc(p.focus)}</p>` : ""}
      <div class="scenes">${SCENES.map((s) => `<button data-do="talk" data-arg="${s.id}"><b>${s.title}</b><span class="soft small">${s.goal}</span></button>`).join("")}</div>`;
  return `${languageBar()}<div class="page">${stage(store.state.current, `${l.tutor}, your ${l.name} tutor, in ${l.place}`)}
    <div class="body"><div><h1 lang="${l.speech}">${l.hello}</h1><p class="soft">${l.tutor}, ${l.place}${p.level ? `. Level ${p.level}` : ""}</p></div>${start}</div></div>${nav()}`;
}

function talkScreen() {
  const l = current();
  return `<div class="talk" style="display:contents">
    <div class="bar"><button data-do="leave">End</button><b>${talk.scene.title}</b><button data-do="translations">${store.state.translations ? "Hide" : "Show"} English</button></div>
    ${stage(store.state.current, l.tutor, talk.mood).replace('class="stage', 'style="height:31vh;flex:none" class="stage')}
    <div class="lines" id="lines">${talk.lines.map(line).join("")}</div>
    <div class="controls" id="controls">${controls()}</div></div>`;
}

function line(item, index) {
  const speech = current().speech;
  if (item.who === "me") {
    return `<p class="mine" lang="${speech}">${esc(item.text)}</p>${item.fix ? correction(item.fix, index) : ""}`;
  }
  return `<div class="tutor"><p class="say" lang="${speech}">${esc(item.text)}</p>
    ${item.pinyin ? `<p class="pinyin">${esc(item.pinyin)}</p>` : ""}
    ${store.state.translations && item.translation ? `<p class="soft">${esc(item.translation)}</p>` : ""}
    ${item.ready ? `<div class="links"><button data-do="replay" data-arg="${index}">Play again</button><button data-do="slow" data-arg="${index}">Slower</button></div>` : ""}</div>`;
}

function correction(fix, index) {
  const tries = fix.result
    ? `<p lang="${current().speech}">${fix.result.map((u) => `<span class="unit ${u.heard ? "" : "missed"}">${esc(u.text)}</span>`).join(store.state.current === "zh" ? "" : " ")}</p>
       <p class="small soft">${fix.result.every((u) => u.heard) ? "Your phone understood every word." : "Underlined parts were not recognized."}</p>`
    : "";
  return `<div class="fix"><p class="said" lang="${current().speech}">${esc(fix.said)}</p>
    <p class="better" lang="${current().speech}">${esc(fix.better)}</p>
    ${fix.pinyin ? `<p class="pinyin">${esc(fix.pinyin)}</p>` : ""}<p class="small">${esc(fix.why)}</p>${tries}
    <div class="links"><button data-do="hearFix" data-arg="${index}">Hear it</button>${voice.hasVoice ? `<button data-do="tryFix" data-arg="${index}">Say it</button>` : ""}</div></div>`;
}

function controls() {
  const t = talk;
  const busy = t.mood === "thinking";
  const on = t.mood === "listening";
  const last = t.lines.at(-1);
  const status = on ? t.partial || "Listening" : busy ? `${current().tutor} is thinking` : t.done ? "You did it. Carry on, or tap End for your recap." : "";
  return `
    ${t.problem ? `<div class="row"><p class="problem grow">${esc(t.problem)}</p><button class="quiet" data-do="retry">Try again</button></div>` : ""}
    ${t.showHint && last?.hint ? `<div class="hint"><p lang="${current().speech}"><b>${esc(last.hint.text)}</b></p>${last.hint.pinyin ? `<p class="pinyin">${esc(last.hint.pinyin)}</p>` : ""}<p class="small">${esc(last.hint.meaning)}</p></div>` : ""}
    <p class="live soft" id="live">${esc(status)}</p>
    ${t.typing || !voice.hasVoice
      ? `<form class="type" data-submit="type"><input id="typed" name="typed" aria-label="Your answer" autocomplete="off" lang="${current().speech}" ${busy ? "disabled" : ""}><button class="primary" ${busy ? "disabled" : ""}>Send</button></form>`
      : ""}
    <div class="keys"><button class="quiet" data-do="hint" ${last?.hint && !busy ? "" : "disabled"}>Help me</button>
      ${voice.hasVoice ? `<button class="mic ${on ? "on" : ""}" data-do="mic" aria-label="${on ? "Finish speaking" : "Speak"}" ${busy ? "disabled" : ""}>${MIC}</button>
      <button class="quiet" data-do="typing">${t.typing ? "Hide keys" : "Type"}</button>` : ""}</div>`;
}

function recapScreen() {
  const r = recap.result;
  const inside = recap.busy
    ? `<h1>Writing your recap</h1><p class="soft">${current().tutor} is going over the conversation.</p>`
    : recap.error
      ? `<h1>No recap yet</h1><p class="problem">${esc(recap.error)}</p><button class="primary" data-do="finishRecap">Try again</button><button class="quiet" data-do="go" data-arg="home">Later</button>`
      : `<h1>Well said</h1><p>${esc(r.summary)}</p><p>${esc(r.went_well)}</p>
        <div><h2>Next time</h2><p>${esc(r.next_focus)}</p></div>
        ${r.cards.length ? `<div><h2>New cards</h2><ul>${r.cards.map((c) => `<li><b lang="${current().speech}">${esc(c.front)}</b> ${c.pinyin ? `<span class="pinyin">${esc(c.pinyin)}</span>` : ""}<br>${esc(c.back)}</li>`).join("")}</ul></div>` : ""}
        <button class="primary" data-do="go" data-arg="home">Done</button>`;
  return `<div class="page">${stage(store.state.current, current().tutor, recap.busy ? "thinking" : "idle")}<div class="body">${inside}</div></div>${nav()}`;
}

function reviewScreen() {
  const [card] = store.dueCards(store.lang());
  let inside;
  if (!card) {
    const count = store.lang().cards.length;
    inside = `<h1>Nothing due</h1><p class="soft">${count ? `All ${count} ${current().name} cards are resting. They come back when it is time.` : "Cards appear here after each conversation."}</p>`;
  } else {
    inside = `<div class="card"><p class="front" lang="${current().speech}">${esc(card.front)}</p>
      ${review?.shown ? `${card.pinyin ? `<p class="pinyin">${esc(card.pinyin)}</p>` : ""}<p>${esc(card.back)}</p><p class="soft" lang="${current().speech}">${esc(card.example)}</p>` : ""}</div>
      ${voice.hasVoice ? `<button class="quiet" data-do="hearCard">Hear it</button>` : ""}
      ${review?.shown
        ? `<div class="row"><button class="quiet grow" data-do="grade" data-arg="no">Again</button><button class="primary grow" data-do="grade" data-arg="yes">I knew it</button></div>`
        : `<button class="primary" data-do="show">Show meaning</button>`}`;
  }
  return `${languageBar()}<div class="page"><div class="body">${inside}</div></div>${nav()}`;
}

function progressScreen() {
  const p = store.lang();
  const month = store.localDay().slice(0, 7);
  return `${languageBar()}<div class="page"><div class="body"><h1>${current().name}</h1>
    <div class="figures"><p><b>${store.streak()}</b>day streak</p><p><b>${store.minutesSince(p, 7)}</b>minutes this week</p><p><b>${p.cards.filter((c) => c.streak >= 3).length}</b>words settled</p></div>
    <div><h2>Keeps going wrong</h2>${p.mistakes.length ? `<ul>${p.mistakes.map((m) => `<li><b>${esc(m.pattern)}</b><br><span class="said">${esc(m.said)}</span> ${esc(m.better)}</li>`).join("")}</ul>` : `<p class="soft">No recurring mistakes recorded.</p>`}</div>
    <div><h2>What ${current().tutor} remembers</h2>${p.facts.length ? `<ul>${p.facts.map((f, i) => `<li class="row"><span class="grow">${esc(f)}</span><button class="danger" data-do="forget" data-arg="${i}">Forget</button></li>`).join("")}</ul>` : `<p class="soft">Nothing yet.</p>`}</div>
    <div><h2>Conversations</h2>${p.sessions.length ? `<ul>${p.sessions.slice(-10).reverse().map((s) => `<li><b>${esc(s.title)}</b> <span class="soft small">${store.localDay(s.at)}, ${Math.max(1, Math.round(s.minutes))} min</span>${s.summary ? `<br>${esc(s.summary)}` : ""}</li>`).join("")}</ul>` : `<p class="soft">None yet.</p>`}</div>
    <p class="soft small">Estimated Claude cost this month, all languages: $${(store.state.spend[month] ?? 0).toFixed(2)}</p></div></div>${nav()}`;
}

function settingsScreen() {
  const s = store.state;
  const p = store.lang();
  return `${languageBar()}<div class="page"><div class="body"><h1>Settings</h1>
    <form class="stack" data-submit="key"><label>Claude API key<input id="apiKey" name="key" type="password" autocomplete="off" placeholder="${voice.loadKey() ? "Saved on this phone" : "sk-ant-..."}"></label>
      <p class="small soft">Create one at platform.claude.com. It is encrypted on this phone and sent only to Anthropic.</p>
      <div class="row"><button class="primary">Save key</button>${voice.loadKey() ? `<button type="button" class="danger" data-do="removeKey">Remove key</button>` : ""}</div></form>
    <label>Claude model<select id="model" data-change="model">${Object.entries(MODELS).map(([id, m]) => `<option value="${id}" ${id === s.model ? "selected" : ""}>${m.name} · ${m.note}</option>`).join("")}</select></label>
    <label>${current().name} level<select id="setLevel" data-change="level">${p.level ? "" : `<option value="" selected disabled>Not set</option>`}${levelOptions(p.level)}</select></label>
    <label>Why you are learning ${current().name}<input id="setGoal" data-change="goal" maxlength="200" value="${esc(p.goal)}"></label>
    <label>Speaking speed<select id="rate" data-change="rate">${[[0.7, "Slow"], [0.9, "Unhurried"], [1, "Normal"], [1.15, "Fast"]].map(([v, n]) => `<option value="${v}" ${v === s.rate ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <label class="check"><input id="handsFree" type="checkbox" data-change="handsFree" ${s.handsFree ? "checked" : ""}>Hands-free: listen as soon as the tutor stops</label>
    ${voice.hasVoice ? `<button class="quiet" data-do="voices">Android voice settings</button>` : ""}
    <div class="stack"><h2>Your data</h2><p class="small soft">Learning data stays on this phone. Conversations go to Anthropic to be answered, and your phone's speech service may process your voice online.</p>
      <button class="quiet" data-do="backup">Share a backup</button>
      <form class="stack" data-submit="restore"><label>Restore from a backup<textarea id="backup" name="backup" rows="3" placeholder="Paste the backup text"></textarea></label><button class="quiet">Replace my data with this backup</button></form>
      <button class="danger" data-do="erase">${eraseArmed ? "Tap again to erase everything" : "Erase all learning data"}</button></div></div></div>${nav()}`;
}

let eraseArmed = false;

const SCREENS = { home, talk: talkScreen, recap: recapScreen, review: reviewScreen, progress: progressScreen, settings: settingsScreen };

function render() {
  document.documentElement.dataset.lang = store.state.current;
  app.innerHTML = SCREENS[view]();
  if (view === "talk") scrollDown();
}

const scrollDown = () => {
  const lines = $("#lines");
  lines.scrollTop = lines.scrollHeight;
};

/** Redraws the conversation without restarting the drawing's animation. */
function refreshTalk() {
  if (view !== "talk") return;
  $("#stage").setAttribute("class", `stage ${talk.mood}`);
  const { scrollTop } = $("#lines");
  $("#lines").innerHTML = talk.lines.map(line).join("");
  const typed = $("#typed")?.value ?? "";
  $("#controls").innerHTML = controls();
  if (typed && $("#typed")) $("#typed").value = typed;
  if (talk.follow) scrollDown();
  else $("#lines").scrollTop = scrollTop;
}

// ---- Conversation ----------------------------------------------------------

function startTalk(sceneId) {
  if (!voice.loadKey()) {
    toast("Add your Claude API key first.");
    return go("settings");
  }
  const scene = SCENES.find((s) => s.id === sceneId);
  talk = {
    scene,
    system: systemPrompt(store.state.current, store.lang(), scene),
    messages: [{ role: "user", content: OPENING }],
    lines: [],
    mood: "thinking",
    partial: "",
    problem: "",
    showHint: false,
    typing: false,
    done: false,
    follow: true, // keep the newest line in view; off while practising an older one
    startedAt: Date.now(),
    abort: new AbortController(),
  };
  go("talk");
  tutorAnswers();
}

function setMood(mood) {
  talk.mood = mood;
  refreshTalk();
}

/** True while `t` is still the conversation on screen. */
const live = (t) => talk === t;

async function say(text, rate = store.state.rate) {
  const t = talk;
  if (!voice.hasVoice) return "failed";
  const result = await voice.speak(text, current().speech, rate, () => live(t) && setMood("talking"));
  if (live(t)) {
    if (t.mood === "talking") setMood("idle");
    if (result === "missing") toast(`Your phone has no ${current().name} voice yet. Install it from Settings, Android voice settings.`);
  }
  return result;
}

function sayOlder(text, rate) {
  if (voice.isListening()) return;
  talk.follow = false;
  say(text, rate);
}

async function tutorAnswers() {
  const t = talk;
  t.problem = "";
  t.showHint = false;
  t.follow = true;
  setMood("thinking");
  const item = { who: "tutor", text: "", ready: false };
  let spoken = null;
  let added = false;

  const onText = (raw) => {
    if (!live(t)) return;
    const reply = partialField(raw, "reply");
    if (!reply?.value) return;
    if (!added) {
      t.lines.push(item);
      added = true;
    }
    item.text = reply.value;
    // Start speaking before the translation and correction have arrived.
    if (reply.complete && !spoken) spoken = say(reply.value);
    refreshTalk();
  };

  try {
    const { raw, value } = await tutorTurn({ ...request(t.abort.signal), system: t.system, messages: t.messages, onText });
    if (!live(t)) return;
    t.messages.push({ role: "assistant", content: raw });
    Object.assign(item, { text: value.reply, pinyin: value.pinyin, translation: value.translation, hint: value.hint, ready: true });
    if (!added) t.lines.push(item);
    const mine = t.lines.findLast((x) => x.who === "me");
    if (mine && value.corrections[0]) mine.fix = value.corrections[0];
    t.done ||= value.scene_done;
    if (t.mood === "thinking") t.mood = "idle";
    refreshTalk();
    const result = await (spoken ?? say(value.reply));
    if (live(t) && result === "done" && store.state.handsFree && t.mood === "idle" && !t.typing) listenForAnswer();
  } catch (error) {
    if (!live(t) || error instanceof Anthropic.APIUserAbortError) return;
    voice.stopSpeaking();
    if (added) t.lines.splice(t.lines.indexOf(item), 1);
    if (!(error instanceof TutorError)) console.error(error);
    t.problem = error instanceof TutorError ? error.message : "Something went wrong. Try again.";
    setMood("idle");
  }
}

function answer(text) {
  talk.lines.push({ who: "me", text });
  talk.messages.push({ role: "user", content: text });
  tutorAnswers();
}

/** Records one utterance and passes it to `use`. */
function record(use) {
  const t = talk;
  t.partial = "";
  t.problem = "";
  voice.listen(current().speech, {
    onListening: () => live(t) && setMood("listening"),
    onPartial: (text) => {
      if (!live(t)) return;
      t.partial = text;
      const box = $("#live");
      if (box && text) box.textContent = text;
    },
    onHeard: (text) => {
      if (!live(t)) return;
      t.mood = "idle";
      use(text);
    },
    onError: (message) => {
      if (!live(t)) return;
      setMood("idle");
      toast(message);
    },
  });
}

// A failed turn leaves the learner's words waiting for an answer.
const awaitingTutor = () => talk.messages.at(-1).role === "user";

function listenForAnswer() {
  if (awaitingTutor()) return toast("Tap Try again first.");
  record(answer);
}

function closeTalk() {
  const t = talk;
  t.abort.abort();
  voice.cancelListening();
  voice.stopSpeaking();
  talk = null;
  const spokenTurns = t.lines.filter((x) => x.who === "me");
  if (!spokenTurns.length) return go("home");

  const p = store.lang();
  const session = { at: t.startedAt, minutes: (Date.now() - t.startedAt) / 60000, title: t.scene.title, summary: "" };
  p.sessions.push(session);
  p.pending = {
    at: t.startedAt,
    sceneId: t.scene.id,
    turns: t.lines.map((x) => ({ who: x.who === "me" ? "learner" : "tutor", text: x.text })),
  };
  store.save();
  finishRecap();
}

async function finishRecap() {
  const id = store.state.current;
  const p = store.lang();
  const { pending } = p;
  const mine = (recap = { busy: true });
  go("recap");
  try {
    const result = await writeRecap({
      ...request(),
      id,
      profile: p,
      scene: SCENES.find((s) => s.id === pending.sceneId),
      turns: pending.turns,
    });
    p.mistakes = result.mistakes;
    p.facts = result.facts;
    p.focus = result.next_focus;
    store.addCards(p, result.cards);
    const session = p.sessions.find((s) => s.at === pending.at);
    if (session) session.summary = result.summary;
    p.pending = null;
    store.save();
    Object.assign(mine, { busy: false, result });
  } catch (error) {
    if (!(error instanceof TutorError)) console.error(error);
    Object.assign(mine, { busy: false, error: error instanceof TutorError ? error.message : "Something went wrong." });
  }
  if (view === "recap" && recap === mine) render();
}

// ---- Actions ---------------------------------------------------------------

const actions = {
  go: (id) => {
    review = null;
    eraseArmed = false;
    go(id);
  },
  language: (id) => {
    voice.stopSpeaking();
    store.state.current = id;
    store.save();
    review = null;
    eraseArmed = false;
    render();
  },
  talk: startTalk,
  leave: closeTalk,
  finishRecap,
  retry: () => (awaitingTutor() ? tutorAnswers() : undefined),
  mic: () => {
    if (voice.isListening()) return voice.finishListening();
    listenForAnswer();
  },
  typing: () => {
    talk.typing = !talk.typing;
    refreshTalk();
    $("#typed")?.focus();
  },
  hint: () => {
    talk.showHint = !talk.showHint;
    refreshTalk();
    if (talk.showHint && !voice.isListening()) say(talk.lines.at(-1).hint.text);
  },
  translations: () => {
    store.state.translations = !store.state.translations;
    store.save();
    render();
  },
  replay: (i) => sayOlder(talk.lines[i].text),
  slow: (i) => sayOlder(talk.lines[i].text, 0.6),
  hearFix: (i) => sayOlder(talk.lines[i].fix.better),
  tryFix: (i) => {
    if (voice.isListening()) return;
    const { fix } = talk.lines[i];
    talk.follow = false;
    record((heard) => {
      fix.result = compare(fix.better, heard, store.state.current);
      refreshTalk();
    });
  },
  show: () => {
    review = { shown: true };
    render();
  },
  hearCard: async () => {
    const [card] = store.dueCards(store.lang());
    const result = await voice.speak(card.front, current().speech, store.state.rate);
    if (result === "missing") toast(`Your phone has no ${current().name} voice yet. Install it from Settings, Android voice settings.`);
  },
  grade: (value) => {
    store.gradeCard(store.dueCards(store.lang())[0], value === "yes");
    store.save();
    review = null;
    render();
  },
  forget: (i) => {
    store.lang().facts.splice(i, 1);
    store.save();
    render();
  },
  removeKey: () => {
    voice.saveKey("");
    render();
  },
  voices: voice.openVoiceSettings,
  backup: () => voice.share(store.exportData()),
  erase: () => {
    if (!eraseArmed) {
      eraseArmed = true;
      return render();
    }
    eraseArmed = false;
    store.reset();
    go("home");
  },
};

const submits = {
  begin: (data) => {
    Object.assign(store.lang(), { level: data.get("level"), goal: data.get("goal").trim() });
    store.save();
    render();
  },
  key: (data) => {
    const key = data.get("key").trim();
    if (!key) return toast("Paste a key first.");
    toast(voice.saveKey(key) ? "Key saved." : "Android could not store the key.");
    render();
  },
  type: (data) => {
    const text = data.get("typed").trim();
    if (!text || talk.mood === "thinking") return;
    if (awaitingTutor()) return toast("Tap Try again first.");
    voice.cancelListening();
    voice.stopSpeaking();
    $("#typed").value = "";
    answer(text);
  },
  restore: (data) => {
    try {
      store.importData(data.get("backup"));
    } catch (error) {
      console.warn(error);
      return toast("That text is not a Trevoci backup. Nothing was changed.");
    }
    toast("Backup restored.");
    render();
  },
};

const changes = {
  model: (v) => (store.state.model = v),
  rate: (v) => (store.state.rate = Number(v)),
  handsFree: (_, box) => (store.state.handsFree = box.checked),
  level: (v) => (store.lang().level = v),
  goal: (v) => (store.lang().goal = v.trim()),
};

app.addEventListener("click", (event) => {
  const button = event.target.closest("[data-do]");
  if (button) actions[button.dataset.do](button.dataset.arg);
});
app.addEventListener("submit", (event) => {
  event.preventDefault();
  submits[event.target.dataset.submit](new FormData(event.target));
});
app.addEventListener("change", (event) => {
  const change = changes[event.target.dataset.change];
  if (!change) return;
  change(event.target.value, event.target);
  store.save();
});

/** Android's back button. Returns false when the app should close. */
window.handleBack = () => {
  if (view === "home") return false;
  if (view === "talk") closeTalk();
  else actions.go("home");
  return true;
};

render();
