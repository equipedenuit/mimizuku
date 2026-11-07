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
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4.2" height="16" rx="1.2"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.2"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2.2v14H6zM20 6.2v11.6a1 1 0 0 1-1.6.8l-8.3-5.8a1 1 0 0 1 0-1.6l8.3-5.8a1 1 0 0 1 1.6.8z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M15.8 5H18v14h-2.2zM4 6.2v11.6a1 1 0 0 0 1.6.8l8.3-5.8a1 1 0 0 0 0-1.6L5.6 5.4A1 1 0 0 0 4 6.2z"/></svg>',
  loop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><text x="12" y="14.5" font-size="7" font-weight="800" text-anchor="middle" fill="currentColor" stroke="none">1</text></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
};
const iconBtn = (name, label, onclick, cls = "") => h("button", { class: `icon-btn ${cls}`, "aria-label": label, html: ICON[name], onclick });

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
  if (!d) return Promise.reject(new Error("dictionnaire inconnu"));
  const key = `${d.id}:${path}`;
  if (!mediaCache.has(key)) {
    mediaCache.set(key, fetch(`/api/dict/${d.id}/file?path=${encodeURIComponent(path)}`)
      .then((r) => { if (!r.ok) throw new Error("image introuvable"); return r.blob(); })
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
  return content;
}

// ---------------------------------------------------------------- router
let cleanup = null;
async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  closeSheet(true);
  const [, page, id] = location.hash.split("/");
  view.replaceChildren();
  view.scrollTop = 0;
  try {
    if (page === "podcast") await podcastPage(Number(id));
    else if (page === "episode") await playerPage(id);
    else if (page === "settings") await settingsPage();
    else if (page === "anki") await ankiPage();
    else if (page === "yt") await ytSearchPage();
    else if (page === "stats") await statsPage();
    else if (page === "yt-channel") await ytChannelPage(id);
    else if (page === "anki-format" && id in FORMAT_NAMES) await ankiFormatPage(id);
    else await libraryPage();
  } catch (e) {
    view.replaceChildren(h("div", { class: "page" }, h("p", { class: "empty" }, `Could not load: ${e.message}`)));
  }
}
window.addEventListener("hashchange", route);

// ---------------------------------------------------------------- library
async function libraryPage() {
  document.title = "Mimizuku";
  const podcasts = await api("/api/podcasts");
  const input = h("input", { class: "field", type: "url", placeholder: "Podcast, YouTube video or playlist link", autocomplete: "off" });
  const addBtn = h("button", { class: "btn", type: "submit" }, "Add");
  const form = h("form", {
    class: "add-form", hidden: podcasts.length > 0,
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

  // Podcasts and YouTube lists (single videos and playlists) are shown on two tabs, sorted as chosen.
  const isVideo = (p) => (p.feed_url || "").startsWith("youtube:");
  const channel = (p) => (isVideo(p) && p.feed_url !== "youtube:videos" ? p.author : "") || "";
  const SORTS = {
    added: ["Recent", (a, b) => b.id - a.id],
    name: ["Name", (a, b) => (a.title || "").localeCompare(b.title || "", "ja")],
    channel: ["Channel", (a, b) => channel(a).localeCompare(channel(b), "ja") || (a.title || "").localeCompare(b.title || "", "ja")],
    progress: ["Progress", (a, b) => (b.transcribed || 0) - (a.transcribed || 0) || b.id - a.id],
  };
  const counts = { podcasts: podcasts.filter((p) => !isVideo(p)).length, videos: podcasts.filter(isVideo).length };
  let tab = store.get("libTab", counts.podcasts || !counts.videos ? "podcasts" : "videos");
  let sort = store.get("libSort", "added");
  if (!SORTS[sort]) sort = "added";

  const grid = h("div", { class: "podcast-grid" });
  const renderGrid = () => {
    const shown = podcasts.filter((p) => (tab === "videos") === isVideo(p)).sort(SORTS[sort][1]);
    grid.replaceChildren(...shown.map((p) =>
      h("button", { class: "podcast-card", onclick: () => (location.hash = `#/podcast/${p.id}`) },
        p.image ? h("img", { src: p.image, alt: "", loading: "lazy" }) : h("div", { class: "cover-ph" }),
        h("div", { class: "pc-title" }, p.title || "Untitled"),
        channel(p) ? h("div", { class: "pc-channel" }, channel(p)) : null,
        h("div", { class: "pc-meta" }, `${p.transcribed || 0} transcribed · ${p.episodes} ${p.episodes === 1 ? (isVideo(p) ? "video" : "episode") : (isVideo(p) ? "videos" : "episodes")}`))));
    if (!shown.length) grid.append(h("p", { class: "empty grid-empty" }, tab === "videos" ? "No videos yet. Add a YouTube video or playlist with +." : "No podcasts yet. Add one with +."));
  };
  const tabBtn = (id, label) => h("button", { class: tab === id ? "on" : "", onclick: (e) => {
    tab = id; store.set("libTab", id);
    e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget));
    renderGrid();
  } }, label, h("span", { class: "seg-count" }, String(counts[id])));
  const sortSelect = h("select", { class: "field sort-select", "aria-label": "Sort" },
    ...Object.entries(SORTS).map(([id, [label]]) => h("option", { value: id, selected: id === sort }, label)));
  sortSelect.addEventListener("change", () => { sort = sortSelect.value; store.set("libSort", sort); renderGrid(); });
  const bar = h("div", { class: "lib-bar" }, h("div", { class: "lib-tabs" }, tabBtn("podcasts", "Podcasts"), tabBtn("videos", "Videos")), sortSelect);
  renderGrid();

  view.append(
    h("header", { class: "topbar" },
      h("h1", {}, "Library"),
      iconBtn("stats", "Stats", () => (location.hash = "#/stats")),
      iconBtn("search", "Search YouTube", () => (location.hash = "#/yt")),
      iconBtn("plus", "Add a podcast or video", () => { form.hidden = !form.hidden; if (!form.hidden) input.focus(); }),
      iconBtn("gear", "Settings", () => (location.hash = "#/settings"))),
    h("div", { class: "page" }, form,
      podcasts.length ? [bar, grid] : h("p", { class: "empty" }, "Add a podcast (Spotify, Apple Podcasts or RSS link), a YouTube video or a whole YouTube playlist.")));
}

