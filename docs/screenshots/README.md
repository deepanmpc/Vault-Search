# Screenshots

All screenshots are 1280x900 with the demo seed loaded.
All files are under 2 MB. The GIF is under 10 MB.

Captured and present:

- `login.png` — /login
- `register.png` — /register
- `search-home.png` — / (search home)
- `search-results.png` — search "invoice payment terms"
- `search-images.png` — search "red circular logo" with Images filter
- `search-similar.png` — find similar for one asset
- `search-empty.png` — search with no matches
- `library-grid.png` — /library grid view
- `library-list.png` — /library list view with filters
- `upload-progress.png` — upload in progress on /library
- `new-note.png` — new-note dialog on /library
- `asset-detail-document.png` — document detail (text preview)
- `asset-detail-image.png` — image detail
- `asset-detail-pdf.png` — PDF detail
- `asset-failed.png` — failed asset detail with error and Reprocess button
- `member-blocked.png` — member opened /team and landed on Search home
- `demo.gif` — walkthrough: login, library, upload a PDF, two searches, image detail, find similar, team page (about 62 s, 960px wide, 10 fps)
- `demo.mp4` — same walkthrough as MP4, for YouTube (unlisted) or local play

## How to capture

1. Install Playwright once (repo root only):

   ```bash
   npm install
   npx playwright install chromium
   ```

2. Start the API and the client. Load the demo seed.
   The seed prints a login email. The password is `Demo1234`.

   ```bash
   # Terminal 1 — API (in-memory MongoDB path needs no local MongoDB)
   npm run dev:memory --workspace server

   # Terminal 2 — client
   npm run dev --workspace client

   # Terminal 3 — seed (run from the server folder so server/.env loads)
   cd server && node scripts/seed-demo.js --queries
   ```

   Optional: create a member account for `member-blocked.png`.
   In the app, sign in as the admin, open Team, and add a member
   with role `member`. The seed itself creates only the admin.

3. Run the capture script. Set `BASE_URL`, `EMAIL` and `PASSWORD`
   to the client URL and the seed login. Set `API_URL` when your
   API port is not 5050. The script fails with a clear message
   when the app is not running or a value is missing.

   ```bash
   BASE_URL=http://localhost:5173 \
   API_URL=http://localhost:5050/api \
   EMAIL=demo-123@example.com PASSWORD=Demo1234 \
   node scripts/capture-media.mjs
   ```

   Useful options:

   - `--only=register,library-list` — capture only named shots
     (names: `register`, `member-blocked`, `library-list`,
     `new-note`, `asset-detail-pdf`, `upload-progress`,
     `asset-failed`, `video`).
   - `MEMBER_EMAIL` + `MEMBER_PASSWORD` — also capture
     `member-blocked.png`. Without them that one shot is skipped.

4. For the video, the script needs ffmpeg:

   ```bash
   brew install ffmpeg        # macOS
   sudo apt install ffmpeg    # Debian / Ubuntu
   ```

   The script converts the recorded walkthrough with
   `scripts/make-gif.sh` (palettegen, 960px wide, 10 fps, under
   10 MB) and writes `demo.mp4`. To convert by hand:

   ```bash
   bash scripts/make-gif.sh docs/screenshots/demo.webm
   ```

5. Review each screenshot before you commit it. Check that no
   real secret is visible. Only demo credentials may appear.

Notes on hard states:

- `upload-progress.png`: the script uploads a real small file
  and holds the request with a throttled route, so the progress
  bar is visible long enough to capture.
- `asset-failed.png`: the script uploads
  `scripts/fixtures/textless.pdf` (a PDF with no text layer).
  The app creates the asset, ingestion fails, and the detail
  page shows the 422 message "No extractable text (scanned
  PDF?)" with a Reprocess button.

The app rate-limits requests (300 per 15 minutes). A full
capture run plus retries can hit that limit. If you see
`RATE_LIMITED`, restart the API and re-run with `--only`.
