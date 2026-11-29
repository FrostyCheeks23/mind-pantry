import { db } from "./db.js";

const VERSION = "0.3.1";

// ---------- Small helpers ----------

const $ = (s, el = document) => el.querySelector(s);

/** Build DOM safely: text always goes in as text, never as HTML. */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2200);
}

const KIND_ICON = { note: "📝", link: "🔗", photo: "🖼️", video: "🎬", voice: "🎙️", file: "📄" };

function when(ts) {
  const d = new Date(ts);
  const now = new Date();
  const mins = Math.round((now - d) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today ${time}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday ${time}`;
  const opts = { month: "short", day: "numeric" };
  if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString([], opts);
}

function sizeLabel(n) {
  if (!n && n !== 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;
const URL_RE_ALL = /\bhttps?:\/\/[^\s<>"']+/gi;

/** The link she actually saved (never a login page a site redirected us to). */
function linkOf(item) {
  return item.sourceUrl || item.url || "";
}
function openLink(url) {
  if (!url) return;
  const w = window.open(url, "_blank", "noopener");
  if (!w) location.href = url;
}
function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;

// ---------- Shelves, sections, her profile and what she's taught it ----------

const DEFAULT_SHELVES = [
  ["Ideas", "💡"], ["Recipes", "🍲"], ["Gifts", "🎁"], ["Home", "🏡"], ["Family", "👨‍👩‍👧"],
  ["Business", "💼"], ["Health", "🌿"], ["Travel", "✈️"], ["Shopping", "🛒"], ["Inspiration", "✨"],
  ["Learning", "📚"], ["Reminders", "⏰"],
];
const LIDS = ["#D9673E", "#8FA98A", "#F2B544", "#7C93B8", "#C98BB0", "#B5835A", "#6FAFA7", "#E08E79"];

let shelves = [];   // [{ name, emoji, color, note, sections: [{ name }], pinned }]
let items = [];
let profile = {};   // { name, about, setupDone }
let lessons = [];   // [{ t, from, to, at }]

function normShelf(s) {
  return {
    name: s.name, emoji: s.emoji || "🫙", color: s.color || "", note: s.note || "",
    sections: Array.isArray(s.sections) ? s.sections.map((x) => (typeof x === "string" ? { name: x } : x)).filter((x) => x && x.name) : [],
    pinned: !!s.pinned,
  };
}
function lidFor(name) {
  const sh = getShelf(name);
  if (sh && sh.color) return sh.color;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return LIDS[h % LIDS.length];
}
function getShelf(name) {
  return shelves.find((s) => s.name.toLowerCase() === (name || "").toLowerCase()) || null;
}
function shelfEmoji(name) { return getShelf(name)?.emoji || "🫙"; }
function shelfLabel(item) {
  return `${shelfEmoji(item.shelf)} ${item.shelf}${item.section ? " › " + item.section : ""}`;
}
async function saveShelves() { await db.setMeta("shelves", shelves); }
async function ensureShelf(name, emoji, note) {
  const clean = (name || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!clean) return "Ideas";
  const found = getShelf(clean);
  if (found) return found.name;
  shelves.push(normShelf({ name: clean, emoji: (emoji || "🫙").trim().slice(0, 4), note: note || "" }));
  await saveShelves();
  return clean;
}
/** Returns the section's real name inside the shelf, creating it if needed. Empty means "no section". */
async function ensureSection(shelfName, section) {
  const sh = getShelf(shelfName);
  const clean = (section || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!sh || !clean) return "";
  const found = sh.sections.find((x) => x.name.toLowerCase() === clean.toLowerCase());
  if (found) return found.name;
  sh.sections.push({ name: clean });
  await saveShelves();
  return clean;
}
function shelvesForAI(withCounts = false) {
  const counts = {};
  if (withCounts) for (const i of items) if (i.status === "done") counts[i.shelf] = (counts[i.shelf] || 0) + 1;
  return shelves.map((s) => ({
    name: s.name, note: s.note || "", sections: s.sections.map((x) => x.name),
    ...(withCounts ? { count: counts[s.name] || 0 } : {}),
  }));
}
async function saveProfile() { await db.setMeta("profile", profile); }
async function addLesson(item, from, to) {
  if (from === to) return;
  lessons.push({ t: item.title || (item.note || "").slice(0, 60), from, to, at: Date.now() });
  lessons = lessons.slice(-40);
  await db.setMeta("lessons", lessons);
}
function lessonLines() {
  return lessons.slice(-15).map((l) => `"${l.t}" was moved from ${l.from || "no shelf"} to ${l.to}`);
}
const placeLabel = (shelf, section) => (shelf ? shelf + (section ? " > " + section : "") : "");

// ---------- Passcode and the AI call ----------

const getKey = () => localStorage.getItem("mp_key") || "";

async function api(body, path = "/api/sort") {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-pantry-key": getKey() },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data };
}

// ---------- Media helpers ----------

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image")); };
    img.src = url;
  });
}

function drawScaled(source, w, h, max) {
  const scale = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
  return c;
}

async function imageToJpeg(blob, max, quality = 0.85) {
  const { img, url } = await loadImage(blob);
  try {
    return drawScaled(img, img.naturalWidth, img.naturalHeight, max).toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function videoFrame(blob, max = 960) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement("video");
    let done = false;
    const finish = (val) => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(val); };
    setTimeout(() => finish(null), 8000);
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    v.addEventListener("loadeddata", () => {
      try { v.currentTime = Math.min(1, (v.duration || 2) / 2); } catch { finish(null); }
    });
    v.addEventListener("seeked", () => {
      try { finish(drawScaled(v, v.videoWidth, v.videoHeight, max).toDataURL("image/jpeg", 0.8)); } catch { finish(null); }
    });
    v.addEventListener("error", () => finish(null));
    v.load();
  });
}

/** Several stills spread through a video, so Claude can read on-screen text like ingredients and steps. */
function videoFrames(blob, max = 768) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement("video");
    const frames = [];
    let done = false;
    const finish = () => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(frames); };
    setTimeout(finish, 25000);
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    v.addEventListener("loadeddata", async () => {
      const d = v.duration;
      if (!isFinite(d) || d <= 0) return finish();
      const count = d > 120 ? 8 : 6;
      for (let i = 0; i < count && !done; i++) {
        const t = Math.max(0, Math.min(d - 0.1, (d * (i + 0.5)) / count));
        await new Promise((res) => {
          const on = () => { v.removeEventListener("seeked", on); res(); };
          v.addEventListener("seeked", on);
          setTimeout(res, 3000);
          v.currentTime = t;
        });
        try { frames.push(drawScaled(v, v.videoWidth, v.videoHeight, max).toDataURL("image/jpeg", 0.72)); } catch {}
      }
      finish();
    }, { once: true });
    v.addEventListener("error", finish);
    v.load();
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function kindOf(file) {
  const t = (file.type || "").toLowerCase();
  if (t.startsWith("image/")) return "photo";
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "voice";
  return "file";
}

// ---------- Creating and sorting items ----------

async function createItem({ kind, note = "", url = "", file = null, created = 0, source = "" }) {
  const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random().toString(16).slice(2);
  const item = {
    id, created: created || Date.now(), updated: Date.now(), kind, note, url, sourceUrl: url, source,
    status: "pending", attempts: 0, title: "", shelf: "", tags: [], summary: "", extracted: "", todos: [],
  };
  if (file) {
    await db.putBlob(id, file);
    item.hasBlob = true;
    item.mime = file.type || "";
    item.fileName = file.name || "";
    item.size = file.size || 0;
    try {
      if (kind === "photo") item.thumb = await imageToJpeg(file, 420, 0.78);
      if (kind === "video") item.thumb = await videoFrame(file);
    } catch {}
  }
  await db.putItem(item);
  items.unshift(item);
  return item;
}

let sorting = false;

async function processQueue() {
  if (sorting || !getKey()) return;
  sorting = true;
  try {
    const queue = items
      .filter((i) => i.status === "pending" || (i.status === "error" && i.attempts < 4 && !i.authError))
      .sort((a, b) => a.created - b.created);
    for (const item of queue) {
      if (!navigator.onLine) break;
      await sortItem(item);
      refreshLive();
    }
  } finally {
    sorting = false;
  }
  maybeAutoTidy();
}

async function sortItem(item) {
  const body = {
    kind: item.kind,
    text: item.note || "",
    url: item.url || "",
    fileName: item.fileName || "",
    shelves: shelvesForAI(),
    profile: { about: profile.about || "" },
    lessons: lessonLines(),
    today: new Date().toISOString().slice(0, 10),
  };
  try {
    if (item.hasBlob) {
      const blob = await db.getBlob(item.id);
      if (blob && item.kind === "photo") {
        body.image = { mime: "image/jpeg", data: (await imageToJpeg(blob, 1568, 0.85)).split(",")[1] };
      } else if (item.kind === "video") {
        const frames = blob ? await videoFrames(blob) : [];
        if (frames.length) body.images = frames.map((f) => ({ mime: "image/jpeg", data: f.split(",")[1] }));
        else if (item.thumb) body.image = { mime: "image/jpeg", data: item.thumb.split(",")[1] };
      } else if (blob && /pdf/i.test(item.mime) && blob.size < 3.2 * 1024 * 1024) {
        body.pdf = { data: await blobToBase64(blob) };
      }
    }
  } catch {}

  let res;
  try {
    res = await api(body);
  } catch {
    return; // Offline or the network hiccuped: stays pending and tries again later.
  }
  if (res.ok && res.data.result) {
    const r = res.data.result;
    item.title = (r.title || "").trim();
    item.shelf = await ensureShelf(r.shelf, r.new_shelf_emoji);
    item.section = await ensureSection(item.shelf, r.section);
    item.tags = Array.isArray(r.tags) ? r.tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 8) : [];
    item.summary = (r.summary || "").trim();
    item.extracted = (r.extracted_text || "").trim();
    item.todos = Array.isArray(r.todos) ? r.todos.filter((t) => t && t.text) : [];
    if (res.data.link) item.link = res.data.link;
    item.status = "done";
    item.error = "";
    item.authError = false;
  } else {
    item.attempts = (item.attempts || 0) + 1;
    item.status = "error";
    item.authError = res.status === 401;
    item.error = res.data.error || "Couldn't sort this one";
  }
  item.updated = Date.now();
  await db.putItem(item);
}

// ---------- Views ----------

const view = () => $("#view");
let liveRefresher = null;
function refreshLive() { if (liveRefresher) liveRefresher(); }

function setTab(name) {
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("on", a.dataset.tab === name));
  $("#tabs").classList.toggle("hidden", name === "lock");
}

function itemRow(item) {
  let thumb;
  const pic = item.thumb || item.link?.image;
  const k = `thumb k-${item.kind || "note"}`;
  if (pic) {
    thumb = h("div", { class: k }, h("img", { src: pic, alt: "", loading: "lazy", onerror: (e) => { e.target.replaceWith(KIND_ICON[item.kind] || "📝"); } }));
  } else {
    thumb = h("div", { class: k }, KIND_ICON[item.kind] || "📝");
  }
  const title = item.title || (item.note || item.fileName || item.url || "Something you dumped").slice(0, 80);
  const sub = item.summary || item.note || item.link?.description || "";
  let pill;
  if (item.status === "done") pill = h("span", { class: "pill shelf" }, shelfLabel(item));
  else if (item.status === "pending") pill = h("span", { class: "pill busy dots" }, "Sorting");
  else pill = h("span", { class: "pill err" }, item.authError ? "Passcode needed" : "Will retry");
  const url = linkOf(item);
  return h("a", { class: "item", href: `#/item/${item.id}` },
    thumb,
    h("div", { class: "grow" },
      h("div", { class: "top" }, h("div", { class: "t" }, title), h("span", { class: "when" }, when(item.created))),
      sub ? h("div", { class: "s" }, sub) : null,
      h("div", { class: "meta" }, pill)
    ),
    url ? h("button", {
      class: "open-link", "aria-label": "Open the link",
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); openLink(url); },
    }, "↗") : null
  );
}

