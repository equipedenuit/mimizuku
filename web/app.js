"use strict";

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
const view = $("#view");

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v; // only used with our own static SVG icons
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

async function api(path, opts = {}) {
  const init = { ...opts };
  if (opts.json !== undefined) {
    init.method = init.method || "POST";
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(opts.json);
  }
  const r = await fetch(path, init);
  const body = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
  if (!r.ok && r.status !== 502) throw new Error(body?.detail || `Error ${r.status}`);
  return body;
}

// ---------------------------------------------------------------- Android app
// android/ shows this page in a WebView and adds `MimizukuApp`. It calls `mimizuku` for the margins
// of the system bars, the back gesture and the media controls (lock screen, headphones).
const native = window.MimizukuApp || null;
let nowPlaying = { title: "Mimizuku", artist: "", artwork: "", lines: false }; // lines: Next and Previous move by line
window.mimizuku = {
  insets(top, bottom) {
    document.documentElement.style.setProperty("--safe-top", `${top}px`);
    document.documentElement.style.setProperty("--safe-bottom", `${bottom}px`);
  },
  // Returns false when there is nowhere to go back to: the app then goes to the background.
  back() {
    if (!$("#sheet").hidden) { closeSheet(); return true; }
    const btn = $('#view .topbar [aria-label="Back"]');
    if (btn) { btn.click(); return true; }
    if (location.hash && location.hash !== "#/") { location.hash = "#/"; return true; }
    return false;
  },
  media(action, seconds) {
    if (action === "play") audio.play();
    else if (action === "pause") audio.pause();
    else if (action === "seek") audio.currentTime = seconds;
    else if (nowPlaying.lines) stepSentence(action === "next" ? 1 : -1);
    else audio.currentTime = 0;
  },
};
if (native) window.mimizuku.insets(...JSON.parse(native.insets()));
// Tells the Android app what is playing, for its media notification.
function watchMedia(el) {
  if (!native) return el;
  for (const type of ["play", "pause", "seeked", "ratechange", "loadedmetadata"]) {
    el.addEventListener(type, () => {
      if (el !== audio && !audio.paused) return; // the previous element stops while another one plays
      native.playback(JSON.stringify({ ...nowPlaying, playing: !el.paused, position: el.currentTime || 0,
        duration: Number.isFinite(el.duration) ? el.duration : 0, speed: el.playbackRate }));
    });
  }
  return el;
}

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

const fmtTime = (s) => {
  if (!Number.isFinite(s)) return "0:00";
  s = Math.max(0, Math.floor(s));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, "0");
  return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
};
const fmtDate = (ts) => ts ? new Date(ts * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
const fmtDur = (s) => s ? `${Math.round(s / 60)} min` : "";
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const ICON = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  translate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h9M8.5 3v2M6 5c.6 3 2.6 5.6 5.5 7M11 5c-.8 3.6-3.5 6.6-7 8"/><path d="M13 21l4-9 4 9M14.5 18h5"/></svg>',
  stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V11M12 20V5M19 20v-6"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4.2" height="16" rx="1.2"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.2"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 5v14M18 6l-8 6 8 6z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 5v14M6 6l8 6-8 6z"/></svg>',
  loop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><text x="12" y="14.5" font-size="7" font-weight="800" text-anchor="middle" fill="currentColor" stroke="none">1</text></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  library: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="4.5" height="16" rx="1"/><rect x="10" y="4" width="4.5" height="16" rx="1"/><path d="M17 5.2l3.4-.9 3 13.6-3.4.9z" transform="translate(-1.5 .4)"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1.03 6-5.38-2.83-5.38 2.83 1.03-6L3.3 9.6l6-.9z"/></svg>',
  starFill: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1.03 6-5.38-2.83-5.38 2.83 1.03-6L3.3 9.6l6-.9z"/></svg>',
  breakdown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12h-8M21 6H8M21 18h-8M3 6v4a2 2 0 0 0 2 2h3M3 10v6a2 2 0 0 0 2 2h3"/></svg>',
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
};
// Metadata shown as separate words with space between them, rather than "a · b · c" strings.
const metaParts = (cls, parts) => h("div", { class: `${cls} meta-parts` }, parts.filter(Boolean).map((t) => h("span", {}, t)));
// Icon-only buttons: the label is read by screen readers and shown as a tooltip with a mouse.
const iconBtn = (name, label, onclick, cls = "") => h("button", { class: `icon-btn ${cls}`, "aria-label": label, title: label, html: ICON[name], onclick });
// A button with an icon and a visible label, for actions an icon alone does not explain.
const pillBtn = (name, label, onclick) => h("button", { class: "pill-btn", onclick }, h("span", { class: "pill-icon", html: ICON[name] }), label);
function setLabel(btn, label) {
  btn.setAttribute("aria-label", label);
  btn.title = btn.dataset.key ? `${label} (${btn.dataset.key})` : label;
}
// Give a button a keyboard shortcut: shown in its tooltip and announced to screen readers.
function withKey(btn, key, ariaKey = key) {
  btn.dataset.key = key;
  btn.setAttribute("aria-keyshortcuts", ariaKey);
  setLabel(btn, btn.getAttribute("aria-label"));
  return btn;
}
const typing = (e) => e.target.closest?.("input, select, textarea, [contenteditable]") || e.ctrlKey || e.metaKey || e.altKey;
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#sheet").hidden) closeSheet(); });

// ---------------------------------------------------------------- dictionaries (shared)
const dicts = { byTitle: new Map(), loaded: false };
const mediaCache = new Map();

async function loadDictionaries() {
  const list = await api("/api/dictionaries");
  dicts.byTitle = new Map(list.map((d) => [d.title, d]));
  document.querySelectorAll("style[data-hoshidicts-dictionary-style]").forEach((s) => s.remove());
  // Dictionaries ship their own CSS, which may enlarge headwords or examples a lot (1.33em…).
  // Enlargements are capped at the normal size; the overall size is then evened out by normalizeSizes().
  const capSizes = (css) => css.replace(/font-size\s*:\s*(\d*\.?\d+)(em|%)/g, (m, v, unit) => {
    const scale = unit === "%" ? Number(v) / 100 : Number(v);
    return scale > 1 ? "font-size: 1em" : m;
  });
  HDGlossary.applyDictionaryStyles(document, document.head, Date.now(),
    list.filter((d) => d.enabled && d.styles).map((d) => ({ dictionary: d.title, styles: capSizes(d.styles) })));
  dictScale.clear();
  dicts.loaded = true;
  return list;
}

function resolveMedia({ dictionary, path }) {
  const d = dicts.byTitle.get(dictionary);
  if (!d) return Promise.reject(new Error("Unknown dictionary"));
  const key = `${d.id}:${path}`;
  if (!mediaCache.has(key)) {
    mediaCache.set(key, fetch(`/api/dict/${d.id}/file?path=${encodeURIComponent(path)}`)
      .then((r) => { if (!r.ok) throw new Error("Image not found"); return r.blob(); })
      .then((b) => URL.createObjectURL(b)));
  }
  return mediaCache.get(key);
}

function renderGlossary(def, layout) {
  const content = h("div", { class: "gsm-hoshidicts-glossary-content" });
  content.dataset.hoshidictsDictionary = def.dictionary;
  HDGlossary.appendTextOnlyGlossary(document, content, JSON.stringify(def.glossary), {
    dictionary: def.dictionary,
    layout,
    generation: 1,
    isCurrent: () => true,
    isCurrentLink: () => true,
    resolveMedia: layout === "anki" ? null : resolveMedia,
    appendImage: layout === "anki" ? () => {} : undefined, // no dictionary images on cards
    onInternalLink: ({ query }) => lookupHistoryPush(query),
    onExternalLink: ({ href }) => window.open(href, "_blank", "noopener"),
  });
  // Some dictionaries start their collapsible summaries with their own triangle (▶例文4件):
  // hide the browser's marker there, so it does not show twice.
  // The triangle can also come from the dictionary's own CSS (明鏡: summary::before { content: "▶" }).
  const ownMarker = /summary::before/.test(dicts.byTitle.get(def.dictionary)?.styles || "");
  for (const sum of content.querySelectorAll("summary")) {
    if (ownMarker || /^\s*[▶▷►▸]/.test(sum.textContent)) sum.classList.add("own-marker");
  }
  return content;
}

// ---------------------------------------------------------------- navigation bar
// Main sections: at the bottom on a phone, on the left on a computer, hidden in the player.
const NAV = [["library", "#/", "Library"], ["search", "#/yt", "Search"], ["star", "#/favorites", "Favorites"], ["stats", "#/stats", "Statistics"]];
const navBar = h("nav", { id: "navbar", "aria-label": "Main" }, ...NAV.map(([icon, hash, label]) =>
  h("a", { class: "nav-item", href: hash, dataset: { hash } }, h("span", { class: "nav-icon", html: ICON[icon] }), h("span", { class: "nav-label" }, label))));
document.body.append(navBar);
const SECTION_OF = { "": "#/", podcast: "#/", yt: "#/yt", "yt-channel": "#/yt", favorites: "#/favorites", stats: "#/stats" };
function updateNav(page) {
  const shown = page !== "episode";
  navBar.hidden = !shown;
  document.body.classList.toggle("has-nav", shown);
  const current = SECTION_OF[page ?? ""];
  for (const a of navBar.children) {
    if (a.dataset.hash === current) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
}

// ---------------------------------------------------------------- router
let cleanup = null;
// Increased at each navigation: a page that was still loading when the user left it must not
// appear under the next one. Pages check it after waiting for the server.
let routeRun = 0;
async function route() {
  const run = ++routeRun;
  if (cleanup) { cleanup(); cleanup = null; }
  closeSheet(true);
  const [, page, id] = location.hash.split("/");
  updateNav(page);
  view.replaceChildren();
  view.scrollTop = 0;
  try {
    if (page === "podcast") await podcastPage(Number(id));
    else if (page === "episode") await playerPage(id);
    else if (page === "settings") await settingsPage();
    else if (page === "anki") await ankiPage();
    else if (page === "yt") await ytSearchPage();
    else if (page === "stats") await statsPage();
    else if (page === "favorites") await favoritesPage();
    else if (page === "yt-channel") await ytChannelPage(id);
    else if (page === "anki-format" && id in FORMAT_NAMES) await ankiFormatPage(id);
    else await libraryPage();
  } catch (e) {
    if (run !== routeRun) return;
    view.replaceChildren(h("div", { class: "page" }, h("p", { class: "empty" }, `Could not load this page: ${e.message}`)));
  }
}
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const EASE = "cubic-bezier(.2, .8, .2, 1)";
// The screen is held still until the page is there, for 200 ms at most: a slow answer must not freeze the app.
function navigate() {
  if (!document.startViewTransition || calm.matches || document.hidden) return route();
  const t = document.startViewTransition(() => Promise.race([route(), new Promise((r) => setTimeout(r, 200))]));
  t.ready.catch(() => {}); t.finished.catch(() => {});
}
const appear = (el) => { if (!calm.matches) el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE }); };
const library = { from: null, top: 0 }; // the cover last opened and how far the library was scrolled
window.addEventListener("hashchange", navigate);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

