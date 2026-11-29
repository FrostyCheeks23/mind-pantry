# Mind Pantry changelog

Every released version, newest first. Each version is tagged in git (`v0.1.0` and so on) so any version can be
restored. To roll back the live app, redeploy an older version's tag (or use Netlify's "Publish deploy" on an
older deploy). New features bump the middle number; fixes bump the last.

## [Unreleased]

## [0.3.1] - 2026-11-28

### Changed
- Rewrote the "Dump it" Shortcut guide after a real build on an iPhone: 12 small steps in the order the Shortcuts
  app actually allows (passcode Text first, since the ⓘ button stays gray on an empty shortcut).
- Each step ends with "You should see:" so you can check your work as you go.
- Calls out the actions that fill themselves in with the wrong variable, and how to fix them with Clear Variable.
- Shows your own passcode with a Copy button, explains the variable bar above the keyboard, and notes that
  Request Body only appears after switching to POST.
- Added a "When it's done, it reads like this" checklist and an "If something goes wrong" section matched to
  each error message.
- Notes the "Always Allow" prompt on first use, and that people you share the Shortcut with don't build anything.

## [0.3.0] - 2026-11-28

### Added
- "Dump it" from other apps: an iPhone Shortcut that shows up in the Share menu (Facebook, Instagram, Safari,
  Photos and more) and works with "Hey Siri, Dump it" for dictated ideas. It sends links, text and photos to a
  private, passcode-protected holding spot.
- The app picks up anything waiting every time it opens or comes back to the screen, saves it on the phone,
  sorts it, deletes it from the holding spot, and shows "N things came in from Dump it".
- Settings > "Dump it" Shortcut > Set up: a step-by-step guide to build the Shortcut, with copy buttons for the
  address and header, plus how to share it to another iPhone.
- Things left in the holding spot are cleared automatically after 30 days.

## [0.2.4] - 2026-11-28

### Changed (polish pass across the whole app)
- Item page: shelf and section are now tidy "Filed in" rows with proper chevrons instead of raw dropdowns.
- Voice note: the words box is a full-width, properly styled field.
- Text boxes: no more resize handles, an accent outline when typing, and the note box grows with its text.
- List rows: the time sits beside the title, so the shelf tag no longer wraps onto its own line.
  Rows without a picture get a soft color tile by type (note, link, voice, file).
- Bottom tabs use matching line icons.
- The "Put it in the pantry" button is a clean muted gray until there's something to save.
- Matching heights for inputs and buttons, a Cancel button on the shelf editor, tighter passcode screen,
  and a toast that no longer wraps awkwardly.

## [0.2.3] - 2026-11-28

### Added
- YouTube transcripts: when a YouTube video (including Shorts) has captions, the app reads what's said in the
  video and Claude turns spoken recipes and instructions into a clean ingredient list and steps.
  Best effort: YouTube sometimes blocks this, and then it falls back to the title, description and thumbnail.
- Videos she saves herself: Claude now looks at 6 to 8 frames spread through the video instead of one, and
  reads on-screen text like ingredients, amounts and steps.

## [0.2.2] - 2026-11-28

### Fixed
- YouTube (including Shorts), TikTok and Vimeo links were saved as just "YouTube" because those sites block
  page reading. They now use the sites' official lookup for the title, creator and thumbnail, and YouTube
  descriptions are read when available, so recipes in the description get saved as text.
- Claude now also looks at a link's preview picture when sorting, which helps a lot with short food videos.

## [0.2.1] - 2026-11-28

### Fixed
- Guided setup failed with "Couldn't reach the shelf builder". The shelf builder now falls back to the
  everyday sorting model when the larger model is refused, and logs the reason on the server.
- Clearer message if the shelf builder ever fails, including the reason.

## [0.2.0] - 2026-11-28

"Make it yours"

### Added
- Guided setup: asks her name (Kara by default), what she usually saves (tap-to-pick plus her own words),
  then Claude designs her shelves with a note for each and sections where they help. Rename or drop any before
  accepting. Existing items get re-filed into the new shelves automatically.
- Sections inside shelves (Recipes > Christmas Baking, Grandkids > Gift Ideas). Shelf pages show section
  "drawers" with counts to filter by.
- Sorting reads each shelf's note in her words, files into sections, and learns from her: every time she moves
  something, it remembers and does the same next time.
- Automatic tidy-ups: every dozen or so new things (at most every two days) Claude quietly makes sections and
  moves misfiled things, then shows a "✨ I tidied your pantry" card with Undo. Also "Tidy up now" in Settings.
- Shelf editor: name, emoji, lid color, note, sections, pin to top, delete (its things get re-sorted).
- Greeting uses her name. Settings: change name, redo setup, tidy now, forget what it learned.
- Backups now include her shelves' notes and sections, her profile and what it learned.

## [0.1.1] - 2026-11-28

### Fixed
- Saved links are easy to open: a big "Open link" button on the item page, a tappable link card,
  and a ↗ button on every list row that has a link.
- The app now keeps the exact link that was pasted. Before, a site like Facebook could swap it for a login page.
- Links typed inside a note show up as tappable buttons under the note.

## [0.1.0] - 2026-11-28

### Added
- Dump screen: type, paste, add photos or videos, record a voice note, or attach any file. One tap puts it in the pantry.
- Voice notes record audio and show the words live using the iPhone's own speech recognition (or the keyboard mic).
- Claude sorts every item: a short title, a shelf, tags, a summary, any text it can read in photos and PDFs,
  and to-dos when there are real ones. Links are opened and summarized.
- Pantry: shelves as jars with counts, an "Everything" jar, a "Still sorting" jar, and search across everything.
- Item page: the photo, video, recording, file or link; editable title, shelf and note; tags; re-sort, share, delete.
- Works offline: dumps are saved right away and sorted when the phone is back online.
- Backup to iCloud Drive (one file with everything) and restore, plus a monthly backup reminder.
- Passcode so only family can use the Claude sorting.
- Home Screen app with the Mind Pantry jar icon, light and dark mode.