// ----- Lock (passcode) -----

function renderLock() {
  setTab("lock");
  const input = h("input", { type: "password", inputmode: "text", placeholder: "Passcode", autocomplete: "current-password" });
  const err = h("p", { class: "err" });
  const go = h("button", { class: "big-btn", type: "submit" }, "Open my pantry");
  const form = h("form", {
    class: "lock",
    onsubmit: async (e) => {
      e.preventDefault();
      const key = input.value.trim();
      if (!key) { err.textContent = "Enter the passcode first."; return; }
      go.disabled = true; err.textContent = "";
      localStorage.setItem("mp_key", key);
      try {
        const res = await api({ ping: true });
        if (res.ok) {
          items.forEach((i) => { if (i.authError) { i.authError = false; i.attempts = 0; i.status = "pending"; } });
          location.hash = profile.setupDone ? "#/" : "#/setup";
          route();
          pullInbox();
          processQueue();
          return;
        }
        localStorage.removeItem("mp_key");
        err.textContent = res.status === 401 ? "That passcode didn't work. Try again." : "Couldn't check it right now. Try again.";
      } catch {
        localStorage.removeItem("mp_key");
        err.textContent = "You're offline. Connect to the internet the first time.";
      }
      go.disabled = false;
    },
  },
    h("img", { src: "/icons/apple-touch-icon.png", alt: "" }),
    h("h1", {}, "Mind Pantry"),
    h("p", { class: "sub" }, "Dump anything in. It gets sorted onto shelves and stays findable forever."),
    input, err, go
  );
  view().replaceChildren(form);
  setTimeout(() => input.focus(), 300);
}

// ----- Dump -----

let staged = [];
let draft = "";

function greeting() {
  const hr = new Date().getHours();
  const hi = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  return profile.name ? `${hi}, ${profile.name}` : hi;
}

async function renderDump() {
  setTab("dump");
  const banners = [];
  if (isIOS && !standalone && !localStorage.getItem("mp_hide_install")) {
    banners.push(h("div", { class: "banner" },
      h("b", {}, "Put Mind Pantry on your Home Screen"),
      "In Safari, tap the Share button (the square with an arrow), then “Add to Home Screen”. It opens like a regular app and keeps your pantry safe.",
      h("div", {}, h("button", { class: "btn", onclick: (e) => { localStorage.setItem("mp_hide_install", "1"); e.target.closest(".banner").remove(); } }, "Got it"))
    ));
  }
  const lastBackup = Number(localStorage.getItem("mp_last_backup") || 0);
  if (items.length >= 5 && Date.now() - lastBackup > 30 * 86400000) {
    banners.push(h("div", { class: "banner" },
      h("b", {}, lastBackup ? "Time for a backup" : "Back up your pantry"),
      "Your pantry lives only on this phone. A quick backup to iCloud Drive keeps it safe if the phone is ever lost.",
      h("div", {}, h("button", { class: "btn primary", onclick: exportBackup }, "Back up now"))
    ));
  }

  const ta = h("textarea", {
    placeholder: "What's on your mind? Type, paste a link, or tap a button below…",
    value: draft,
    oninput: (e) => { draft = e.target.value; autosize(e.target); updateBtn(); },
  });
  const tray = h("div", { class: "tray" });
  const btn = h("button", { class: "big-btn", onclick: dumpIt }, "Put it in the pantry");
  const updateBtn = () => { btn.disabled = !draft.trim() && staged.length === 0; };

  const picker = (accept, capture) => {
    const inp = h("input", { type: "file", accept, multiple: true, class: "hidden" });
    if (capture) inp.setAttribute("capture", capture);
    inp.addEventListener("change", async () => {
      for (const f of inp.files) {
        const kind = kindOf(f);
        let preview = null;
        try {
          if (kind === "photo") preview = await imageToJpeg(f, 200, 0.7);
          else if (kind === "video") preview = await videoFrame(f, 200);
        } catch {}
        staged.push({ file: f, kind, preview });
      }
      drawTray(); updateBtn();
    });
    document.body.append(inp);
    inp.click();
    setTimeout(() => inp.remove(), 60000);
  };

  function drawTray() {
    tray.replaceChildren(...staged.map((s, i) =>
      h("div", { class: "chip-att" },
        s.preview ? h("img", { src: s.preview, alt: "" }) : KIND_ICON[s.kind],
        s.kind === "file" ? h("span", { class: "nm" }, s.file.name) : null,
        h("button", { class: "x", "aria-label": "Remove", onclick: () => { staged.splice(i, 1); drawTray(); updateBtn(); } }, "✕")
      )
    ));
  }

  async function dumpIt() {
    const text = draft.trim();
    if (!text && !staged.length) return;
    btn.disabled = true;
    const url = (text.match(URL_RE) || [""])[0];
    if (staged.length) {
      for (const s of staged) await createItem({ kind: s.kind, note: text, url, file: s.file });
    } else {
      const onlyLink = url && text.replace(url, "").trim().length < 3;
      await createItem({ kind: onlyLink ? "link" : "note", note: onlyLink ? "" : text, url });
    }
    const n = staged.length || 1;
    staged = []; draft = "";
    ta.value = ""; autosize(ta); drawTray(); updateBtn();
    toast(n > 1 ? `${n} things in the pantry ✓` : "In the pantry ✓");
    drawRecent();
    processQueue();
  }

  const recent = h("div", { class: "list" });
  function drawRecent() {
    const latest = items.slice(0, 12);
    recent.replaceChildren(...(latest.length ? latest.map(itemRow) : [
      h("div", { class: "empty" }, h("div", { class: "e" }, "🫙"), "Your pantry is empty. Dump your first idea above."),
    ]));
  }
  liveRefresher = drawRecent;

  const tools = h("div", { class: "tools" },
    h("button", { class: "tool", onclick: () => picker("image/*,video/*") }, h("span", { class: "ico" }, "📷"), "Photo"),
    h("button", { class: "tool", onclick: () => openRecorder() }, h("span", { class: "ico" }, "🎙️"), "Voice"),
    h("button", {
      class: "tool",
      onclick: async () => {
        try {
          const t = await navigator.clipboard.readText();
          if (!t) throw new Error("empty");
          draft = (draft ? draft + "\n" : "") + t;
          ta.value = draft; autosize(ta); updateBtn();
        } catch {
          toast("Press and hold in the box, then tap Paste");
          ta.focus();
        }
      },
    }, h("span", { class: "ico" }, "📋"), "Paste"),
    h("button", { class: "tool", onclick: () => picker("*/*") }, h("span", { class: "ico" }, "📎"), "File")
  );

  const tidyCard = tidyBanner();
  if (tidyCard) banners.unshift(tidyCard);
  view().replaceChildren(
    ...banners,
    h("h1", {}, greeting()),
    h("p", { class: "sub" }, "Dump it here. I'll sort it onto the right shelf."),
    h("div", { class: "card dump" }, ta, tray, tools),
    btn,
    h("div", { class: "label" }, "Just dumped"),
    recent
  );
  drawTray(); drawRecent(); updateBtn(); autosize(ta);
}

