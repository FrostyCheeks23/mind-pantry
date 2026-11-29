# Mind Pantry changelog

Every released version, newest first. Each version is tagged in git (`v0.1.0` and so on) so any version can be
restored. To roll back the live app, redeploy an older version's tag (or use Netlify's "Publish deploy" on an
older deploy). New features bump the middle number; fixes bump the last.

## [Unreleased]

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