// ---------------------------------------------------------------- the band
// Like the paper band around a Japanese book (帯): it carries what plays next, one per page.
const partBar = (ep) => h("span", { class: "part", "aria-hidden": "true" }, h("i", { style: `width:${Math.min(100, ep.position / ep.duration * 100)}%` }));
const unfinished = (ep) => !ep.played && ep.duration > 0 && ep.position > 5 && ep.duration - ep.position > 20;
const minLeft = (ep) => `${Math.ceil((ep.duration - ep.position) / 60)} min left`;
function band(ep, { image = null, cls = "" } = {}) {
  const started = unfinished(ep), sub = started ? minLeft(ep) : fmtDur(ep.duration);
  return h("button", { class: `band ${cls}`, "aria-label": `${started ? "Resume" : "Play"} ${ep.title}${sub ? `, ${sub}` : ""}`, onclick: () => (location.hash = `#/episode/${ep.id}`) },
    image ? h("img", { src: image, alt: "", class: /ytimg\.com\//.test(image) ? "wide" : null, onerror: (e) => e.target.remove() }) : null,
    h("span", { class: "band-text" }, h("span", { class: "band-title", lang: "ja" }, ep.title), h("span", { class: "band-sub" }, sub), started ? partBar(ep) : null),
    h("span", { class: "band-icon", html: ICON.play }));
}
// The episode being listened to, at the top of the library. Shown at once from the last visit, like the library.
function resumeBand() {
  const box = h("div");
  const show = (ep) => box.replaceChildren(...(ep ? [band(ep, { image: ep.image, cls: "resume" })] : []));
  const cached = store.get("resumeCache", null);
  show(cached);
  api("/api/resume").then((ep) => { store.set("resumeCache", ep); if (JSON.stringify(ep) !== JSON.stringify(cached)) show(ep); }).catch(() => {});
  return box;
}

// ---------------------------------------------------------------- audiobooks
// The files go to the computer in parts, whatever page is open. A part that fails (the phone slept or
// changed networks) is sent again, for about ten minutes.
const isBook = (p) => (p?.feed_url || "").startsWith("audiobook:");
const AUDIO_TYPES = "audio/*,.m4b,.m4a,.mp3,.aac,.ogg,.opus,.flac,.wav";
const importing = { now: null, error: "", box: h("div", { class: "importing", role: "status", hidden: true }) };
function showImport() {
  const n = importing.now;
  importing.box.hidden = !n && !importing.error;
  importing.box.replaceChildren(...(n
    ? [h("p", { class: "hint" }, n.text), h("span", { class: "part", "aria-hidden": "true" }, h("i", { style: `width:${n.part * 100}%` }))]
    : importing.error ? [h("p", { class: "hint import-error", role: "alert" }, importing.error)] : []));
}
async function keepTrying(run) {
  for (let tries = 0; ; tries++) {
    try {
      const answer = await run();
      if (!answer) throw new TypeError("No answer"); // Tailscale answers 502 while the server restarts
      return answer;
    }
    catch (e) {
      // A refusal from the server (a full disk, for example) is final. No answer is worth another try.
      if (!(e instanceof TypeError) || tries >= 60) throw e instanceof TypeError ? new Error("The computer is not reachable. Import the files again.") : e;
      await new Promise((r) => setTimeout(r, Math.min(10000, 1000 * (tries + 1))));
    }
  }
}
async function importAudiobook(files) {
  if (importing.now) return toast("An audiobook is already being imported");
  const PART = 4 * 1024 * 1024, total = files.reduce((n, f) => n + f.size, 0) || 1;
  const say = (text, part) => { importing.now = { text, part }; showImport(); };
  importing.error = "";
  say("Sending to the computer", 0);
  const stay = (e) => e.preventDefault(); // closing the page would stop the upload
  addEventListener("beforeunload", stay);
  let lock = null;
  try { lock = await navigator.wakeLock?.request("screen"); } catch { /* not allowed: the upload waits while the phone sleeps */ }
  try {
    const { upload } = await keepTrying(() => api("/api/audiobooks", { method: "POST" }));
    let sent = 0;
    for (const [i, file] of files.entries()) {
      for (let at = 0; at < file.size; at += PART) {
        const data = await file.slice(at, at + PART).arrayBuffer().catch(() => { throw new Error(`${file.name} cannot be read.`); });
        await keepTrying(() => api(`/api/audiobooks/${upload}/part?file=${i}&offset=${at}`, { method: "POST", body: data }));
        sent += data.byteLength;
        say(`Sending to the computer: ${Math.floor(sent / total * 100)}%`, sent / total);
      }
    }
    say("Reading the files", 1);
    let s = await keepTrying(() => api(`/api/audiobooks/${upload}/import`, { json: { names: files.map((f) => f.name) } }));
    while (s.running) {
      say(`${s.message}…`, 1);
      await new Promise((r) => setTimeout(r, 1200));
      s = await keepTrying(() => api(`/api/audiobooks/${upload}`));
    }
    if (s.error) throw new Error(s.error);
    importing.now = null;
    toast("Audiobook imported");
    if (["", "#", "#/"].includes(location.hash)) location.hash = `#/podcast/${s.id}`;
  } catch (e) {
    importing.now = null;
    importing.error = e.message;
    if (!importing.box.isConnected) toast(e.message, 6000);
  } finally {
    removeEventListener("beforeunload", stay);
    lock?.release().catch(() => {});
    showImport();
  }
}
// What the transcription of `seconds` of audio costs with the online engine ($0.10 per hour).
const onlineCost = (seconds) => `$${Math.max(0.01, seconds / 3600 * 0.1).toFixed(2)}`;

// ---------------------------------------------------------------- library
async function libraryPage() {
  const run = routeRun;
  document.title = "Mimizuku";
  // Shown at once from the last visit, then refreshed: the phone may take a while to reach the PC.
  const cached = store.get("libCache", null);
  const fresh = api("/api/podcasts").then((p) => { store.set("libCache", p); return p; });
  const podcasts = cached || await fresh;
  if (run !== routeRun) return;
  if (cached) {
    fresh.then((p) => {
      if (JSON.stringify(p) !== JSON.stringify(cached) && run === routeRun) { library.top = view.scrollTop; route(); }
    }).catch(() => {});
  }
  const input = h("input", { class: "field", type: "url", placeholder: "Paste a podcast, video, playlist, or channel link", autocomplete: "off" });
  const addBtn = h("button", { class: "btn", type: "submit" }, "Add");
  const form = h("form", {
    class: "add-form",
    onsubmit: async (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      addBtn.disabled = true; addBtn.textContent = "…";
      try {
        const { id, episode } = await api("/api/podcasts", { json: { link: input.value } });
        location.hash = episode ? `#/episode/${episode}` : `#/podcast/${id}`;
      } catch (err) {
        toast(err.message, 5000);
        addBtn.disabled = false; addBtn.textContent = "Add";
      }
    },
  }, input, addBtn);
  const file = h("input", { type: "file", accept: AUDIO_TYPES, multiple: true, hidden: true });
  file.onchange = () => { const files = [...file.files]; file.value = ""; if (files.length) importAudiobook(files); };
  const addBox = h("div", { class: "add-box", hidden: podcasts.length > 0 }, form,
    h("div", { class: "add-book" }, h("button", { class: "btn secondary", onclick: () => file.click() }, "Import Audiobook…"), file,
      h("p", { class: "hint" }, "One audio file, or one per chapter.")));
  showImport();

  // Podcasts and YouTube lists (single videos and playlists) are shown on two tabs, sorted as chosen.
  const isVideo = (p) => (p.feed_url || "").startsWith("youtube:");
  // A playlist shows its channel; a whole channel is its own title.
  const channel = (p) => ((p.feed_url || "").startsWith("youtube:channel:") ? p.title
    : isBook(p) || (isVideo(p) && p.feed_url !== "youtube:videos") ? p.author : "") || "";
  const SORTS = {
    added: ["Recent", (a, b) => b.id - a.id],
    name: ["Name", (a, b) => (a.title || "").localeCompare(b.title || "", "ja")],
    channel: ["Channel", (a, b) => channel(a).localeCompare(channel(b), "ja") || (a.title || "").localeCompare(b.title || "", "ja")],
    progress: ["Progress", (a, b) => (b.transcribed || 0) - (a.transcribed || 0) || b.id - a.id],
  };
  const kind = (p) => (isVideo(p) ? "videos" : isBook(p) ? "books" : "podcasts");
  const counts = { all: podcasts.length, podcasts: 0, videos: 0, books: 0 };
  for (const p of podcasts) counts[kind(p)]++;
  let tab = store.get("libShow", "all");
  if (tab === "books" && !counts.books) tab = "all"; // the filter goes away with the last audiobook
  let sort = store.get("libSort", "added");
  if (!SORTS[sort]) sort = "added";

  const grid = h("div", { class: "podcast-grid" });
  const renderGrid = () => {
    const shown = podcasts.filter((p) => tab === "all" || tab === kind(p)).sort(SORTS[sort][1]);
    grid.replaceChildren(...shown.map((p) =>
      h("button", { class: p.transcribed ? "podcast-card ready" : "podcast-card", onclick: (e) => {
        grid.querySelectorAll("img").forEach((i) => (i.style.viewTransitionName = ""));
        const img = e.currentTarget.querySelector("img");
        if (img) img.style.viewTransitionName = "cover";
        library.from = p.id; library.top = view.scrollTop;
        location.hash = `#/podcast/${p.id}`;
      } },
        p.image ? h("img", { src: p.image, alt: "", loading: p.id === library.from ? "eager" : "lazy", style: p.id === library.from ? "view-transition-name: cover" : null,
          onerror: (e) => e.target.replaceWith(h("div", { class: "cover-ph" })) }) : h("div", { class: "cover-ph" }),
        h("div", { class: "pc-band" }, h("div", { class: "pc-title", lang: "ja" }, p.title || "Untitled"),
        channel(p) && channel(p) !== p.title ? h("div", { class: "pc-channel" }, channel(p)) : null,
        h("div", { class: "pc-meta" }, `${p.episodes} ${{ videos: "video", books: "chapter", podcasts: "episode" }[kind(p)]}${p.episodes === 1 ? "" : "s"}, ${p.transcribed || 0} transcribed`)))));
    grid.classList.toggle("videos", tab === "videos");
    if (!shown.length) grid.append(h("p", { class: "empty grid-empty" }, tab === "videos" ? "No videos yet. To add a YouTube video, playlist, or channel, use the + button." : "No podcasts yet. To add one, use the + button."));
  };
  const tabBtn = (id, label) => h("button", { class: tab === id ? "on" : "", onclick: (e) => {
    tab = id; store.set("libShow", id);
    e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget));
    renderGrid(); appear(grid);
  } }, label, h("span", { class: "seg-count" }, String(counts[id])));
  const sortSelect = h("select", { class: "field sort-select", "aria-label": "Sort By" },
    ...Object.entries(SORTS).map(([id, [label]]) => h("option", { value: id, selected: id === sort }, label)));
  sortSelect.addEventListener("change", () => { sort = sortSelect.value; store.set("libSort", sort); renderGrid(); });
  const bar = h("div", { class: "lib-bar" }, h("div", { class: "lib-tabs" }, tabBtn("all", "All"), tabBtn("podcasts", "Podcasts"), tabBtn("videos", "Videos"), counts.books ? tabBtn("books", "Books") : null));
  renderGrid();

  view.append(
    h("header", { class: "topbar wide" },
      h("h1", { class: "brand" }, h("img", { src: "/static/icons/owl.png", alt: "" }), "Mimizuku"),
      // The system's own list opens over the round button.
      podcasts.length ? h("span", { class: "icon-btn sort-btn", title: "Sort By" }, h("span", { html: ICON.filter }), sortSelect) : null,
      iconBtn("plus", "Add to Library", () => { addBox.hidden = !addBox.hidden; if (!addBox.hidden) input.focus(); }),
      iconBtn("gear", "Open Settings", () => (location.hash = "#/settings"))),
    h("div", { class: "page wide" }, addBox, importing.box,
      podcasts.length ? [resumeBand(), bar, grid] : h("p", { class: "empty" }, "Add a podcast with its Spotify, Apple Podcasts, or feed link, or add a YouTube video, a playlist, or a whole channel. Audiobooks are imported from their audio files.")));
  view.scrollTop = library.top; library.top = 0; // back where the library was left
}

// ---------------------------------------------------------------- podcast page
function statusChip(ep, onTranscribe) {
  const pct = Math.round((ep.progress || 0) * 100);
  switch (ep.status) {
    case "done": return h("span", { class: "ep-ok", role: "img", "aria-label": "Transcribed", title: "Transcribed", html: ICON.check });
    case "queued": return h("span", { class: "chip busy" }, "Queued");
    case "downloading": return h("span", { class: "chip busy" }, `Downloading ${pct}%`);
    case "transcribing": return h("span", { class: "chip busy" }, `${pct}%`);
    case "error": return h("button", { class: "chip error", title: ep.error || "", onclick: onTranscribe }, "Retry");
    default: return h("button", { class: "chip", onclick: onTranscribe }, "Transcribe");
  }
}

async function podcastPage(pid) {
  const run = routeRun;
  let offset = 0;
  const PAGE = 50;
  const list = h("div");
  const more = h("button", { class: "btn secondary more", hidden: true }, "Show More");
  const rows = new Map();
  let isPlaylist = false; // YouTube playlists, channels and audiobooks have no dates: they are listed in order
  let podcast = null;
  // The band: the unfinished episode listened to last, otherwise the next one that is ready.
  const bandBox = h("div", { class: "band-box" });
  let nowId = null;
  const findNow = (eps) => { nowId = eps.filter(unfinished).sort((a, b) => b.position_at - a.position_at)[0]?.id ?? null; };
  const updateBand = () => {
    const eps = [...list.children].map((c) => c.ep);
    const ep = eps.find((e) => e.id === nowId && unfinished(e)) || eps.find((e) => e.status === "done" && !e.played);
    bandBox.replaceChildren(...(ep ? [band(ep)] : []));
    updateAll();
  };

  const transcribe = async (ep, e) => {
    e.stopPropagation();
    await api(`/api/episodes/${ep.id}/transcribe`, { method: "POST" });
    ep.status = "queued"; ep.progress = 0;
    renderRow(ep);
    schedulePoll();
  };
  const isVideos = () => (podcast?.feed_url || "").startsWith("youtube:");
  const togglePlayed = async (ep) => {
    const played = !ep.played;
    try {
      await api(`/api/episodes/${ep.id}/played`, { json: { played } });
      ep.played = played;
      renderRow(ep); updateBand();
    } catch (e) { toast(e.message, 4000); }
  };
  const remove = async (ep) => {
    if (isBook(podcast) && !confirm(`Delete ${ep.title}?\n\nIts audio and its transcript are deleted from the computer. To get them back, import the audiobook again.`)) return;
    if (!(await deleteEpisode(ep, isVideos()))) return;
    const item = rows.get(ep.id);
    rows.delete(ep.id);
    item.style.height = `${item.offsetHeight}px`;
    requestAnimationFrame(() => item.classList.add("removing"));
    setTimeout(() => { item.remove(); updateBand(); }, 260);
    offset--;
    // The YouTube list disappears with its last video: go back to the library then.
    if (!rows.size && (podcast.feed_url === "youtube:videos" || isBook(podcast))) location.hash = "#/";
  };
  // A whole audiobook is transcribed with one button. Its price is said first with the online engine.
  const allBox = h("div", { class: "all-box" });
  const updateAll = () => {
    const left = isBook(podcast) ? [...list.children].map((c) => c.ep).filter((e) => e.status === "new" || e.status === "error") : [];
    if (!left.length) return allBox.replaceChildren();
    if (allBox.firstChild) return;
    const btn = h("button", { class: "btn secondary", onclick: async () => {
      btn.disabled = true;
      try {
        // The chapters not shown yet count too.
        const todo = (await api(`/api/podcasts/${pid}/episodes?limit=5000`)).episodes.filter((e) => e.status === "new" || e.status === "error");
        const seconds = todo.reduce((n, e) => n + (e.duration || 0), 0);
        const online = (await api("/api/settings")).transcription_engine === "mai";
        if (online && !confirm(`Transcribe ${todo.length} ${todo.length === 1 ? "chapter" : "chapters"}?\n\n${fmtSpan(seconds)} of audio cost about ${onlineCost(seconds)} with the online engine. The audio is sent to OpenRouter and Microsoft.`)) return;
        await api(`/api/podcasts/${pid}/transcribe`, { method: "POST" });
        poll();
      } catch (e) { toast(e.message, 4000); } finally { btn.disabled = false; }
    } }, "Transcribe All Chapters");
    allBox.replaceChildren(btn);
  };
  const renderRow = (ep) => {
    const vid = isVideos();
    // Videos added one by one, or a playlist mixing channels: show each video's channel.
    const showChannel = ep.channel && ep.channel !== podcast.title && ep.channel !== podcast.author;
    const row = h("div", { class: `episode${ep.played ? " played" : ""}${ep.id === nowId ? " now" : ""}`, role: "button", tabindex: "0", onclick: () => (location.hash = `#/episode/${ep.id}`) },
      h("div", { class: "ep-main" },
        h("div", { class: "ep-title", lang: "ja" }, ep.title),
        metaParts(showChannel ? "ep-meta has-channel" : "ep-meta",
          [showChannel ? ep.channel : "", ep.played ? (vid ? "Watched" : "Played") : "", isPlaylist ? "" : fmtDate(ep.pub_date), unfinished(ep) ? minLeft(ep) : fmtDur(ep.duration)]),
        unfinished(ep) ? partBar(ep) : null),
      statusChip(ep, (e) => transcribe(ep, e)));
    // Swipe right to mark as played (or not), swipe left to show Delete.
    const item = swipeRow(row, {
      start: { label: ep.played ? (vid ? "Mark as Unwatched" : "Mark as Unplayed") : (vid ? "Mark as Watched" : "Mark as Played"),
        icon: ep.played ? "undo" : "check", run: () => togglePlayed(ep) },
      end: { label: "Delete", run: () => remove(ep) },
    });
    item.ep = ep;
    const old = rows.get(ep.id);
    if (old) old.replaceWith(item); else list.append(item);
    rows.set(ep.id, item);
  };

  let shownData = ""; // the cached answer on screen, as text
  const load = async () => {
    const data = await api(`/api/podcasts/${pid}/episodes?offset=${offset}&limit=${PAGE}`);
    podcast = data.podcast;
    isPlaylist = /^(youtube:(playlist|channel)|audiobook):/.test(podcast.feed_url || "");
    if (!offset) findNow(data.episodes);
    // Nothing changed since the last visit: the rows on screen are already right.
    if (JSON.stringify(data) !== shownData) data.episodes.forEach(renderRow);
    offset += data.episodes.length;
    more.hidden = data.episodes.length < PAGE;
    updateBand();
    return data;
  };
  more.onclick = load;

  // The first episodes are shown at once from the last visit, then refreshed.
  const cacheKey = `epCache:${pid}`;
  const cached = store.get(cacheKey, null);
  if (cached) shownData = JSON.stringify(cached);
  const fresh = load().then((d) => {
    if (JSON.stringify(d) === shownData) return d;
    store.set(cacheKey, d);
    if (cached) {
      // Put the rows in the new order and drop the ones that are gone.
      const ids = new Set(d.episodes.map((e) => e.id));
      for (const [id, row] of rows) if (!ids.has(id)) { row.remove(); rows.delete(id); }
      list.replaceChildren(...d.episodes.map((e) => rows.get(e.id)));
      updateBand();
    }
    return d;
  });
  if (cached) {
    podcast = cached.podcast;
    isPlaylist = /^(youtube:(playlist|channel)|audiobook):/.test(podcast.feed_url || "");
    findNow(cached.episodes);
    cached.episodes.forEach(renderRow); updateBand();
    fresh.then((d) => { if (d.episodes.some((e) => ["queued", "downloading", "transcribing"].includes(e.status))) schedulePoll(); }).catch(() => {});
  }
  const data = cached || await fresh;
  if (run !== routeRun) return;
  const p = data.podcast;
  document.title = p.title;
  // A short Japanese name is written down the side of the cover, like the spine of a book.
  const spine = p.image && /[\u3040-\u30ff\u4e00-\u9fff]/.test(p.title) && !/[A-Za-z]{4}/.test(p.title) && [...p.title].length <= 18;
  const head = h("div", { class: "podcast-head" },
    p.image ? h("img", { src: p.image, alt: "", style: "view-transition-name: cover", onerror: (e) => e.target.replaceWith(h("div", { class: "cover-ph" })) }) : null,
    spine ? h("h2", { class: "spine", lang: "ja" }, p.title) : null,
    h("div", { class: "ph-text" }, spine ? null : h("h2", { lang: "ja" }, p.title), p.feed_url === "youtube:videos" ? h("p", {}, "Added videos") : p.author && p.author !== p.title ? h("p", {}, p.author) : null));
  const barTitle = h("div", { class: "title-sm away", lang: "ja" }, h("div", { class: "t1" }, p.title));
  // The name goes up into the top bar once it is scrolled away.
  const seen = new IntersectionObserver(([e]) => barTitle.classList.toggle("away", e.isIntersecting), { root: view, rootMargin: "-70px 0px 0px" });
  seen.observe(head);
  view.append(
    h("header", { class: "topbar" },
      iconBtn("back", "Back", () => (location.hash = "#/")),
      barTitle,
      h("div", { class: "topbar-actions" },
        p.feed_url === "youtube:videos" || isBook(p) ? null : iconBtn("refresh", "Refresh Feed", async () => {
          await api(`/api/podcasts/${pid}/refresh`, { method: "POST" });
          toast("Feed refreshed");
          route();
        }),
        iconBtn("trash", "Remove from Library", async () => {
          if (!confirm(`Remove “${p.title}” from the library? ${isBook(p) ? "Its audio and transcripts" : "Its downloaded episodes and transcripts"} will be deleted from this computer.`)) return;
          await api(`/api/podcasts/${pid}`, { method: "DELETE" });
          toast("Removed from library", 1600);
          location.hash = "#/";
        }))),
    h("div", { class: "page" },
      head, bandBox, allBox, list, more));

  // Follow transcriptions in progress.
  let timer = null;
  const poll = async () => {
    timer = null;
    const busy = [...rows.keys()].length && (await api(`/api/podcasts/${pid}/episodes?offset=0&limit=${offset}`)).episodes;
    let active = false;
    for (const ep of busy || []) {
      renderRow(ep);
      if (["queued", "downloading", "transcribing"].includes(ep.status)) active = true;
    }
    updateBand();
    if (active) schedulePoll();
  };
  function schedulePoll() { if (!timer && run === routeRun) timer = setTimeout(poll, 2500); }
  if (data.episodes.some((e) => ["queued", "downloading", "transcribing"].includes(e.status))) schedulePoll();
  cleanup = () => { clearTimeout(timer); seen.disconnect(); };
}