// ---------------------------------------------------------------- podcast page
function statusChip(ep, onTranscribe) {
  const pct = Math.round((ep.progress || 0) * 100);
  switch (ep.status) {
    case "done": return h("span", { class: "chip done" }, "✓ Transcribed");
    case "queued": return h("span", { class: "chip busy" }, "Queued");
    case "downloading": return h("span", { class: "chip busy" }, `Downloading ${pct}%`);
    case "transcribing": return h("span", { class: "chip busy" }, `${pct}%`);
    case "error": return h("button", { class: "chip error", title: ep.error || "", onclick: onTranscribe }, "Retry");
    default: return h("button", { class: "chip", onclick: onTranscribe }, "Transcribe");
  }
}

async function podcastPage(pid) {
  let offset = 0;
  const PAGE = 50;
  const list = h("div");
  const more = h("button", { class: "btn secondary more", hidden: true }, "More episodes");
  const rows = new Map();
  let isPlaylist = false; // YouTube playlists have no dates: their videos are listed in playlist order

  const transcribe = async (ep, e) => {
    e.stopPropagation();
    await api(`/api/episodes/${ep.id}/transcribe`, { method: "POST" });
    ep.status = "queued"; ep.progress = 0;
    renderRow(ep);
    schedulePoll();
  };
  const renderRow = (ep) => {
    const row = h("div", { class: "episode", role: "button", tabindex: "0", onclick: () => (location.hash = `#/episode/${ep.id}`) },
      h("div", { class: "ep-main" },
        h("div", { class: "ep-title" }, ep.title),
        h("div", { class: "ep-meta" }, [isPlaylist ? "" : fmtDate(ep.pub_date), fmtDur(ep.duration)].filter(Boolean).join(" · "))),
      statusChip(ep, (e) => transcribe(ep, e)));
    const old = rows.get(ep.id);
    if (old) old.replaceWith(row); else list.append(row);
    rows.set(ep.id, row);
  };

  const load = async () => {
    const data = await api(`/api/podcasts/${pid}/episodes?offset=${offset}&limit=${PAGE}`);
    isPlaylist = (data.podcast.feed_url || "").startsWith("youtube:playlist:");
    data.episodes.forEach(renderRow);
    offset += data.episodes.length;
    more.hidden = data.episodes.length < PAGE;
    return data;
  };
  more.onclick = load;

  const data = await load();
  const p = data.podcast;
  document.title = p.title;
  view.append(
    h("header", { class: "topbar" },
      iconBtn("back", "Back", () => (location.hash = "#/")),
      h("div", { class: "title-sm" }, h("div", { class: "t1" }, p.title)),
      h("div", { class: "topbar-actions" },
        p.feed_url === "youtube:videos" ? null : iconBtn("refresh", "Refresh", async () => {
          await api(`/api/podcasts/${pid}/refresh`, { method: "POST" });
          toast("Feed refreshed");
          route();
        }),
        iconBtn("trash", "Remove from library", async () => {
          if (!confirm(`Remove “${p.title}” from your library? Its downloaded episodes and transcripts will be deleted from your computer.`)) return;
          await api(`/api/podcasts/${pid}`, { method: "DELETE" });
          toast("Removed from library", 1600);
          location.hash = "#/";
        }))),
    h("div", { class: "page" },
      h("div", { class: "podcast-head" },
        p.image ? h("img", { src: p.image, alt: "" }) : null,
        h("div", {}, h("h2", {}, p.title), h("p", {}, p.author || ""))),
      list, more));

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
    if (active) schedulePoll();
  };
  function schedulePoll() { if (!timer) timer = setTimeout(poll, 2500); }
  if (data.episodes.some((e) => ["queued", "downloading", "transcribing"].includes(e.status))) schedulePoll();
  cleanup = () => clearTimeout(timer);
}

// ---------------------------------------------------------------- player
// One media element per kind: podcasts play in an <audio> (keeps playing on the lock screen),
// YouTube videos in a <video> shown above the transcript. `audio` points to the current one.
const audioEl = new Audio();
audioEl.preload = "metadata";
const videoEl = document.createElement("video");
videoEl.preload = "metadata";
videoEl.playsInline = true;
videoEl.setAttribute("playsinline", "");
videoEl.addEventListener("click", () => (videoEl.paused ? videoEl.play() : videoEl.pause()));
let audio = audioEl;
const player = { ep: null, segs: [], active: -1, follow: true, loop: false, raf: 0 };
const SPEEDS = [0.75, 0.9, 1, 1.25, 1.5];

function segIndexAt(t) {
  const s = player.segs;
  let lo = 0, hi = s.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid].start <= t + 0.05) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