function autosize(ta) {
  ta.style.height = "auto";
  ta.style.height = Math.max(120, ta.scrollHeight) + "px";
}

// ----- Voice recorder -----

function openSheet(...content) {
  const root = $("#sheet-root");
  const close = () => root.replaceChildren();
  const sheet = h("div", { class: "sheet", role: "dialog" }, h("div", { class: "grabber" }), ...content);
  root.replaceChildren(h("div", { class: "scrim", onclick: () => sheet.dispatchEvent(new Event("dismiss")) }), sheet);
  return { sheet, close };
}

async function openRecorder() {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const live = h("textarea", { class: "live", rows: 4, placeholder: Rec ? "Start talking. Your words show up here." : "Talk now. You can also tap here and use the 🎤 on your keyboard to type by voice." });
  const timer = h("div", { class: "timer" }, "0:00");
  const tip = h("p", { class: "tip" }, "Recording…");
  let recorder = null, stream = null, chunks = [], recog = null, recording = true, finalText = "";
  const started = Date.now();
  const tick = setInterval(() => {
    const s = Math.floor((Date.now() - started) / 1000);
    timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }, 500);

  const stopAll = () => {
    recording = false;
    clearInterval(tick);
    try { recog && recog.stop(); } catch {}
    try { recorder && recorder.state !== "inactive" && recorder.stop(); } catch {}
    setTimeout(() => stream && stream.getTracks().forEach((t) => t.stop()), 300);
  };

  const save = async () => {
    const text = live.value.trim();
    const blob = await new Promise((resolve) => {
      if (!recorder || recorder.state === "inactive") return resolve(chunks.length ? new Blob(chunks, { type: chunks[0].type }) : null);
      recorder.addEventListener("stop", () => resolve(chunks.length ? new Blob(chunks, { type: recorder.mimeType || chunks[0].type }) : null), { once: true });
      stopAll();
    });
    stopAll();
    if (!text && !blob) { close(); return; }
    let file = null;
    if (blob && blob.size > 0) {
      const ext = /mp4|aac|m4a/.test(blob.type) ? "m4a" : /webm/.test(blob.type) ? "webm" : "audio";
      file = new File([blob], `voice-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.${ext}`, { type: blob.type || "audio/mp4" });
    }
    if (file) await createItem({ kind: "voice", note: text, file });
    else await createItem({ kind: "note", note: text });
    close();
    toast("In the pantry ✓");
    refreshLive();
    processQueue();
  };

  const { sheet, close } = openSheet(
    h("h2", {}, "Voice note"),
    h("button", { class: "mic", "aria-label": "Stop and save", onclick: save }, "🎙️"),
    timer, tip, live,
    h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => { stopAll(); close(); } }, "Cancel"),
      h("button", { class: "btn primary", onclick: save }, "Save")
    )
  );
  sheet.classList.add("voice-sheet");
  sheet.addEventListener("dismiss", () => { stopAll(); close(); });

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ["audio/mp4", "audio/aac", "audio/webm"].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    recorder.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
    recorder.start(1000);
  } catch {
    tip.textContent = "The microphone isn't available. You can still type, or use the 🎤 on your keyboard.";
  }

  if (Rec) {
    const start = () => {
      recog = new Rec();
      recog.lang = navigator.language || "en-US";
      recog.continuous = true;
      recog.interimResults = true;
      recog.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript.trim() + " ";
          else interim += r[0].transcript;
        }
        live.value = (finalText + interim).trim();
      };
      recog.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") {
          tip.textContent = "Recording audio. Live words aren't available here, so tap the box and use the 🎤 on your keyboard if you want text too.";
        }
      };
      recog.onend = () => { if (recording) { finalText = live.value.trim() + " "; try { start(); } catch {} } };
      try { recog.start(); } catch {}
    };
    start();
  }
}

// ----- Pantry (shelves and search) -----