// ---------------------------------------------------------------- player
// One media element per kind: podcasts play in an <audio> (keeps playing on the lock screen),
// YouTube videos in a <video> shown above the transcript. `audio` points to the current one.
const audioEl = watchMedia(new Audio());
audioEl.preload = "metadata";
function makeVideo() {
  const v = document.createElement("video");
  v.preload = "metadata";
  v.playsInline = true;
  v.setAttribute("playsinline", "");
  v.addEventListener("click", () => (v.paused ? v.play() : v.pause()));
  return watchMedia(v);
}
let videoEl = makeVideo();
let audio = audioEl;
// loopIdx is the line being looped: fixed when the loop starts or you move to another line, so a
// line that ends exactly where the next one starts doesn't hand the loop over to the next line.
const player = { ep: null, segs: [], active: -1, follow: true, loop: false, loopIdx: -1, raf: 0, showAll: false, trRun: 0 };
const SPEEDS = [0.75, 0.9, 1, 1.25, 1.5];

// Listening positions are kept on the phone and on the computer: the latest one is used, so another
// device (or the Android app after the web app) continues at the same place.
const sendPositions = (positions) => fetch("/api/positions", { method: "POST", keepalive: true,
  headers: { "Content-Type": "application/json" }, body: JSON.stringify(positions) });
function setPosition(eid, seconds, send) {
  const at = Date.now();
  store.set(`pos:${eid}`, seconds); store.set(`posAt:${eid}`, at);
  if (send) sendPositions({ [eid]: [seconds, at] }).catch(() => {});
}
// Positions saved before they were shared are sent once.
function sendOldPositions() {
  if (store.get("posShared", false)) return;
  const old = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key.startsWith("pos:")) { const id = key.slice(4), s = store.get(key, 0); if (s > 1) old[id] = [s, store.get(`posAt:${id}`, 1)]; }
  }
  if (Object.keys(old).length) sendPositions(old).then((r) => { if (r.ok) store.set("posShared", true); }).catch(() => {});
}

function segIndexAt(t) {
  const s = player.segs;
  let lo = 0, hi = s.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid].start <= t + 0.05) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

