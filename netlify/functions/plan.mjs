// Mind Pantry: the "curator".
// mode "setup": from what she says she saves, design her shelves (with notes and sections).
// mode "tidy": look over everything she has and suggest a few improvements (new sections, better homes).
// Nothing is stored here.

const API = "https://api.anthropic.com/v1/messages";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function authorized(req) {
  const pass = Netlify.env.get("PANTRY_PASSCODE");
  if (!pass) return false;
  return (req.headers.get("x-pantry-key") || "").trim() === pass.trim();
}

const SHELF_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", description: "1 to 3 words, Title Case" },
    emoji: { type: "string", description: "One emoji" },
    note: { type: "string", description: "One short sentence, in her voice, saying what goes here" },
    sections: { type: "array", items: { type: "string" }, description: "0 to 8 section names" },
  },
  required: ["name", "emoji", "note", "sections"],
};

const SETUP_TOOL = {
  name: "propose_pantry",
  description: "Propose her starting shelves.",
  input_schema: {
    type: "object",
    properties: {
      greeting: { type: "string", description: "One warm sentence to her, using her name" },
      shelves: { type: "array", items: SHELF_SCHEMA, description: "6 to 14 shelves" },
    },
    required: ["greeting", "shelves"],
  },
};

const TIDY_TOOL = {
  name: "tidy_pantry",
  description: "Suggest a small, careful tidy-up.",
  input_schema: {
    type: "object",
    properties: {
      new_shelves: { type: "array", items: SHELF_SCHEMA },
      new_sections: {
        type: "array",
        items: {
          type: "object",
          properties: { shelf: { type: "string" }, name: { type: "string" } },
          required: ["shelf", "name"],
        },
      },
      moves: {
        type: "array",
        items: {
          type: "object",
          properties: {
            i: { type: "integer", description: "Item number" },
            shelf: { type: "string" },
            section: { type: "string", description: "Section name or empty" },
          },
          required: ["i", "shelf"],
        },
      },
      summary: { type: "string", description: "One friendly sentence about what changed, or empty if nothing" },
    },
    required: ["new_shelves", "new_sections", "moves", "summary"],
  },
};

const SETUP_SYSTEM = `You are setting up a personal "Mind Pantry" for one person: a place where she dumps ideas,
recipes, photos, links and notes, and they get filed onto shelves automatically. Design her starting shelves
from what she tells you she saves. Make them feel like hers: use her words, her interests, the people she
mentions. Each shelf gets one emoji, a short name, a one-sentence note in her voice that says what belongs
there (the sorter reads these notes), and sections only where they clearly help (Recipes almost always does:
for example Breakfast, Appetizers & Snacks, Main Dishes, Sides, Soups, Desserts & Treats, Drinks, Holiday,
adjusted to what she cooks). Include a general "Ideas" shelf and a catch-all for odds and ends.
Keep it to 6 to 14 shelves. Warm, simple, no jargon.`;

const TIDY_SYSTEM = `You are the quiet curator of a personal "Mind Pantry". Look over her items and suggest a SMALL,
careful tidy-up so things stay easy to find without her having to organize anything.

Rules:
- Respect her shelves, her shelf notes and her past corrections. Never remove or rename her shelves.
- Create a new section only when at least 3 items clearly share a theme on that shelf. Keep sections few
  (at most 10 per shelf) and broad.
- Move an item only when its new home is clearly better (wrong shelf, or it belongs in a section).
  If in doubt, leave it. Moving nothing is a fine answer.
- Create a new shelf only when 4 or more items clearly belong together and no shelf fits them.
- The summary is one friendly sentence to her, like "I made a Christmas section in Recipes and moved 4 cookie
  recipes into it." Empty if nothing changed.`;

async function callClaude(key, model, system, tool, text) {
  const res = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model,
      max_tokens: 4000,
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: tool.name },
      messages: [{ role: "user", content: text }],
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `Claude error ${res.status}`);
  const use = (data.content || []).find((c) => c.type === "tool_use");
  if (!use) throw new Error("No answer from Claude");
  return use.input;
}

function shelfLines(shelves) {
  return (shelves || []).map((s) => {
    const secs = s.sections && s.sections.length ? ` | sections: ${s.sections.join(", ")}` : "";
    const note = s.note ? ` | her note: ${s.note}` : "";
    const count = s.count != null ? ` (${s.count} items)` : "";
    return `- ${s.name}${count}${note}${secs}`;
  }).join("\n");
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!authorized(req)) return json({ error: "Wrong passcode" }, 401);
  const key = Netlify.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "The Claude API key isn't set up yet" }, 500);
  const models = [...new Set([
    Netlify.env.get("CLAUDE_PLAN_MODEL") || "claude-sonnet-5-5",
    Netlify.env.get("CLAUDE_MODEL") || "claude-haiku-5-5",
  ])];
  // Try the bigger model first; if Claude refuses it, use the everyday model that the sorter already uses.
  const ask = async (system, tool, text) => {
    let last;
    for (const m of models) {
      try {
        return await callClaude(key, m, system, tool, text);
      } catch (e) {
        last = e;
        console.error(`plan: model ${m} failed: ${e.message}`);
      }
    }
    throw last;
  };

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }

  try {
    if (body.mode === "setup") {
      const lines = [
        `Her name: ${body.name || "(not given)"}`,
        `Things she picked: ${(body.picks || []).join(", ") || "(none)"}`,
        `In her own words: ${String(body.about || "").slice(0, 3000) || "(nothing)"}`,
      ];
      if (Array.isArray(body.sampleTitles) && body.sampleTitles.length) {
        lines.push(`Things already in her pantry:\n${body.sampleTitles.slice(0, 60).map((t) => `- ${t}`).join("\n")}`);
      }
      const result = await ask(SETUP_SYSTEM, SETUP_TOOL, lines.join("\n\n"));
      return json({ result });
    }

    if (body.mode === "tidy") {
      const items = (body.items || []).slice(0, 400);
      if (!items.length) return json({ result: { new_shelves: [], new_sections: [], moves: [], summary: "" } });
      const lines = [];
      if (body.profile && body.profile.about) lines.push(`About her: ${String(body.profile.about).slice(0, 1500)}`);
      lines.push(`Her shelves:\n${shelfLines(body.shelves)}`);
      if (Array.isArray(body.lessons) && body.lessons.length) {
        lines.push(`Her past corrections:\n${body.lessons.slice(-20).map((l) => `- ${l}`).join("\n")}`);
      }
      lines.push(
        `Her items (number | title | shelf > section | tags):\n` +
          items.map((it) => `${it.i} | ${it.t} | ${it.s}${it.c ? " > " + it.c : ""} | ${(it.g || []).join(", ")}`).join("\n")
      );
      const result = await ask(TIDY_SYSTEM, TIDY_TOOL, lines.join("\n\n"));
      return json({ result });
    }

    return json({ error: "Unknown mode" }, 400);
  } catch (e) {
    console.error(`plan: ${body.mode} failed: ${e.message}`);
    return json({ error: e.message || "Couldn't reach Claude" }, 502);
  }
};

export const config = { path: "/api/plan", method: ["POST"] };