function searchItems(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return items
    .map((i) => {
      const hay = [i.title, i.note, i.summary, i.extracted, i.shelf, (i.tags || []).join(" "), i.fileName, i.url, i.sourceUrl,
        i.link?.title, i.link?.description, (i.todos || []).map((t) => t.text).join(" ")].join(" ").toLowerCase();
      if (!words.every((w) => hay.includes(w))) return null;
      let score = 0;
      for (const w of words) {
        if ((i.title || "").toLowerCase().includes(w)) score += 5;
        if ((i.tags || []).some((t) => t.includes(w))) score += 3;
        score += 1;
      }
      return { i, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || b.i.created - a.i.created)
    .map((x) => x.i);
}

let lastQuery = "";

function renderPantry() {
  setTab("pantry");
  const counts = {};
  for (const i of items) if (i.status === "done" && i.shelf) counts[i.shelf] = (counts[i.shelf] || 0) + 1;
  const used = shelves
    .filter((s) => counts[s.name] || s.pinned)
    .sort((a, b) => (b.pinned - a.pinned) || ((counts[b.name] || 0) - (counts[a.name] || 0)));
  const empty = shelves.filter((s) => !counts[s.name] && !s.pinned);
  const waiting = items.filter((i) => i.status !== "done").length;

  const results = h("div", { class: "list" });
  const body = h("div", {});
  const input = h("input", {
    type: "search", placeholder: "Search everything", value: lastQuery, enterkeyhint: "search",
    oninput: (e) => { lastQuery = e.target.value; draw(); },
  });

  function draw() {
    const q = lastQuery.trim();
    if (q) {
      const found = searchItems(q);
      results.replaceChildren(
        h("div", { class: "label" }, found.length ? `${found.length} found` : "Nothing found"),
        ...(found.length ? found.slice(0, 100).map(itemRow) : [h("div", { class: "empty" }, "Try a different word, like a person, food, place or shelf.")])
      );
      body.classList.add("hidden");
      results.classList.remove("hidden");
    } else {
      body.classList.remove("hidden");
      results.classList.add("hidden");
    }
  }

  const jar = (s) => h("a", { class: "jar", href: `#/shelf/${encodeURIComponent(s.name)}`, style: `--lid:${lidFor(s.name)}` },
    s.pinned ? h("span", { class: "pin", "aria-label": "Pinned" }, "📌") : null,
    h("div", { class: "e" }, s.emoji),
    h("div", { class: "n" }, s.name),
    h("div", { class: "c" }, counts[s.name] ? `${counts[s.name]} ${counts[s.name] === 1 ? "thing" : "things"}` : "Empty so far")
  );
  body.append(
    h("div", { class: "label" }, "Shelves"),
    items.length || used.length
      ? h("div", { class: "shelves" },
          h("a", { class: "jar", href: "#/shelf/*", style: "--lid: var(--ink)" },
            h("div", { class: "e" }, "🗂️"), h("div", { class: "n" }, "Everything"), h("div", { class: "c" }, `${items.length} total`)),
          ...used.map(jar),
          waiting ? h("a", { class: "jar", href: "#/shelf/~", style: "--lid: var(--honey)" },
            h("div", { class: "e" }, "⏳"), h("div", { class: "n" }, "Still sorting"), h("div", { class: "c" }, `${waiting} waiting`)) : null
        )
      : h("div", { class: "empty" }, h("div", { class: "e" }, "🫙"), "Nothing on the shelves yet."),
    empty.length ? h("details", { class: "more", style: "margin-top:18px" },
      h("summary", {}, `${empty.length} empty ${empty.length === 1 ? "shelf" : "shelves"} ›`),
      h("div", { class: "shelves", style: "margin-top:12px" }, ...empty.map(jar))) : null,
    h("button", { class: "btn", style: "width:100%; margin-top:18px", onclick: () => editShelf(null) }, "＋ New shelf")
  );

  liveRefresher = () => { if (location.hash.startsWith("#/pantry")) renderPantry(); };
  const tidyCard = tidyBanner();
  view().replaceChildren(
    ...(tidyCard ? [tidyCard] : []),
    h("h1", {}, "Pantry"),
    h("p", { class: "sub" }, `${items.length} ${items.length === 1 ? "thing" : "things"} on ${Object.keys(counts).length} ${Object.keys(counts).length === 1 ? "shelf" : "shelves"}`),
    h("label", { class: "search" }, h("span", { "aria-hidden": "true" }, "🔍"), input),
    results, body
  );
  draw();
}

let shelfFilter = "";

function renderShelf(name) {
  setTab("pantry");
  let list, title, emoji, shelf = null;
  if (name === "*") { list = items; title = "Everything"; emoji = "🗂️"; }
  else if (name === "~") { list = items.filter((i) => i.status !== "done"); title = "Still sorting"; emoji = "⏳"; }
  else {
    shelf = getShelf(name);
    list = items.filter((i) => i.status === "done" && i.shelf === name);
    title = name; emoji = shelfEmoji(name);
  }
  const parts = [
    h("div", { class: "row" },
      h("button", { class: "back grow", style: "text-align:left", onclick: () => (location.hash = "#/pantry") }, "‹ Pantry"),
      shelf ? h("button", { class: "back", onclick: () => editShelf(shelf) }, "Edit") : null),
    h("h1", {}, `${emoji} ${title}`),
  ];
  if (shelf && shelf.note) parts.push(h("p", { class: "sub", style: "margin-bottom:6px" }, shelf.note));

  // Section drawers
  let shown = list;
  if (shelf && shelf.sections.length) {
    const secCounts = {};
    for (const i of list) if (i.section) secCounts[i.section] = (secCounts[i.section] || 0) + 1;
    const loose = list.filter((i) => !i.section).length;
    if (shelfFilter && shelfFilter !== "__loose" && !shelf.sections.some((x) => x.name === shelfFilter)) shelfFilter = "";
    const chip = (label, value, n) => h("button", {
      class: "drawer" + (shelfFilter === value ? " on" : ""),
      onclick: () => { shelfFilter = value; renderShelf(name); },
    }, label, n != null ? h("span", { class: "n" }, String(n)) : null);
    parts.push(h("div", { class: "drawers" },
      chip("All", "", list.length),
      ...shelf.sections.filter((x) => secCounts[x.name]).map((x) => chip(x.name, x.name, secCounts[x.name])),
      loose && Object.keys(secCounts).length ? chip("Other", "__loose", loose) : null
    ));
    if (shelfFilter === "__loose") shown = list.filter((i) => !i.section);
    else if (shelfFilter) shown = list.filter((i) => i.section === shelfFilter);
  }
  parts.push(h("p", { class: "sub" }, `${shown.length} ${shown.length === 1 ? "thing" : "things"}`));
  parts.push(h("div", { class: "list" }, ...(shown.length ? shown.map(itemRow) : [h("div", { class: "empty" }, "Nothing here right now.")])));

  liveRefresher = () => renderShelf(name);
  view().replaceChildren(...parts);
}

/** Edit (or create, when shelf is null) a shelf: name, emoji, color, her note, sections, pin. */
function editShelf(shelf) {
  const isNew = !shelf;
  const draftShelf = normShelf(shelf || { name: "", emoji: "🫙" });
  const nameIn = h("input", { type: "text", value: draftShelf.name, placeholder: "Shelf name" });
  const emojiIn = h("input", { type: "text", value: draftShelf.emoji, class: "emoji-in", "aria-label": "Emoji" });
  const noteIn = h("textarea", { value: draftShelf.note, placeholder: "What goes here, in your words. Example: recipes from Grandma and church potlucks" });
  let color = draftShelf.color || lidFor(draftShelf.name || "x");
  const swatches = h("div", { class: "swatches" });
  const drawSw = () => swatches.replaceChildren(...LIDS.map((c) =>
    h("button", { class: "sw" + (c === color ? " on" : ""), style: `background:${c}`, "aria-label": "Color", onclick: () => { color = c; drawSw(); } })));
  drawSw();
  const secs = draftShelf.sections.map((x) => ({ old: x.name, name: x.name }));
  const secBox = h("div", {});
  const drawSecs = () => secBox.replaceChildren(
    ...secs.map((x, i) => h("div", { class: "row", style: "margin-top:8px" },
      h("input", { type: "text", value: x.name, class: "grow sec-in", oninput: (e) => { x.name = e.target.value; } }),
      h("button", { class: "x-btn", "aria-label": "Remove section", onclick: () => { secs.splice(i, 1); drawSecs(); } }, "✕"))),
    h("button", { class: "btn", style: "margin-top:10px; width:100%", onclick: () => { secs.push({ old: "", name: "" }); drawSecs(); } }, "＋ Add a section")
  );
  drawSecs();
  let pinned = draftShelf.pinned;
  const pinBtn = h("button", { class: "btn", onclick: () => { pinned = !pinned; pinBtn.textContent = pinned ? "📌 Pinned to the top" : "Pin to the top"; } },
    pinned ? "📌 Pinned to the top" : "Pin to the top");

  let closeSheet = () => {};
  const { sheet, close } = openSheet(
    h("div", { class: "sheet-head" },
      h("h2", {}, isNew ? "New shelf" : "Edit shelf"),
      h("button", { class: "link", onclick: () => closeSheet() }, "Cancel")),
    h("div", { class: "row" }, emojiIn, h("div", { class: "grow field", style: "margin:0" }, nameIn)),
    h("div", { class: "label" }, "Lid color"), swatches,
    h("div", { class: "label" }, "What goes here"),
    h("div", { class: "field", style: "margin-top:0" }, noteIn),
    h("p", { class: "sub", style: "font-size:13px; margin:6px 2px 0" }, "The sorter reads this, so the more it sounds like you, the better it files things."),
    h("div", { class: "label" }, "Sections"), secBox,
    h("div", { class: "actions" }, pinBtn),
    h("div", { class: "actions" },
      isNew ? null : h("button", { class: "btn danger", onclick: async () => {
        if (!confirm(`Delete the ${draftShelf.name} shelf? Its things will be sorted onto other shelves.`)) return;
        shelves = shelves.filter((x) => x.name !== shelf.name);
        await saveShelves();
        for (const i of items) if (i.shelf === shelf.name) { i.shelf = ""; i.section = ""; i.status = "pending"; i.attempts = 0; await db.putItem(i); }
        close(); toast("Shelf deleted. Re-sorting its things…");
        location.hash = "#/pantry"; route(); processQueue();
      } }, "Delete"),
      h("button", { class: "btn primary", onclick: async () => {
        const name = nameIn.value.trim().replace(/\s+/g, " ").slice(0, 40);
        if (!name) { toast("Give the shelf a name"); return; }
        if (getShelf(name) && (isNew || getShelf(name) !== shelf)) { toast("There's already a shelf with that name"); return; }
        const cleanSecs = secs.map((x) => ({ old: x.old, name: x.name.trim().slice(0, 40) })).filter((x) => x.name);
        const updated = normShelf({ name, emoji: emojiIn.value.trim() || "🫙", color, note: noteIn.value.trim(), sections: cleanSecs.map((x) => ({ name: x.name })), pinned });
        if (isNew) shelves.push(updated);
        else {
          const idx = shelves.indexOf(shelf);
          shelves[idx] = updated;
          const renames = {};
          for (const x of cleanSecs) if (x.old && x.old !== x.name) renames[x.old] = x.name;
          const kept = new Set(cleanSecs.map((x) => x.name));
          for (const i of items) {
            if (i.shelf !== shelf.name) continue;
            let changed = false;
            if (shelf.name !== name) { i.shelf = name; changed = true; }
            if (i.section && renames[i.section]) { i.section = renames[i.section]; changed = true; }
            if (i.section && !kept.has(i.section)) { i.section = ""; changed = true; }
            if (changed) await db.putItem(i);
          }
        }
        await saveShelves();
        close(); toast(isNew ? "Shelf added" : "Saved");
        location.hash = `#/shelf/${encodeURIComponent(name)}`;
        route();
      } }, isNew ? "Add shelf" : "Save")
    )
  );
  closeSheet = close;
  sheet.addEventListener("dismiss", close);
  if (isNew) setTimeout(() => nameIn.focus(), 300);
}

// ----- One item -----

const objectUrls = [];
function revokeUrls() { while (objectUrls.length) URL.revokeObjectURL(objectUrls.pop()); }

async function renderItem(id) {
  setTab("pantry");
  revokeUrls();
  const item = items.find((i) => i.id === id) || (await db.getItem(id));
  if (!item) { view().replaceChildren(h("div", { class: "empty" }, "That one isn't here anymore."), h("a", { href: "#/pantry" }, "Back to the pantry")); return; }

  const save = async () => { item.updated = Date.now(); await db.putItem(item); };
  const parts = [h("button", { class: "back", onclick: () => history.length > 1 ? history.back() : (location.hash = "#/pantry") }, "‹ Back")];

  // Media
  if (item.hasBlob) {
    const blob = await db.getBlob(item.id);
    if (blob) {
      const url = URL.createObjectURL(blob);
      objectUrls.push(url);
      if (item.kind === "photo") parts.push(h("div", { class: "media" }, h("img", { src: url, alt: item.title || "" })));
      else if (item.kind === "video") parts.push(h("div", { class: "media" }, h("video", { src: url, controls: true, playsInline: true, preload: "metadata" })));
      else if (item.kind === "voice") parts.push(h("div", { class: "card", style: "margin-top:10px" }, h("audio", { src: url, controls: true, preload: "metadata" })));
      else parts.push(h("a", { class: "card linkcard", href: url, download: item.fileName || "file", style: "margin-top:10px" },
        h("div", { class: "thumb" }, "📄"),
        h("div", { class: "grow" }, h("div", { class: "t", style: "font-weight:650" }, item.fileName || "File"), h("div", { class: "sub", style: "margin:0" }, `${sizeLabel(item.size)} · Tap to open`))));
    }
  }
  const url = linkOf(item);
  if (url) {
    const l = item.link || {};
    parts.push(h("a", {
      class: "card linkcard", href: url, target: "_blank", rel: "noopener", style: "margin-top:10px",
      onclick: (e) => { e.preventDefault(); openLink(url); },
    },
      l.image ? h("img", { src: l.image, alt: "", onerror: (e) => e.target.remove() }) : h("div", { class: "thumb" }, "🔗"),
      h("div", { class: "grow" },
        h("div", { style: "font-weight:650" }, l.title || url),
        h("div", { class: "sub", style: "margin:2px 0 0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap" }, hostOf(url)))));
    parts.push(h("button", { class: "big-btn", style: "margin-top:10px", onclick: () => openLink(url) }, `Open link ↗  ${hostOf(url)}`));
  }

  // Title
  const title = h("textarea", { class: "title-input", rows: 1, value: item.title || "", placeholder: item.status === "done" ? "Add a title" : "Sorting…" });
  title.addEventListener("input", () => { title.style.height = "auto"; title.style.height = title.scrollHeight + "px"; });
  title.addEventListener("change", () => { item.title = title.value.trim(); save(); });
  parts.push(h("div", { style: "margin-top:16px" }, title));
  setTimeout(() => { title.style.height = title.scrollHeight + "px"; }, 0);

  // Shelf and status
  const shelfSel = h("select", {},
    ...shelves.map((s) => h("option", { value: s.name, selected: s.name === item.shelf }, `${s.emoji} ${s.name}`)),
    h("option", { value: "__new" }, "＋ New shelf…")
  );
  if (!item.shelf) shelfSel.prepend(h("option", { value: "", selected: true }, item.status === "done" ? "Pick a shelf" : "Sorting…"));
  shelfSel.addEventListener("change", async () => {
    let v = shelfSel.value;
    if (v === "__new") {
      const name = prompt("Name the new shelf");
      if (!name) { shelfSel.value = item.shelf || ""; return; }
      v = await ensureShelf(name, "🫙");
    }
    const from = placeLabel(item.shelf, item.section);
    item.shelf = v;
    item.section = "";
    if (item.status !== "done") item.status = "done";
    await save();
    await addLesson(item, from, placeLabel(item.shelf, ""));
    toast(`Moved to ${v}. I'll remember that.`);
    renderItem(id);
  });
  const curShelf = getShelf(item.shelf);
  let secSel = null;
  if (curShelf && item.status === "done") {
    secSel = h("select", {},
      h("option", { value: "", selected: !item.section }, curShelf.sections.length ? "No section" : "No sections yet"),
      ...curShelf.sections.map((x) => h("option", { value: x.name, selected: x.name === item.section }, x.name)),
      h("option", { value: "__new" }, "＋ New section…")
    );
    secSel.addEventListener("change", async () => {
      let v = secSel.value;
      if (v === "__new") {
        const name = prompt(`New section in ${curShelf.name}`);
        if (!name) { secSel.value = item.section || ""; return; }
        v = await ensureSection(curShelf.name, name);
      }
      const from = placeLabel(item.shelf, item.section);
      item.section = v;
      await save();
      await addLesson(item, from, placeLabel(item.shelf, item.section));
      toast(v ? `Moved to ${v}. I'll remember that.` : "Took it out of the section");
      renderItem(id);
    });
  }
  parts.push(h("div", { class: "meta", style: "margin-top:10px" },
    h("span", { class: "pill" }, `${KIND_ICON[item.kind] || "📝"} ${when(item.created)}`),
    item.status === "pending" ? h("span", { class: "pill busy dots" }, "Sorting") : null,
    item.status === "error" ? h("span", { class: "pill err" }, item.error || "Couldn't sort") : null
  ));
  // Show them as tidy rows; the real pickers sit invisibly on top so tapping opens the phone's own picker.
  const pickRow = (label, value, placeholder, sel) => h("label", { class: "pick-row" },
    h("span", { class: "k" }, label),
    h("span", { class: "val" + (value ? "" : " placeholder") }, value || placeholder),
    h("span", { class: "chev", "aria-hidden": "true" }),
    sel
  );
  parts.push(h("div", { class: "card filed" },
    pickRow("Shelf", item.shelf ? `${shelfEmoji(item.shelf)}  ${item.shelf}` : "", item.status === "done" ? "Pick a shelf" : "Sorting…", shelfSel),
    secSel ? pickRow("Section", item.section || "", curShelf.sections.length ? "None" : "Add a section", secSel) : null
  ));

  if (item.summary) parts.push(h("div", { class: "field summary" }, item.summary));
  if (item.tags && item.tags.length) {
    parts.push(h("div", { class: "field tags" }, ...item.tags.map((t) =>
      h("a", { class: "tag", href: "#/pantry", onclick: () => { lastQuery = t; } }, `#${t}`))));
  }
  if (item.todos && item.todos.length) {
    parts.push(h("div", { class: "label" }, "To-dos"),
      h("div", { class: "card" }, ...item.todos.map((t) => h("div", { class: "row", style: "padding:4px 0" }, "☐", h("div", { class: "grow" }, t.text), t.due ? h("span", { class: "pill" }, t.due) : null))));
  }

  // Their words
  const note = h("textarea", { value: item.note || "", rows: 3, placeholder: item.kind === "voice" ? "What you said (add or fix words here)" : "Add a note" });
  const grow = () => { note.style.height = "auto"; note.style.height = Math.max(96, note.scrollHeight + 2) + "px"; };
  note.addEventListener("input", grow);
  note.addEventListener("change", () => { item.note = note.value; save(); });
  setTimeout(grow, 0);
  parts.push(h("div", { class: "label" }, item.kind === "voice" ? "What you said" : "Your note"), h("div", { class: "field", style: "margin-top:0" }, note));
  const noteLinks = [...new Set((item.note || "").match(URL_RE_ALL) || [])].filter((u) => u !== url);
  if (noteLinks.length) {
    parts.push(h("div", { class: "tags note-links" }, ...noteLinks.map((u) =>
      h("a", { class: "tag", href: u, onclick: (e) => { e.preventDefault(); openLink(u); } }, `↗ ${hostOf(u)}`))));
  }

  if (item.extracted) {
    parts.push(h("details", { class: "more" }, h("summary", {}, "What it says ›"), h("div", { class: "card pre", style: "margin-top:8px" }, item.extracted)));
  }

  parts.push(h("div", { class: "actions" },
    h("button", { class: "btn", onclick: async () => {
      item.status = "pending"; item.attempts = 0; item.authError = false; await save(); toast("Sorting it again…");
      renderItem(id); await processQueue(); renderItem(id);
    } }, "↻ Re-sort"),
    h("button", { class: "btn", onclick: () => shareItem(item) }, "Share"),
    h("button", { class: "btn danger", onclick: async () => {
      if (!confirm("Delete this from your pantry? This can't be undone.")) return;
      await db.deleteItem(item.id);
      if (item.hasBlob) await db.deleteBlob(item.id);
      items = items.filter((i) => i.id !== item.id);
      toast("Deleted");
      history.length > 1 ? history.back() : (location.hash = "#/pantry");
    } }, "Delete")
  ));

  liveRefresher = null;
  view().replaceChildren(...parts);
}

async function shareItem(item) {
  const text = [item.title, item.summary, item.note, item.url].filter(Boolean).join("\n\n");
  try {
    if (item.hasBlob) {
      const blob = await db.getBlob(item.id);
      const file = new File([blob], item.fileName || "pantry-item", { type: item.mime || blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
    }
    if (navigator.share) await navigator.share({ title: item.title || "Mind Pantry", text });
    else { await navigator.clipboard.writeText(text); toast("Copied"); }
  } catch {}
}

// ----- Curating: automatic tidy-ups (with undo) -----

let tidying = false;

/** Ask Claude for a careful tidy-up and apply it. Returns { summary, moved } or null. */
async function tidy() {
  if (tidying) return null;
  const list = items.filter((i) => i.status === "done").slice(0, 400);
  if (list.length < 3) return null;
  tidying = true;
  try {
    const res = await api({
      mode: "tidy",
      profile: { about: profile.about || "" },
      shelves: shelvesForAI(true),
      lessons: lessonLines(),
      items: list.map((i, idx) => ({ i: idx, t: i.title || (i.note || "").slice(0, 60), s: i.shelf, c: i.section || "", g: (i.tags || []).slice(0, 4) })),
    }, "/api/plan");
    if (!res.ok || !res.data.result) return null;
    const r = res.data.result;
    const snapshot = { shelves: JSON.parse(JSON.stringify(shelves)), moves: {} };
    for (const ns of r.new_shelves || []) {
      const name = await ensureShelf(ns.name, ns.emoji, ns.note);
      for (const sec of ns.sections || []) await ensureSection(name, sec);
    }
    for (const sec of r.new_sections || []) if (getShelf(sec.shelf)) await ensureSection(sec.shelf, sec.name);
    let moved = 0;
    for (const m of r.moves || []) {
      const it = list[m.i];
      const target = getShelf(m.shelf);
      if (!it || !target) continue;
      const section = m.section ? await ensureSection(target.name, m.section) : "";
      if (it.shelf === target.name && (it.section || "") === section) continue;
      snapshot.moves[it.id] = { shelf: it.shelf, section: it.section || "" };
      it.shelf = target.name;
      it.section = section;
      await db.putItem(it);
      moved++;
    }
    await saveShelves();
    const changed = moved || (r.new_sections || []).length || (r.new_shelves || []).length;
    await db.setMeta("lastTidy", { at: Date.now(), count: items.length, snapshot: changed ? snapshot : null });
    if (changed && r.summary) {
      localStorage.setItem("mp_tidy_notice", JSON.stringify({ summary: r.summary, moved, at: Date.now() }));
    }
    return { summary: r.summary || "", moved, changed };
  } catch {
    return null;
  } finally {
    tidying = false;
  }
}

/** Tidy on its own now and then: after a dozen new things, at most every two days. */
async function maybeAutoTidy() {
  if (!profile.setupDone || !navigator.onLine) return;
  const last = (await db.getMeta("lastTidy")) || { at: 0, count: 0 };
  const done = items.filter((i) => i.status === "done").length;
  if (done - (last.count || 0) >= 12 && Date.now() - (last.at || 0) > 2 * 86400000) {
    const r = await tidy();
    if (r && r.changed) refreshLive();
  }
}

async function undoTidy() {
  const last = await db.getMeta("lastTidy");
  if (!last || !last.snapshot) return;
  shelves = last.snapshot.shelves.map(normShelf);
  await saveShelves();
  for (const [id, place] of Object.entries(last.snapshot.moves)) {
    const it = items.find((i) => i.id === id);
    if (!it) continue;
    it.shelf = place.shelf;
    it.section = place.section;
    await db.putItem(it);
  }
  await db.setMeta("lastTidy", { ...last, snapshot: null });
  localStorage.removeItem("mp_tidy_notice");
  toast("Put everything back");
  route();
}

function tidyBanner() {
  let n = null;
  try { n = JSON.parse(localStorage.getItem("mp_tidy_notice") || "null"); } catch {}
  if (!n) return null;
  return h("div", { class: "banner tidy" },
    h("b", {}, "✨ I tidied your pantry"),
    n.summary,
    h("div", { class: "row", style: "gap:8px" },
      h("button", { class: "btn", onclick: undoTidy }, "Undo"),
      h("button", { class: "btn primary", onclick: (e) => { localStorage.removeItem("mp_tidy_notice"); e.target.closest(".banner").remove(); } }, "Nice")
    )
  );
}

// ----- Guided setup -----

const SETUP_PICKS = [
  "Recipes", "Gift ideas", "Home projects", "Decorating", "Garden", "Holidays", "Family memories",
  "Grandkids", "Travel", "Health", "Faith", "Crafts", "Business ideas", "Books & shows", "Quotes",
  "Shopping lists", "Events & parties", "Learning",
];
let setupState = { step: 1, name: "", picks: [], about: "", proposal: null };

function renderSetup() {
  setTab("lock");
  liveRefresher = null;
  const st = setupState;
  const wrap = (...kids) => view().replaceChildren(h("div", { class: "setup" }, ...kids));
  const dots = h("div", { class: "dots-row" }, ...[1, 2, 3].map((i) => h("span", { class: i === st.step ? "on" : "" })));

  if (st.step === 1) {
    const nameIn = h("input", { type: "text", value: st.name || profile.name || "Kara", autocomplete: "given-name", class: "big-in" });
    wrap(
      dots,
      h("img", { src: "/icons/apple-touch-icon.png", alt: "", class: "setup-icon" }),
      h("h1", {}, "Let's make this pantry yours"),
      h("p", { class: "sub" }, "Three quick questions and I'll set up shelves that fit how you think. You can change anything later."),
      h("div", { class: "label" }, "What should I call you?"),
      nameIn,
      h("button", { class: "big-btn", onclick: () => { st.name = nameIn.value.trim() || "Kara"; st.step = 2; renderSetup(); } }, "Next"),
      h("button", { class: "link-btn", onclick: skipSetup }, "Skip for now")
    );
    setTimeout(() => nameIn.select(), 300);
    return;
  }

  if (st.step === 2) {
    const chips = h("div", { class: "pick-grid" }, ...SETUP_PICKS.map((p) =>
      h("button", {
        class: "pick" + (st.picks.includes(p) ? " on" : ""),
        onclick: (e) => {
          st.picks = st.picks.includes(p) ? st.picks.filter((x) => x !== p) : [...st.picks, p];
          e.currentTarget.classList.toggle("on");
        },
      }, p)));
    const about = h("textarea", { value: st.about, placeholder: "Anything else? For example: Christmas baking, ideas for the lake cabin, my church group, gifts for the grandkids…" });
    const go = h("button", { class: "big-btn" }, "Build my shelves");
    go.onclick = async () => {
      st.about = about.value.trim();
      if (!st.picks.length && !st.about) { toast("Tap a few things or write a little first"); return; }
      go.disabled = true; go.textContent = "Building your shelves…"; go.classList.add("dots");
      try {
        const res = await api({
          mode: "setup", name: st.name, picks: st.picks, about: st.about,
          sampleTitles: items.filter((i) => i.title).slice(0, 60).map((i) => i.title),
        }, "/api/plan");
        if (!res.ok || !res.data.result) throw new Error(res.data.error || "no result");
        st.proposal = res.data.result;
        st.proposal.shelves = (st.proposal.shelves || []).map(normShelf);
        st.step = 3; renderSetup();
      } catch (err) {
        const why = err && err.message && err.message !== "no result" ? ` (${String(err.message).slice(0, 80)})` : "";
        toast(navigator.onLine ? `The shelf builder hit a snag${why}. Try again in a minute.` : "You're offline. Connect and try again.");
        go.disabled = false; go.textContent = "Build my shelves"; go.classList.remove("dots");
      }
    };
    wrap(
      dots,
      h("h1", {}, `What do you usually save, ${st.name}?`),
      h("p", { class: "sub" }, "Tap everything that fits. Then add anything that's special to you."),
      chips,
      h("div", { class: "field" }, about),
      go,
      h("button", { class: "link-btn", onclick: () => { st.step = 1; renderSetup(); } }, "‹ Back")
    );
    return;
  }

  // Step 3: her proposed shelves
  const prop = st.proposal;
  const list = h("div", { class: "list" });
  const draw = () => list.replaceChildren(...prop.shelves.map((sh, i) =>
    h("div", { class: "card prop" },
      h("div", { class: "row" },
        h("div", { class: "prop-e" }, sh.emoji),
        h("div", { class: "grow" },
          h("div", { class: "prop-n", onclick: () => { const n = prompt("Rename this shelf", sh.name); if (n && n.trim()) { sh.name = n.trim().slice(0, 40); draw(); } } }, sh.name),
          sh.note ? h("div", { class: "s" }, sh.note) : null),
        h("button", { class: "x-btn", "aria-label": `Remove ${sh.name}`, onclick: () => { prop.shelves.splice(i, 1); draw(); } }, "✕")),
      sh.sections.length ? h("div", { class: "tags", style: "margin-top:10px" }, ...sh.sections.map((x) => h("span", { class: "tag" }, x.name))) : null
    )));
  draw();
  const apply = h("button", { class: "big-btn" }, "Looks good");
  apply.onclick = async () => {
    if (!prop.shelves.length) { toast("Keep at least one shelf"); return; }
    apply.disabled = true; apply.textContent = "Setting up your pantry…"; apply.classList.add("dots");
    const chosen = new Set(prop.shelves.map((x) => x.name.toLowerCase()));
    const keepOld = shelves.filter((x) => !chosen.has(x.name.toLowerCase()) && items.some((i) => i.shelf === x.name));
    shelves = [...prop.shelves.map(normShelf), ...keepOld];
    await saveShelves();
    profile = { ...profile, name: st.name, about: [st.picks.join(", "), st.about].filter(Boolean).join(". "), setupDone: true };
    await saveProfile();
    if (items.some((i) => i.status === "done")) {
      await tidy();
      // Old default shelves that ended up empty go away.
      shelves = shelves.filter((x) => chosen.has(x.name.toLowerCase()) || items.some((i) => i.shelf === x.name));
      await saveShelves();
    }
    localStorage.removeItem("mp_tidy_notice");
    setupState = { step: 1, name: "", picks: [], about: "", proposal: null };
    location.hash = "#/";
    route();
    toast(`Your pantry is ready, ${profile.name}!`);
  };
  wrap(
    dots,
    h("h1", {}, "Here are your shelves"),
    h("p", { class: "sub" }, prop.greeting || "Tap a name to rename it, or ✕ to drop it. Everything can change later, and it keeps getting smarter as you use it."),
    list,
    apply,
    h("button", { class: "link-btn", onclick: () => { st.step = 2; renderSetup(); } }, "‹ Try different answers")
  );
}

async function skipSetup() {
  profile = { ...profile, name: setupState.name || profile.name || "Kara", setupDone: true };
  await saveProfile();
  location.hash = "#/";
  route();
}

// ----- "Dump it" Shortcut: pick up things shared from other apps -----

let pulling = false;

async function pullInbox() {
  if (pulling || !getKey() || !navigator.onLine) return;
  pulling = true;
  let n = 0;
  try {
    const headers = { "x-pantry-key": getKey() };
    const res = await fetch("/api/inbox", { headers });
    if (!res.ok) return;
    const { items: waiting = [] } = await res.json();
    for (const it of waiting) {
      try {
        let made = 0;
        for (const f of it.files || []) {
          const r = await fetch(`/api/inbox?file=${encodeURIComponent(f.key)}`, { headers });
          if (!r.ok) continue;
          const blob = await r.blob();
          const file = new File([blob], f.name || "shared", { type: f.type || blob.type || "" });
          await createItem({ kind: kindOf(file), note: it.text || "", url: it.url || "", file, created: it.created, source: "shortcut" });
          made++;
        }
        if (!made && (it.text || it.url)) {
          const t = it.text || "";
          const url = it.url || (t.match(URL_RE) || [""])[0];
          const onlyLink = url && t.replace(url, "").trim().length < 3;
          await createItem({ kind: onlyLink ? "link" : "note", note: onlyLink ? "" : t, url, created: it.created, source: "shortcut" });
          made++;
        }
        await fetch(`/api/inbox?id=${encodeURIComponent(it.id)}`, { method: "DELETE", headers });
        n += made;
      } catch {}
    }
  } catch {
  } finally {
    pulling = false;
  }
  if (n) {
    items.sort((a, b) => b.created - a.created);
    toast(`${n} ${n === 1 ? "thing" : "things"} came in from Dump it`);
    refreshLive();
    processQueue();
  }
}

function renderShortcutGuide() {
  setTab("settings");
  liveRefresher = null;
  const endpoint = `${location.origin}/api/inbox`;
  const pass = getKey();
  const copy = (value, label) => h("button", { class: "copy", onclick: async () => {
    try { await navigator.clipboard.writeText(value); toast(`${label} copied`); } catch { toast("Press and hold to copy"); }
  } }, "Copy");
  const code = (value, label) => h("div", { class: "codebox" }, h("code", {}, value), copy(value, label));
  const blue = (t) => h("span", { class: "blue" }, t);
  const see = (...parts) => h("div", { class: "see" }, h("b", {}, "You should see: "), ...parts);
  const para = (...parts) => h("p", {}, ...parts);
  const step = (n, title, ...body) => h("div", { class: "step" },
    h("div", { class: "num" }, String(n)),
    h("div", { class: "grow" }, h("div", { class: "st" }, title), ...body.map((b) => (typeof b === "string" ? para(b) : b))));
  const fix = (title, ...tips) => h("div", { class: "fix" }, h("div", { class: "ft" }, title), ...tips.map((t) => para(t)));

  view().replaceChildren(
    h("button", { class: "back", onclick: () => (location.hash = "#/settings") }, "‹ Settings"),
    h("h1", {}, "Dump it from anywhere"),
    h("p", { class: "sub" }, "Build this once in the Shortcuts app on any iPhone, about 10 minutes. After that, “Dump it” shows up when you tap Share in Facebook, Instagram, Safari, Photos and more, and you can say “Hey Siri, Dump it.”"),
    h("div", { class: "banner tip" },
      h("b", {}, "Two things to know first"),
      para(h("b", {}, "Blue words are choices. "), "When you tap a box, a row of blue choices shows up above the keyboard. Tap the one the step names. If it isn't there, swipe that row sideways or tap ", blue("Select Variable"), "."),
      para(h("b", {}, "Shortcuts guesses wrong. "), "New actions often fill themselves in with the wrong blue word. The steps tell you when to tap it, tap ", blue("Clear Variable"), ", and pick the right one.")),
    h("div", { class: "card guide" },
      step(1, "Make a new shortcut",
        para("Open the ", h("b", {}, "Shortcuts"), " app and tap ", h("b", {}, "＋"), " at the top right."),
        para("Tap the name at the top (“New Shortcut”), choose ", h("b", {}, "Rename"), ", type ", h("b", {}, "Dump it"), " and tap Done.")),
      step(2, "Add your passcode first",
        para("Tap ", h("b", {}, "Search Actions"), " at the bottom, type ", h("b", {}, "Text"), ", and tap the ", h("b", {}, "Text"), " action (yellow icon)."),
        para("Tap inside its box and paste your passcode:"),
        pass ? code(pass, "Passcode") : para("(Type the same passcode you use to open Mind Pantry.)"),
        see("a yellow Text box with your passcode in it. No spaces before or after.")),
      step(3, "Turn on the Share button",
        para("Tap the ", h("b", {}, "ⓘ"), " button at the bottom. (It stays gray until step 2 is done.) Turn on ", h("b", {}, "Show in Share Sheet"), ", then tap Done."),
        see("a gray box at the very top: ", blue("Receive Images and 18 more from Share Sheet"), ". That's fine as is.")),
      step(4, "Let Siri take ideas",
        para("In that gray box, under “If there's no input”, tap the blue ", blue("Continue"), " and pick ", h("b", {}, "Ask For"), "."),
        see(blue("Ask For"), " ", blue("Text"), ". If the second word isn't Text, tap it and pick Text.")),
      step(5, "Grab photos",
        para("Search Actions for ", h("b", {}, "Get Images"), " and tap ", h("b", {}, "Get Images from Input"), "."),
        para("It probably says “from ", blue("Text"), "”. Tap that blue word, tap ", blue("Clear Variable"), ", tap the empty spot, and pick ", blue("Shortcut Input"), "."),
        see("Get images from ", blue("Shortcut Input"), ".")),
      step(6, "Grab links",
        para("Search Actions for ", h("b", {}, "Get URLs"), " and tap ", h("b", {}, "Get URLs from Input"), "."),
        para("Same fix: tap the blue word, ", blue("Clear Variable"), ", tap the empty spot, pick ", blue("Shortcut Input"), "."),
        see("Get URLs from ", blue("Shortcut Input"), ".")),
      step(7, "Add the send action",
        para("Search Actions for ", h("b", {}, "Get Contents of URL"), " and tap it."),
        para("It fills in “", blue("URLs"), "” by itself. Tap that, tap ", blue("Clear Variable"), ", tap the empty spot, and paste this address:"),
        code(endpoint, "Address"),
        para("Then tap the small blue ", h("b", {}, "circle with an arrow"), " at the end of the address to open more settings."),
        see("rows for ", h("b", {}, "Method"), " (says GET) and ", h("b", {}, "Headers"), ".")),
      step(8, "Switch it to POST",
        para("Tap ", blue("GET"), " and pick ", h("b", {}, "POST"), "."),
        see("a new ", h("b", {}, "Request Body"), " row below Headers. It only shows up after this step.")),
      step(9, "Add the passcode header",
        para("Tap ", h("b", {}, "Headers"), ", then ", h("b", {}, "Add new header"), "."),
        para("In ", h("b", {}, "Key"), ", paste:"),
        code("x-pantry-key", "Header name"),
        para("Tap ", h("b", {}, "Value"), ", then tap the yellow ", blue("Text"), " in the row above the keyboard. Don't type the passcode here."),
        see("x-pantry-key next to a yellow ", blue("Text"), " bubble.")),
      step(10, "Fill in the form",
        para("Tap ", h("b", {}, "Request Body"), " and pick ", h("b", {}, "Form"), ". Then tap ", h("b", {}, "Add new field"), " three times, choosing these:"),
        h("div", { class: "fields" },
          h("div", { class: "fh" }, h("span", {}, "Pick"), h("span", {}, "Key (type it)"), h("span", {}, "Value (tap, then pick)")),
          h("div", {}, h("span", {}, "Text"), h("code", {}, "text"), blue("Shortcut Input")),
          h("div", {}, h("span", {}, "Text"), h("code", {}, "url"), blue("URLs")),
          h("div", {}, h("span", {}, "File"), h("code", {}, "file"), blue("Images"))),
        para("Keys are all lowercase with no spaces.")),
      step(11, "Show the check mark",
        para("Search Actions for ", h("b", {}, "Show Notification"), " and tap it."),
        para("Tap its “Hello World”, delete it, and pick ", blue("Contents of URL"), " from the row above the keyboard."),
        para("Tap the ", h("b", {}, "‹"), " arrow at the top left to save.")),
      step(12, "Try it",
        para("In Safari, open any page, tap ", h("b", {}, "Share"), ", scroll down, and tap ", h("b", {}, "Dump it"), "."),
        para("The first time, the iPhone asks if Dump it can connect to mind-pantry.netlify.app. Tap ", h("b", {}, "Always Allow"), ". If it asks about sharing items, also tap Always Allow."),
        see("“In the pantry ✓”. Open Mind Pantry and it shows up a moment later."))
    ),
    h("div", { class: "label" }, "When it's done, it reads like this"),
    h("div", { class: "card checklist" },
      h("div", {}, "Receive ", blue("Images and 18 more"), " from ", blue("Share Sheet"), ". If there's no input: ", blue("Ask For"), " ", blue("Text")),
      h("div", {}, h("b", {}, "Text: "), "your passcode"),
      h("div", {}, "Get images from ", blue("Shortcut Input")),
      h("div", {}, "Get URLs from ", blue("Shortcut Input")),
      h("div", {}, "Get contents of ", blue(endpoint.replace(/^https?:\/\//, "")), h("br"),
        h("span", { class: "small" }, "Method POST · Header x-pantry-key = Text · Form: text, url, file")),
      h("div", {}, "Show notification ", blue("Contents of URL"))),
    h("div", { class: "label" }, "If something goes wrong"),
    h("div", { class: "card guide" },
      fix("“The passcode in the Shortcut doesn't match”",
        "Check the yellow Text box (step 2) for typos or extra spaces. Then check that the header value (step 9) is the yellow Text bubble, not typed words."),
      fix("“Nothing to dump”",
        "Check the form (step 10): text should be Shortcut Input and url should be URLs."),
      fix("A page of code, or “not found”",
        "Check the address in step 7. It must end in /api/inbox, and Method must be POST (step 8)."),
      fix("“That file is too big”",
        "Dump it takes files up to 5 MB. Long videos are usually too big. Share a link instead, or use the Photo button inside Mind Pantry."),
      fix("Dump it isn't in the Share menu",
        "Scroll to the very bottom of the Share menu, tap Edit Actions, and add Dump it to Favorites. Also check Show in Share Sheet is on (step 3)."),
      fix("It said ✓ but nothing showed up",
        "Open Mind Pantry with internet on and give it a few seconds. Things go to whichever phone opens Mind Pantry first, so close it on any test phone.")
    ),
    h("div", { class: "banner", style: "margin-top:16px" },
      h("b", {}, "Sharing it to someone else"),
      "They don't need to build anything. In Shortcuts, press and hold Dump it, tap Share, then Copy iCloud Link, and text it to them. They tap the link, then Add Shortcut. Your passcode comes with it, so only send it to people who use this pantry.")
  );
}

// ----- Settings, backup and restore -----

async function exportBackup() {
  toast("Packing up your pantry…");
  const parts = [`{"app":"mind-pantry","version":${JSON.stringify(VERSION)},"exportedAt":${Date.now()},`];
  parts.push(`"shelves":${JSON.stringify(shelves)},"profile":${JSON.stringify(profile)},"lessons":${JSON.stringify(lessons)},"items":${JSON.stringify(items)},"blobs":{`);
  let first = true;
  for (const i of items) {
    if (!i.hasBlob) continue;
    const blob = await db.getBlob(i.id);
    if (!blob) continue;
    parts.push(`${first ? "" : ","}${JSON.stringify(i.id)}:{"type":${JSON.stringify(blob.type || i.mime || "")},"data":"`);
    parts.push(await blobToBase64(blob));
    parts.push(`"}`);
    first = false;
  }
  parts.push("}}");
  const day = new Date().toISOString().slice(0, 10);
  const file = new File(parts, `${day}-mind-pantry-backup.json`, { type: "application/json" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Mind Pantry backup" });
    } else {
      const url = URL.createObjectURL(file);
      const a = h("a", { href: url, download: file.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    localStorage.setItem("mp_last_backup", String(Date.now()));
    toast("Backup ready. Choose “Save to Files”, then iCloud Drive.");
  } catch (e) {
    if (e && e.name !== "AbortError") toast("Backup didn't finish. Try again.");
  }
}

async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== "mind-pantry") throw new Error("not ours");
    let added = 0;
    for (const s of data.shelves || []) {
      const name = await ensureShelf(s.name, s.emoji, s.note);
      for (const x of s.sections || []) await ensureSection(name, typeof x === "string" ? x : x.name);
    }
    if (data.profile && !profile.setupDone) { profile = data.profile; await saveProfile(); }
    if (Array.isArray(data.lessons) && !lessons.length) { lessons = data.lessons; await db.setMeta("lessons", lessons); }
    for (const it of data.items || []) {
      if (items.some((i) => i.id === it.id)) continue;
      const b = data.blobs && data.blobs[it.id];
      if (b) {
        const bin = Uint8Array.from(atob(b.data), (c) => c.charCodeAt(0));
        await db.putBlob(it.id, new Blob([bin], { type: b.type }));
      }
      await db.putItem(it);
      items.push(it);
      added++;
    }
    items.sort((a, b) => b.created - a.created);
    toast(added ? `Restored ${added} ${added === 1 ? "thing" : "things"}` : "Everything in that backup is already here");
    route();
  } catch {
    toast("That file isn't a Mind Pantry backup");
  }
}

async function renderSettings() {
  setTab("settings");
  liveRefresher = null;
  const lastBackup = Number(localStorage.getItem("mp_last_backup") || 0);
  const storage = h("span", { class: "v" }, "…");
  const persisted = h("span", { class: "v" }, "…");
  const restoreInput = h("input", { type: "file", accept: "application/json,.json", class: "hidden",
    onchange: (e) => e.target.files[0] && importBackup(e.target.files[0]) });

  view().replaceChildren(
    h("h1", {}, "Settings"),
    h("p", { class: "sub" }, "Everything in your pantry is stored on this phone."),
    h("div", { class: "label" }, "Keep it safe"),
    h("div", { class: "card" },
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Back up to iCloud Drive"), h("div", { class: "v" }, lastBackup ? `Last backup ${when(lastBackup)}` : "Never backed up")),
        h("button", { onclick: exportBackup }, "Back up")),
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Restore from a backup"), h("div", { class: "v" }, "Adds anything missing. Nothing gets erased.")),
        h("button", { onclick: () => restoreInput.click() }, "Restore")),
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Space used"), storage)),
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Protected storage"), persisted))
    ),
    restoreInput,
    h("div", { class: "label" }, "Dump it from other apps"),
    h("div", { class: "card" },
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "“Dump it” Shortcut"), h("div", { class: "v" }, "Save from the Share button in any app, or with Siri")),
        h("button", { onclick: () => (location.hash = "#/shortcut") }, "Set up"))
    ),
    h("div", { class: "label" }, "Make it yours"),
    h("div", { class: "card" },
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Your name"), h("div", { class: "v" }, profile.name || "Not set")),
        h("button", { onclick: async () => { const n = prompt("What should I call you?", profile.name || ""); if (n && n.trim()) { profile.name = n.trim(); await saveProfile(); renderSettings(); } } }, "Change")),
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Tidy up now"), h("div", { class: "v" }, "I also do this on my own every so often. You can always undo.")),
        h("button", { onclick: async (e) => {
          e.target.disabled = true; e.target.textContent = "Tidying…";
          const r = await tidy();
          e.target.disabled = false; e.target.textContent = "Tidy";
          if (!r) toast("Couldn't tidy right now");
          else if (!r.changed) toast("Everything's already in a good spot");
          else { location.hash = "#/pantry"; }
        } }, "Tidy")),
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Redo the guided setup"), h("div", { class: "v" }, `${shelves.length} shelves now. Your things stay safe.`)),
        h("button", { onclick: () => { setupState = { step: 1, name: profile.name || "", picks: [], about: "", proposal: null }; location.hash = "#/setup"; } }, "Start")),
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Things I've learned"), h("div", { class: "v" }, lessons.length ? `${lessons.length} of your moves help me sort` : "When you move something, I remember it")),
        lessons.length ? h("button", { onclick: async () => { if (confirm("Forget what I've learned from your moves?")) { lessons = []; await db.setMeta("lessons", lessons); renderSettings(); } } }, "Forget") : null)
    ),
    h("div", { class: "label" }, "Access"),
    h("div", { class: "card" },
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, "Passcode"), h("div", { class: "v" }, "Needed for sorting. Your notes don't change.")),
        h("button", { onclick: () => { if (confirm("Enter a new passcode?")) { localStorage.removeItem("mp_key"); route(); } } }, "Change"))
    ),
    h("p", { class: "sub", style: "text-align:center; margin-top: 28px" }, `Mind Pantry · v${VERSION}`)
  );

  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      storage.textContent = `${sizeLabel(est.usage || 0)} of about ${sizeLabel(est.quota || 0)} available`;
    } else storage.textContent = "Not available";
  } catch { storage.textContent = "Not available"; }
  try {
    if (navigator.storage && navigator.storage.persisted) {
      let p = await navigator.storage.persisted();
      if (!p && navigator.storage.persist) p = await navigator.storage.persist();
      persisted.textContent = p ? "On. The phone won't clear your pantry to save space." : "Add Mind Pantry to your Home Screen to protect it.";
    } else persisted.textContent = "Add Mind Pantry to your Home Screen to protect it.";
  } catch { persisted.textContent = "Unknown"; }
}

// ---------- Router and start ----------

function route() {
  revokeUrls();
  $("#sheet-root").replaceChildren();
  if (!getKey()) return renderLock();
  const hash = location.hash || "#/";
  const [, page, arg] = hash.split("/");
  window.scrollTo(0, 0);
  if (page === "setup" || !profile.setupDone) return renderSetup();
  if (page === "pantry") return renderPantry();
  if (page === "shelf") return renderShelf(decodeURIComponent(arg || "*"));
  if (page === "item") return renderItem(arg);
  if (page === "settings") return renderSettings();
  if (page === "shortcut") return renderShortcutGuide();
  return renderDump();
}

async function start() {
  const savedShelves = await db.getMeta("shelves");
  shelves = (savedShelves || DEFAULT_SHELVES.map(([name, emoji]) => ({ name, emoji }))).map(normShelf);
  await saveShelves();
  profile = (await db.getMeta("profile")) || {};
  lessons = (await db.getMeta("lessons")) || [];
  items = await db.allItems();
  window.addEventListener("hashchange", route);
  window.addEventListener("online", () => { pullInbox(); processQueue(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { pullInbox(); processQueue(); } });
  route();
  pullInbox();
  processQueue();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

start();