let playNext = null; // the chapter that starts by itself, after the one before it
async function playerPage(eid) {
  const run = routeRun;
  const ep = await api(`/api/episodes/${eid}`);
  if (run !== routeRun) return;
  player.ep = ep;
  player.segs = [];
  player.active = -1;
  player.follow = true;
  player.loop = false; player.loopIdx = -1; // the loop button starts off on every page
  document.title = ep.title;
  const isVideo = ep.media === "video";
  // Another video: a fresh element, so iOS can't keep showing (or playing) the previous one.
  if (isVideo && videoEl.dataset.eid !== eid) {
    videoEl.pause(); videoEl.removeAttribute("src"); videoEl.load();
    if (audio === videoEl) audio = (videoEl = makeVideo());
    else videoEl = makeVideo();
  }
  const media = isVideo ? videoEl : audioEl;
  if (isVideo) videoEl.poster = ep.image || ""; // the thumbnail until the video is downloaded
  if (media !== audio) { audio.pause(); audio = media; }
  const art = ep.image || ep.podcast.image, artwork = art ? new URL(art, location.href).href : "";
  nowPlaying = { title: ep.title, artist: ep.podcast.title, artwork, lines: true };

  const transcript = h("div", { class: "transcript", lang: "ja" });
  const videoBox = isVideo ? h("div", { class: "video-box" }, videoEl) : null;
  const followPill = h("button", { class: "follow-pill", hidden: true, onclick: () => { player.follow = true; followPill.hidden = true; scrollToActive(); } }, "Back to Current Line");
  const scrubber = h("input", { class: "scrubber", type: "range", min: 0, max: 1000, value: 0, step: 1, "aria-label": "Position" });
  const tCur = h("span", {}, "0:00"), tDur = h("span", {}, fmtDur(ep.duration) ? fmtTime(ep.duration) : "0:00");
  const playBtn = iconBtn("play", "Play", () => (audio.paused ? audio.play() : audio.pause()), "play-btn");
  let speed = store.get("speed", 1);
  const speedText = h("b", {}, `${speed}×`);
  const speedBtn = h("button", { class: "icon-btn speed-btn", "aria-label": "Change Speed" }, speedText);
  const loopBtn = iconBtn("loop", "Loop Line", () => {
    player.loop = !player.loop;
    player.loopIdx = player.loop ? segIndexAt(audio.currentTime) : -1;
    loopBtn.classList.toggle("toggle-on", player.loop);
    toast(player.loop ? "Line loop on" : "Line loop off", 1400);
  });
  // Keyboard shortcuts on a computer: Space plays or pauses, the arrows move between lines,
  // L loops the line and T shows or hides every translation.
  withKey(playBtn, "Space");
  withKey(loopBtn, "L");
  const onKey = (e) => {
    if (typing(e) || !$("#sheet").hidden) return;
    const action = { " ": () => playBtn.click(), ArrowLeft: () => stepSentence(-1), ArrowRight: () => stepSentence(1),
      l: () => loopBtn.click(), L: () => loopBtn.click(), t: () => trAllBtn.click(), T: () => trAllBtn.click() }[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  };
  document.addEventListener("keydown", onKey);
  document.body.classList.add("in-player"); // notifications then stay above the player controls
  speedBtn.onclick = () => {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
    audio.playbackRate = speed; speedText.textContent = `${speed}×`; store.set("speed", speed);
  };

  // Translate every line (for a hard video: watch it with translations first, then without).
  const trAllKey = `trAll:${eid}`;
  const trAllBtn = iconBtn("translate", "Show All Translations", () => {
    if (player.showAll) { hideAllTranslations(trAllBtn); store.set(trAllKey, false); }
    else { showAllTranslations(ep.id, trAllBtn); store.set(trAllKey, true); }
  });
  withKey(trAllBtn, "T");
  player.showAll = false;

  // Vertical text is read from right to left, like a novel. Horizontal text is one touch away.
  player.vertical = store.get("vertical", true);
  const lineTr = h("div", { class: "line-tr", lang: "en" });
  const lineStrip = h("div", { class: "line-strip" }, lineTr);
  // In vertical text, the buttons and the translation of the current line have their own place below.
  const buttonsHome = (s) => s && s.el.querySelector(".seg-actions").append(s.favBtn, s.trBtn);
  player.strip = () => {
    const s = player.segs[player.active];
    if (!player.vertical || !s) return lineStrip.replaceChildren(lineTr);
    lineTr.textContent = s.el.querySelector(".seg-tr")?.textContent || "";
    if (lineStrip.firstChild !== s.trBtn) lineStrip.replaceChildren(s.trBtn, s.favBtn, lineTr);
  };
  const layBtn = h("button", { class: "icon-btn lay-btn", lang: "ja", onclick: () => {
    store.set("vertical", player.vertical = !player.vertical);
    buttonsHome(player.segs[player.active]);
    setLayout(); player.strip();
    player.follow = true; followPill.hidden = true;
    scrollToActive(true); appear(transcript);
  } });
  // Each button has its name under it, as in Terebi.
  const named = (btn, name) => { btn.append(h("span", { class: "btn-name" }, name)); return btn; };
  const root = h("div", { class: isVideo ? "player has-video" : "player" });
  const setLayout = () => {
    root.classList.toggle("vertical", player.vertical);
    layBtn.textContent = player.vertical ? "横" : "縦";
    setLabel(layBtn, player.vertical ? "Show Text Horizontally" : "Show Text Vertically");
  };
  setLayout();
  root.append(
    h("header", { class: "topbar" },
      iconBtn("back", "Back", () => (location.hash = `#/podcast/${ep.podcast_id}`)),
      h("div", { class: "title-sm" }, h("div", { class: "t1" }, ep.title), h("div", { class: "t2" }, (isVideo && ep.channel) || ep.podcast.title)),
      layBtn, trAllBtn),
    ...(videoBox ? [videoBox] : []), transcript, lineStrip,
    h("div", { class: "controls" }, followPill,
      scrubber, h("div", { class: "times" }, tCur, tDur),
      h("div", { class: "buttons" },
        named(speedBtn, "Speed"),
        named(withKey(iconBtn("prev", "Previous Line", () => stepSentence(-1)), "Left Arrow", "ArrowLeft"), "Previous"),
        playBtn,
        named(withKey(iconBtn("next", "Next Line", () => stepSentence(1)), "Right Arrow", "ArrowRight"), "Next"),
        named(loopBtn, "Loop"))));
  view.append(root);

  // --- audio
  // Only this episode's own media gives its position: never the one still loaded from before.
  // Nothing is saved before the media is loaded: its position is still 0 then.
  let lastSend = 0;
  const savePos = (send = false) => {
    if (audio.dataset.eid !== eid || !audio.readyState) return;
    if (Date.now() - lastSend > 20000) send = true;
    if (send) lastSend = Date.now();
    setPosition(eid, audio.currentTime, send);
  };
  // A YouTube video can only be played once it has been downloaded to the computer.
  player.loadMedia = (available) => {
    const newer = (ep.position_at || 0) > store.get(`posAt:${eid}`, 0); // listened to on another device since
    if (audio.dataset.eid === eid) { if (newer && audio.paused) audio.currentTime = ep.position; return; }
    if (isVideo && !available) {
      // Unload the previous video, so its position and end don't count for this one.
      if (audio.dataset.eid) { audio.pause(); audio.removeAttribute("src"); audio.load(); audio.dataset.eid = ""; }
      return;
    }
    audio.src = `/api/episodes/${eid}/audio`;
    audio.dataset.eid = eid;
    const saved = newer ? ep.position : store.get(`pos:${eid}`, 0);
    // Played to the end before: start again from the beginning.
    if (saved > 1) audio.addEventListener("loadedmetadata", () => { if (saved < audio.duration - 2) audio.currentTime = saved; }, { once: true });
  };
  player.loadMedia(ep.local_audio);
  audio.playbackRate = speed;
  if (playNext === eid) audio.play().catch(() => {});
  playNext = null;
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ep.title, artist: ep.podcast.title,
      artwork: artwork ? [{ src: artwork, sizes: "512x512" }] : [],
    });
    navigator.mediaSession.setActionHandler("previoustrack", () => stepSentence(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => stepSentence(1));
    navigator.mediaSession.setActionHandler("seekbackward", () => stepSentence(-1));
    navigator.mediaSession.setActionHandler("seekforward", () => stepSentence(1));
  }

  let seeking = false;
  scrubber.addEventListener("input", () => { seeking = true; scrubber.style.setProperty("--v", scrubber.value / 10 + "%"); tCur.textContent = fmtTime(scrubber.value / 1000 * (audio.duration || 0)); });
  scrubber.addEventListener("change", () => {
    audio.currentTime = scrubber.value / 1000 * (audio.duration || 0); seeking = false; player.follow = true; followPill.hidden = true;
    if (player.loop) player.loopIdx = segIndexAt(audio.currentTime);
  });

  const onPlayState = () => {
    playBtn.innerHTML = audio.paused ? ICON.play : ICON.pause;
    setLabel(playBtn, audio.paused ? "Play" : "Pause");
    if (!audio.paused) tick(); else { cancelAnimationFrame(player.raf); savePos(true); }
  };
  const onMeta = () => { tDur.textContent = fmtTime(audio.duration); onTime(); };
  let lastSave = 0;
  const onTime = () => {
    if (!seeking && audio.duration) {
      scrubber.value = String(Math.round(audio.currentTime / audio.duration * 1000));
      scrubber.style.setProperty("--v", `${audio.currentTime / audio.duration * 100}%`);
      tCur.textContent = fmtTime(audio.currentTime);
    }
    if (Date.now() - lastSave > 5000) { lastSave = Date.now(); savePos(); }
    update();
  };
  // --- immersion time (Stats): real time spent playing, counted from media progress so that seeks
  // don't count, and time with the screen locked is caught up when the app wakes again.
  const track = { wall: null, media: 0, pending: 0 };
  const trackFlush = () => {
    while (track.pending >= 1) {
      const seconds = Math.min(track.pending, 120);
      track.pending -= seconds;
      fetch("/api/stats/listen", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ episode_id: eid, seconds }) }).catch(() => {});
    }
  };
  const trackTick = (stopping = false) => {
    const now = Date.now() / 1000, t = audio.currentTime;
    if (track.wall !== null) {
      const wall = now - track.wall, media = (t - track.media) / (audio.playbackRate || 1);
      if (media > 0 && media <= wall + 2) track.pending += Math.min(wall, media);
    }
    track.wall = stopping || audio.paused ? null : now;
    track.media = t;
    if (stopping || track.pending >= 30) trackFlush();
  };
  const onTrackPlay = () => { track.wall = Date.now() / 1000; track.media = audio.currentTime; };
  const onTrackPause = () => trackTick(true);
  const onTrackTime = () => { if (!audio.paused) trackTick(); };
  const onHidden = () => { if (document.visibilityState === "hidden") { if (!audio.paused) trackTick(); trackFlush(); } };
  audio.addEventListener("play", onTrackPlay);
  audio.addEventListener("pause", onTrackPause);
  audio.addEventListener("timeupdate", onTrackTime);
  document.addEventListener("visibilitychange", onHidden);
  if (!audio.paused) onTrackPlay();

  audio.addEventListener("play", onPlayState);
  audio.addEventListener("pause", onPlayState);
  audio.addEventListener("loadedmetadata", onMeta);
  audio.addEventListener("timeupdate", onTime);
  // Played to the end: marked as played (or watched) in the list.
  const onEnded = () => {
    if (!ep.played && audio.dataset.eid === eid) api(`/api/episodes/${ep.id}/played`, { json: { played: true } }).then(() => { ep.played = true; }, () => {});
    // An audiobook goes on with its next chapter, even with the screen locked.
    if (ep.next && audio.dataset.eid === eid) { playNext = ep.next; location.replace(`#/episode/${ep.next}`); }
  };
  audio.addEventListener("ended", onEnded);
  onPlayState(); if (audio.duration) onMeta();

  function tick() { update(); player.raf = requestAnimationFrame(tick); }

  // --- user scrolling suspends auto-follow
  const suspendFollow = () => { if (player.segs.length) { player.follow = false; followPill.hidden = false; } };
  transcript.addEventListener("touchmove", suspendFollow, { passive: true });
  transcript.addEventListener("wheel", (e) => {
    suspendFollow();
    if (player.vertical && Math.abs(e.deltaY) > Math.abs(e.deltaX)) transcript.scrollLeft -= e.deltaY; // the wheel moves forward, to the left
  }, { passive: true });

  // --- transcript
  const renderTranscript = (data) => {
    if (run !== routeRun) return;
    player.segs = data.segments.map((s, i) => {
      const words = s.words?.length ? s.words : [{ start: s.start, end: s.end, word: s.text }];
      const text = words.map((w) => w.word).join("");
      return { ...s, i, words, text };
    });
    transcript.replaceChildren(...player.segs.map((s) => {
      // Plain text until the line is played: one span per word on 1,500 lines is too heavy for Android phones.
      const textEl = h("span", { class: "seg-text" }, s.text);
      const trBtn = h("button", { class: "seg-tr-btn", "aria-label": "Translate Line", title: "Translate Line",
        onclick: () => toggleTranslation(ep.id, s, trBtn) });
      trBtn.append(iconNode("translate"));
      s.trBtn = trBtn;
      s.favBtn = h("button", { class: "seg-tr-btn seg-fav-btn", "aria-label": "Add to Favorites", title: "Add to Favorites",
        onclick: () => toggleFavorite(ep.id, s) });
      s.favBtn.append(iconNode("star"));
      const el = h("div", { class: "seg", dataset: { i: s.i } },
        h("div", { class: "seg-head" },
          h("button", { class: "seg-time", onclick: () => { audio.currentTime = s.start; if (player.loop) player.loopIdx = s.i; player.follow = true; followPill.hidden = true; audio.play(); } }, fmtTime(s.start)),
          h("div", { class: "seg-actions" }, s.favBtn, trBtn)),
        textEl);
      s.el = el; s.textEl = textEl;
      return el;
    }));
    player.active = -1;
    update(true);
    if (store.get(trAllKey, false)) showAllTranslations(ep.id, trAllBtn);
    api(`/api/favorites?episode=${encodeURIComponent(ep.id)}`).then((favs) => {
      const byStart = new Map(favs.map((f) => [f.start, f.id]));
      for (const s of player.segs) if (byStart.has(s.start)) setFavorite(s, byStart.get(s.start));
    }).catch(() => {});
  };

  transcript.addEventListener("click", (e) => {
    const seg = e.target.closest(".seg");
    if (!seg || e.target.closest(".seg-head, .seg-tr")) return;
    const s = player.segs[Number(seg.dataset.i)];
    const offset = caretOffset(s.textEl, e.clientX, e.clientY);
    if (offset === null || offset >= s.text.length) return;
    openLookup({ text: s.text.slice(offset), seg: s, offset });
  });

  cleanup = () => {
    savePos(!audio.paused);
    audio.pause();
    cancelAnimationFrame(player.raf);
    audio.removeEventListener("play", onPlayState);
    audio.removeEventListener("pause", onPlayState);
    audio.removeEventListener("loadedmetadata", onMeta);
    audio.removeEventListener("timeupdate", onTime);
    audio.removeEventListener("ended", onEnded);
    trackTick(true);
    audio.removeEventListener("play", onTrackPlay);
    audio.removeEventListener("pause", onTrackPause);
    audio.removeEventListener("timeupdate", onTrackTime);
    document.removeEventListener("visibilitychange", onHidden);
    clearTimeout(player.pollTimer);
    player.trRun++; // stop translating all lines
    document.removeEventListener("keydown", onKey);
    document.body.classList.remove("in-player");
    CSS.highlights?.delete("lookup");
  };

  // Last, once `cleanup` is set: the user may leave while the transcript is loading.
  if (ep.status === "done") renderTranscript(await loadTranscript(ep));
  else await showTranscribePrompt(ep, transcript, renderTranscript);

  function update(force = false) {
    if (!player.segs.length) return;
    const t = audio.currentTime;
    let i = segIndexAt(t);
    const looped = player.segs[player.loopIdx];
    if (player.loop && looped && t >= looped.end - 0.02 && !audio.paused) {
      audio.currentTime = looped.start;
      return;
    }
    if (i !== player.active || force) {
      player.segs[player.active]?.el.classList.remove("active");
      const prev = player.segs[player.active];
      if (prev) { prev.el.querySelectorAll(".spoken, .now").forEach((w) => w.classList.remove("spoken", "now")); prev.spoken = 0; if (player.vertical) buttonsHome(prev); }
      player.active = i;
      if (i >= 0) { player.segs[i].el.classList.add("active"); scrollToActive(force); }
      player.strip();
    }
    const s = player.segs[i];
    if (s) {
      if (!s.split) { s.textEl.replaceChildren(...s.words.map((w) => h("span", { class: "w" }, w.word))); s.split = true; }
      // Only touch the page when another word starts: this runs on every frame.
      let n = 0;
      while (n < s.words.length && s.words[n].start <= t) n++;
      if (n !== s.spoken || force) {
        const ws = s.textEl.children;
        for (let k = 0; k < ws.length; k++) { ws[k].classList.toggle("spoken", k < n - 1); ws[k].classList.toggle("now", k === n - 1); }
        s.spoken = n;
        followSpoken(s, n ? ws[n - 1] : null);
      }
      // The word being said fills in time with the voice.
      if (n) { const w = s.words[n - 1]; s.textEl.children[n - 1].style.setProperty("--p", `${Math.min(1, (t - w.start) / Math.max(.08, w.end - w.start)) * 100}%`); }
    }
  }
}

// Delete an episode's audio or video and transcript (Delete, revealed by swiping a row left).
async function deleteEpisode(ep, isVideo) {
  try {
    await api(`/api/episodes/${ep.id}`, { method: "DELETE" });
    if (audio.dataset.eid === ep.id) { audio.pause(); audio.removeAttribute("src"); audio.load(); audio.dataset.eid = ""; }
    try { localStorage.removeItem(`pos:${ep.id}`); localStorage.removeItem(`posAt:${ep.id}`); } catch { /* private mode */ }
    toast(isVideo ? "Video deleted" : "Episode deleted", 1600);
    return true;
  } catch (e) {
    toast(e.message, 4000);
    return false;
  }
}

// A list row that swipes sideways, like in Mail: past a threshold to the right it runs `start`
// (released there); to the left it stays open on an `end` button, run with a tap.
// Works with a finger and with a mouse drag.
let openSwipe = null; // close() of the row left open
document.addEventListener("pointerdown", (e) => { if (openSwipe && !openSwipe.wrap.contains(e.target)) openSwipe.close(); }, true);
function swipeRow(row, { start, end }) {
  const OPEN = 96, TRIGGER = 80;
  const endBtn = h("button", { class: "swipe-btn", tabindex: "-1" }, end.label);
  const wrap = h("div", { class: "swipe" },
    h("div", { class: "swipe-bg swipe-start", title: start.label, html: ICON[start.icon] }),
    h("div", { class: "swipe-bg swipe-end" }, endBtn),
    row);
  let x0 = null, y0 = 0, pid = 0, mode = null, dx = 0, base = 0, dragged = false;
  const set = (x, animate) => {
    row.style.transition = animate ? "transform .22s ease" : "none";
    row.style.transform = x ? `translateX(${x}px)` : "";
    wrap.dataset.dir = x > 0 ? "start" : x < 0 ? "end" : "";
  };
  const self = { wrap, close: () => { base = 0; set(0, true); if (openSwipe === self) openSwipe = null; } };
  endBtn.onclick = (e) => { e.stopPropagation(); self.close(); end.run(); };
  row.style.touchAction = "pan-y"; // vertical scrolling stays native, sideways moves come to us
  row.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    x0 = e.clientX; y0 = e.clientY; pid = e.pointerId; mode = null; dragged = false; dx = base;
  });
  row.addEventListener("pointermove", (e) => {
    if (x0 === null || e.pointerId !== pid) return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!mode) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      mode = Math.abs(mx) > Math.abs(my) * 1.3 ? "x" : "y";
      if (mode === "y") { x0 = null; return; }
      row.setPointerCapture(pid);
    }
    dragged = true;
    dx = base + mx;
    if (dx < -OPEN) dx = -OPEN + (dx + OPEN) / 3;          // resists past the button
    if (dx > TRIGGER) dx = TRIGGER + (dx - TRIGGER) / 2;
    wrap.classList.toggle("armed", dx >= TRIGGER);
    set(dx);
  });
  const release = () => {
    if (x0 === null) return;
    x0 = null;
    if (mode !== "x") return;
    wrap.classList.remove("armed");
    if (dx >= TRIGGER) { self.close(); start.run(); }
    else if (dx <= -OPEN / 2) { base = -OPEN; set(-OPEN, true); openSwipe = self; }
    else self.close();
  };
  row.addEventListener("pointerup", release);
  row.addEventListener("pointercancel", () => { x0 = null; if (mode === "x") self.close(); });
  // A drag is not a tap; a tap on an open row closes it instead of opening the episode.
  wrap.addEventListener("click", (e) => {
    if (e.target.closest(".swipe-btn")) return;
    if (dragged) dragged = false;
    else if (base) self.close();
    else return;
    e.stopPropagation(); e.preventDefault();
  }, true);
  return wrap;
}

// On-demand translation of one line (Settings → Translation). Tap again to hide it.
async function toggleTranslation(eid, seg, btn) {
  const shown = seg.el.querySelector(".seg-tr");
  if (shown) { shown.remove(); btn.classList.remove("on"); player.strip(); return; }
  btn.classList.add("on");
  const box = h("div", { class: "seg-tr", lang: "en" }, "…");
  seg.el.append(box); player.strip();
  try {
    box.textContent = (await api(`/api/episodes/${eid}/translate`, { json: { index: seg.i } })).text;
  } catch (e) {
    box.remove(); btn.classList.remove("on");
    toast(e.message, 4000);
  }
  player.strip();
}

function showTranslation(seg, text) {
  const box = seg.el.querySelector(".seg-tr");
  if (box) box.textContent = text; else seg.el.append(h("div", { class: "seg-tr", lang: "en" }, text));
  seg.trBtn.classList.add("on");
  if (seg.i === player.active) player.strip();
}

