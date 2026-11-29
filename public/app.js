import { db } from "./db.js";

const VERSION = "0.1.1";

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

// ---------- Shelves ----------

const DEFAULT_SHELVES = [
  ["Ideas", "💡"], ["Recipes", "🍲"], ["Gifts", "🎁"], ["Home", "🏡"], ["Family", "👨‍👩‍👧"],
  ["Business", "💼"], ["Health", "🌿"], ["Travel", "✈️"], ["Shopping", "🛒"], ["Inspiration", "✨"],
  ["Learning", "📚"], ["Reminders", "⏰"],
];
const LIDS = ["#D9673E", "#8FA98A", "#F2B544", "#7C93B8", "#C98BB0", "#B5835A", "#6FAFA7", "#E08E79"];

let shelves = [];
let items = [];

function lidFor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return LIDS[h % LIDS.length];
}
function shelfEmoji(name) {
  return shelves.find((s) => s.name.toLowerCase() === (name || "").toLowerCase())?.emoji || "🫙";
}
async function saveShelves() { await db.setMeta("shelves", shelves); }
async function ensureShelf(name, emoji) {
  const clean = (name || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!clean) return "Ideas";
  const found = shelves.find((s) => s.name.toLowerCase() === clean.toLowerCase());
  if (found) return found.name;
  shelves.push({ name: clean, emoji: (emoji || "🫙").trim().slice(0, 4) });
  await saveShelves();
  return clean;
}

// ---------- Passcode and the AI call ----------

const getKey = () => localStorage.getItem("mp_key") || "";

