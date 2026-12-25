import { LANGUAGES, LEVELS, SCENES } from "./languages.js";
import * as store from "./store.js";
import { MODELS, OPENING, TutorError, check, downloadHearing, downloadModel, downloadVoices, complicationNote, inventEncounter, judge, lastSpeed, partialField, performance as modelPerformance, status, systemPrompt, tutorTurn, warm, writeExercises, writeRecap } from "./tutor.js";
import { caught, compare } from "./compare.js";
import { addExercises, isOver, isPassed, newDrill, nextExercise, setVerdict } from "./drill.js";
import { whoReturns } from "./encounters.js";
import * as voice from "./voice.js";
import { enliven, nudge } from "./glass.js";
import * as sounds from "./sounds.js";
import { readTones, tonesView } from "./tones.js";
import { mark, setStage, stage } from "./stage.js";

const app = document.getElementById("app");
const toastBox = document.getElementById("toast");
const $ = (selector) => app.querySelector(selector);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const MIC = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;

let view = "setup";
let setup = { state: "checking" };
let ownVoices = "unavailable"; // the tutors' own: "ready", "missing" or "unavailable"
let ownHearing = {}; // the recognizers on this PC, likewise for each language
let skipVoices = false;
let pace = null; // how long the last reply took: { words, sound, speed }
let engine = null; // where the model runs, as last reported
let encounter = null; // the encounter on offer: { busy, error, scene, abort, wish }
let drill = null; // the practice of a mistake in progress, from drill.js, with what the screen needs
let talk = null; // the conversation in progress
let recap = null; // { busy, error, result } for the conversation just finished
let review = null; // { shown, face } while going through cards

let toastTimer;
function toast(message) {
  if (!message) return;
  toastBox.textContent = message;
  toastBox.className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastBox.className = ""), 4500);
}

const current = () => LANGUAGES[store.state.current];

const request = (signal) => ({ id: store.state.current, model: store.state.model, signal });

/** Says without words that something went right, wrong, or that an aim is reached. */
function signal(kind) {
  nudge(kind);
  return store.state.sounds ? sounds.play(kind).catch((error) => console.warn("No sound:", error)) : undefined;
}

function go(next) {
  view = next;
  render();
}

// ---- Screens ---------------------------------------------------------------

const amount = (done, total) => (total && done === total ? "Unpacking, which can take two minutes" : total ? total < 1e9 ? `${Math.round(done / 1e6)} of ${Math.round(total / 1e6)} MB` : `${(done / 1e9).toFixed(1)} of ${(total / 1e9).toFixed(1)} GB` : "Connecting");
const VOICES_SIZE = "0.5 GB";
const HEARING_SIZE = { it: "490 MB", fr: "490 MB", zh: "160 MB" };
const HEARING_ALSO = { it: " It also understands French.", fr: " It also understands Italian.", zh: "" };

function setupScreen() {
  const m = MODELS[store.state.model];
  const { state, done, total, error } = setup;
  const inside = {
    checking: `<h1>Starting</h1><p class="soft">Looking for the language model.</p>`,
    stopped: `<h1>Starting</h1><p class="soft">Waking Ollama, the program that runs the language model.</p>`,
    missing: `<h1>One program to install</h1><p>Trevoci thinks with a free language model that runs on this PC, inside a program called Ollama. No account or key is needed.</p>
      <p><a href="https://ollama.com/download/windows" target="_blank" rel="noopener">Download Ollama for Windows</a>, install it, then come back here.</p>
      <button class="primary" data-do="checkSetup">I have installed it</button>`,
    "no-model": `<h1>Download the language model</h1><p>${m.name}, about ${m.size}. This happens once.</p>
      <button class="primary" data-do="download">Download ${m.name}</button>`,
    "no-voices": `<h1>Download the tutors' voices</h1><p>Nerina, Bastien and Lin Yue speak with voices that run on this PC, about ${VOICES_SIZE}. This happens once, and nothing needs to be installed in Windows.</p>
      <button class="primary" data-do="downloadVoices">Download the voices</button>
      <button class="quiet" data-do="skipVoices">Use the browser's voices for now</button>`,
    "no-hearing": `<h1>Download ${current().name} listening</h1><p>${current().tutor} understands you with a recognizer that runs on this PC, about ${HEARING_SIZE[store.state.current]}.${HEARING_ALSO[store.state.current]} This happens once.</p>
      <button class="primary" data-do="downloadHearing">Download ${current().name} listening</button>
      <button class="quiet" data-do="checkSetup">Use the browser's recognition for now</button>`,
    downloading: `<h1>Downloading</h1><progress id="progress" max="100" value="${total ? (done / total) * 100 : 0}"></progress><p class="soft" id="amount">${amount(done, total)}</p><p>Keep this window open. If it stops, start it again.</p>`,
  }[state];
  return `${header()}<div class="page">${stage(["missing", "no-model", "no-voices", "no-hearing"].includes(state) ? "idle" : "thinking")}<div class="body">${error ? `<p class="problem">${esc(error)}</p>` : ""}${inside}</div></div>`;
}

const header = (inside = "") => `<header class="bar"><b class="logo">trevoci</b>${inside}</header>`;

const nav = () => header(`<nav class="tabs">${[
  ["home", "Talk"],
  ["review", `Review${store.dueCards(store.lang()).length ? ` (${store.dueCards(store.lang()).length})` : ""}`],
  ["progress", "Progress"],
  ["settings", "Settings"],
].map(([id, label]) => `<button data-do="go" data-arg="${id}" ${view === id ? 'aria-current="page"' : ""}>${label}</button>`).join("")}</nav>`);

const languageBar = () => `<div class="languages">${Object.entries(LANGUAGES).map(([id, l]) =>
  `<button data-do="language" data-arg="${id}" aria-pressed="${id === store.state.current}">${l.name}</button>`).join("")}</div>`;

const isSlow = () => engine?.loaded && engine.layers && engine.layers[0] < engine.layers[1];
const placed = () => `${engine.layers[0]} of the language model's ${engine.layers[1]} layers`;

const SLOW_ADVICE = "Close games and other programs that use the card, update the AMD driver and Ollama, then restart the PC. If that changes nothing, choose the smaller language model.";

function performanceText() {
  if (!engine) return "Checking where the language model runs.";
  if (!engine.loaded) return "The language model is not loaded. It loads when a conversation starts.";
  if (!engine.layers) return "The language model is loaded, but Ollama's log does not say where it runs.";
  return isSlow() ? `Only ${placed()} run on the graphics card. The rest run on the processor, which is slow. ${SLOW_ADVICE}` : "The language model runs entirely on the graphics card.";
}

const paceText = () => (pace?.sound ? `Last reply: first words after ${pace.words.toFixed(1)} s, voice after ${pace.sound.toFixed(1)} s${pace.speed ? `, ${Math.round(pace.speed)} tokens a second` : ""}.` : "");