async function playerPage(eid) {
  const ep = await api(`/api/episodes/${eid}`);
  player.ep = ep;
  player.segs = [];
  player.active = -1;
  player.follow = true;
  document.title = ep.title;
  const isVideo = ep.media === "video";
  const media = isVideo ? videoEl : audioEl;
  if (isVideo) videoEl.poster = ep.image || ""; // the thumbnail until the video is downloaded
  if (media !== audio) { audio.pause(); audio = media; }

  const transcript = h("div", { class: "transcript" });
  const videoBox = isVideo ? h("div", { class: "video-box" }, videoEl) : null;
  const followPill = h("button", { class: "follow-pill", hidden: true, onclick: () => { player.follow = true; followPill.hidden = true; scrollToActive(true); } }, "Back to current line");
  const scrubber = h("input", { class: "scrubber", type: "range", min: 0, max: 1000, value: 0, step: 1, "aria-label": "Position" });
  const tCur = h("span", {}, "0:00"), tDur = h("span", {}, fmtDur(ep.duration) ? fmtTime(ep.duration) : "0:00");
  const playBtn = iconBtn("play", "Play", () => (audio.paused ? audio.play() : audio.pause()), "play-btn");
  let speed = store.get("speed", 1);
  const speedBtn = h("button", { class: "icon-btn speed-btn", "aria-label": "Speed" }, `${speed}×`);
  const loopBtn = iconBtn("loop", "Loop sentence", () => {
    player.loop = !player.loop;
    loopBtn.classList.toggle("toggle-on", player.loop);
    toast(player.loop ? "Sentence loop on" : "Sentence loop off", 1400);
  });
  speedBtn.onclick = () => {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
    audio.playbackRate = speed; speedBtn.textContent = `${speed}×`; store.set("speed", speed);
  };

  view.append(h("div", { class: isVideo ? "player has-video" : "player" },
    h("header", { class: "topbar" },
      iconBtn("back", "Back", () => (location.hash = `#/podcast/${ep.podcast_id}`)),
      h("div", { class: "title-sm" }, h("div", { class: "t1" }, ep.title), h("div", { class: "t2" }, ep.podcast.title)),
      iconBtn("trash", isVideo ? "Delete video" : "Delete episode", () => deleteEpisode(ep, isVideo))),
    videoBox, transcript, followPill,
    h("div", { class: "controls" },
      scrubber, h("div", { class: "times" }, tCur, tDur),
      h("div", { class: "buttons" },
        speedBtn,
        iconBtn("prev", "Previous sentence", () => stepSentence(-1)),
        playBtn,
        iconBtn("next", "Next sentence", () => stepSentence(1)),
        loopBtn))));

  // --- audio
  const posKey = `pos:${eid}`;
  // A YouTube video can only be played once it has been downloaded to the computer.
  player.loadMedia = (available) => {
    if (audio.dataset.eid === eid || (isVideo && !available)) return;
    audio.src = `/api/episodes/${eid}/audio`;
    audio.dataset.eid = eid;
    const saved = store.get(posKey, 0);
    if (saved > 1) audio.addEventListener("loadedmetadata", () => { audio.currentTime = saved; }, { once: true });
  };
  player.loadMedia(ep.local_audio);
  audio.playbackRate = speed;
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ep.title, artist: ep.podcast.title,
      artwork: (ep.image || ep.podcast.image) ? [{ src: ep.image || ep.podcast.image, sizes: "512x512" }] : [],
    });
    navigator.mediaSession.setActionHandler("previoustrack", () => stepSentence(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => stepSentence(1));
    navigator.mediaSession.setActionHandler("seekbackward", () => stepSentence(-1));
    navigator.mediaSession.setActionHandler("seekforward", () => stepSentence(1));
  }

  let seeking = false;
  scrubber.addEventListener("input", () => { seeking = true; tCur.textContent = fmtTime(scrubber.value / 1000 * (audio.duration || 0)); });
  scrubber.addEventListener("change", () => { audio.currentTime = scrubber.value / 1000 * (audio.duration || 0); seeking = false; player.follow = true; followPill.hidden = true; });

  const onPlayState = () => {
    playBtn.innerHTML = audio.paused ? ICON.play : ICON.pause;
    playBtn.setAttribute("aria-label", audio.paused ? "Play" : "Pause");
    if (!audio.paused) tick(); else { cancelAnimationFrame(player.raf); store.set(posKey, audio.currentTime); }
  };
  const onMeta = () => { tDur.textContent = fmtTime(audio.duration); };
  let lastSave = 0;
  const onTime = () => {
    if (!seeking && audio.duration) {
      scrubber.value = String(Math.round(audio.currentTime / audio.duration * 1000));
      tCur.textContent = fmtTime(audio.currentTime);
    }
    if (Date.now() - lastSave > 5000) { lastSave = Date.now(); store.set(posKey, audio.currentTime); }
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
  onPlayState(); if (audio.duration) onMeta();

  function tick() { update(); player.raf = requestAnimationFrame(tick); }

  // --- user scrolling suspends auto-follow
  const suspendFollow = () => { if (player.segs.length) { player.follow = false; followPill.hidden = false; } };
  transcript.addEventListener("touchmove", suspendFollow, { passive: true });
  transcript.addEventListener("wheel", suspendFollow, { passive: true });

  // --- transcript
  const renderTranscript = (data) => {
    player.segs = data.segments.map((s, i) => {
      const words = s.words?.length ? s.words : [{ start: s.start, end: s.end, word: s.text }];
      const text = words.map((w) => w.word).join("");
      return { ...s, i, words, text };
    });
    transcript.replaceChildren(...player.segs.map((s) => {
      const textEl = h("span", { class: "seg-text" }, s.words.map((w) => h("span", { class: "w" }, w.word)));
      const trBtn = h("button", { class: "seg-tr-btn", "aria-label": "Translate this line", html: ICON.translate,
        onclick: () => toggleTranslation(ep.id, s, trBtn) });
      const el = h("div", { class: "seg", dataset: { i: s.i } },
        h("div", { class: "seg-head" },
          h("button", { class: "seg-time", onclick: () => { audio.currentTime = s.start; player.follow = true; followPill.hidden = true; audio.play(); } }, fmtTime(s.start)),
          trBtn),
        textEl);
      s.el = el; s.textEl = textEl;
      return el;
    }));
    player.active = -1;
    update(true);
  };

  transcript.addEventListener("click", (e) => {
    const seg = e.target.closest(".seg");
    if (!seg || e.target.closest(".seg-head, .seg-tr")) return;
    const s = player.segs[Number(seg.dataset.i)];
    const offset = caretOffset(s.textEl, e.clientX, e.clientY);
    if (offset === null || offset >= s.text.length) return;
    openLookup({ text: s.text.slice(offset), seg: s, offset });
  });

  if (ep.status === "done") {
    renderTranscript(await api(`/api/episodes/${eid}/transcript`));
  } else {
    await showTranscribePrompt(ep, transcript, renderTranscript);
  }

  cleanup = () => {
    audio.pause();
    store.set(posKey, audio.currentTime);
    cancelAnimationFrame(player.raf);
    audio.removeEventListener("play", onPlayState);
    audio.removeEventListener("pause", onPlayState);
    audio.removeEventListener("loadedmetadata", onMeta);
    audio.removeEventListener("timeupdate", onTime);
    trackTick(true);
    audio.removeEventListener("play", onTrackPlay);
    audio.removeEventListener("pause", onTrackPause);
    audio.removeEventListener("timeupdate", onTrackTime);
    document.removeEventListener("visibilitychange", onHidden);
    clearTimeout(player.pollTimer);
    CSS.highlights?.delete("lookup");
  };

  function update(force = false) {
    if (!player.segs.length) return;
    const t = audio.currentTime;
    let i = segIndexAt(t);
    const cur = player.segs[player.active];
    if (player.loop && cur && t >= cur.end - 0.02 && !audio.paused) {
      audio.currentTime = cur.start;
      return;
    }
    if (i !== player.active || force) {
      player.segs[player.active]?.el.classList.remove("active");
      player.segs[player.active]?.el.querySelectorAll(".spoken").forEach((w) => w.classList.remove("spoken"));
      player.active = i;
      if (i >= 0) { player.segs[i].el.classList.add("active"); scrollToActive(force); }
    }
    const s = player.segs[i];
    if (s) {
      const ws = s.textEl.children;
      for (let k = 0; k < s.words.length; k++) ws[k].classList.toggle("spoken", s.words[k].start <= t);
    }
  }
}

