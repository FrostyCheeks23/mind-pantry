// Mind Pantry: sorts one dumped item with Claude.
// The phone sends the item (text, a resized photo, a PDF or a link) and the current shelf names.
// Claude returns a title, shelf, tags, summary, any text it read, and to-dos. Nothing is stored here.

const API = "https://api.anthropic.com/v1/messages";

const SYSTEM = `You organize a personal "Mind Pantry": a place where one person dumps ideas, notes, photos,
screenshots, voice notes, links and files without sorting them. Your job is to file each item so it is easy to
find later. Be warm, practical and concise. Write titles like a tidy jar label, not like a headline.

Rules:
- Pick the best existing shelf if one fits reasonably. Each shelf may have a note written by the owner saying
  what belongs there: follow those notes closely. Only invent a new shelf when nothing fits; keep shelf names
  short (1 to 3 words, Title Case) and broad enough to hold future items.
- Sections: if the chosen shelf has sections, put the item in the best one, or leave section empty if none fits.
  Only invent a new section when the shelf has no section that fits AND the item clearly starts a group that
  will grow (for example a "Christmas" section in Recipes). Keep section names short (1 to 3 words, Title Case).
- The owner's past corrections show how she thinks. When a correction matches, do what she did.
- Tags: 2 to 6 lowercase words or short phrases that someone might search for later (people, places, foods,
  products, projects, occasions).
- Summary: 1 or 2 plain sentences saying what this is and why it might matter later.
- extracted_text: if there is a photo, screenshot or document, transcribe the important readable text in it
  (recipes, lists, addresses, quotes, handwriting). For a video whose description contains a recipe or
  instructions, put the ingredients and steps here, cleanly formatted. Use the captions or on-screen text
  from video frames the same way: turn spoken or shown recipes into a clean ingredient list and steps.
  Leave empty if there is none.
- If a link only shows a website's name and nothing about its content, say so briefly in the summary and
  file it on the most likely shelf from any clues (picture, creator, words in the link).
- todos: only real, specific actions the person might need to do ("Call the florist", "Buy cardamom").
  Include a due date in YYYY-MM-DD only when one is clearly stated. Usually this is an empty list.`;

const TOOL = {
  name: "file_item",
  description: "File the item on a pantry shelf.",
  input_schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "Short label, 2 to 8 words" },
      shelf: { type: "string", description: "Existing shelf name, or a new short one" },
      section: { type: "string", description: "Section inside the shelf, or empty" },
      new_shelf_emoji: { type: "string", description: "One emoji, only when shelf is new" },
      tags: { type: "array", items: { type: "string" } },
      summary: { type: "string" },
      extracted_text: { type: "string" },
      todos: {
        type: "array",
        items: {
          type: "object",
          properties: { text: { type: "string" }, due: { type: "string" } },
          required: ["text"],
        },
      },
    },
    required: ["title", "shelf", "tags", "summary"],
  },
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function authorized(req) {
  const pass = Netlify.env.get("PANTRY_PASSCODE");
  if (!pass) return false;
  return (req.headers.get("x-pantry-key") || "").trim() === pass.trim();
}