/** Looks up where the model runs, and shows it if the current screen does. */
async function checkEngine() {
  try {
    engine = await modelPerformance(store.state.model);
  } catch (error) {
    return console.warn("No performance figures:", error);
  }
  if (view === "home") return render();
  const box = view === "settings" && $("#engine");
  if (box) box.textContent = performanceText();
}

const levelOptions = (chosen) => Object.entries(LEVELS).map(([id, label]) =>
  `<option value="${id}" ${id === chosen ? "selected" : ""}>${id} · ${label}</option>`).join("");

const lacksHearing = () => ownHearing[store.state.current] === "missing";

function home() {
  const l = current();
  const p = store.lang();
  const due = store.dueCards(p).length;
  const mistakes = store.dueMistakes(p).length;
  const start = p.level
    ? `<div class="scenes">${SCENES.filter((s) => s.id !== "free").map((s) => `<button data-do="talk" data-arg="${s.id}"><b>${s.title}</b><span class="soft small">${s.goal}</span></button>`).join("")}</div>`
    : `<form class="stack" data-submit="begin">
        <label>Your ${l.name} level<select id="level" name="level">${levelOptions("A1")}</select></label>
        <label>Why are you learning it? (optional)<input id="goal" name="goal" maxlength="200" autocomplete="off"></label>
        <button class="primary">Meet ${l.tutor}</button></form>`;
  return `${nav()}${isSlow() ? `<p class="problem notice">Replies will be slow, because only ${placed()} run on the graphics card. <button data-do="go" data-arg="settings">What to do</button></p>` : ""}${lacksHearing() ? `<p class="notice">${l.name} speech is recognized by the online service of the browser, which can fail. <button data-do="downloadHearing">Download listening for this PC, ${HEARING_SIZE[store.state.current]}</button></p>` : ""}<div class="home">
    <div class="hello"><h1 lang="${l.speech}">${l.hello}</h1><p class="soft">${l.tutor}, ${l.place}${p.level ? `. Level ${p.level}` : ""}</p>
      ${p.level ? `<button class="primary" data-do="talk" data-arg="free">${MIC}Just talk</button><button class="quiet" data-do="surprise">Random encounter</button><button class="quiet" data-do="listening">Listening practice</button>` : ""}
      ${mistakes ? `<button class="link" data-do="practise">${mistakes} ${mistakes === 1 ? "mistake" : "mistakes"} to practise</button>` : ""}
      ${due ? `<button class="link" data-do="go" data-arg="review">${due} ${due === 1 ? "card" : "cards"} to review</button>` : ""}
      ${p.pending ? `<p>Your last conversation has no recap yet.</p><button class="quiet" data-do="finishRecap">Write the recap</button>` : ""}
      ${p.focus ? `<p><span class="tag">Next to practise</span>${esc(p.focus)}</p>` : ""}</div>
    ${stage()}
    ${start}</div>${languageBar()}`;
}

function encounterScreen() {
  const { busy, error, scene } = encounter;
  const again = scene?.person.met.length;
  const inside = busy
    ? `<h1>Making up an encounter</h1><p class="soft">Somewhere in ${current().place}.</p>`
    : error
      ? `<h1>No encounter yet</h1><p class="problem">${esc(error)}</p><button class="primary" data-do="another">Try again</button>`
      : `<p class="tag">${again ? `You meet ${esc(scene.person.name)} again` : "Random encounter"}</p><h1>${esc(scene.title)}</h1><p>${esc(scene.situation)}</p><p><span class="tag">Your aim</span>${esc(scene.goal)}</p>
        ${again ? `<p class="soft"><span class="tag">Last time</span>${esc(toYou(scene.person.met.at(-1).memory))}</p>` : ""}
        <div class="row"><button class="primary" data-do="meet">${MIC}Start</button><button class="quiet" data-do="another">Another one</button></div>`;
  return `${header(`<button class="quiet" data-do="go" data-arg="home">Back</button>`)}<div class="page">${stage(busy ? "thinking" : "idle", error ? "broken" : "curious")}<div class="body">${inside}</div></div>`;
}

function talkScreen() {
  return `<div class="talk">
    ${header(`<span class="soft">${esc(talk.scene.title)}</span><button data-do="hide">${talk.hide ? "Show" : "Hide"} text</button><button data-do="translations">${store.state.translations ? "Hide" : "Show"} English</button><button class="quiet" data-do="leave">End</button>`)}
    <div class="scene">${stage(talk.mood, talk.face)}<div class="aim" id="aim">${aim()}</div></div>
    <div class="lines" id="lines">${talk.lines.map(line).join("")}</div>
    <div class="controls" id="controls">${controls()}</div></div>`;
}

/** What to achieve. Conversations with the tutors themselves have no aim. */
function aim() {
  const { id, goal, newGoal } = talk.scene;
  if (id === "free" || id === "story") return "";
  return talk.complicatedAt ? `<p><span class="tag">Complication</span>${esc(newGoal)}</p>` : `<p class="soft"><span class="tag">Your aim</span>${esc(goal)}</p>`;
}

