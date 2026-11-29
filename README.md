# Mind Pantry

Dump anything in: text, photos, videos, voice notes, links, files. Claude sorts each one onto a shelf with a
title, tags and a summary, and it stays searchable forever. Built as a Home Screen web app for iPhone.

- `public/` is the app (plain HTML, CSS and JavaScript; no build step). Everything is stored on the phone in IndexedDB.
- `netlify/functions/sort.mjs` is the only server code: it checks the passcode and asks Claude to sort an item.
  Nothing is stored on the server.

## Settings on Netlify (environment variables, scope: Functions)

- `ANTHROPIC_API_KEY`: the Claude API key.
- `PANTRY_PASSCODE`: the passcode typed into the app the first time.
- `CLAUDE_MODEL` (optional): defaults to `claude-haiku-5-5`.

Versions are tracked in `VERSION` and `CHANGELOG.md`.

## Deploying

Netlify builds `main` automatically on every push. The repo is public because Netlify's free plan only builds
private repos for the account owner's own commits. Nothing secret lives in the code: the API key and passcode
are Netlify environment variables, and all notes stay on the phone.