function hideAllTranslations(btn) {
  player.showAll = false;
  player.trRun++;
  btn.classList.remove("toggle-on");
  setLabel(btn, "Show All Translations");
  for (const s of player.segs) { s.el.querySelector(".seg-tr")?.remove(); s.trBtn.classList.remove("on"); }
  player.strip();
}

// Shows the cached translations, then has the rest translated 20 lines at a time,
// starting from the current line so the part you are watching comes first.
async function showAllTranslations(eid, btn) {
  if (!player.segs.length) return;
  player.showAll = true;
  const run = ++player.trRun;
  btn.classList.add("toggle-on");
  setLabel(btn, "Hide All Translations");
  const segs = player.segs;
  const have = await api(`/api/episodes/${eid}/translations`).catch(() => ({}));
  if (run !== player.trRun) return;
  for (const [i, text] of Object.entries(have)) if (segs[i]) showTranslation(segs[i], text);
  const size = 20, first = Math.max(0, Math.floor(Math.max(player.active, 0) / size) * size);
  const starts = [];
  for (let k = 0; k < segs.length; k += size) starts.push((first + k) % (Math.ceil(segs.length / size) * size));
  const todo = starts.filter((st) => st < segs.length && segs.slice(st, st + size).some((s) => !(s.i in have)));
  let done = 0;
  for (const st of todo) {
    toast(`Translating all lines… ${Math.round(done / todo.length * 100)}%`, 10000);
    try {
      const out = await api(`/api/episodes/${eid}/translate-range`, { json: { start: st, count: size } });
      if (run !== player.trRun) return;
      for (const [i, text] of Object.entries(out)) if (segs[i]) showTranslation(segs[i], text);
    } catch (e) {
      if (run === player.trRun) toast(e.message, 4000);
      return;
    }
    done++;
  }
  if (todo.length) toast("All lines translated", 1600);
}

// Star a line: the server keeps its text, context and its own audio clip (see app/favorites.py).
function setFavorite(seg, id) {
  seg.favId = id;
  seg.favBtn.replaceChildren(iconNode(id ? "starFill" : "star"));
  seg.favBtn.classList.toggle("on", Boolean(id));
  setLabel(seg.favBtn, id ? "Remove from Favorites" : "Add to Favorites");
}

async function toggleFavorite(eid, seg) {
  seg.favBtn.disabled = true;
  try {
    if (seg.favId) {
      await api(`/api/favorites/${seg.favId}`, { method: "DELETE" });
      setFavorite(seg, null);
      toast("Removed from favorites", 1400);
    } else {
      setFavorite(seg, (await api("/api/favorites", { json: { episode_id: eid, index: seg.i } })).id);
      toast("Added to favorites", 1400);
    }
  } catch (e) {
    toast(e.message, 4000);
  } finally {
    seg.favBtn.disabled = false;
  }
}

function scrollToActive(instant) {
  const s = player.segs[player.active];
  if (!s || !player.follow) return;
  const box = s.el.parentElement;
  if (player.vertical) {
    // The line before stays in sight on the right; a line wider than the screen starts at its right edge.
    const b = box.getBoundingClientRect(), l = s.el.getBoundingClientRect();
    const margin = Math.max(8, Math.min(b.width * 0.2, (b.width - l.width) / 2));
    return scrollBox(box, { left: box.scrollLeft + l.right - (b.right - margin) }, instant);
  }
  // Put the line in the upper part of the screen, but always keep it whole when it fits;
  // a line taller than the screen starts at the top and the spoken words are followed below.
  const room = box.clientHeight - s.el.offsetHeight;
  const margin = Math.max(12, Math.min(box.clientHeight * 0.2, room / 2));
  scrollBox(box, { top: s.el.offsetTop - margin }, instant);
}

function scrollBox(box, to, instant) {
  box.scrollTo({ ...to, behavior: instant || matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

// In a line taller than the screen, keep the word being spoken in view.
function followSpoken(s, word) {
  if (!player.follow || !word) return;
  const box = s.el.parentElement;
  if (player.vertical) {
    const x = word.getBoundingClientRect().left - box.getBoundingClientRect().left;
    if (x < 16) scrollBox(box, { left: box.scrollLeft + x - box.clientWidth * 0.65 });
    return;
  }
  const y = word.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
  if (y > box.clientHeight - 24) scrollBox(box, { top: box.scrollTop + y - box.clientHeight * 0.35 });
}

function stepSentence(dir) {
  if (!player.segs.length) { audio.currentTime = Math.max(0, audio.currentTime + dir * 10); return; }
  let i = player.active;
  const cur = player.segs[i];
  if (dir < 0 && cur && audio.currentTime - cur.start > 1.2) i += 0; // restart current sentence
  else i = Math.min(Math.max(i + dir, 0), player.segs.length - 1);
  audio.currentTime = player.segs[i].start;
  if (player.loop) player.loopIdx = i;
  player.follow = true;
  $(".follow-pill") && ($(".follow-pill").hidden = true);
}

// The address changes with each transcription, so the phone can keep the file.
const loadTranscript = (ep) => api(`/api/episodes/${ep.id}/transcript?v=${ep.transcribed_at || ""}`);

async function showTranscribePrompt(ep, box, onDone) {
  const body = h("div", { class: "transcript-empty" });
  box.replaceChildren(body);
  const render = (e) => {
    const pct = Math.round((e.progress || 0) * 100);
    if (e.status === "new" || e.status === "error") {
      body.replaceChildren(
        h("p", {}, e.status === "error" ? `Transcription failed: ${e.error || ""}`
          : ep.media === "video" ? "This video is not downloaded yet. Transcribe it to watch it here with its transcript."
          : `This ${isBook(ep.podcast) ? "chapter" : "episode"} is not transcribed yet. It can already be played.`),
        h("button", { class: "btn", onclick: async () => { await api(`/api/episodes/${ep.id}/transcribe`, { method: "POST" }); poll(); } }, ep.media === "video" ? "Transcribe Video" : isBook(ep.podcast) ? "Transcribe Chapter" : "Transcribe Episode"));
    } else {
      const label = { queued: "Waiting for the graphics card…", downloading: "Downloading…", transcribing: "Transcribing…" }[e.status] || "";
      body.replaceChildren(h("div", { class: "progress-ring" }, `${pct}%`), h("p", {}, label));
    }
  };
  const poll = async () => {
    const e = await api(`/api/episodes/${ep.id}`);
    if (!box.isConnected) return; // the user left the page
    player.loadMedia?.(e.local_audio);
    if (e.status === "done") { onDone(await loadTranscript(e)); return; }
    render(e);
    if (["queued", "downloading", "transcribing"].includes(e.status)) player.pollTimer = setTimeout(poll, 2000);
  };
  render(ep);
  if (["queued", "downloading", "transcribing"].includes(ep.status)) poll();
}

// Character offset under a tap inside `root`'s text.
function caretOffset(root, x, y) {
  let node, off;
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    if (!p) return null; node = p.offsetNode; off = p.offset;
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    if (!r) return null; node = r.startContainer; off = r.startOffset;
  } else return null;
  if (!root.contains(node) || node.nodeType !== Node.TEXT_NODE) return null;
  // Tapping the right half of a character puts the caret after it: use the glyph under the finger.
  const range = document.createRange();
  if (off > 0) {
    range.setStart(node, off - 1); range.setEnd(node, off);
    const rect = range.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) off -= 1;
  }
  let total = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n === node) return total + off;
    total += n.data.length;
  }
  return null;
}

// Touch feedback: a short pulse of burnt orange on the tapped character (and a tiny vibration
// where the phone supports it), so a tap visibly "hits" the word before the dictionary opens.
function flashChar(root, offset) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (offset < pos + n.data.length) {
      const range = document.createRange();
      range.setStart(n, offset - pos); range.setEnd(n, offset - pos + 1);
      const r = range.getBoundingClientRect();
      if (!r.width) return;
      const dot = h("div", { class: "tap-flash", style: `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;width:${r.width * 1.6}px;height:${r.width * 1.6}px` });
      document.body.append(dot);
      dot.addEventListener("animationend", () => dot.remove());
      navigator.vibrate?.(8);
      return true;
    }
    pos += n.data.length;
  }
}

function highlightMatch(seg, offset, length) {
  if (!CSS.highlights || !length) return;
  const walker = document.createTreeWalker(seg.textEl, NodeFilter.SHOW_TEXT);
  const range = new Range();
  let pos = 0, startSet = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.data.length;
    if (!startSet && offset < pos + len) { range.setStart(n, offset - pos); startSet = true; }
    if (startSet && offset + length <= pos + len) { range.setEnd(n, offset + length - pos); break; }
    pos += len;
  }
  if (startSet) CSS.highlights.set("lookup", new Highlight(range));
}

// ---------------------------------------------------------------- dictionary sheet
// `run` changes with each lookup and when the sheet closes, so a late answer is ignored.
const sheet = { stack: [], wasPlaying: false, ctx: null, run: 0 };

// Never rejects: a failed lookup is shown in the sheet.
const fetchLookup = (text) => api(`/api/lookup?q=${encodeURIComponent(text)}`).catch((e) => ({ error: e.message }));

async function openLookup({ text, seg, offset }) {
  // Instant feedback: the tapped character lights up and the sheet opens with a placeholder
  // right away; the match then grows to the whole word once the lookup answers.
  highlightMatch(seg, offset, 1);
  const run = ++sheet.run;
  const pending = fetchLookup(text); // starts now, during the pulse
  // Let the pulse show for a moment before the sheet slides over the transcript.
  if (flashChar(seg.textEl, offset) && $("#sheet").hidden) await new Promise((r) => setTimeout(r, 140));
  if (!dicts.loaded) await loadDictionaries().catch(() => {}); // only colours and styles are missing then
  if (run !== sheet.run) return; // another word was tapped, or the page was left
  if (!sheet.stack.length) {
    sheet.wasPlaying = !audio.paused;
    audio.pause();
  }
  sheet.ctx = { seg, offset };
  sheet.stack = [text];
  await renderLookup(pending);
}

async function lookupHistoryPush(query) {
  sheet.stack.push(query);
  await renderLookup();
}

// Tap a word inside a definition to look it up too (like Yomitan's nested lookups).
// The text from the tapped character on is scanned, as in the transcript; Back returns.
const LOOKUP_START = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ\p{L}]/u;
function textFromPoint(root, x, y) {
  let node, off;
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y); if (!p) return null; node = p.offsetNode; off = p.offset;
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y); if (!r) return null; node = r.startContainer; off = r.startOffset;
  } else return null;
  if (node?.nodeType !== Node.TEXT_NODE || !root.contains(node) || node.parentElement.closest("rt")) return null;
  // Tapping the right half of a character puts the caret after it: use the glyph under the finger.
  if (off > 0) {
    const range = document.createRange(); range.setStart(node, off - 1); range.setEnd(node, off);
    const rect = range.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) off -= 1;
  }
  if (off >= node.data.length || !LOOKUP_START.test(node.data[off])) return null;
  let text = node.data.slice(off);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  walker.currentNode = node;
  for (let n = walker.nextNode(); n && text.length < 24; n = walker.nextNode()) {
    if (!n.parentElement.closest("rt")) text += n.data;
  }
  return text;
}
$("#sheet-body").addEventListener("click", (e) => {
  if (e.target.closest("a, button, summary, input, .lookup-nav, .entry-head")) return;
  const content = e.target.closest(".gsm-hoshidicts-glossary-content");
  if (!content) return;
  const text = textFromPoint(content, e.clientX, e.clientY);
  if (text) lookupHistoryPush(text);
});

async function renderLookup(pending = null) {
  const run = ++sheet.run;
  const query = sheet.stack[sheet.stack.length - 1];
  const bodyEl = $("#sheet-body");
  // The sheet opens once the definitions are there, so it never flashes up empty. Only a slow
  // lookup (over 300 ms) opens it early with three dots.
  const open = () => {
    if ($("#sheet").hidden) { $("#sheet").hidden = false; $("#sheet").focus({ preventScroll: true }); } // keyboard and screen readers follow the dictionary
    $("#sheet-backdrop").hidden = false;
  };
  const slow = setTimeout(() => { bodyEl.replaceChildren(h("div", { class: "lookup-wait", "aria-label": "Looking up" }, h("span"), h("span"), h("span"))); open(); }, 300);
  const res = await (pending || fetchLookup(query));
  clearTimeout(slow);
  if (run !== sheet.run) return;
  open();
  const isRoot = sheet.stack.length === 1;
  if (isRoot && sheet.ctx) highlightMatch(sheet.ctx.seg, sheet.ctx.offset, res.length);
  const nav = sheet.stack.length > 1
    ? h("div", { class: "lookup-nav" }, iconBtn("back", "Back", () => { sheet.stack.pop(); renderLookup(); }), query.slice(0, res.length || query.length))
    : null;
  if (res.error || !res.entries.length) {
    bodyEl.replaceChildren(nav || "", h("div", { class: "no-result" }, res.error ? `The dictionary is not reachable: ${res.error}` : "No results"));
    return;
  }
  bodyEl.replaceChildren(nav || "", ...res.entries.map((entry) => renderEntry(entry, isRoot ? res.length : 0)));
  normalizeSizes(bodyEl);
  bodyEl.scrollTop = 0;
  markKnownWords(bodyEl, query);
}

// Like Hachidori: tell whether a word already has a note in Anki, in any deck.
async function markKnownWords(bodyEl, query) {
  const entries = [...bodyEl.querySelectorAll(".entry[data-expression]")];
  const words = [...new Set(entries.map((e) => e.dataset.expression))];
  const { known = {}, queued = [] } = await api("/api/anki/known", { json: { words } }).catch(() => ({}));
  if (sheet.stack[sheet.stack.length - 1] !== query) return; // another lookup is shown now
  for (const e of entries) {
    const btn = e.querySelector(".anki-btn");
    // A card made while Anki was closed waits in the queue: show it, so it does not look lost.
    if (btn && !btn.dataset.state && queued.includes(e.dataset.expression)) {
      btn.dataset.state = "pending"; btn.textContent = "Queued"; btn.disabled = true;
      btn.title = "Waiting for Anki. The card is added when Anki opens.";
      continue;
    }
    const decks = known[e.dataset.expression];
    if (!decks || !btn || btn.dataset.state) continue;
    btn.classList.add("anki-btn-known");
    btn.dataset.known = "1";
    btn.title = `In Anki: ${decks.join(", ")}`;
    btn.setAttribute("aria-label", btn.title);
    btn.innerHTML = KNOWN_ICON;
  }
}