/** Memories are kept in the third person, for the model. On screen they speak to the learner. */
const toYou = (memory) => memory.replace(/(^|[.!?] )?\bthe learner('s)?\b/gi, (_, start, of) => (start === undefined ? "" : start) + (start === undefined ? "y" : "Y") + (of ? "our" : "ou"));

const isHidden = (item) => talk.hide && !item.shown;

/** Stands in for a text that is still to be heard. It has the shape of the words, not the words. */
const unread = (text) => text.replace(/\p{Script=Han}/gu, "口").replace(/(?!口)[\p{L}\p{N}]/gu, "o");

function hiddenLine(item, index) {
  return `<div class="tutor"><p class="say unread" aria-label="Hidden until you answer">${unread(item.text)}</p>
    ${item.ready ? `<div class="links"><button data-do="replay" data-arg="${index}">Play again</button><button data-do="slow" data-arg="${index}">Slower</button><button data-do="reveal" data-arg="${index}">Show the text</button></div>
    ${item === talk.lines.at(-1) ? `<form class="type heard" data-submit="heard"><input id="heard" name="heard" aria-label="Write what you heard" placeholder="${store.state.current === "zh" ? "What you heard, in pinyin or characters" : "Write what you heard"}" autocomplete="off" spellcheck="false"><button class="quiet">Check</button></form>` : ""}` : ""}</div>`;
}

const marked = (units, chinese) => units.map((u) => `<span class="unit ${u.heard ? "" : "missed"}">${esc(u.text)}</span>`).join(chinese ? "" : " ");

/** What the learner wrote down of a line, beside what it was. */
function dictation({ written, units, inPinyin }) {
  return `<div class="dictation"><p class="tag">You wrote</p><p>${esc(written)}</p>
    <p class="${inPinyin ? "pinyin" : ""}">${marked(units, store.state.current === "zh" && !inPinyin)}</p>
    <p class="small soft">${units.every((u) => u.heard) ? "You caught every word." : "Underlined parts are the ones you missed."}</p></div>`;
}

function line(item, index) {
  const speech = current().speech;
  if (item.who === "me") {
    return `<p class="mine" lang="${speech}">${esc(item.text)}</p>${item.fix ? correction(item.fix, index) : ownTones(item, index)}`;
  }
  if (isHidden(item)) return hiddenLine(item, index);
  return `<div class="tutor"><p class="say" lang="${speech}">${esc(item.text)}</p>
    ${item.pinyin ? `<p class="pinyin">${esc(item.pinyin)}</p>` : ""}
    ${store.state.translations && item.translation ? `<p class="soft">${esc(item.translation)}</p>` : ""}
    ${item.dictation ? dictation(item.dictation) : ""}
    ${item.ready ? `<div class="links"><button data-do="replay" data-arg="${index}">Play again</button><button data-do="slow" data-arg="${index}">Slower</button></div>` : ""}</div>`;
}

const READING = `<p class="small soft">Reading the tones</p>`;

/** Offers to compare the tones of a sentence that needed no correction, or shows them. */
const ownTones = ({ recording, reading, tones }, index) =>
  reading ? READING : tones ? tonesView(tones, current().tutor) : recording && store.state.current === "zh" ? `<div class="links"><button data-do="tones" data-arg="${index}">Compare my tones</button></div>` : "";

/** What was said, with the words that the correction does not keep out of focus. */
const blur = (said, better) => mark(said, compare(said, better, store.state.current)).map(({ text, off }) => (off ? `<span class="off">${esc(text)}</span>` : esc(text))).join("");

function correction(fix, index) {
  const tries = fix.result
    ? `<p lang="${current().speech}">${fix.result.map((u) => `<span class="unit ${u.heard ? "" : "missed"}">${esc(u.text)}</span>`).join(store.state.current === "zh" ? "" : " ")}</p>
       <p class="small soft">${fix.result.every((u) => u.heard) ? "Every word was understood." : "Underlined parts were not recognized."}</p>${fix.reading ? READING : fix.tones ? tonesView(fix.tones, current().tutor) : ""}`
    : "";
  const { said, better } = fix;
  return `<div class="fix"><p class="tag">Out of focus</p><p class="said" lang="${current().speech}">${blur(said, better)}</p>
    <p class="tag">In focus</p><p class="better" lang="${current().speech}">${esc(better)}</p>
    ${fix.pinyin ? `<p class="pinyin">${esc(fix.pinyin)}</p>` : ""}<p class="small">${esc(fix.why)}</p>${tries}
    <div class="links"><button data-do="hearFix" data-arg="${index}">Hear it</button>${voice.canListen ? `<button data-do="tryFix" data-arg="${index}">Say it</button>` : ""}</div></div>`;
}

function controls() {
  const t = talk;
  const busy = t.mood === "thinking";
  const on = t.mood === "listening";
  const last = t.lines.at(-1);
  const status = on ? t.partial || "Listening" : busy ? `${t.scene.person?.name ?? current().tutor} is thinking` : t.done ? "You did it. Carry on, or press End for your recap." : "";
  return `
    ${t.problem ? `<div class="row"><p class="problem grow">${esc(t.problem)}</p><button class="quiet" data-do="retry">Try again</button></div>` : ""}
    ${t.showHint && last?.hint ? `<div class="hint"><p lang="${current().speech}"><b>${esc(last.hint.text)}</b></p>${last.hint.pinyin ? `<p class="pinyin">${esc(last.hint.pinyin)}</p>` : ""}<p class="small">${esc(last.hint.meaning)}</p></div>` : ""}
    <p class="live" id="live">${esc(status)}</p><div class="spectrum ${on ? "on" : ""}"></div>
    <div class="keys"><button class="quiet" data-do="hint" ${last?.hint && !busy ? "" : "disabled"}>Help me</button>
      ${voice.canListen ? `<button class="mic ${on ? "on" : ""}" data-do="mic" aria-label="${on ? "Finish speaking" : "Speak"}" title="Space" ${busy ? "disabled" : ""}>${MIC}</button>` : "<span></span>"}
      <form class="type" data-submit="type"><input id="typed" name="typed" aria-label="Type your answer" placeholder="Or type" autocomplete="off" lang="${current().speech}" ${busy ? "disabled" : ""}><button class="quiet" ${busy ? "disabled" : ""}>Send</button></form></div>`;
}

function recapScreen() {
  const r = recap.result;
  const inside = recap.busy
    ? `<h1>Writing your recap</h1><p class="soft">${current().tutor} is going over the conversation.</p>`
    : recap.error
      ? `<h1>No recap yet</h1><p class="problem">${esc(recap.error)}</p><button class="primary" data-do="finishRecap">Try again</button><button class="quiet" data-do="go" data-arg="home">Later</button>`
      : `<h1>Well said</h1><p>${esc(r.summary)}</p><p><b>Went well:</b> ${esc(r.went_well)}</p>
        ${r.memory ? `<p><b>What ${esc(recap.person.name)} will remember:</b> ${esc(toYou(r.memory))}</p>` : ""}
        <div><h2>Next time</h2><p>${esc(r.next_focus)}</p></div>
        ${r.cards.length ? `<div><h2>New cards</h2><ul>${r.cards.map((c) => `<li><b lang="${current().speech}">${esc(c.front)}</b> ${c.pinyin ? `<span class="pinyin">${esc(c.pinyin)}</span>` : ""}<br>${esc(c.back)}</li>`).join("")}</ul></div>` : ""}
        <button class="primary" data-do="go" data-arg="home">Done</button>`;
  return `${nav()}<div class="page">${stage(recap.busy ? "thinking" : "idle", recap.error ? "broken" : "proud")}<div class="body">${inside}</div></div>`;
}

function practiseScreen() {
  return `${header(`<button class="quiet" data-do="go" data-arg="home">Back</button>`)}<div class="page">${stage(drill.mood, drill.face)}<div class="body" id="drill">${practising()}</div></div>`;
}

function practising() {
  const d = drill;
  const { speech } = current();
  const item = d.items[d.at];
  if (isOver(d)) return practised();
  if (!item) return d.error
    ? `<h1>No exercises yet</h1><p class="problem">${esc(d.error)}</p><button class="primary" data-do="moreExercises">Try again</button>`
    : `<h1>Writing your exercises</h1><p class="soft">New sentences that need the same point.</p>`;
  const task = item.english === undefined
    ? `<p class="tag">You said</p><p class="said ask" lang="${speech}">${blur(d.mistake.said, d.mistake.better)}</p><h2>Say it right</h2>`
    : `<p class="tag">Say in ${current().name}</p><h1 class="ask">${esc(item.english)}</h1>`;
  return `<p class="soft">${esc(d.mistake.pattern)}<span class="tag">${d.written ? `${d.at + 1} of ${d.items.length}` : `Sentence ${d.at + 1}`}</span></p>
    ${d.verdict && item.english === undefined ? "" : `<div class="stack">${task}</div>`}${d.verdict ? verdict(d) : answering(d)}`;
}

function answering(d) {
  const on = d.mood === "listening";
  const busy = d.mood === "thinking";
  return `${d.problem ? `<p class="problem">${esc(d.problem)}</p>` : ""}
    <p class="live" id="live">${esc(on ? d.partial || "Listening" : busy ? "Checking" : "")}</p>
    <div class="row wide">${voice.canListen ? `<button class="mic ${on ? "on" : ""}" data-do="sayExercise" aria-label="${on ? "Finish speaking" : "Speak"}" title="Space" ${busy ? "disabled" : ""}>${MIC}</button>` : ""}
      <form class="type" data-submit="exercise"><input id="exercise" name="exercise" aria-label="Type your answer" placeholder="Or type" autocomplete="off" lang="${current().speech}" value="${esc(d.said ?? "")}" ${busy ? "disabled" : ""}><button class="quiet" ${busy ? "disabled" : ""}>Check</button></form></div>`;
}

function verdict({ verdict: v, said }) {
  const { speech } = current();
  return `<div class="fix"><p class="tag">${v.right ? "Right" : "Out of focus"}</p><p class="said" lang="${speech}">${v.right ? esc(said) : blur(said, v.better)}</p>
      ${v.right ? "" : `<p class="tag">In focus</p><p class="better" lang="${speech}">${esc(v.better)}</p>`}
      ${v.pinyin ? `<p class="pinyin">${esc(v.pinyin)}</p>` : ""}${v.why ? `<p class="small">${esc(v.why)}</p>` : ""}
      <div class="links"><button data-do="hearExercise">Hear it</button>${v.right ? "" : `<button data-do="repeatExercise">Say it again</button>`}</div></div>
    <button class="primary" id="next" data-do="nextExercise">Next</button>`;
}

function practised() {
  const d = drill;
  const result = d.grade.settled
    ? "Put right. You passed three times on different days, so it leaves your list. If it comes back in a conversation, so does the practice."
    : !d.passed
      ? "It stays on your list. Try again whenever you like."
      : d.grade.counted
        ? `Passed ${d.grade.passed} of ${store.PASSES} times. It comes back on ${store.localDay(d.grade.due)}.`
        : "Passed. It counts again on the day it is due.";
  const other = store.dueMistakes(store.lang()).some((m) => m.pattern !== d.mistake.pattern);
  return `<p class="tag">${esc(d.mistake.pattern)}</p><h1>${d.right} of ${d.items.length} right</h1><p>${result}</p>
    <div class="row"><button class="primary" data-do="useIt">Use it in an encounter</button>
    ${d.passed ? "" : `<button class="quiet" data-do="practiseAgain">Practise again</button>`}${other ? `<button class="quiet" data-do="practise" data-arg="next">Next mistake</button>` : ""}</div>`;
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
      <button class="quiet" data-do="hearCard">Hear it</button>
      ${review?.shown
        ? `<div class="row"><button class="quiet grow" data-do="grade" data-arg="no">Again</button><button class="primary grow" data-do="grade" data-arg="yes">I knew it</button></div>`
        : `<button class="primary" data-do="show">Show meaning</button>`}`;
  }
  return `${nav()}<div class="page">${stage("idle", review?.face)}<div class="body">${inside}</div></div>${languageBar()}`;
}

function progressScreen() {
  const p = store.lang();
  return `${nav()}<div class="page"><div class="body wide"><h1>${current().name}</h1>
    <div class="figures"><p><b>${store.streak()}</b>day streak</p><p><b>${store.minutesSince(p, 7)}</b>minutes this week</p><p><b>${p.cards.filter((c) => c.streak >= 3).length}</b>words settled</p></div>
    <div class="columns"><div><h2>Keeps going wrong</h2>${p.mistakes.length ? `<ul>${p.mistakes.map((m, i) => `<li><b>${esc(m.pattern)}</b><br><span class="said">${blur(m.said, m.better)}</span><br>${esc(m.better)}<br>${m.passed ? `<span class="soft small">Passed ${m.passed} of ${store.PASSES} times</span><br>` : ""}<button class="link" data-do="practiseThis" data-arg="${i}">Practise this</button></li>`).join("")}</ul>` : `<p class="soft">No recurring mistakes recorded.</p>`}
      ${p.settled.length ? `<h2 class="later">Put right</h2><ul>${p.settled.slice(-10).reverse().map((m) => `<li><b>${esc(m.pattern)}</b> <span class="soft small">${store.localDay(m.at)}</span><br>${esc(m.better)}</li>`).join("")}</ul>` : ""}</div>
    <div><h2>What ${current().tutor} remembers</h2>${p.facts.length ? `<ul>${p.facts.map((f, i) => `<li class="row"><span class="grow">${esc(f)}</span><button class="danger" data-do="forget" data-arg="${i}">Forget</button></li>`).join("")}</ul>` : `<p class="soft">Nothing yet.</p>`}</div>
    <div><h2>People you have met</h2>${p.people.length ? `<ul>${p.people.map((who, i) => `<li><b>${esc(who.name)}</b>, ${esc(who.role)}<br><span class="soft">${esc(toYou(who.met.at(-1).memory))}</span><div class="row"><button class="link" data-do="meetAgain" data-arg="${i}">Meet again</button><button class="danger" data-do="forgetPerson" data-arg="${i}">Forget</button></div></li>`).join("")}</ul>` : `<p class="soft">Nobody yet. Random encounters bring them.</p>`}</div>
    <div><h2>Conversations</h2>${p.sessions.length ? `<ul>${p.sessions.slice(-10).reverse().map((s) => `<li><b>${esc(s.title)}</b> <span class="soft small">${store.localDay(s.at)}, ${Math.max(1, Math.round(s.minutes))} min</span>${s.summary ? `<br>${esc(s.summary)}` : ""}</li>`).join("")}</ul>` : `<p class="soft">None yet.</p>`}</div></div></div></div>${languageBar()}`;
}

function settingsScreen() {
  const s = store.state;
  const p = store.lang();
  return `${nav()}<div class="page"><div class="body wide"><h1>Settings</h1><div class="columns"><div class="stack">
    <label>${current().name} level<select id="setLevel" data-change="level">${p.level ? "" : `<option value="" selected disabled>Not set</option>`}${levelOptions(p.level)}</select></label>
    <label>Why you are learning ${current().name}<input id="setGoal" data-change="goal" maxlength="200" value="${esc(p.goal)}"></label>
    <label>Speaking speed<select id="rate" data-change="rate">${[[0.7, "Slow"], [0.9, "Unhurried"], [1, "Normal"], [1.15, "Fast"]].map(([v, n]) => `<option value="${v}" ${v === s.rate ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <label>Your answer ends after a silence of<select id="pause" data-change="pause">${[[1000, "1 second"], [1500, "1.5 seconds"], [2200, "2.2 seconds"], [3500, "3.5 seconds"]].map(([v, n]) => `<option value="${v}" ${v === s.pause ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <label class="check"><input id="handsFree" type="checkbox" data-change="handsFree" ${s.handsFree ? "checked" : ""}>Hands-free: listen as soon as the tutor stops</label>
    <label class="check"><input id="sounds" type="checkbox" data-change="sounds" ${s.sounds ? "checked" : ""}>Sounds for right and wrong answers</label>
    <label class="check"><input id="motion" type="checkbox" data-change="motion" ${s.motion ? "checked" : ""}>Moving orb: its light and outline change</label>
    <label>${current().name} voice<select id="voice" data-change="voice">${voiceOptions()}</select></label>
    <button class="quiet" data-do="tryVoice">Hear this voice</button>
    ${ownVoices === "missing" ? `<button class="quiet" data-do="downloadVoices">Download the tutors' own voices, ${VOICES_SIZE}</button>` : ""}
    ${lacksHearing() ? `<button class="quiet" data-do="downloadHearing">Download ${current().name} listening, ${HEARING_SIZE[store.state.current]}</button>` : ""}
    <label>Language model<select id="model" data-change="model">${Object.entries(MODELS).map(([id, m]) => `<option value="${id}" ${id === s.model ? "selected" : ""}>${m.name} · ${m.note}</option>`).join("")}</select></label>
    </div><div class="stack">
    <div class="stack"><h2>Browser</h2><p class="small soft">Edge has the most natural voices, and they need the internet. If it does not understand you, download listening for this PC, or use Chrome.</p>
      <label>Open Trevoci in<select id="browser" data-change="browser">${[["edge", "Microsoft Edge"], ["chrome", "Google Chrome"]].map(([v, n]) => `<option value="${v}" ${v === s.browser ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>
    <div class="stack"><h2>Performance</h2><p id="engine">${performanceText()}</p>${pace ? `<p class="soft">${paceText()}</p>` : ""}
      <button class="quiet" data-do="report">Copy a performance report</button></div>
    <div class="stack"><h2>Your data</h2><p class="small soft">The language model, listening once downloaded, the tutors' own voices and your learning data stay on this PC. Otherwise the browser's speech recognition sends your voice to Google or Microsoft, and its online voices send them the tutor's words.</p>
      <button class="quiet" data-do="backup">Copy a backup</button>
      <form class="stack" data-submit="restore"><label>Restore from a backup<textarea id="backup" name="backup" rows="3" placeholder="Paste the backup text"></textarea></label><button class="quiet">Replace my data with this backup</button></form>
      <button class="danger" data-do="erase">${eraseArmed ? "Press again to erase everything" : "Erase all learning data"}</button></div></div></div></div></div>${languageBar()}`;
}

const voiceOptions = () => {
  const all = voice.voiceNames(store.state.current);
  if (!all.length) return `<option>None yet</option>`;
  return all.map((name) => `<option value="${esc(name)}" ${name === store.state.voices[store.state.current] ? "selected" : ""}>${name === voice.OWN ? `${current().tutor}, on this PC` : esc(name)}</option>`).join("");
};

let eraseArmed = false;

const SCREENS = { setup: setupScreen, home, encounter: encounterScreen, talk: talkScreen, recap: recapScreen, practise: practiseScreen, review: reviewScreen, progress: progressScreen, settings: settingsScreen };

function render() {
  app.innerHTML = SCREENS[view]();
  enliven($("#stage"), store.state.motion);
  if (view === "talk") scrollDown();
}

const scrollDown = () => {
  const lines = $("#lines");
  lines.scrollTop = lines.scrollHeight;
};

/** Remembers what is being typed. Call the result once the fields have been drawn anew. */
function keepTyping(...ids) {
  const kept = ids.map((id) => {
    const box = $(`#${id}`);
    return box && { id, value: box.value, at: document.activeElement === box ? box.selectionStart : null };
  });
  return () => kept.forEach((old) => {
    const box = old && $(`#${old.id}`);
    if (!box) return;
    box.value = old.value;
    if (old.at === null) return;
    box.focus();
    box.setSelectionRange(old.at, old.at);
  });
}

/** Redraws the conversation without restarting the drawing's animation. */
function refreshTalk() {
  if (view !== "talk") return;
  setStage($("#stage"), talk.mood, talk.face);
  const { scrollTop } = $("#lines");
  const restore = keepTyping("typed", "heard");
  $("#lines").innerHTML = talk.lines.map(line).join("");
  $("#aim").innerHTML = aim();
  $("#controls").innerHTML = controls();
  restore();
  if (talk.follow) scrollDown();
  else $("#lines").scrollTop = scrollTop;
}

// ---- Conversation ----------------------------------------------------------

/** Makes up an encounter. `wish` may name a `person` met before or a mistake to `practise`. */
async function surprise(wish = {}) {
  encounter?.abort.abort();
  const mine = (encounter = { busy: true, abort: new AbortController(), wish });
  go("encounter");
  try {
    const profile = store.lang();
    mine.scene = await inventEncounter({ ...request(mine.abort.signal), profile, person: whoReturns(profile.people), ...wish });
  } catch (error) {
    if (error.name === "AbortError") return;
    if (!(error instanceof TutorError)) console.error(error);
    mine.error = error instanceof TutorError ? error.message : "Something went wrong.";
  }
  mine.busy = false;
  if (view === "encounter" && encounter === mine) render();
}

function startTalk(scene, hide = false) {
  talk = {
    scene,
    system: systemPrompt(store.state.current, store.lang(), scene),
    messages: [{ role: "user", content: OPENING }],
    lines: [],
    mood: "thinking",
    face: "calm", // what the tutor feels, one of the faces in stage.js
    partial: "",
    problem: "",
    showHint: false,
    done: false,
    hide, // the tutor's words stay hidden until they are answered
    complicatedAt: 0, // the answer that the complication followed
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

/** Keeps a signal until the tutor has finished speaking. */
function signalLater(t, kind) {
  if (t.mood === "listening") return;
  if (t.signal !== "done") t.signal = kind;
  return settle(t);
}

/** Gives the signal that is waiting, unless somebody is speaking. Resolves when it has sounded. */
function settle(t) {
  if (!live(t) || !t.signal || t.busy || t.mood !== "idle") return;
  const kind = t.signal;
  t.signal = null;
  return signal(kind);
}

/** True while `t` is still the conversation on screen. */
const live = (t) => talk === t;

const noVoice = () => toast(`${current().tutor} has no voice yet. Download it in Settings.`);

/** Speaks in the current conversation. Returns { update, result }, as `voice.startSpeaking` does. */
function startSaying(rate = store.state.rate, onStart = () => {}) {
  const t = talk;
  const { current: id, voices } = store.state;
  const speech = voice.startSpeaking(id, {
    rate,
    voiceName: voices[id],
    onStart: () => {
      if (!live(t)) return;
      onStart();
      setMood("talking");
    },
  });
  const result = speech.result.then((how) => {
    if (live(t)) {
      if (t.mood === "talking") setMood("idle");
      settle(t);
      if (how === "missing") noVoice();
    }
    return how;
  });
  return { ...speech, result };
}

const say = (text, rate) => startSaying(rate).update(text, true);

function sayOlder(text, rate) {
  if (voice.isListening()) return;
  talk.follow = false;
  say(text, rate);
}

async function tutorAnswers() {
  const t = talk;
  t.problem = "";
  t.failed = false;
  t.busy = true; // until the reply has been spoken
  t.signal = null;
  t.showHint = false;
  t.follow = true;
  t.face = "calm";
  setMood("thinking");
  const mine = t.lines.findLast((x) => x.who === "me");
  const item = { who: "tutor", text: "", ready: false };
  let speech = null;
  let added = false;
  const asking = performance.now();
  const since = () => (performance.now() - asking) / 1000;
  const mypace = {};

  const onText = (raw) => {
    if (!live(t)) return;
    const reply = partialField(raw, "reply");
    if (!reply?.value) return;
    if (!added) {
      t.lines.push(item);
      added = true;
      mypace.words = since();
      speech = startSaying(undefined, () => {
        mypace.sound = since();
        pace = mypace;
      });
    }
    item.text = reply.value;
    const feeling = reply.complete && partialField(raw, "feeling");
    if (feeling?.complete) t.face = feeling.value;
    // The first sentence is spoken while the rest is still being written.
    speech.update(reply.value, reply.complete);
    refreshTalk();
  };

  try {
    const asked = [...t.messages];
    t.reply = tutorTurn({ ...request(t.abort.signal), system: t.system, messages: asked, onText });
    const value = await t.reply;
    if (!live(t)) return;
    mypace.speed = lastSpeed;
    t.messages.push({ role: "assistant", content: value.reply });
    Object.assign(item, { text: value.reply, pinyin: value.pinyin, translation: value.translation, hint: value.hint, ready: true });
    if (!added) t.lines.push(item);
    if (mine) correct(t, mine, asked);
    // With a complication ahead, the aim cannot have been reached yet.
    const reached = value.scene_done && (!t.scene.complication || (t.complicatedAt > 0 && t.complicatedAt < answers(t)));
    t.early ||= value.scene_done && !reached;
    t.face = reached && !t.done ? "proud" : value.feeling;
    if (reached && !t.done) signalLater(t, "done");
    t.done ||= reached;
    if (t.mood === "thinking") t.mood = "idle";
    refreshTalk();
    speech ??= startSaying();
    speech.update(value.reply, true);
    const result = await speech.result;
    t.busy = false;
    // Without a voice there is nothing to hear, so the words are needed.
    if (live(t) && t.hide && (result === "missing" || result === "failed")) {
      item.shown = true;
      refreshTalk();
    }
    await settle(t);
    if (live(t) && result === "done" && store.state.handsFree && voice.canListen && t.mood === "idle" && !$("#typed").value && document.activeElement !== $("#heard")) listenForAnswer();
  } catch (error) {
    if (!live(t) || error.name === "AbortError") return;
    voice.stopSpeaking();
    if (added) t.lines.splice(t.lines.indexOf(item), 1);
    if (!(error instanceof TutorError)) console.error(error);
    t.failed = true;
    t.busy = false;
    t.signal = null;
    t.problem = error instanceof TutorError ? error.message : "Something went wrong. Try again.";
    t.face = "broken";
    setMood(voice.isListening() ? t.mood : "idle");
  }
}

/** Checks the learner's sentence while the tutor's reply is being spoken. */
async function correct(t, mine, messages) {
  try {
    mine.fix = await check({ ...request(t.abort.signal), system: t.system, messages, said: mine.text });
    if (!live(t)) return;
    if (mine.fix) refreshTalk();
    // By now the learner may have moved on to the next answer.
    if (t.lines.findLast((x) => x.who === "me") === mine) signalLater(t, mine.fix ? "wrong" : "right");
  } catch (error) {
    // The conversation is still good without this correction.
    if (error.name !== "AbortError") console.warn("No correction:", error);
  }
}

const answers = (t) => t.lines.filter((x) => x.who === "me").length;

/** Springs the complication after a few answers, or as soon as the first aim is reached. */
function complicate(t) {
  if (!t.scene.complication || t.complicatedAt || (answers(t) < t.scene.after && !t.early)) return "";
  t.complicatedAt = answers(t);
  return complicationNote(t.scene);
}

async function answer(text, recording) {
  const t = talk;
  t.lines.forEach((x) => (x.shown = true));
  t.lines.push({ who: "me", text, recording });
  setMood("thinking");
  // The learner may answer the first sentence before the reply is all written.
  await t.reply?.catch(() => {}); // tutorAnswers reports its failure
  if (!live(t)) return;
  t.messages.push({ role: "user", content: text + complicate(t) });
  tutorAnswers();
}

/** Records one utterance and passes it to `use`, with its recording if there is one. */
function record(use) {
  const t = talk;
  sounds.hush();
  t.signal = null;
  t.partial = "";
  t.problem = "";
  voice.listen(store.state.current, store.state.pause, {
    onListening: () => live(t) && setMood("listening"),
    onPartial: (text) => {
      if (!live(t)) return;
      t.partial = text;
      const box = $("#live");
      if (box && text) box.textContent = text;
    },
    onHeard: (text, recording) => {
      if (!live(t)) return;
      t.mood = "idle";
      use(text, recording);
    },
    onError: (message) => {
      if (!live(t)) return;
      setMood("idle");
      toast(message);
    },
  });
}

// A failed turn leaves the learner's words waiting for an answer.
const awaitingTutor = () => talk.failed;

function listenForAnswer() {
  if (awaitingTutor()) return toast("Press Try again first.");
  record(answer);
}

/** Follows the tones in a recording, and keeps the result in `place.tones`. */
async function findTones(place, recording, sentence) {
  const t = talk;
  place.reading = true;
  refreshTalk();
  try {
    place.tones = await readTones(recording, sentence, t.abort.signal);
  } catch (error) {
    if (error.name === "AbortError") return;
    console.warn(error);
    toast("The tones could not be read.");
  }
  place.reading = false;
  if (live(t)) refreshTalk();
}

function closeTalk() {
  const t = talk;
  t.abort.abort();
  voice.cancelListening();
  voice.stopSpeaking();
  sounds.hush();
  talk = null;
  const spokenTurns = t.lines.filter((x) => x.who === "me");
  if (!spokenTurns.length) return go("home");

  const p = store.lang();
  const session = { at: t.startedAt, minutes: (Date.now() - t.startedAt) / 60000, title: t.scene.title, summary: "" };
  p.sessions.push(session);
  p.pending = {
    at: t.startedAt,
    title: t.scene.title,
    person: t.scene.person && { name: t.scene.person.name, role: t.scene.person.role },
    turns: t.lines.map((x) => ({ who: x.who === "me" ? "learner" : "tutor", text: x.text, fix: x.fix })),
  };
  store.save();
  finishRecap();
}

async function finishRecap() {
  const p = store.lang();
  const { current: id } = store.state;
  const { pending } = p;
  const mine = (recap = { busy: true, person: pending.person });
  go("recap");
  try {
    const result = await writeRecap({
      ...request(),
      profile: p,
      scene: { title: pending.title ?? SCENES.find((s) => s.id === pending.sceneId).title }, // before 0.8.0 only the id was kept
      person: pending.person,
      turns: pending.turns,
    });
    store.updateMistakes(p, result.mistakes, id);
    if (pending.person) store.remember(p, pending.person, { at: pending.at, title: pending.title, memory: result.memory });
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

// ---- Practice --------------------------------------------------------------

function startPractice(mistake) {
  leavePractice();
  drill = { ...newDrill(mistake, store.state.current), mood: "idle", face: "calm", partial: "", problem: "", error: "", said: "", abort: new AbortController() };
  go("practise");
  moreExercises();
}

function leavePractice() {
  if (!drill) return;
  drill.abort.abort();
  drill = null;
  voice.cancelListening();
  voice.stopSpeaking();
}

function refreshPractice() {
  if (view !== "practise") return;
  const restore = keepTyping("exercise");
  setStage($("#stage"), drill.mood, drill.face);
  $("#drill").innerHTML = practising();
  restore();
}

const wentWrong = (error) => {
  if (!(error instanceof TutorError)) console.error(error);
  return error instanceof TutorError ? error.message : "Something went wrong. Try again.";
};

/** Has the new sentences written while the learner is at the first. */
async function moreExercises() {
  const d = drill;
  const waiting = () => !d.items[d.at];
  d.error = "";
  if (waiting()) Object.assign(d, { mood: "thinking", face: "calm" });
  refreshPractice();
  try {
    const exercises = await writeExercises({ ...request(d.abort.signal), profile: store.lang(), mistake: d.mistake });
    if (drill !== d) return;
    if (!addExercises(d, exercises, store.state.current)) d.error = "The model wrote too few usable sentences.";
  } catch (error) {
    if (drill !== d || error.name === "AbortError") return;
    d.error = wentWrong(error);
  }
  if (waiting()) Object.assign(d, { mood: "idle", face: d.error ? "broken" : "calm" });
  refreshPractice();
}

function sayExercise() {
  const d = drill;
  if (voice.isListening()) return voice.finishListening();
  if (d.mood !== "idle" || d.verdict || !d.items[d.at]) return;
  const mine = () => drill === d;
  sounds.hush();
  Object.assign(d, { partial: "", problem: "", said: "" });
  voice.listen(store.state.current, store.state.pause, {
    onListening: () => {
      if (!mine()) return;
      d.mood = "listening";
      refreshPractice();
    },
    onPartial: (text) => {
      if (!mine()) return;
      d.partial = text;
      if (text && $("#live")) $("#live").textContent = text;
    },
    onHeard: (text) => mine() && checkExercise(text),
    onError: (message) => {
      if (!mine()) return;
      d.mood = "idle";
      refreshPractice();
      toast(message);
    },
  });
}

async function checkExercise(said) {
  const d = drill;
  Object.assign(d, { said, problem: "", mood: "thinking", face: "calm" });
  refreshPractice();
  try {
    const result = await judge({ ...request(d.abort.signal), exercise: d.items[d.at], said });
    if (drill !== d) return;
    setVerdict(d, result);
    Object.assign(d, { mood: "idle", face: result.right ? "happy" : "wink" });
    refreshPractice();
    $("#next")?.focus();
    await signal(result.right ? "right" : "wrong");
    if (!result.right && drill === d && d.verdict === result) hear(result.better);
  } catch (error) {
    if (drill !== d || error.name === "AbortError") return;
    Object.assign(d, { mood: "idle", face: "broken", problem: wentWrong(error) });
    refreshPractice();
  }
}

function goOn() {
  const d = drill;
  voice.stopSpeaking();
  sounds.hush();
  nextExercise(d);
  Object.assign(d, { said: "", face: "calm" });
  if (isOver(d)) {
    const p = store.lang();
    const { current: id } = store.state;
    d.passed = isPassed(d);
    d.grade = store.gradeMistake(p, d.mistake, d.passed, id);
    store.save();
    d.face = d.passed ? "proud" : "wink";
    if (d.passed) signal("done");
  } else if (!d.items[d.at]) {
    // The rest is still being written, or could not be.
    Object.assign(d, d.error ? { face: "broken" } : { mood: "thinking" });
  }
  refreshPractice();
}

async function hear(text) {
  const { current: id, voices, rate } = store.state;
  if ((await voice.speak(text, id, { rate, voiceName: voices[id] })) === "missing") noVoice();
}

// ---- Setup -----------------------------------------------------------------

async function checkSetup() {
  setup = { state: "checking" };
  go("setup");
  let state;
  try {
    ({ state, voices: ownVoices, hearing: ownHearing } = await status(store.state.model));
    for (let tries = 0; state === "stopped" && tries < 20; tries++) {
      setup = { state };
      render();
      await new Promise((resolve) => setTimeout(resolve, 1000));
      ({ state, voices: ownVoices, hearing: ownHearing } = await status(store.state.model));
    }
  } catch (error) {
    console.error(error);
    return showSetup("missing", "Trevoci is no longer running. Close this window and start it again.");
  }
  if (state === "stopped") return showSetup("missing", "Ollama did not start. Open it from the Start menu, then try again.");
  if (state !== "ready") return showSetup(state);
  voice.useOwnVoices(ownVoices === "ready");
  voice.useOwnHearing(ownHearing);
  if (ownVoices === "missing" && !skipVoices && !(await voice.hasNaturalVoices())) return showSetup("no-voices");
  prepareSpeech();
  go("home");
  warm(store.state.model).then(checkEngine, (error) => toast(error.message));
}

const prepareVoice = () => voice.prepareVoice(store.state.current, store.state.voices[store.state.current]);

function prepareSpeech() {
  prepareVoice();
  voice.prepareListening(store.state.current);
}

function showSetup(state, error) {
  setup = { state, error };
  render();
}

/** Shows a download's progress, and returns to `state` if it fails. */
async function showDownload(state, download) {
  setup = { state: "downloading" };
  go("setup");
  try {
    await download((done, total) => {
      if (!total) return;
      $("#progress").value = (done / total) * 100;
      $("#amount").textContent = amount(done, total);
    });
  } catch (error) {
    return showSetup(state, error.message);
  }
  checkSetup();
}

// ---- Actions ---------------------------------------------------------------

const actions = {
  go: (id) => {
    encounter?.abort.abort();
    leavePractice();
    review = null;
    eraseArmed = false;
    go(id);
    if (id === "settings") checkEngine();
  },
  language: (id) => {
    voice.stopSpeaking();
    store.state.current = id;
    store.save();
    prepareSpeech();
    review = null;
    eraseArmed = false;
    render();
  },
  talk: (id) => startTalk(SCENES.find((s) => s.id === id)),
  listening: () => startTalk(SCENES[0], true),
  surprise: () => surprise(),
  another: () => surprise(encounter.wish),
  meetAgain: (i) => surprise({ person: store.lang().people[i] }),
  forgetPerson: (i) => {
    store.lang().people.splice(i, 1);
    store.save();
    render();
  },
  practise: (which) => {
    const due = store.dueMistakes(store.lang());
    startPractice((which && due.find((m) => m.pattern !== drill.mistake.pattern)) || due[0]);
  },
  practiseThis: (i) => startPractice(store.lang().mistakes[i]),
  practiseAgain: () => startPractice(drill.mistake),
  moreExercises,
  sayExercise,
  hearExercise: () => hear(drill.verdict.better),
  repeatExercise: () => {
    voice.stopSpeaking();
    Object.assign(drill, { verdict: null, said: "", face: "calm" });
    refreshPractice();
    if (voice.canListen) sayExercise();
  },
  nextExercise: goOn,
  useIt: () => {
    const { pattern } = drill.mistake;
    leavePractice();
    surprise({ practise: pattern });
  },
  meet: () => startTalk(encounter.scene),
  leave: closeTalk,
  finishRecap,
  retry: () => (awaitingTutor() ? tutorAnswers() : undefined),
  mic: () => {
    if (voice.isListening()) return voice.finishListening();
    listenForAnswer();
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
  hide: () => {
    // Hiding begins with the next line: this one has been read.
    if (!talk.hide) talk.lines.forEach((x) => (x.shown = true));
    talk.hide = !talk.hide;
    render();
  },
  reveal: (i) => {
    talk.lines[i].shown = true;
    refreshTalk();
  },
  replay: (i) => sayOlder(talk.lines[i].text),
  slow: (i) => sayOlder(talk.lines[i].text, 0.6),
  hearFix: (i) => sayOlder(talk.lines[i].fix.better),
  tryFix: (i) => {
    if (voice.isListening()) return;
    const { fix } = talk.lines[i];
    talk.follow = false;
    record((heard, recording) => {
      fix.tones = null;
      if (recording && store.state.current === "zh") findTones(fix, recording, fix.better);
      fix.result = compare(fix.better, heard, store.state.current);
      talk.face = fix.result.every((u) => u.heard) ? "proud" : "wink";
      refreshTalk();
      signal(fix.result.every((u) => u.heard) ? "right" : "wrong");
    });
  },
  tones: (i) => {
    const mine = talk.lines[i];
    talk.follow = false;
    findTones(mine, mine.recording, mine.text);
  },
  show: () => {
    review = { shown: true, face: "curious" };
    render();
  },
  hearCard: () => hear(store.dueCards(store.lang())[0].front),
  grade: (value) => {
    voice.stopSpeaking();
    signal(value === "yes" ? "right" : "wrong");
    store.gradeCard(store.dueCards(store.lang())[0], value === "yes");
    store.save();
    review = { face: value === "yes" ? "happy" : "wink" };
    render();
  },
  forget: (i) => {
    store.lang().facts.splice(i, 1);
    store.save();
    render();
  },
  tryVoice: () => hear(current().hello),
  report: async () => {
    await checkEngine();
    const { model, voices, current: id } = store.state;
    const lines = [
      `Model: ${model}, ${!engine?.loaded ? "not loaded" : engine.layers ? `${engine.layers.join("/")} layers on the graphics card` : "loaded, placement unknown"}`,
      `Ollama: ${engine?.version ?? "no answer"}`,
      `Voice: ${voices[id] ?? voice.voiceNames(id)[0] ?? "none"} (${id})`,
      `Listening: ${voice.lastListening || "not used yet"}`,
      paceText() || "No reply measured yet.",
      `Browser: ${navigator.userAgent}`,
      `Processor threads: ${navigator.hardwareConcurrency}`,
      ...(engine?.lines ?? []),
    ];
    await navigator.clipboard.writeText(lines.join("\n"));
    toast("Report copied. It holds no conversations.");
  },
  backup: async () => {
    await navigator.clipboard.writeText(store.exportData());
    toast("Backup copied. Paste it into a file and keep it somewhere safe.");
  },
  checkSetup,
  download: () => showDownload("no-model", (onProgress) => downloadModel(store.state.model, onProgress)),
  downloadVoices: () => showDownload("no-voices", downloadVoices),
  downloadHearing: () => showDownload("no-hearing", (onProgress) => downloadHearing(store.state.current, onProgress)),
  skipVoices: () => {
    skipVoices = true;
    checkSetup();
  },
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
  type: (data) => {
    const text = data.get("typed").trim();
    if (!text || talk.mood === "thinking") return;
    if (awaitingTutor()) return toast("Press Try again first.");
    voice.cancelListening();
    voice.stopSpeaking();
    $("#typed").value = "";
    answer(text);
  },
  heard: (data) => {
    const written = data.get("heard").trim();
    const item = talk.lines.at(-1);
    if (!written || !item?.ready) return;
    const { current: id } = store.state;
    const units = caught(item.text, item.pinyin, written, id);
    item.dictation = { written, units, inPinyin: id === "zh" && !/\p{Script=Han}/u.test(written) };
    item.shown = true;
    const all = units.every((u) => u.heard);
    if (talk.face !== "broken") talk.face = all ? "proud" : "wink";
    refreshTalk();
    signalLater(talk, all ? "right" : "wrong");
  },
  exercise: (data) => {
    const text = data.get("exercise").trim();
    if (!text || drill.mood === "thinking") return;
    voice.cancelListening();
    checkExercise(text);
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
  model: (v) => {
    store.state.model = v;
    checkSetup();
  },
  voice: (v) => {
    store.state.voices[store.state.current] = v;
    prepareVoice();
  },
  pause: (v) => (store.state.pause = Number(v)),
  browser: (v) => {
    store.state.browser = v;
    store.save();
    fetch("/browser", { method: "POST", headers: { "x-trevoci": "1" }, body: JSON.stringify({ browser: v }) })
      .then(() => toast(`Trevoci is opening in ${v === "edge" ? "Edge" : "Chrome"}. You can close this window.`))
      .catch((error) => console.warn(error));
  },
  rate: (v) => (store.state.rate = Number(v)),
  handsFree: (_, box) => (store.state.handsFree = box.checked),
  sounds: (_, box) => {
    store.state.sounds = box.checked;
    if (box.checked) signal("right");
  },
  motion: (_, box) => (store.state.motion = box.checked),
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

// Writing down what was said and speaking exclude each other.
app.addEventListener("focusin", (event) => {
  if (event.target.id !== "heard" || !voice.isListening()) return;
  voice.cancelListening();
  setMood("idle");
});

/** The space bar works the microphone, except while typing or on a button. */
addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat || !["talk", "practise"].includes(view) || !voice.canListen) return;
  if (event.target.closest("input, textarea, select, button")) return;
  event.preventDefault();
  if (view === "practise") sayExercise();
  else if (talk.mood !== "thinking") actions.mic();
});

// Tells the program that a window is open. It ends when the last one closes.
new EventSource("/window");

voice.onVoices(() => view === "settings" && !app.contains(document.activeElement) && render());
store.whenSaveFails(() => toast("Trevoci could not save. Check that it is still running and the disk is not full."));

store.load().then(checkSetup, (error) => {
  console.error(error);
  app.innerHTML = `<div class="body"><h1>Your data could not be read</h1><p>Nothing was changed. The file is data.json, in the Trevoci folder under AppData, Roaming.</p></div>`;
});