async function fetchWithTimeout(url, opts = {}, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

function youtubeId(u) {
  try {
    const url = new URL(u);
    const host = url.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return url.pathname.slice(1).split("/")[0] || null;
    if (host.endsWith("youtube.com")) {
      if (url.searchParams.get("v")) return url.searchParams.get("v");
      const m = url.pathname.match(/^\/(shorts|embed|live)\/([\w-]{6,})/);
      if (m) return m[2];
    }
  } catch {}
  return null;
}

/**
 * Video sites block page scraping, but they publish an official lookup (oEmbed) with the title,
 * creator and thumbnail. For YouTube we also try to read the description, where recipes usually live.
 */
async function readVideo(url) {
  const yt = youtubeId(url);
  let endpoint = null;
  let canonical = url;
  if (yt) {
    canonical = `https://www.youtube.com/watch?v=${yt}`;
    endpoint = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(canonical)}`;
  } else if (/(^|\.)tiktok\.com$/.test(new URL(url).hostname)) {
    endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
  } else if (/(^|\.)vimeo\.com$/.test(new URL(url).hostname)) {
    endpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`;
  }
  if (!endpoint) return null;
  const out = { url, title: "", description: "", image: "", text: "", author: "", video: true };
  try {
    const res = await fetchWithTimeout(endpoint, {}, 6000);
    if (res.ok) {
      const o = await res.json();
      out.title = o.title || "";
      out.author = o.author_name || "";
      out.image = o.thumbnail_url || "";
      out.description = out.author ? `Video by ${out.author}` : "";
    }
  } catch {}
  if (yt) {
    if (!out.image) out.image = `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
    try {
      const res = await fetchWithTimeout(canonical, {
        headers: {
          "accept-language": "en-US,en;q=0.9",
          cookie: "CONSENT=YES+cb; SOCS=CAI",
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        },
      }, 7000);
      const html = await res.text();
      const m = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
      if (m) {
        const desc = JSON.parse(`"${m[1]}"`);
        if (desc.trim()) out.text = desc.slice(0, 8000);
      }
      if (!out.title) {
        const t = html.match(/<meta name="title" content="([^"]*)"/);
        if (t) out.title = decode(t[1]);
      }
      out.transcript = await youtubeTranscript(html);
    } catch {}
  }
  return out.title || out.text || out.transcript ? out : null;
}

/** Pull a JSON array that follows "key": in a page, matching brackets so nested arrays don't cut it short. */
function jsonArrayAfter(html, key) {
  const at = html.indexOf(`"${key}":[`);
  if (at < 0) return null;
  let i = html.indexOf("[", at);
  const start = i;
  let depth = 0, inStr = false, esc = false;
  for (; i < html.length && i < start + 200000; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) {
      try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

/** YouTube captions (often auto-generated) as plain text. Best effort: YouTube sometimes blocks servers. */
async function youtubeTranscript(html) {
  const tracks = jsonArrayAfter(html, "captionTracks");
  if (!Array.isArray(tracks) || !tracks.length) return "";
  const en = tracks.filter((t) => (t.languageCode || "").startsWith("en"));
  const pick = en.find((t) => t.kind !== "asr") || en[0] || tracks.find((t) => t.kind !== "asr") || tracks[0];
  if (!pick || !pick.baseUrl) return "";
  try {
    const res = await fetchWithTimeout(pick.baseUrl + "&fmt=json3", {
      headers: { "accept-language": "en-US,en;q=0.9", cookie: "CONSENT=YES+cb; SOCS=CAI" },
    }, 6000);
    const raw = await res.text();
    let text = "";
    if (raw.trim().startsWith("{")) {
      const data = JSON.parse(raw);
      text = (data.events || [])
        .map((e) => (e.segs || []).map((x) => x.utf8 || "").join(""))
        .join(" ");
    } else {
      text = decode(raw.replace(/<[^>]+>/g, " "));
    }
    return text.replace(/\s+/g, " ").trim().slice(0, 12000);
  } catch {
    return "";
  }
}

async function imageFromUrl(src) {
  try {
    const res = await fetchWithTimeout(src, {}, 5000);
    const type = (res.headers.get("content-type") || "").split(";")[0];
    if (!res.ok || !/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 3.5 * 1024 * 1024) return null;
    return { type: "image", source: { type: "base64", media_type: type, data: buf.toString("base64") } };
  } catch {
    return null;
  }
}

/** Fetch a web page and pull out its title, description, preview image and readable text. */
async function readLink(url) {
  try {
    const video = await readVideo(url);
    if (video) return video;
  } catch {}
  const out = { url, title: "", description: "", image: "", text: "" };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1" },
    });
    clearTimeout(t);
    out.url = res.url || url;
    const html = (await res.text()).slice(0, 600000);
    const meta = (name) => {
      const re = new RegExp(
        `<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${name}["']`,
        "i"
      );
      const m = html.match(re);
      return m ? decode(m[1] || m[2] || "") : "";
    };
    const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    out.title = meta("og:title") || (titleTag ? decode(titleTag[1]) : "");
    out.description = meta("og:description") || meta("description");
    out.image = meta("og:image");
    if (out.image && out.image.startsWith("/")) out.image = new URL(out.image, out.url).toString();
    out.text = decode(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
        .replace(/<[^>]+>/g, " ")
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 12000);
  } catch (e) {
    out.error = "Couldn't open the link";
  }
  return out;
}