async function deleteEpisode(ep, isVideo) {
  const what = isVideo ? "this video" : "this episode";
  if (!confirm(`Delete ${what}? Its ${isVideo ? "video" : "audio"} and transcript will be removed from your computer.`)) return;
  try {
    const { podcast_id } = await api(`/api/episodes/${ep.id}`, { method: "DELETE" });
    if (audio.dataset.eid === ep.id) { audio.pause(); audio.removeAttribute("src"); audio.load(); audio.dataset.eid = ""; }
    try { localStorage.removeItem(`pos:${ep.id}`); } catch { /* private mode */ }
    toast(isVideo ? "Video deleted" : "Episode deleted", 1600);
    // The YouTube list disappears with its last video: go back to the library then.
    const listLeft = await api(`/api/podcasts/${podcast_id}/episodes?limit=1`).then(() => true, () => false);
    location.hash = listLeft ? `#/podcast/${podcast_id}` : "#/";
  } catch (e) {
    toast(e.message, 4000);
  }
}

// On-demand translation of one line (Settings → Translation). Tap again to hide it.
async function toggleTranslation(eid, seg, btn) {
  const shown = seg.el.querySelector(".seg-tr");
  if (shown) { shown.remove(); btn.classList.remove("on"); return; }
  btn.classList.add("on");
  const box = h("div", { class: "seg-tr" }, "…");
  seg.el.append(box);
  try {
    box.textContent = (await api(`/api/episodes/${eid}/translate`, { json: { index: seg.i } })).text;
  } catch (e) {
    box.remove(); btn.classList.remove("on");
    toast(e.message, 4000);
  }
}

function scrollToActive(instant) {
  const s = player.segs[player.active];
  if (!s || !player.follow) return;
  const box = s.el.parentElement;
  const target = s.el.offsetTop - box.clientHeight * 0.32;
  box.scrollTo({ top: target, behavior: instant ? "auto" : "smooth" });
}

function stepSentence(dir) {
  if (!player.segs.length) { audio.currentTime = Math.max(0, audio.currentTime + dir * 10); return; }
  let i = player.active;
  const cur = player.segs[i];
  if (dir < 0 && cur && audio.currentTime - cur.start > 1.2) i += 0; // restart current sentence
  else i = Math.min(Math.max(i + dir, 0), player.segs.length - 1);
  audio.currentTime = player.segs[i].start;
  player.follow = true;
  $(".follow-pill") && ($(".follow-pill").hidden = true);
}