async function api(body) {
  const res = await fetch("/api/sort", {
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

async function createItem({ kind, note = "", url = "", file = null }) {
  const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random().toString(16).slice(2);
  const item = {
    id, created: Date.now(), updated: Date.now(), kind, note, url, sourceUrl: url,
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
}

async function sortItem(item) {
  const body = {
    kind: item.kind,
    text: item.note || "",
    url: item.url || "",
    fileName: item.fileName || "",
    shelves: shelves.map((s) => s.name),
    today: new Date().toISOString().slice(0, 10),
  };
  try {
    if (item.hasBlob) {
      const blob = await db.getBlob(item.id);
      if (blob && item.kind === "photo") {
        body.image = { mime: "image/jpeg", data: (await imageToJpeg(blob, 1568, 0.85)).split(",")[1] };
      } else if (item.kind === "video" && item.thumb) {
        body.image = { mime: "image/jpeg", data: item.thumb.split(",")[1] };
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
  if (pic) {
    thumb = h("div", { class: "thumb" }, h("img", { src: pic, alt: "", loading: "lazy", onerror: (e) => e.target.remove() }));
  } else {
    thumb = h("div", { class: "thumb" }, KIND_ICON[item.kind] || "📝");
  }
  const title = item.title || (item.note || item.fileName || item.url || "Something you dumped").slice(0, 80);
  const sub = item.summary || item.note || item.link?.description || "";
  let pill;
  if (item.status === "done") pill = h("span", { class: "pill shelf" }, `${shelfEmoji(item.shelf)} ${item.shelf}`);
  else if (item.status === "pending") pill = h("span", { class: "pill busy dots" }, "Sorting");
  else pill = h("span", { class: "pill err" }, item.authError ? "Passcode needed" : "Will retry");
  const url = linkOf(item);
  return h("a", { class: "item", href: `#/item/${item.id}` },
    thumb,
    h("div", { class: "grow" },
      h("div", { class: "t" }, title),
      sub ? h("div", { class: "s" }, sub) : null,
      h("div", { class: "meta" }, pill, h("span", { class: "pill" }, when(item.created)))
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
  const err = h("p", { class: "sub", style: "color: var(--danger); min-height: 1.4em; margin-top: 10px" });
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
          location.hash = "#/";
          route();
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
  return hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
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
  const live = h("textarea", { class: "live", placeholder: Rec ? "Start talking. Your words show up here." : "Talk now. You can also tap here and use the 🎤 on your keyboard to type by voice." });
  const timer = h("div", { class: "timer" }, "0:00");
  const tip = h("p", { class: "sub", style: "text-align:center; margin: 8px 0 0" }, "Recording…");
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
    h("h2", { style: "text-align:center; margin-top: 4px" }, "Voice note"),
    h("button", { class: "mic", "aria-label": "Stop and save", onclick: save }, "🎙️"),
    timer, tip, live,
    h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => { stopAll(); close(); } }, "Cancel"),
      h("button", { class: "btn primary", onclick: save }, "Save")
    )
  );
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
  const used = shelves.filter((s) => counts[s.name]).sort((a, b) => counts[b.name] - counts[a.name]);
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

  const jars = used.map((s) =>
    h("a", { class: "jar", href: `#/shelf/${encodeURIComponent(s.name)}`, style: `--lid:${lidFor(s.name)}` },
      h("div", { class: "e" }, s.emoji),
      h("div", { class: "n" }, s.name),
      h("div", { class: "c" }, `${counts[s.name]} ${counts[s.name] === 1 ? "thing" : "things"}`)
    )
  );
  body.append(
    h("div", { class: "label" }, "Shelves"),
    items.length
      ? h("div", { class: "shelves" },
          h("a", { class: "jar", href: "#/shelf/*", style: "--lid: var(--ink)" },
            h("div", { class: "e" }, "🗂️"), h("div", { class: "n" }, "Everything"), h("div", { class: "c" }, `${items.length} total`)),
          ...jars,
          waiting ? h("a", { class: "jar", href: "#/shelf/~", style: "--lid: var(--honey)" },
            h("div", { class: "e" }, "⏳"), h("div", { class: "n" }, "Still sorting"), h("div", { class: "c" }, `${waiting} waiting`)) : null
        )
      : h("div", { class: "empty" }, h("div", { class: "e" }, "🫙"), "Nothing on the shelves yet.")
  );

  liveRefresher = () => { if (location.hash.startsWith("#/pantry")) renderPantry(); };
  view().replaceChildren(
    h("h1", {}, "Pantry"),
    h("p", { class: "sub" }, `${items.length} ${items.length === 1 ? "thing" : "things"} on ${used.length} ${used.length === 1 ? "shelf" : "shelves"}`),
    h("label", { class: "search" }, h("span", { "aria-hidden": "true" }, "🔍"), input),
    results, body
  );
  draw();
}

function renderShelf(name) {
  setTab("pantry");
  let list, title, emoji;
  if (name === "*") { list = items; title = "Everything"; emoji = "🗂️"; }
  else if (name === "~") { list = items.filter((i) => i.status !== "done"); title = "Still sorting"; emoji = "⏳"; }
  else { list = items.filter((i) => i.status === "done" && i.shelf === name); title = name; emoji = shelfEmoji(name); }
  liveRefresher = () => renderShelf(name);
  view().replaceChildren(
    h("button", { class: "back", onclick: () => (location.hash = "#/pantry") }, "‹ Pantry"),
    h("h1", {}, `${emoji} ${title}`),
    h("p", { class: "sub" }, `${list.length} ${list.length === 1 ? "thing" : "things"}`),
    h("div", { class: "list" }, ...(list.length ? list.map(itemRow) : [h("div", { class: "empty" }, "Nothing here right now.")]))
  );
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
    item.shelf = v;
    if (item.status !== "done") item.status = "done";
    await save();
    toast(`Moved to ${v}`);
    renderItem(id);
  });
  parts.push(h("div", { class: "meta", style: "margin-top:8px" },
    h("span", { class: "pill" }, `${KIND_ICON[item.kind] || "📝"} ${when(item.created)}`),
    item.status === "pending" ? h("span", { class: "pill busy dots" }, "Sorting") : null,
    item.status === "error" ? h("span", { class: "pill err" }, item.error || "Couldn't sort") : null
  ));
  parts.push(h("div", { class: "field" }, shelfSel));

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
  const note = h("textarea", { value: item.note || "", placeholder: item.kind === "voice" ? "What you said (add or fix words here)" : "Add a note" });
  note.addEventListener("change", () => { item.note = note.value; save(); });
  parts.push(h("div", { class: "label" }, item.kind === "voice" ? "What you said" : "Your note"), h("div", { class: "field", style: "margin-top:0" }, note));
  const noteLinks = [...new Set((item.note || "").match(URL_RE_ALL) || [])].filter((u) => u !== url);
  if (noteLinks.length) {
    parts.push(h("div", { class: "tags", style: "margin-top:10px" }, ...noteLinks.map((u) =>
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

// ----- Settings, backup and restore -----

async function exportBackup() {
  toast("Packing up your pantry…");
  const parts = [`{"app":"mind-pantry","version":${JSON.stringify(VERSION)},"exportedAt":${Date.now()},`];
  parts.push(`"shelves":${JSON.stringify(shelves)},"items":${JSON.stringify(items)},"blobs":{`);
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
    for (const s of data.shelves || []) await ensureShelf(s.name, s.emoji);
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
    h("div", { class: "label" }, "Shelves"),
    h("div", { class: "card" },
      h("div", { class: "set-row" },
        h("div", { class: "grow" }, h("div", {}, `${shelves.length} shelves`), h("div", { class: "v" }, shelves.map((s) => `${s.emoji} ${s.name}`).join("  ·  ")))
      )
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
  if (page === "pantry") return renderPantry();
  if (page === "shelf") return renderShelf(decodeURIComponent(arg || "*"));
  if (page === "item") return renderItem(arg);
  if (page === "settings") return renderSettings();
  return renderDump();
}

async function start() {
  shelves = (await db.getMeta("shelves")) || DEFAULT_SHELVES.map(([name, emoji]) => ({ name, emoji }));
  if (!(await db.getMeta("shelves"))) await saveShelves();
  items = await db.allItems();
  window.addEventListener("hashchange", route);
  window.addEventListener("online", processQueue);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") processQueue(); });
  route();
  processQueue();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

start();