function decode(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!authorized(req)) return json({ error: "Wrong passcode" }, 401);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  if (body.ping) return json({ ok: true });

  const key = Netlify.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "The Claude API key isn't set up yet" }, 500);
  const model = Netlify.env.get("CLAUDE_MODEL") || "claude-haiku-5-5";

  const shelves = Array.isArray(body.shelves) ? body.shelves.slice(0, 80) : [];
  const shelfLines = shelves.map((s) => {
    if (typeof s === "string") return `- ${s}`;
    const secs = Array.isArray(s.sections) && s.sections.length ? ` | sections: ${s.sections.join(", ")}` : "";
    const note = s.note ? ` | owner's note: ${s.note}` : "";
    return `- ${s.name}${note}${secs}`;
  });
  const lessons = Array.isArray(body.lessons) ? body.lessons.slice(-15) : [];
  const parts = [];
  let link = null;

  if (body.url) {
    link = await readLink(body.url);
    parts.push({
      type: "text",
      text:
        `A link was saved: ${link.url}\n` +
        (link.video ? "It is a video. Name it after what the video is about (the dish, the project, the idea), not the website.\n" : "") +
        (link.title ? `${link.video ? "Video" : "Page"} title: ${link.title}\n` : "") +
        (link.author ? `Creator: ${link.author}\n` : "") +
        (link.description ? `Description: ${link.description}\n` : "") +
        (link.text ? `${link.video ? "Video description" : "Page text"} (trimmed):\n${link.text}\n` : link.error ? "(The page couldn't be opened.)\n" : "") +
        (link.transcript ? `What is said in the video (from its captions, may have small errors):\n${link.transcript}\n` : ""),
    });
    // A picture helps a lot for short videos and recipe posts.
    if (link.image && !(body.image && body.image.data)) {
      const pic = await imageFromUrl(link.image);
      if (pic) parts.push(pic);
    }
  }
  if (Array.isArray(body.images) && body.images.length) {
    const frames = body.images.filter((f) => f && f.data).slice(0, 8);
    parts.push({
      type: "text",
      text: `These are ${frames.length} frames taken in order through a video. Read any words shown on screen ` +
        `(ingredients, amounts, steps, names, prices) and piece together what the video shows.`,
    });
    for (const f of frames) {
      parts.push({ type: "image", source: { type: "base64", media_type: f.mime || "image/jpeg", data: f.data } });
    }
  }
  if (body.image && body.image.data) {
    parts.push({
      type: "image",
      source: { type: "base64", media_type: body.image.mime || "image/jpeg", data: body.image.data },
    });
  }
  if (body.pdf && body.pdf.data) {
    parts.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: body.pdf.data },
    });
  }

  const describe = [];
  describe.push(`Kind of item: ${body.kind || "note"}`);
  if (body.fileName) describe.push(`File name: ${body.fileName}`);
  if (body.text) describe.push(`What they wrote or said:\n${String(body.text).slice(0, 20000)}`);
  if (body.kind === "voice" && !body.text) describe.push("(A voice recording with no transcript.)");
  if (body.kind === "video" && !(Array.isArray(body.images) && body.images.length)) describe.push("(A video. The picture is one frame from it.)");
  if (body.profile && body.profile.about) describe.push(`About the owner and what she saves: ${String(body.profile.about).slice(0, 1500)}`);
  describe.push(`Existing shelves:\n${shelfLines.length ? shelfLines.join("\n") : "(none yet)"}`);
  if (lessons.length) describe.push(`Her past corrections:\n${lessons.map((l) => `- ${l}`).join("\n")}`);
  describe.push(`Today's date: ${body.today || new Date().toISOString().slice(0, 10)}`);
  parts.push({ type: "text", text: describe.join("\n\n") });

  try {
    const res = await fetch(API, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1500,
        system: SYSTEM,
        tools: [TOOL],
        tool_choice: { type: "tool", name: "file_item" },
        messages: [{ role: "user", content: parts }],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return json({ error: data?.error?.message || `Claude error ${res.status}` }, 502);
    }
    const use = (data.content || []).find((c) => c.type === "tool_use");
    if (!use) return json({ error: "Claude didn't file it" }, 502);
    return json({ result: use.input, link });
  } catch (e) {
    return json({ error: "Couldn't reach Claude" }, 502);
  }
};

export const config = { path: "/api/sort", method: ["POST"] };