// Every dictionary's main text should read at the same size (16px), whatever its own CSS does.
// The size most of its characters get is measured once per dictionary, and the dictionary is
// scaled so that this size becomes 16px. Its internal proportions (headwords, notes) are kept.
const TEXT_PX = 16;
const dictScale = new Map();
const NOT_MAIN_TEXT = 'rt, [data-sc-content*="example"], [data-sc-content="attribution"], [data-sc-content*="info"], ' +
  '[data-sc-content*="note"], [data-sc-content*="xref"], [data-sc-content*="forms"], [data-sc-class*="tag"], .tag';
function normalizeSizes(root) {
  for (const box of root.querySelectorAll(".gsm-hoshidicts-glossary-content")) {
    const title = box.dataset.hoshidictsDictionary;
    if (!dictScale.has(title)) {
      const chars = new Map();
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode, n = node.textContent.trim().length;
        // Only the definitions count: not furigana, examples and their translations, tags or sources.
        if (!n || node.parentElement.closest(NOT_MAIN_TEXT)) continue;
        const px = Math.round(parseFloat(getComputedStyle(node.parentElement).fontSize) * 10) / 10;
        chars.set(px, (chars.get(px) || 0) + n);
      }
      if (!chars.size) continue;
      const main = [...chars].sort((a, b) => b[1] - a[1])[0][0];
      dictScale.set(title, TEXT_PX / main);
    }
    const k = dictScale.get(title);
    if (Math.abs(k - 1) > 0.02) box.style.fontSize = `${k}em`;
  }
}

// Each dictionary's badge colour is given by the server once and never changes (like Hachidori).
function dictColor(name) {
  return dicts.byTitle?.get(name)?.color || "#6e6a62";
}

// A copy of a parsed icon: much cheaper than parsing its markup again for each of 1,500 lines.
const iconCache = {};
function iconNode(name) {
  if (!iconCache[name]) { const t = document.createElement("template"); t.innerHTML = ICON[name]; iconCache[name] = t.content.firstChild; }
  return iconCache[name].cloneNode(true);
}

const KNOWN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/></svg>';

function renderEntry(entry, matchLength) {
  // The reading sits on its own line above the word: as ruby, Safari spaced it out (ぜ ん ぜ ん).
  const word = entry.reading && entry.reading !== entry.expression
    ? [h("span", { class: "entry-reading" }, entry.reading), h("span", { class: "entry-expression" }, entry.expression)]
    : h("span", { class: "entry-expression" }, entry.expression);
  const ankiBtn = h("button", { class: "anki-btn", onclick: () => {
    // Already in Anki: the first tap only says so, a second tap adds another card.
    if (ankiBtn.dataset.known && !ankiBtn.dataset.confirm) {
      ankiBtn.dataset.confirm = "1";
      toast(`Already in Anki (${ankiBtn.title.replace(/^In Anki: /, "")}). Select “Add to Anki” again to add another card.`, 3000);
      return;
    }
    addCard(entry, ankiBtn, matchLength);
  } }, "Add to Anki");
  // One box per dictionary, holding all its definitions for this word.
  const groups = [];
  for (const d of entry.definitions) {
    if (groups.at(-1)?.dictionary !== d.dictionary) groups.push({ dictionary: d.dictionary, defs: [] });
    groups.at(-1).defs.push(d);
  }
  return h("div", { class: "entry", dataset: { expression: entry.expression } },
    h("div", { class: "entry-head" }, h("div", { class: "entry-word", lang: "ja" }, word), sheet.ctx ? ankiBtn : null),
    groups.map((g) => h("div", { class: "dict-block" },
      h("div", { class: "dict-label", style: `background:${dictColor(g.dictionary)}` }, g.dictionary.replace(/\s*\[.*\]$/, "")),
      g.defs.map((d) => renderGlossary(d)))));
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function addCard(entry, btn, matchLength) {
  const { seg, offset } = sheet.ctx;
  const len = matchLength || entry.source.length;
  // A word looked up from a definition (nested lookup) is not in the sentence: nothing to bold then.
  const sentence = matchLength === 0 ? esc(seg.text)
    : `${esc(seg.text.slice(0, offset))}<b>${esc(seg.text.slice(offset, offset + len))}</b>${esc(seg.text.slice(offset + len))}`;
  const glossary = h("div");
  const ol = h("ol");
  for (const d of entry.definitions) {
    const li = h("li", { "data-dictionary": d.dictionary }, h("i", {}, `(${d.dictionary.replace(/\s*\[.*\]$/, "")}) `));
    li.append(renderGlossary(d, "anki"));
    ol.append(li);
  }
  glossary.append(h("div", { class: "definition" }, ol));
  btn.disabled = true; btn.textContent = "…";
  try {
    // A favorite line brings its own clip and titles: its episode may be gone.
    const from = seg.fav
      ? { favorite_id: seg.fav.id, episode_id: seg.fav.episode_id, podcast: seg.fav.podcast_title, episode: seg.fav.episode_title }
      : { episode_id: player.ep.id, podcast: player.ep.podcast.title, episode: player.ep.title };
    const r = await api("/api/anki", {
      json: {
        favorite_id: from.favorite_id, episode_id: from.episode_id, start: seg.start, end: seg.end,
        expression: entry.expression, reading: entry.reading,
        sentence_html: sentence, glossary_html: glossary.innerHTML,
        source: `${from.podcast} — ${from.episode} @ ${fmtTime(seg.start)}`,
      },
    });
    btn.dataset.state = r.status;
    btn.textContent = { added: "Added", pending: "Queued", error: "Error" }[r.status] || r.status;
    if (r.status === "pending") toast("Anki is closed. The card will be added when Anki opens.", 3500);
    if (r.status === "error") { toast(String(r.detail).includes("duplicate") ? "This card already exists" : `Anki: ${r.detail}`, 4000); btn.disabled = false; }
  } catch (e) {
    btn.dataset.state = "error"; btn.textContent = "Error"; btn.disabled = false;
    toast(e.message, 4000);
  }
}

function closeSheet(silent = false) {
  sheet.run++;
  if ($("#sheet").hidden) return;
  $("#sheet").hidden = true; $("#sheet-backdrop").hidden = true;
  CSS.highlights?.delete("lookup");
  sheet.stack = [];
  if (!silent && sheet.wasPlaying) {
    // Playback resumes: go back to following the current line.
    player.follow = true;
    $(".follow-pill") && ($(".follow-pill").hidden = true);
    scrollToActive();
    audio.play();
  }
  sheet.wasPlaying = false;
}
$("#sheet-backdrop").addEventListener("click", () => closeSheet());
// Swipe the sheet down to close it. Only the sheet moves: while dragging we
// cancel the native touch so iOS doesn't also rubber-band the whole page.
(() => {
  const s = $("#sheet"), body = $("#sheet-body");
  let y0 = null, dragging = false;
  const reset = () => { y0 = null; dragging = false; };
  s.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return reset();
    y0 = body.scrollTop <= 0 ? e.touches[0].clientY : null;
    dragging = false;
    s.style.transition = "";
  }, { passive: true });
  s.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    const dy = e.touches[0].clientY - y0;
    if (!dragging) {
      if (dy < 0) return reset();      // swiping up: let the definitions scroll normally
      if (dy < 4) return;
      dragging = true;
    }
    e.preventDefault();                // the page must not follow the finger
    s.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  const end = (e) => {
    if (!dragging) return reset();
    const dy = e.changedTouches[0].clientY - y0;
    reset();
    if (dy > 90) {
      s.style.transition = "transform .18s ease-in";
      s.style.transform = "translateY(100%)";
      setTimeout(() => { closeSheet(); s.style.transition = ""; s.style.transform = ""; }, 180);
    } else {
      s.style.transition = "transform .2s cubic-bezier(.2,.8,.2,1)";
      s.style.transform = "";
    }
  };
  s.addEventListener("touchend", end);
  s.addEventListener("touchcancel", end);
  // Touches on the dimmed backdrop must not scroll the page behind either.
  $("#sheet-backdrop").addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
})();

// ---------------------------------------------------------------- settings
// ---------------------------------------------------------------- Anki settings (like Hoshi Reader)
const FORMAT_NAMES = { podcast: "Podcasts", youtube: "YouTube Videos" };
let ankiCatalog = null; // decks and note types fetched from Anki, kept for this session

// Top-level pages (the ones in the navigation bar) have a large title and no Back button.
const pageHeader = (title, ...actions) => h("header", { class: "topbar" }, h("h1", {}, title), ...actions);
const settingsHeader = (title, back) => h("header", { class: "topbar" },
  iconBtn("back", "Back", () => (location.hash = back)),
  h("div", { class: "title-sm" }, h("div", { class: "t1" }, title)),
  h("span", { style: "width:40px" }));
const navRow = (label, sub, hash) => h("button", { class: "row nav-row", onclick: () => (location.hash = hash) },
  h("div", { class: "r-main" }, h("div", { class: "r-title" }, label), sub ? h("div", { class: "r-sub" }, sub) : null),
  h("span", { class: "chev", html: ICON.back }));
const saveSettings = (values) => api("/api/settings", { method: "PUT", json: values });

async function fetchCatalog() {
  ankiCatalog = await api("/api/anki/catalog");
  return ankiCatalog;
}

async function ankiPage() {
  const run = routeRun;
  document.title = "Anki";
  let prefs = await api("/api/settings");
  if (run !== routeRun) return;
  const row = (label, control, sub) => h("div", { class: "row" },
    h("div", { class: "r-main" }, h("div", { class: "r-title" }, label), sub ? h("div", { class: "r-sub" }, sub) : null), control);

  const url = h("input", { class: "field setting-field", type: "url", value: prefs.anki_url, autocomplete: "off", "aria-label": "AnkiConnect address" });
  const key = h("input", { class: "field setting-field", type: "password", autocomplete: "off", "aria-label": "API key", placeholder: prefs.anki_key ? "••••••••" : "Optional" });
  const fetchBtn = h("button", { class: "row link-row", onclick: async () => {
    const r = await api("/api/anki/check", { json: { url: url.value.trim(), ...(key.value ? { key: key.value } : {}) } });
    if (!r.ok) return toast(`Could not connect to Anki: ${r.error}`, 4000);
    prefs = await saveSettings({ anki_url: url.value.trim(), ...(key.value ? { anki_key: key.value } : {}) });
    key.value = ""; key.placeholder = prefs.anki_key ? "••••••••" : "Optional";
    const c = await fetchCatalog();
    toast(`Connected: ${c.decks.length} decks, ${c.models.length} note types`, 2500);
  } }, "Load Decks and Note Types");

  const tags = h("input", { class: "field setting-field", value: prefs.anki_tags, placeholder: "japanese podcast", autocomplete: "off", "aria-label": "Tags" });
  tags.addEventListener("change", async () => { prefs = await saveSettings({ anki_tags: tags.value.trim() || " " }); toast("Tags saved", 1400); });
  const dup = h("input", { type: "checkbox", "aria-label": "Allow duplicates", checked: prefs.anki_allow_duplicates });
  dup.addEventListener("change", async () => { prefs = await saveSettings({ anki_allow_duplicates: dup.checked }); });
  const toggle = (key, label) => {
    const el = h("input", { type: "checkbox", "aria-label": label, checked: prefs[key] });
    el.addEventListener("change", async () => { prefs = await saveSettings({ [key]: el.checked }); });
    return h("label", { class: "switch" }, el);
  };

  view.append(settingsHeader("Anki", "#/settings"), h("div", { class: "page" },
    h("div", { class: "section-title" }, "Connection"),
    h("div", { class: "list" },
      row("AnkiConnect address", url),
      row("API key", key),
      fetchBtn),
    h("p", { class: "hint" }, "Anki must be open on the computer, with the AnkiConnect add-on."),
    h("div", { class: "section-title" }, "Formats"),
    h("div", { class: "list" }, ...Object.entries(FORMAT_NAMES).map(([id, name]) => {
      const f = prefs.anki_formats[id];
      return navRow(name, `Deck ${f.deck}, note type ${f.model}`, `#/anki-format/${id}`);
    })),
    h("div", { class: "section-title" }, "Options"),
    h("div", { class: "list" },
      row("Allow duplicates", h("label", { class: "switch" }, dup)),
      row("Sync with AnkiWeb", toggle("anki_auto_sync", "Sync with AnkiWeb"),
        "Sends new cards to the phone through AnkiWeb"),
      row("Tags", tags))));
}

async function ankiFormatPage(id) {
  const name = FORMAT_NAMES[id];
  document.title = name;
  const prefs = await api("/api/settings");
  const markers = prefs.anki_markers;
  const fmt = prefs.anki_formats[id];
  const catalog = ankiCatalog || await fetchCatalog().catch(() => null);
  if (catalog) {
    // Show every field of the note type, in Anki's order, keeping what was already set.
    const { fields } = await api(`/api/anki/fields?model=${encodeURIComponent(fmt.model)}`).catch(() => ({}));
    if (fields) fmt.fields = Object.fromEntries(Object.keys(fields).map((f) => [f, fmt.fields[f] ?? ""]));
  }
  const save = async () => saveSettings({ anki_formats: { ...prefs.anki_formats, [id]: fmt } });

  const select = (current, options, label, onchange) => {
    const el = h("select", { class: "field setting-field", "aria-label": label },
      ...[...new Set([current, ...options])].map((o) => h("option", { value: o, selected: o === current }, o)));
    el.addEventListener("change", () => onchange(el.value));
    return el;
  };
  const row = (label, control) => h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title" }, label)), control);

  // One row per field: its name above, its content below, chosen from the markers or typed.
  const CUSTOM = "__custom";
  const fieldsBox = h("div", { class: "list" });
  const renderFields = () => fieldsBox.replaceChildren(...Object.entries(fmt.fields).map(([field, template]) => {
    const isMarker = template === "" || (/^\{[a-z-]+\}$/.test(template) && template.slice(1, -1) in markers);
    const custom = h("input", { class: "field", value: isMarker ? "" : template, placeholder: "Enter text", autocomplete: "off", hidden: isMarker, "aria-label": `${field} text` });
    const pick = h("select", { class: "field-pick", "aria-label": field },
      h("option", { value: "", selected: template === "" }, "Empty"),
      ...Object.entries(markers).map(([m, d]) => h("option", { value: `{${m}}`, selected: template === `{${m}}` }, `{${m}}`)),
      h("option", { value: CUSTOM, selected: !isMarker }, "Custom text…"));
    const hint = h("div", { class: "field-hint" }, isMarker && template ? markers[template.slice(1, -1)] : "");
    pick.addEventListener("change", async () => {
      custom.hidden = pick.value !== CUSTOM;
      if (pick.value === CUSTOM) { custom.focus(); return; }
      fmt.fields[field] = pick.value;
      hint.textContent = pick.value ? markers[pick.value.slice(1, -1)] : "";
      await save();
    });
    custom.addEventListener("change", async () => { fmt.fields[field] = custom.value; await save(); });
    return h("div", { class: "row field-row" },
      h("div", { class: "field-name" }, field), h("div", { class: "field-value" }, pick), hint, custom);
  }));

  const deck = select(fmt.deck, catalog?.decks || [], "Deck", async (v) => { fmt.deck = v; await save(); toast(`Deck: ${v}`, 1400); });
  const model = select(fmt.model, catalog?.models || [], "Note type", async (v) => {
    const { fields } = await api(`/api/anki/fields?model=${encodeURIComponent(v)}`);
    fmt.model = v; fmt.fields = fields;
    await save(); renderFields();
    toast("Fields filled in automatically. Check them below.", 2500);
  });
  const newDeck = h("button", { class: "row link-row", onclick: async () => {
    const v = prompt("Name of the new deck. It is created with the first card.");
    if (!v?.trim()) return;
    fmt.deck = v.trim(); deck.prepend(h("option", { value: fmt.deck }, fmt.deck)); deck.value = fmt.deck;
    await save();
  } }, "New Deck…");
  renderFields();

  view.append(settingsHeader(name, "#/anki"), h("div", { class: "page" },
    h("div", { class: "section-title" }, "Deck and Note Type"),
    h("div", { class: "list" }, row("Deck", deck), row("Note type", model), newDeck),
    catalog ? null : h("p", { class: "hint" }, "Anki is not reachable. Open Anki on the computer to choose other decks and note types."),
    h("div", { class: "section-title" }, "Fields"),
    fieldsBox));
}

