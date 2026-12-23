# Two-player quiz implementation plan

**Goal:** build the quiz in `quiz/` as static pages.
**Spec:** `docs/superpowers/specs/2026-12-23-two-player-quiz-design.md`
**Tech:** plain ES modules, vendored mqtt.js and qrcode-generator, `node --test`, Playwright for the end-to-end run.

- [x] **1. Rules** (`js/game.js`, `tests/game.test.mjs`): pure state machine, `newGame`, `join`, `advance`, `act`, `tick`, `viewFor`, `scores`. Tests: scoring, timeouts, own-pace progress, stale/duplicate answers ignored, end round early, tie-breaks, no answer leaked in a view, phone takeover.
- [x] **2. Pack** (`js/pack.js`, `tools/pack.mjs`, `pack.json`): `validatePack`, `sealPack`, `openPack` (PBKDF2 + AES-GCM), IndexedDB store.
- [x] **3. Link** (`js/net.js`): `connect({code, role, id, onMessage, onStatus})` over three relays. Phones repeat a small hello with any unacknowledged action; the host answers with the view if the phone's copy is old.
- [x] **4. Pages**: `index.html` (phone), `host.html` (TV), `setup.html` (edit, replace pictures, export/import).
- [x] **5. End-to-end** against a local relay: full game, reload of phone and host mid-round, tie-break, third phone refused.

## Review focus
- Phone locks mid-question: loses at most that question.
- Host page reloads mid-round: game resumes.
- Same message arriving from several relays: counted once.
- Both players use the same name: still distinguishable.
- Names or question text containing HTML: shown as text.