async function showTranscribePrompt(ep, box, onDone) {
  const body = h("div", { class: "transcript-empty" });
  box.replaceChildren(body);
  const render = (e) => {
    const pct = Math.round((e.progress || 0) * 100);
    if (e.status === "new" || e.status === "error") {
      body.replaceChildren(
        h("p", {}, e.status === "error" ? `Transcription failed: ${e.error || ""}`
          : ep.media === "video" ? "This video is not downloaded yet. Transcribe it to watch it here with its transcript."
          : "This episode is not transcribed yet. You can already listen to it."),
        h("button", { class: "btn", onclick: async () => { await api(`/api/episodes/${ep.id}/transcribe`, { method: "POST" }); poll(); } }, ep.media === "video" ? "Transcribe video" : "Transcribe episode"));
    } else {
      const label = { queued: "Waiting for the GPU…", downloading: "Downloading…", transcribing: "Transcribing…" }[e.status] || "";
      body.replaceChildren(h("div", { class: "progress-ring" }, `${pct}%`), h("p", {}, label));
    }
  };
  const poll = async () => {
    const e = await api(`/api/episodes/${ep.id}`);
    player.loadMedia?.(e.local_audio);
    if (e.status === "done") { onDone(await api(`/api/episodes/${ep.id}/transcript`)); return; }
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
const sheet = { stack: [], wasPlaying: false, ctx: null };

async function openLookup({ text, seg, offset }) {
  if (!dicts.loaded) await loadDictionaries();
  if (!sheet.stack.length) {
    sheet.wasPlaying = !audio.paused;
    audio.pause();
  }
  sheet.ctx = { seg, offset };
  sheet.stack = [text];
  await renderLookup();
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

async function renderLookup() {
  const query = sheet.stack[sheet.stack.length - 1];
  const bodyEl = $("#sheet-body");
  $("#sheet").hidden = false; $("#sheet-backdrop").hidden = false;
  const res = await api(`/api/lookup?q=${encodeURIComponent(query)}`);
  const isRoot = sheet.stack.length === 1;
  if (isRoot && sheet.ctx) highlightMatch(sheet.ctx.seg, sheet.ctx.offset, res.length);
  const nav = sheet.stack.length > 1
    ? h("div", { class: "lookup-nav" }, iconBtn("back", "Back", () => { sheet.stack.pop(); renderLookup(); }), query.slice(0, res.length || query.length))
    : null;
  if (!res.entries.length) {
    bodyEl.replaceChildren(nav || "", h("div", { class: "no-result" }, "No results"));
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
  const known = await api("/api/anki/known", { json: { words } }).catch(() => ({}));
  if (sheet.stack[sheet.stack.length - 1] !== query) return; // another lookup is shown now
  for (const e of entries) {
    const decks = known[e.dataset.expression];
    if (!decks) continue;
    const btn = e.querySelector(".anki-btn");
    if (!btn || btn.dataset.state) continue;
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

const KNOWN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/></svg>';

function renderEntry(entry, matchLength) {
  const word = entry.reading && entry.reading !== entry.expression
    ? h("ruby", {}, entry.expression, h("rt", {}, entry.reading))
    : h("span", {}, entry.expression);
  const ankiBtn = h("button", { class: "anki-btn", onclick: () => {
    // Already in Anki: the first tap only says so, a second tap adds another card.
    if (ankiBtn.dataset.known && !ankiBtn.dataset.confirm) {
      ankiBtn.dataset.confirm = "1";
      toast(`Already in Anki (${ankiBtn.title.replace(/^In Anki: /, "")}). Tap again to add another card.`, 3000);
      return;
    }
    addCard(entry, ankiBtn, matchLength);
  } }, "+ Anki");
  // One box per dictionary, holding all its definitions for this word.
  const groups = [];
  for (const d of entry.definitions) {
    if (groups.at(-1)?.dictionary !== d.dictionary) groups.push({ dictionary: d.dictionary, defs: [] });
    groups.at(-1).defs.push(d);
  }
  return h("div", { class: "entry", dataset: { expression: entry.expression } },
    h("div", { class: "entry-head" }, h("div", { class: "entry-word" }, word), sheet.ctx ? ankiBtn : null),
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
    const r = await api("/api/anki", {
      json: {
        episode_id: player.ep.id, start: seg.start, end: seg.end,
        expression: entry.expression, reading: entry.reading,
        sentence_html: sentence, glossary_html: glossary.innerHTML,
        source: `${player.ep.podcast.title} — ${player.ep.title} @ ${fmtTime(seg.start)}`,
      },
    });
    btn.dataset.state = r.status;
    btn.textContent = { added: "✓ Added", pending: "⏳ Queued", error: "Error" }[r.status] || r.status;
    if (r.status === "pending") toast("Anki is closed: the card will be added when it opens", 3500);
    if (r.status === "error") { toast(String(r.detail).includes("duplicate") ? "This card already exists" : `Anki: ${r.detail}`, 4000); btn.disabled = false; }
  } catch (e) {
    btn.dataset.state = "error"; btn.textContent = "Error"; btn.disabled = false;
    toast(e.message, 4000);
  }
}

function closeSheet(silent = false) {
  if ($("#sheet").hidden) return;
  $("#sheet").hidden = true; $("#sheet-backdrop").hidden = true;
  CSS.highlights?.delete("lookup");
  sheet.stack = [];
  if (!silent && sheet.wasPlaying) audio.play();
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
const FORMAT_NAMES = { podcast: "Podcasts", youtube: "YouTube videos" };
let ankiCatalog = null; // decks and note types fetched from Anki, kept for this session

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
  document.title = "Anki";
  let prefs = await api("/api/settings");
  const row = (label, control, sub) => h("div", { class: "row" },
    h("div", { class: "r-main" }, h("div", { class: "r-title" }, label), sub ? h("div", { class: "r-sub" }, sub) : null), control);

  const url = h("input", { class: "field setting-field", type: "url", value: prefs.anki_url, autocomplete: "off", "aria-label": "AnkiConnect address" });
  const key = h("input", { class: "field setting-field", type: "password", autocomplete: "off", "aria-label": "API key", placeholder: prefs.anki_key ? "Saved" : "None" });
  const fetchBtn = h("button", { class: "row link-row", onclick: async () => {
    const r = await api("/api/anki/check", { json: { url: url.value.trim(), ...(key.value ? { key: key.value } : {}) } });
    if (!r.ok) return toast(`Could not connect to Anki: ${r.error}`, 4000);
    prefs = await saveSettings({ anki_url: url.value.trim(), ...(key.value ? { anki_key: key.value } : {}) });
    key.value = ""; key.placeholder = prefs.anki_key ? "Saved" : "None";
    const c = await fetchCatalog();
    toast(`Connected: ${c.decks.length} decks, ${c.models.length} note types`, 2500);
  } }, "Fetch decks and models from Anki");

  const tags = h("input", { class: "field setting-field", value: prefs.anki_tags, placeholder: "Separated by spaces", autocomplete: "off", "aria-label": "Tags" });
  tags.addEventListener("change", async () => { prefs = await saveSettings({ anki_tags: tags.value.trim() || " " }); toast("Tags saved", 1400); });
  const dup = h("input", { type: "checkbox", "aria-label": "Allow duplicates", checked: prefs.anki_allow_duplicates });
  dup.addEventListener("change", async () => { prefs = await saveSettings({ anki_allow_duplicates: dup.checked }); });

  view.append(settingsHeader("Anki", "#/settings"), h("div", { class: "page" },
    h("div", { class: "section-title" }, "Connection"),
    h("div", { class: "list" },
      row("AnkiConnect address", url),
      row("API key", key, "Only if you set one in AnkiConnect"),
      fetchBtn),
    h("p", { class: "hint" }, "Anki must be open on the computer, with the AnkiConnect add-on."),
    h("div", { class: "section-title" }, "Formats"),
    h("div", { class: "list" }, ...Object.entries(FORMAT_NAMES).map(([id, name]) => {
      const f = prefs.anki_formats[id];
      return navRow(name, `${f.deck} · ${f.model}`, `#/anki-format/${id}`);
    })),
    h("p", { class: "hint" }, "Cards from podcasts and from YouTube videos can go to different decks, with different note types."),
    h("div", { class: "section-title" }, "Settings"),
    h("div", { class: "list" },
      row("Allow duplicates", h("label", { class: "switch" }, dup)),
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
    const custom = h("input", { class: "field", value: isMarker ? "" : template, placeholder: "Text", autocomplete: "off", hidden: isMarker, "aria-label": `${field} text` });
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
    toast("Fields filled in automatically: check them below", 2500);
  });
  const newDeck = h("button", { class: "row link-row", onclick: async () => {
    const v = prompt("Name of the new deck (it will be created with your first card)");
    if (!v?.trim()) return;
    fmt.deck = v.trim(); deck.prepend(h("option", { value: fmt.deck }, fmt.deck)); deck.value = fmt.deck;
    await save();
  } }, "New deck…");
  renderFields();

  view.append(settingsHeader(name, "#/anki"), h("div", { class: "page" },
    h("div", { class: "section-title" }, "Config"),
    h("div", { class: "list" }, row("Deck", deck), row("Note type", model), newDeck),
    catalog ? null : h("p", { class: "hint" }, "Anki is not reachable: open it on the computer to choose other decks and note types."),
    h("div", { class: "section-title" }, "Fields"),
    fieldsBox));
}

// Transcription engine: Whisper on this computer (free) or MAI-Transcribe-2 online (OpenRouter).
function transcriptionSettings(prefs) {
  const engine = h("select", { class: "field setting-field", "aria-label": "Engine" },
    h("option", { value: "whisper", selected: prefs.transcription_engine === "whisper" }, "Whisper (this computer)"),
    h("option", { value: "mai", selected: prefs.transcription_engine === "mai" }, "MAI-Transcribe-2 (online)"));
  const key = h("input", { class: "field setting-field", type: "password", autocomplete: "off", "aria-label": "OpenRouter API key",
    placeholder: prefs.openrouter_key ? "Saved" : "Needed for MAI" });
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
    key.value = ""; key.placeholder = "Saved"; toast("Key saved on the computer", 1600);
  });
  return h("div", {},
    h("div", { class: "list" },
      h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title" }, "Engine")), engine),
      keyRow),
    h("p", { class: "hint" }, "Whisper runs on your graphics card for free. MAI-Transcribe-2 is more accurate on hard speech and takes a few seconds, " +
      "but the audio is sent to Microsoft through OpenRouter and costs about $0.10 per hour of audio."));
}

// ---------------------------------------------------------------- YouTube browser
// Search YouTube and browse channels from the phone; the computer fetches the results (yt-dlp).
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

function ytRow(item) {
  const add = item.kind === "channel" ? null : h("button", { class: "yt-add", dataset: { state: item.added ? "added" : "" },
    onclick: async (e) => {
      e.stopPropagation();
      if (item.added) return;
      add.disabled = true; add.textContent = "…";
      try {
        await api("/api/podcasts", { json: { link: item.url } });
        item.added = true; add.dataset.state = "added"; add.textContent = "✓ Added";
        toast(item.kind === "playlist" ? "Playlist added to your library" : "Video added to your YouTube list", 1800);
      } catch (err) { toast(err.message, 4000); add.textContent = "+ Add"; }
      add.disabled = false;
    } }, item.added ? "✓ Added" : "+ Add");
  const openChannel = (e) => { e.stopPropagation(); if (item.channel_id) location.hash = `#/yt-channel/${item.channel_id}`; };
  const meta = item.kind === "video" ? [item.duration ? fmtTime(item.duration) : "", item.views ? `${compact.format(item.views)} views` : ""]
    : item.kind === "playlist" ? ["Playlist"] : ["Channel"];
  return h("div", { class: `yt-row yt-${item.kind}`, onclick: item.kind === "channel" ? openChannel : null },
    item.thumb ? h("img", { class: item.kind === "channel" ? "yt-avatar" : "yt-thumb", src: item.thumb, alt: "", loading: "lazy" })
      : h("div", { class: item.kind === "channel" ? "yt-avatar" : "yt-thumb" }),
    h("div", { class: "yt-info" },
      h("div", { class: "yt-title" }, item.title),
      item.kind !== "channel" && item.channel ? h("button", { class: "yt-channel", onclick: openChannel }, item.channel) : null,
      h("div", { class: "yt-meta" }, meta.filter(Boolean).join(" · "))),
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
    box.replaceChildren(...(items.length ? items.map(ytRow) : [h("p", { class: "empty" }, "Nothing found.")]));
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
    ytFill(results, async () => (await api(`/api/yt/search?q=${encodeURIComponent(q)}&kind=${kind}`)).items);
  };
  const form = h("form", { class: "yt-search", onsubmit: (e) => { e.preventDefault(); run(); } }, input);
  const tabs = ytTabs([["videos", "Videos"], ["playlists", "Playlists"], ["channels", "Channels"]], kind,
    (id) => { kind = id; store.set("ytKind", id); run(); });
  view.append(settingsHeader("YouTube", "#/"), h("div", { class: "page" }, form, h("div", { class: "lib-bar" }, tabs), results));
  if (input.value) run(); else input.focus();
}

async function ytChannelPage(channelId) {
  document.title = "Channel";
  let tab = store.get("ytChannelTab", "playlists");
  const results = h("div", { class: "yt-list" });
  const head = h("div", { class: "yt-channel-head" });
  const load = () => ytFill(results, async () => {
    const d = await api(`/api/yt/channel/${encodeURIComponent(channelId)}?tab=${tab}`);
    document.title = d.title;
    head.replaceChildren(d.thumb ? h("img", { class: "yt-avatar", src: d.thumb, alt: "" }) : h("div", { class: "yt-avatar" }), h("div", { class: "yt-channel-name" }, d.title));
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
    h("div", { class: "list" }, row("Translate into", lang), row("Model", model, "Any OpenRouter model")),
    h("p", { class: "hint" }, "Tap the translate icon on a line of a transcript. Uses your OpenRouter key; a line costs a tiny fraction of a cent."));
}

// ---------------------------------------------------------------- immersion stats
const fmtSpan = (sec) => {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

async function statsPage() {
  document.title = "Stats";
  const st = await api("/api/stats");
  const TABS = { day: ["Day", "Today", "yesterday"], week: ["Week", "This week", "last week"],
                 month: ["Month", "This month", "last month"], year: ["Year", "This year", "last year"] };
  let tab = store.get("statsTab", "week");
  if (!TABS[tab]) tab = "week";
  const body = h("div");

  const periodName = (start, kind) => {
    const d = new Date(start + "T12:00");
    if (kind === "day") return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
    if (kind === "week") return "Week of " + d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
    if (kind === "month") return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    return String(d.getFullYear());
  };
  const shortName = (start, kind) => {
    const d = new Date(start + "T12:00");
    if (kind === "day") return d.toLocaleDateString(undefined, { weekday: "narrow" });
    if (kind === "week") return d.toLocaleDateString(undefined, { day: "numeric", month: "numeric" });
    if (kind === "month") return d.toLocaleDateString(undefined, { month: "narrow" });
    return String(d.getFullYear()).slice(2);
  };
  const split = (p) => [p.video >= 60 ? `Videos ${fmtSpan(p.video)}` : "", p.seconds - p.video - (p.mikan || 0) >= 60 ? `Podcasts ${fmtSpan(p.seconds - p.video - (p.mikan || 0))}` : "",
    p.mikan >= 60 ? `YouTube (Mikan) ${fmtSpan(p.mikan)}` : ""].filter(Boolean).join(" · ");
  const tile = (label, value, sub) => h("div", { class: "st-tile" },
    h("div", { class: "st-label" }, label), h("div", { class: "st-value" }, value), sub ? h("div", { class: "st-sub" }, sub) : null);

  const render = () => {
    const [, current, previous] = TABS[tab];
    const { periods, top } = st.tabs[tab];
    const now = periods[periods.length - 1], before = periods[periods.length - 2];
    const delta = before && before.seconds >= 60 ? Math.round((now.seconds / before.seconds - 1) * 100) : null;

    // Evolution: one bar per period (14 days, 12 weeks, 12 months, 5 years). Tap a bar for its details.
    const max = Math.max(60, ...periods.map((p) => p.seconds));
    const tip = h("div", { class: "st-tip" });
    const showTip = (p) => {
      tip.textContent = `${periodName(p.start, tab)} · ${fmtSpan(p.seconds)}` +
        [p.lookups ? `${p.lookups} lookups` : "", p.cards ? `${p.cards} cards` : ""].filter(Boolean).map((x) => " · " + x).join("");
    };
    const bars = h("div", { class: "st-bars", role: "img", "aria-label": `Immersion time per ${tab}` }, ...periods.map((p, i) => {
      const bar = h("button", { class: "st-bar" + (i === periods.length - 1 ? " today sel" : ""), "aria-label": `${periodName(p.start, tab)}: ${fmtSpan(p.seconds)}`,
        onclick: () => { bars.querySelectorAll(".st-bar.sel").forEach((x) => x.classList.remove("sel")); bar.classList.add("sel"); showTip(p); } },
        h("span", { class: "st-fill", style: `height:${p.seconds ? Math.max(3, (p.seconds / max) * 100) : 0}%` }));
      return bar;
    }));
    showTip(now);
    const xlabels = h("div", { class: "st-xlabels-all" }, ...periods.map((p) => h("span", {}, shortName(p.start, tab))));

    body.replaceChildren(...[
      h("div", { class: "st-card st-hero" },
        h("div", { class: "st-label" }, current),
        h("div", { class: "st-big" }, fmtSpan(now.seconds)),
        h("div", { class: "st-sub" }, [delta === null ? "" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}% vs ${previous}`, split(now)].filter(Boolean).join(" · ") || "No immersion yet"),
        h("div", { class: "st-row3" }, ...[["Lookups", now.lookups], ["Words", now.words], ["Anki cards", now.cards]].map(([l, v]) =>
          h("div", {}, h("div", { class: "st-num" }, String(v)), h("div", { class: "st-label" }, l))))),
      h("div", { class: "st-card" },
        h("div", { class: "st-card-head" }, h("div", { class: "st-card-title" }, "Evolution"), h("div", { class: "st-axis" }, `max ${fmtSpan(max)}`)),
        bars, xlabels, tip),
      top.length ? h("div", { class: "st-card" }, h("div", { class: "st-card-title" }, `Most played · ${current.toLowerCase()}`),
        ...top.map((t) => h("button", { class: "st-top", onclick: () => (location.hash = `#/episode/${t.id}`) },
          h("div", { class: "st-top-main" }, h("div", { class: "st-top-title" }, t.title), h("div", { class: "st-sub" }, t.show)),
          h("div", { class: "st-top-time" }, fmtSpan(t.s))))) : null].filter(Boolean));
  };

  // Activity heatmap (like Mikan): 26 weeks, one column per week, Monday at the top.
  // One hue, darker = more time; levels are quarters of the best day.
  const hmMax = Math.max(1, ...st.heatmap.map((d) => d.seconds));
  const hmTip = h("div", { class: "st-tip" }, "Tap a day");
  const level = (s) => (s < 60 ? 0 : Math.min(4, Math.ceil((s / hmMax) * 4)));
  const grid = h("div", { class: "st-heat", role: "img", "aria-label": "Activity heatmap, last 26 weeks" },
    ...st.heatmap.map((d) => h("button", { class: `st-cell l${level(d.seconds)}`, "aria-label": `${d.day}: ${fmtSpan(d.seconds)}`,
      onclick: (e) => {
        grid.querySelectorAll(".st-cell.sel").forEach((x) => x.classList.remove("sel")); e.currentTarget.classList.add("sel");
        hmTip.textContent = `${new Date(d.day + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · ${fmtSpan(d.seconds)}`;
      } })));
  const legend = h("div", { class: "st-legend" }, "Less", ...[0, 1, 2, 3, 4].map((l) => h("span", { class: `st-cell l${l}` })), "More");

  const tabs = h("div", { class: "lib-tabs st-tabs" }, ...Object.entries(TABS).map(([id, [label]]) => h("button", { class: id === tab ? "on" : "",
    onclick: (e) => { tab = id; store.set("statsTab", id); e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget)); render(); } }, label)));
  render();

  view.append(settingsHeader("Stats", "#/"), h("div", { class: "page st-page" },
    tabs, body,
    h("div", { class: "st-tiles" },
      tile("Streak", `${st.streak} ${st.streak === 1 ? "day" : "days"}`, "In a row, 1 min or more"),
      tile("All time", fmtSpan(st.total), `Since ${new Date(st.since + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`),
      tile("Daily average", fmtSpan(st.avg_day)),
      tile("Monthly average", fmtSpan(st.avg_month))),
    h("div", { class: "st-card" }, h("div", { class: "st-card-head" }, h("div", { class: "st-card-title" }, "Activity"), legend), grid, hmTip),
    st.mikan ? h("p", { class: "hint" }, "Includes the time watched on YouTube in your browser, imported from the Mikan extension.") : null));
}

async function settingsPage() {
  document.title = "Settings";
  const [list, st, prefs] = await Promise.all([loadDictionaries(), api("/api/status"), api("/api/settings")]);
  let order = list.map((d) => ({ ...d }));
  const box = h("div", { class: "list" });

  const save = async () => {
    await api("/api/dictionaries", { method: "PUT", json: order.map((d) => ({ id: d.id, enabled: !!d.enabled })) });
    await loadDictionaries();
  };
  const render = () => {
    box.replaceChildren(...order.map((d, i) => {
      let confirmDel = false;
      const del = iconBtn("trash", "Delete", async () => {
        if (!confirmDel) { confirmDel = true; del.classList.add("toggle-on"); toast("Tap again to delete permanently", 2500); return; }
        order = (await api(`/api/dictionaries/${d.id}`, { method: "DELETE" })).map((x) => ({ ...x }));
        await loadDictionaries(); render();
      });
      const sw = h("input", { type: "checkbox", "aria-label": "Enabled" });
      sw.checked = !!d.enabled;
      sw.onchange = async () => { d.enabled = sw.checked ? 1 : 0; render(); await save(); };
      return h("div", { class: `row ${d.enabled ? "" : "disabled"}` },
        h("div", { class: "r-main" }, h("div", { class: "r-title" }, d.title), h("div", { class: "r-sub" }, `${d.entries.toLocaleString()} entries`)),
        iconBtn("up", "Move up", async () => { if (!i) return; [order[i - 1], order[i]] = [order[i], order[i - 1]]; render(); await save(); }),
        iconBtn("down", "Move down", async () => { if (i === order.length - 1) return; [order[i + 1], order[i]] = [order[i], order[i + 1]]; render(); await save(); }),
        h("label", { class: "switch" }, sw),
        del);
    }));
  };
  render();

  const file = h("input", { type: "file", accept: ".zip,application/zip", hidden: true });
  const importBtn = h("button", { class: "btn secondary", onclick: () => file.click() }, "Import a dictionary (.zip)");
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
    h("header", { class: "topbar" },
      iconBtn("back", "Back", () => (location.hash = "#/")),
      h("div", { class: "title-sm" }, h("div", { class: "t1" }, "Settings")),
      h("span", { style: "width:40px" })),
    h("div", { class: "page" },
      h("div", { class: "section-title" }, "Dictionaries"),
      box,
      h("p", { class: "hint" }, "Definitions are shown in this order. Supported format: Yomitan vocabulary dictionaries (.zip)."),
      importBtn, file, importMsg,
      h("div", { class: "section-title" }, "Transcription"),
      transcriptionSettings(prefs),
      h("div", { class: "section-title" }, "Translation"),
      translationSettings(prefs),
      h("div", { class: "section-title" }, "Anki"),
      h("div", { class: "list" }, navRow("Anki", "Connection, decks, note types and fields", "#/anki")),
      h("div", { class: "section-title" }, "Status"),
      h("div", { class: "list" },
        h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title" }, "Transcription (GPU)"), h("div", { class: "r-sub" }, st.worker ? "In use" : "Idle"))),
        h("div", { class: "row" }, h("div", { class: "r-main" }, h("div", { class: "r-title" }, "Queued Anki cards"), h("div", { class: "r-sub" }, st.anki_pending ? `${st.anki_pending} card(s), sent as soon as Anki is open on the computer` : "None"))))));
}

// ---------------------------------------------------------------- boot
const style = document.createElement("style");
style.textContent = "::highlight(lookup) { background-color: var(--match); }";
document.head.append(style);
loadDictionaries().catch(() => {});
route();