// Transcription engine: Whisper on this computer (free) or MAI-Transcribe-2 online (OpenRouter).
function transcriptionSettings(prefs) {
  const engine = h("select", { class: "field setting-field", "aria-label": "Engine" },
    h("option", { value: "whisper", selected: prefs.transcription_engine === "whisper" }, "Whisper"),
    h("option", { value: "mai", selected: prefs.transcription_engine === "mai" }, "MAI-Transcribe-2"));
  const key = h("input", { class: "field setting-field", type: "password", autocomplete: "off", "aria-label": "OpenRouter API key",
    placeholder: prefs.openrouter_key ? "••••••••" : "Paste the key" });
  const keyRow = h("div", { class: "row", hidden: engine.value !== "mai" },
    h("div", { class: "r-main" }, h("div", { class: "r-title" }, "OpenRouter API key"), h("div", { class: "r-sub" }, "openrouter.ai → Settings → Keys")), key);
  engine.addEventListener("change", async () => {
    await api("/api/settings", { method: "PUT", json: { transcription_engine: engine.value } });
    keyRow.hidden = engine.value !== "mai";
    toast(engine.value === "mai" ? "New transcriptions will use MAI-Transcribe-2" : "New transcriptions will use Whisper", 2200);
  });
  key.addEventListener("change", async () => {
    if (!key.value.trim()) return;
    await api("/api/settings", { method: "PUT", json: { openrouter_key: key.value.trim() } });
    key.value = ""; key.placeholder = "••••••••"; toast("Key saved on the computer", 1600);
  });
  return h("div", {},
    h("div", { class: "list" },
      h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title" }, "Engine")), engine),
      keyRow));
}

// ---------------------------------------------------------------- YouTube browser
// Search YouTube and browse channels from the phone; the computer fetches the results (yt-dlp).
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

function ytRow(item) {
  const link = item.kind === "channel" ? `https://www.youtube.com/channel/${item.id}` : item.url;
  const add = h("button", { class: "yt-add", dataset: { state: item.added ? "added" : "" },
    onclick: async (e) => {
      e.stopPropagation();
      if (item.added) return;
      add.disabled = true; add.textContent = "…";
      try {
        await api("/api/podcasts", { json: { link } });
        item.added = true; add.dataset.state = "added"; add.textContent = "Added";
        toast(item.kind === "video" ? "Video added to the YouTube list"
          : `${{ podcast: "Podcast", playlist: "Playlist", channel: "Channel" }[item.kind]} added to the library`, 1800);
      } catch (err) { toast(err.message, 4000); add.textContent = "Add"; }
      add.disabled = false;
    } }, item.added ? "Added" : "Add");
  const openChannel = (e) => { e.stopPropagation(); if (item.channel_id) location.hash = `#/yt-channel/${item.channel_id}`; };
  const meta = item.kind === "video" ? [item.duration ? fmtTime(item.duration) : "", item.views ? `${compact.format(item.views)} views` : ""]
    : item.kind === "podcast" ? [item.episodes ? `${item.episodes} ${item.episodes === 1 ? "episode" : "episodes"}` : "", item.genre]
    : item.kind === "playlist" ? ["Playlist"] : ["Channel"];
  return h("div", { class: `yt-row yt-${item.kind}`, onclick: item.kind === "channel" ? openChannel : null },
    item.thumb ? h("img", { class: { channel: "yt-avatar", podcast: "pod-thumb" }[item.kind] || "yt-thumb", src: item.thumb, alt: "", loading: "lazy" })
      : h("div", { class: { channel: "yt-avatar", podcast: "pod-thumb" }[item.kind] || "yt-thumb" }),
    h("div", { class: "yt-info" },
      h("div", { class: "yt-title", lang: "ja" }, item.title),
      item.kind === "podcast" ? h("div", { class: "yt-author" }, item.channel)
        : item.kind !== "channel" && item.channel ? h("button", { class: "yt-channel", onclick: openChannel }, item.channel) : null,
      metaParts("yt-meta", meta)),
    add);
}

function ytTabs(tabs, current, onPick) {
  const bar = h("div", { class: "lib-tabs" }, ...tabs.map(([id, label]) => h("button", { class: id === current ? "on" : "", onclick: (e) => {
    bar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget));
    onPick(id);
  } }, label)));
  return bar;
}

async function ytFill(box, loader) {
  box.replaceChildren(h("p", { class: "empty" }, "Loading…"));
  try {
    const items = await loader();
    box.replaceChildren(...(items.length ? items.map(ytRow) : [h("p", { class: "empty" }, "No results")]));
  } catch (e) {
    box.replaceChildren(h("p", { class: "empty" }, e.message));
  }
}

async function ytSearchPage() {
  document.title = "YouTube";
  let kind = store.get("ytKind", "videos");
  const input = h("input", { class: "field", type: "search", placeholder: "Search YouTube", value: store.get("ytQuery", ""), autocomplete: "off", enterkeyhint: "search" });
  const results = h("div", { class: "yt-list" });
  const run = () => {
    const q = input.value.trim();
    if (!q) return;
    store.set("ytQuery", q);
    input.blur();
    ytFill(results, async () => (await api(kind === "podcasts" ? `/api/podcast-search?q=${encodeURIComponent(q)}`
      : `/api/yt/search?q=${encodeURIComponent(q)}&kind=${kind}`)).items);
  };
  const form = h("form", { class: "yt-search find", onsubmit: (e) => { e.preventDefault(); run(); } }, h("span", { html: ICON.search }), input);
  const placeholder = () => (kind === "podcasts" ? "Search podcasts" : "Search YouTube");
  const tabs = ytTabs([["podcasts", "Podcasts"], ["videos", "Videos"], ["playlists", "Playlists"], ["channels", "Channels"]], kind,
    (id) => { kind = id; store.set("ytKind", id); input.placeholder = placeholder(); run(); });
  input.placeholder = placeholder();
  view.append(pageHeader("Search"), h("div", { class: "page" }, form, h("div", { class: "lib-bar" }, tabs), results));
  if (input.value) run(); else if (matchMedia("(pointer: fine)").matches) input.focus(); // no keyboard over the page on the phone
}

async function ytChannelPage(channelId) {
  document.title = "Channel";
  let tab = store.get("ytChannelTab", "playlists");
  const results = h("div", { class: "yt-list" });
  const head = h("div", { class: "yt-channel-head" });
  const load = () => ytFill(results, async () => {
    const d = await api(`/api/yt/channel/${encodeURIComponent(channelId)}?tab=${tab}`);
    document.title = d.title;
    head.replaceChildren(d.thumb ? h("img", { class: "yt-avatar", src: d.thumb, alt: "" }) : h("div", { class: "yt-avatar" }),
      h("div", { class: "yt-channel-name" }, d.title),
      ytRow({ kind: "channel", id: channelId, added: d.added }).querySelector(".yt-add"));
    return d.items;
  });
  const tabs = ytTabs([["playlists", "Playlists"], ["videos", "Videos"]], tab, (id) => { tab = id; store.set("ytChannelTab", id); load(); });
  // Back returns to wherever the channel was opened from (search results or another channel page).
  const header = h("header", { class: "topbar" }, iconBtn("back", "Back", () => history.back()),
    h("div", { class: "title-sm" }, h("div", { class: "t1" }, "Channel")), h("span", { style: "width:40px" }));
  view.append(header, h("div", { class: "page" }, head, h("div", { class: "lib-bar" }, tabs), results));
  load();
}

// Target language and model for on-demand line translations (OpenRouter).
const TRANSLATION_LANGUAGES = ["English", "French", "Spanish", "German", "Italian", "Portuguese", "Dutch", "Polish",
  "Russian", "Ukrainian", "Turkish", "Arabic", "Hindi", "Indonesian", "Vietnamese", "Thai", "Korean", "Chinese (Simplified)", "Chinese (Traditional)"];
function translationSettings(prefs) {
  const lang = h("select", { class: "field setting-field", "aria-label": "Translate into" },
    ...[...new Set([prefs.translation_language, ...TRANSLATION_LANGUAGES])].map((l) => h("option", { value: l, selected: l === prefs.translation_language }, l)));
  lang.addEventListener("change", async () => { await api("/api/settings", { method: "PUT", json: { translation_language: lang.value } }); toast(`Translations into ${lang.value}`, 1600); });
  const model = h("input", { class: "field setting-field", value: prefs.translation_model, autocomplete: "off", "aria-label": "Translation model" });
  model.addEventListener("change", async () => {
    if (!model.value.trim()) { model.value = prefs.translation_model; return; }
    await api("/api/settings", { method: "PUT", json: { translation_model: model.value.trim() } }); toast("Model saved", 1400);
  });
  const row = (label, control, sub) => h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title" }, label), sub ? h("div", { class: "r-sub" }, sub) : null), control);
  return h("div", {},
    h("div", { class: "list" }, row("Translate into", lang), row("Model", model, "Any OpenRouter model")));
}

// ---------------------------------------------------------------- immersion stats
const fmtSpan = (sec) => {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
};

// ---------------------------------------------------------------- favorite lines
// Each line plays its own clip (saved by the server), so it works after the episode is deleted.
async function favoritesPage() {
  const run = routeRun;
  const favs = await api("/api/favorites");
  if (run !== routeRun) return;
  if (audio !== audioEl) { audio.pause(); audio = audioEl; }
  audio.pause();
  nowPlaying = { title: "Favorites", artist: "Mimizuku", artwork: "", lines: false };
  const list = h("div", { class: "fav-list" });
  const empty = () => h("p", { class: "empty" }, "No favorite lines yet. Star a line in the player to add it.");
  view.append(pageHeader("Favorites"), h("div", { class: "page" }, favs.length ? list : empty()));

  let current = null; // the card whose clip is loaded
  const refresh = () => {
    for (const c of list.children) {
      const mine = c === current?.el;
      c.playBtn.innerHTML = mine && !audio.paused ? ICON.pause : ICON.play;
      c.loopBtn.classList.toggle("toggle-on", mine && audio.loop && !audio.paused);
    }
  };
  const play = (card, loop) => {
    const key = `fav:${card.fav.id}`;
    if (audio.dataset.eid !== key) { audio.src = `/api/favorites/${card.fav.id}/audio`; audio.dataset.eid = key; }
    if (current !== card) clearSpoken();
    current = card;
    audio.loop = loop;
    audio.playbackRate = store.get("speed", 1);
    audio.currentTime = 0;
    audio.play();
  };
  // Light up the words of the line being played, like the player does.
  let raf = 0;
  const follow = () => {
    const card = current;
    if (card?.fav.words) {
      const t = audio.currentTime, spans = card.el.querySelector(".fav-text").children;
      card.fav.words.forEach(([start], k) => spans[k]?.classList.toggle("spoken", start <= t));
    }
    if (!audio.paused) raf = requestAnimationFrame(follow);
  };
  const clearSpoken = () => list.querySelectorAll(".fav-text .spoken").forEach((w) => w.classList.remove("spoken"));
  const onPlay = () => { refresh(); cancelAnimationFrame(raf); follow(); };
  const onEnded = () => { refresh(); clearSpoken(); };
  audio.addEventListener("play", onPlay);
  audio.addEventListener("pause", refresh);
  audio.addEventListener("ended", onEnded);
  cleanup = () => {
    audio.pause();
    audio.loop = false;
    audio.dataset.eid = ""; // the player loads its episode again
    cancelAnimationFrame(raf);
    audio.removeEventListener("play", onPlay);
    audio.removeEventListener("pause", refresh);
    audio.removeEventListener("ended", onEnded);
    CSS.highlights?.delete("lookup");
  };

  const toggleBox = async (card, btn, cls, load) => {
    const shown = card.el.querySelector(`.${cls}`);
    if (shown) { shown.remove(); btn.classList.remove("toggle-on"); return; }
    btn.classList.add("toggle-on");
    const box = h("div", { class: cls }, h("span", { class: "fav-wait" }, "…"));
    card.el.append(box);
    try {
      box.replaceChildren(await load());
    } catch (e) {
      box.remove(); btn.classList.remove("toggle-on");
      toast(e.message, 4000);
    }
  };

  for (const fav of favs) {
    // One span per word when the timings are known, so the words light up as they are spoken.
    const textEl = h("span", { class: "fav-text", lang: "ja" }, fav.words?.length ? fav.words.map(([, w]) => h("span", { class: "w" }, w)) : fav.text);
    const seg = { text: fav.text, start: fav.start, end: fav.end, textEl, fav };
    textEl.addEventListener("click", (e) => {
      const offset = caretOffset(textEl, e.clientX, e.clientY);
      if (offset !== null && offset < fav.text.length) openLookup({ text: fav.text.slice(offset), seg, offset });
    });
    const el = h("div", { class: "fav" });
    const card = { el, fav };
    el.playBtn = iconBtn("play", "Play", () => (current === card && !audio.paused && !audio.loop ? audio.pause() : play(card, false)));
    el.loopBtn = iconBtn("loop", "Play in Loop", () => (current === card && !audio.paused && audio.loop ? audio.pause() : play(card, true)));
    const trBtn = pillBtn("translate", "Translate", () => toggleBox(card, trBtn, "fav-tr", async () => {
      fav.translation ||= (await api(`/api/favorites/${fav.id}/translate`, { method: "POST" })).text;
      return fav.translation;
    }));
    const bdBtn = pillBtn("breakdown", "Break Down", () => toggleBox(card, bdBtn, "fav-bd", async () => {
      fav.breakdown ||= await api(`/api/favorites/${fav.id}/breakdown`, { method: "POST" });
      return renderBreakdown(fav.breakdown);
    }));
    // The source line opens the episode at this line, while the episode is still on the computer.
    const source = `${fav.episode_title} at ${fmtTime(fav.start)}`;
    const meta = fav.episode_available
      ? h("button", { class: "fav-meta fav-open", title: "Open in Episode", onclick: () => {
          setPosition(fav.episode_id, Math.max(0, fav.start - 0.3), true);
          location.hash = `#/episode/${fav.episode_id}`;
        } }, h("span", { class: "fav-open-icon", html: ICON.open }), source)
      : h("div", { class: "fav-meta" }, source);
    const removeBtn = iconBtn("starFill", "Remove from Favorites", async () => {
      if (!confirm("Remove this line from favorites?")) return;
      try {
        await api(`/api/favorites/${fav.id}`, { method: "DELETE" });
        if (current === card) { audio.pause(); current = null; }
        el.remove();
        if (!list.children.length) list.replaceWith(empty());
      } catch (e) { toast(e.message, 4000); }
    }, "fav-remove");
    el.append(
      textEl,
      h("div", { class: "fav-source" }, meta, removeBtn),
      h("div", { class: "fav-actions" }, el.playBtn, el.loopBtn, trBtn, bdBtn));
    list.append(el);
  }
}

