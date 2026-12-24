The Consignment Clerk has a new version (Dec 2026). See README.md and https://jonathangeorgegatz.github.io/consignment-clerk/

# The Consignment Clerk

Free tool from Episode 56 on Jonathan Gatz's YouTube channel.

**Open it:** https://jonathangeorgegatz.github.io/consignment-clerk/

Consignor payouts for a small consignment or resale shop. Each consignor's share lives on their contract ("consignor gets 40%"),
every monthly check shows its math in one line, refunds come off the month they happen (a paid month never changes), refunds that
beat sales carry into next month instead of going negative, and items past their contract date are flagged for a call. Install it
to your home screen; it works offline and saves everything on your device only. Built with the same App Kit as the other free tools.

**Build it yourself:** [build.html](build.html) has the five prompts, what you should see after each, and the wrong turns.

Files: `index.html` (the app, one file) · `engine.js` (the money rules) · `test.js` (22 checks: `node test.js`) ·
`draft1_FIRST_BUILD_NOT_THE_TOOL.html` (the first draft from the video, wrong on purpose) · `engine_v0_first_version.js`
(the engine before the carry fix: `node test.js engine_v0_first_version.js` fails one check) · `sample.json` (the made-up sample shop).
