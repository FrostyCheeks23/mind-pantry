// Mind Pantry: the "Dump it" holding spot.
// The iPhone Shortcut POSTs whatever was shared (text, a link, photos). The app picks items up the next time it
// opens, saves them on the phone, and deletes them here. Nothing stays on the server after pickup.
import { getStore } from "@netlify/blobs";

const MAX_FILE = 5.5 * 1024 * 1024;
const KEEP_DAYS = 30;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const text = (body, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

function passcodeOk(given) {
  const pass = Netlify.env.get("PANTRY_PASSCODE");
  return !!pass && (given || "").trim() === pass.trim();
}

const store = () => getStore({ name: "inbox", consistency: "strong" });
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;
const FILE_NAME_RE = /^[\w\s().-]+\.(heic|heif|jpe?g|png|gif|webp|mov|mp4|m4a|pdf)$/i;

async function receive(req) {
  const ct = req.headers.get("content-type") || "";
  let fields = { text: "", url: "", key: "" };
  const files = [];
  if (ct.includes("multipart/form-data") || ct.includes("application/x-www-form-urlencoded")) {
    const form = await req.formData();
    fields.text = String(form.get("text") || "");
    fields.url = String(form.get("url") || "");
    fields.key = String(form.get("key") || "");
    for (const f of form.getAll("file")) {
      if (f && typeof f === "object" && f.size > 0) files.push(f);
    }
  } else {
    const body = await req.json().catch(() => ({}));
    fields.text = String(body.text || "");
    fields.url = String(body.url || "");
    fields.key = String(body.key || "");
  }
  return { fields, files };
}

export default async (req) => {
  const u = new URL(req.url);
  const s = store();

  // ---- The Shortcut drops something in ----
  if (req.method === "POST") {
    let data;
    try {
      data = await receive(req);
    } catch {
      return text("Couldn't read what was shared.", 400);
    }
    const key = req.headers.get("x-pantry-key") || data.fields.key || u.searchParams.get("key");
    if (!passcodeOk(key)) return text("Mind Pantry: the passcode in the Shortcut doesn't match.", 401);

    let t = data.fields.text.trim();
    let url = (data.fields.url.trim().match(URL_RE) || [""])[0];
    if (!url) url = (t.match(URL_RE) || [""])[0];
    if (t === url) t = "";
    if (data.files.length && FILE_NAME_RE.test(t)) t = "";
    if (!t && !url && !data.files.length) return text("Nothing to dump. Share a link, text or photo.", 400);

    const id = newId();
    const saved = [];
    for (const [i, f] of data.files.slice(0, 10).entries()) {
      if (f.size > MAX_FILE) continue;
      const fkey = `files/${id}/${i}`;
      await s.set(fkey, await f.arrayBuffer(), { metadata: { type: f.type || "application/octet-stream", name: f.name || `shared-${i}` } });
      saved.push({ key: fkey, type: f.type || "", name: f.name || `shared-${i}` });
    }
    if (!t && !url && !saved.length) return text("That file is too big for Dump it (over 5 MB). Try a smaller one.", 413);
    await s.setJSON(`items/${id}`, { id, created: Date.now(), text: t, url, files: saved });
    return text(saved.length > 1 ? `In the pantry ✓ (${saved.length} photos)` : "In the pantry ✓");
  }

  if (!passcodeOk(req.headers.get("x-pantry-key"))) return json({ error: "Wrong passcode" }, 401);

  // ---- The app downloads one file ----
  if (req.method === "GET" && u.searchParams.get("file")) {
    const fkey = u.searchParams.get("file");
    if (!fkey.startsWith("files/")) return json({ error: "Not found" }, 404);
    const entry = await s.getWithMetadata(fkey, { type: "arrayBuffer" });
    if (entry === null) return json({ error: "Not found" }, 404);
    return new Response(entry.data, { headers: { "content-type": entry.metadata?.type || "application/octet-stream" } });
  }

  // ---- The app lists what's waiting ----
  if (req.method === "GET") {
    const { blobs } = await s.list({ prefix: "items/" });
    const items = [];
    for (const b of blobs.slice(0, 60)) {
      const it = await s.get(b.key, { type: "json" });
      if (!it) continue;
      if (Date.now() - (it.created || 0) > KEEP_DAYS * 86400000) {
        await removeItem(s, it);
        continue;
      }
      items.push(it);
    }
    items.sort((a, b) => a.created - b.created);
    return json({ items });
  }

  // ---- The app has saved it, so clear it here ----
  if (req.method === "DELETE") {
    const id = u.searchParams.get("id") || "";
    const it = await s.get(`items/${id}`, { type: "json" });
    if (it) await removeItem(s, it);
    return json({ ok: true });
  }

  return json({ error: "Not allowed" }, 405);
};

async function removeItem(s, it) {
  for (const f of it.files || []) await s.delete(f.key);
  await s.delete(`items/${it.id}`);
}

export const config = { path: "/api/inbox", method: ["GET", "POST", "DELETE"] };