function renderBreakdown(bd) {
  const notes = (title, items) => items.length ? h("div", { class: "bd-section" },
    h("div", { class: "bd-label" }, title),
    items.map((g) => h("div", { class: "bd-point" }, h("span", { class: "bd-point-name" }, g.point), " ", g.explanation))) : null;
  return h("div", {},
    h("div", { class: "bd-chunks" }, bd.chunks.map((c) => h("div", { class: "bd-chunk" },
      h("div", { class: "bd-jp", lang: "ja" }, c.jp, c.reading && c.reading !== c.jp ? h("span", { class: "bd-reading" }, c.reading) : null),
      h("div", { class: "bd-meaning" }, c.meaning, c.note ? h("div", { class: "bd-note" }, c.note) : null)))),
    notes("Grammar", bd.grammar),
    notes("Spoken Japanese", bd.spoken),
    bd.literal ? h("div", { class: "bd-section" }, h("div", { class: "bd-label" }, "Literal"), bd.literal) : null,
    bd.natural ? h("div", { class: "bd-section" }, h("div", { class: "bd-label" }, "Natural"), bd.natural) : null);
}

// Statistics (like Screen Time): one period at a time, with arrows to move through the past.
// A big daily average, a few labelled bars, then the counts for the period.
async function statsPage() {
  const run = routeRun;
  document.title = "Statistics";
  const KINDS = { week: "Week", month: "Month", year: "Year" };
  let kind = store.get("statsKind", "week");
  if (!KINDS[kind]) kind = "week";
  const body = h("div", { class: "sp" });

  const date = (iso, opts) => new Date(iso + "T12:00").toLocaleDateString(undefined, opts);
  const minutes = (sec) => Math.round(sec / 60);
  const title = (p) => kind === "week"
    ? `${date(p.start, { month: "short", day: "numeric" })} – ${date(p.end, p.start.slice(5, 7) === p.end.slice(5, 7) ? { day: "numeric" } : { month: "short", day: "numeric" })}`
    : kind === "month" ? date(p.start, { month: "long", year: "numeric" }) : p.start.slice(0, 4);
  const barLabel = (b) => kind === "week" ? `${date(b.start, { weekday: "short" })} ${Number(b.start.slice(8))}`
    : kind === "year" ? date(b.start, { month: "short" })
    : b.start === b.end ? String(Number(b.start.slice(8))) : `${Number(b.start.slice(8))}–${Number(b.end.slice(8))}`;

  const show = async (start = null) => {
    const p = await api(`/api/stats/period?kind=${kind}${start ? `&start=${start}` : ""}`);
    const past = p.bars.filter((b) => !b.future);
    const perMonth = kind === "year";
    // A year averages over the months since listening started, not over the empty months before.
    const started = past.findIndex((b) => b.seconds > 0);
    const average = perMonth ? p.seconds / Math.max(1, started < 0 ? past.length : past.length - started) : p.daily_average;
    // Up to four lines, at round quarters, halves, or hours, as in Terebi.
    const PLOT = 200, top = Math.max(...p.bars.map((b) => b.seconds)) / 3600;
    const step = (top <= 1 ? [.25, .5, 1] : [1, 2, 3, 5, 10, 20, 25, 50, 100, 200]).find((n) => Math.ceil(top / n) <= 4) || 200;
    const axis = Math.max(step, Math.ceil(top / step) * step);
    const lines = Array.from({ length: Math.round(axis / step) }, (_, k) => (k + 1) * step);
    const at = (hours) => `${Math.round(hours / axis * PLOT)}px`;
    const listened = past.filter((b) => b.seconds > 0), longest = listened.reduce((a, b) => (!a || b.seconds > a.seconds ? b : a), null);
    const long = (b) => perMonth ? date(b.start, { month: "long" }) : b.start === b.end ? date(b.start, { weekday: "long", month: "short", day: "numeric" }) : `${date(b.start, { month: "short", day: "numeric" })}–${Number(b.end.slice(8))}`;
    const unitOf = perMonth ? "month" : kind === "month" && p.bars.some((b) => b.start !== b.end) ? "week" : "day";
    const summary = longest ? `${listened.length} of ${past.length} ${past.length === 1 ? unitOf : unitOf + "s"}, longest: ${fmtSpan(longest.seconds)}, ${long(longest)}` : "No listening";
    const readout = h("p", { class: "sp-readout", "aria-live": "polite" }, summary);
    const cols = h("div", { class: "sp-cols" }, ...p.bars.map((b) => h("button", { class: "sp-hit", "aria-label": `${long(b)}, ${fmtSpan(b.seconds)}`, onclick: (e) => {
      const on = !e.currentTarget.classList.contains("on");
      cols.querySelectorAll(".sp-hit").forEach((c) => c.classList.toggle("on", on && c === e.currentTarget));
      cols.classList.toggle("picked", on);
      readout.textContent = on ? `${long(b)}, ${b.seconds ? fmtSpan(b.seconds) : "no listening"}` : summary;
    } }, h("span", { class: "sp-bar", style: `height:${b.seconds ? `max(3px, ${at(b.seconds / 3600)})` : 0}` }))));
    const chart = h("div", { class: "sp-chart" },
      h("div", { class: "sp-axis", "aria-hidden": "true" }, ...lines.map((v) => h("span", { style: `bottom:${at(v)}` }, v < 1 ? `${v * 60} min` : `${v} h`))),
      h("div", { class: "sp-plot-col" },
        h("div", { class: "sp-plot" }, ...lines.map((v) => h("span", { class: "sp-line", style: `bottom:${at(v)}`, "aria-hidden": "true" })), cols),
        h("div", { class: "sp-xl", "aria-hidden": "true" }, ...p.bars.map((b) => h("span", {}, barLabel(b))))));
    // Numbers large, their units small: "3 h 14 min".
    const figure = (text) => text.split(" ").map((w) => (/\d/.test(w) ? w : h("span", { class: "sp-unit" }, w)));
    const tile = (label, value, sub) => h("div", { class: "sp-tile" }, h("dt", {}, label), h("dd", { class: "sp-n" }, figure(value)), sub ? h("dd", { class: "sp-tsub" }, sub) : null);
    const nav = (dir, target, label) => {
      const btn = iconBtn(dir < 0 ? "back" : "back", label, () => show(target), dir > 0 ? "sp-next" : "");
      btn.disabled = !target;
      return btn;
    };
    body.replaceChildren(
      h("div", { class: "sp-nav" }, nav(-1, p.previous, `Previous ${KINDS[kind]}`), h("div", { class: "sp-title" }, title(p)), nav(1, p.next, `Next ${KINDS[kind]}`)),
      h("dl", { class: "sp-tiles" },
        tile("Time listened", fmtSpan(p.seconds), p.seconds ? `${fmtSpan(average)} per ${perMonth ? "month" : "day"}` : ""),
        tile("Lookups", p.lookups.toLocaleString()), tile("New words", p.words.toLocaleString()), tile("Cards", p.cards.toLocaleString())),
      h("section", {}, h("div", { class: "sp-head" }, h("h2", {}, perMonth ? "Time per Month" : unitOf === "week" ? "Time per Week" : "Time per Day"), readout), chart),
      p.top.length ? h("section", {}, h("h2", { class: "section-title" }, "Most Played"),
        h("div", { class: "list" }, ...p.top.map((t) => h("button", { class: "row nav-row", onclick: () => (location.hash = `#/episode/${t.id}`) },
          h("div", { class: "r-main" }, h("div", { class: "r-title st-top-title", lang: "ja" }, t.title)),
          h("div", { class: "st-row-value" }, fmtSpan(t.s)))))) : null);
  };

  const tabs = h("div", { class: "lib-tabs st-tabs" }, ...Object.entries(KINDS).map(([id, label]) => h("button", { class: id === kind ? "on" : "",
    onclick: (e) => { kind = id; store.set("statsKind", id); e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget)); show(); } }, label)));
  const [overall] = await Promise.all([api("/api/stats"), show()]);
  if (run !== routeRun) return;

  view.append(pageHeader("Statistics"), h("div", { class: "page st-page" },
    tabs, body,
    h("h2", { class: "section-title" }, "Overall"),
    h("div", { class: "list" },
      h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title st-plain" }, "Streak")), h("div", { class: "st-row-value" }, `${overall.streak} ${overall.streak === 1 ? "day" : "days"}`)),
      h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title st-plain" }, "Total")), h("div", { class: "st-row-value" }, fmtSpan(overall.total))))));
}

async function settingsPage() {
  const run = routeRun;
  document.title = "Settings";
  const [list, st, prefs] = await Promise.all([loadDictionaries(), api("/api/status"), api("/api/settings")]);
  if (run !== routeRun) return;
  let order = list.map((d) => ({ ...d }));
  const box = h("div", { class: "list" });

  const save = async () => {
    await api("/api/dictionaries", { method: "PUT", json: order.map((d) => ({ id: d.id, enabled: !!d.enabled })) });
    await loadDictionaries();
  };
  const render = () => {
    box.replaceChildren(...order.map((d, i) => {
      const del = iconBtn("trash", "Delete Dictionary", async () => {
        if (!confirm(`Delete ${d.title}?\n\nIt can be imported again from its file.`)) return;
        order = (await api(`/api/dictionaries/${d.id}`, { method: "DELETE" })).map((x) => ({ ...x }));
        await loadDictionaries(); render();
      });
      const sw = h("input", { type: "checkbox", "aria-label": `Use ${d.title}` });
      sw.checked = !!d.enabled;
      sw.onchange = async () => { d.enabled = sw.checked ? 1 : 0; render(); await save(); };
      return h("div", { class: `row ${d.enabled ? "" : "disabled"}` },
        h("div", { class: "r-main" }, h("div", { class: "r-title" }, d.title), h("div", { class: "r-sub" }, `${d.entries.toLocaleString()} entries`)),
        iconBtn("up", "Move Up", async () => { if (!i) return; [order[i - 1], order[i]] = [order[i], order[i - 1]]; render(); await save(); }),
        iconBtn("down", "Move Down", async () => { if (i === order.length - 1) return; [order[i + 1], order[i]] = [order[i], order[i + 1]]; render(); await save(); }),
        h("label", { class: "switch" }, sw),
        del);
    }));
  };
  render();

  const file = h("input", { type: "file", accept: ".zip,application/zip", hidden: true });
  const importBtn = h("button", { class: "btn secondary", onclick: () => file.click() }, "Import Dictionary…");
  const importMsg = h("p", { class: "hint" });
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    importBtn.disabled = true;
    importMsg.textContent = `Uploading ${f.name}…`;
    const fd = new FormData(); fd.append("file", f);
    try {
      await api("/api/dictionaries/import", { method: "POST", body: fd });
      const wait = async () => {
        const s = await api("/api/dictionaries/import");
        importMsg.textContent = s.message;
        if (s.running) return setTimeout(wait, 2000);
        importBtn.disabled = false;
        order = (await loadDictionaries()).map((x) => ({ ...x })); render();
      };
      wait();
    } catch (e) { importMsg.textContent = e.message; importBtn.disabled = false; }
    file.value = "";
  };

  view.append(
    settingsHeader("Settings", "#/"),
    h("div", { class: "page" },
      h("div", { class: "section-title" }, "Dictionaries"),
      box,
      h("p", { class: "hint" }, "Shown in this order. Yomitan format (.zip)."),
      importBtn, file, importMsg,
      h("div", { class: "section-title" }, "Transcription"),
      transcriptionSettings(prefs),
      h("div", { class: "section-title" }, "Translation"),
      translationSettings(prefs),
      h("div", { class: "section-title" }, "Anki"),
      h("div", { class: "list" }, navRow("Anki", "Connection, decks, note types, and fields", "#/anki")),
      h("div", { class: "section-title" }, "Status"),
      h("div", { class: "list" },
        h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title" }, "Transcription"), h("div", { class: "r-sub" }, st.worker ? "In use" : "Idle"))),
        h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title" }, "Queued Anki cards"), h("div", { class: "r-sub" }, st.anki_pending ? `${st.anki_pending} ${st.anki_pending === 1 ? "card" : "cards"}, sent as soon as Anki is open on the computer` : "None"))))));
}

// ---------------------------------------------------------------- boot
const style = document.createElement("style");
style.textContent = "::highlight(lookup) { background-color: var(--match); color: var(--accent); }";
document.head.append(style);
loadDictionaries().catch(() => {});
sendOldPositions();
route();
// Cards made while Anki was closed are kept on the computer: say so, so they do not look lost.
api("/api/status").then((st) => {
  if (st.anki_pending) toast(`${st.anki_pending} Anki ${st.anki_pending === 1 ? "card is" : "cards are"} waiting. They are added when Anki opens on the computer.`, 5000);
}).catch(() => {});
