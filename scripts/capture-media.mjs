// Capture README screenshots and the demo walkthrough video with Playwright.
// The app must already be running with the demo seed loaded. Usage:
//   BASE_URL=http://localhost:5173 EMAIL=demo-123@example.com PASSWORD=Demo1234 \
//     node scripts/capture-media.mjs [--only=name1,name2] [--video-only]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const FIXTURES = path.join(HERE, 'fixtures');

const args = {};
for (const raw of process.argv.slice(2)) {
  const [key, value] = raw.replace(/^--/, '').split('=');
  args[key] = value ?? 'true';
}
const only = args.only ? new Set(args.only.split(',').map((s) => s.trim())) : null;
const want = (name) => !only || only.has(name);

const BASE_URL = (process.env.BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
// API base used only to find the PDF asset id (see openAssetByApi). Defaults
// to the port in server/.env; override with API_URL when you use another port.
const API_URL = (process.env.API_URL || 'http://localhost:5050/api').replace(/\/$/, '');
const EMAIL = process.env.EMAIL;
const PASSWORD = process.env.PASSWORD;

function fail(message) {
  console.error(`capture-media: ${message}`);
  process.exit(1);
}

if (!EMAIL || !PASSWORD) {
  fail(
    'EMAIL and PASSWORD are required. Use the login printed by the demo seed, for example:\n' +
      '  BASE_URL=http://localhost:5173 EMAIL=demo-...@example.com PASSWORD=Demo1234 node scripts/capture-media.mjs',
  );
}

const TEXTLESS_PDF = path.join(FIXTURES, 'textless.pdf');
if (!existsSync(TEXTLESS_PDF)) fail(`missing fixture ${TEXTLESS_PDF}`);

const pause = (page, ms = 1000) => page.waitForTimeout(ms);

async function login(page) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel(/email/i).first().fill(EMAIL);
  await page.getByLabel(/password/i).first().fill(PASSWORD);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30000 });
}

async function shot(page, name) {
  const target = path.join(SHOTS, name);
  await page.screenshot({ path: target });
  const { size } = await fsp.stat(target);
  console.log(`  wrote ${name} (${Math.round(size / 1024)} KB)`);
  return target;
}

// The Library page lists assets; a row or card links to /assets/:id.
async function openAsset(page, titlePattern) {
  const link = page.locator(`a[href^="/assets/"]`, { hasText: titlePattern }).first();
  await link.waitFor({ state: 'visible', timeout: 30000 });
  await link.click();
  await page.waitForURL(/\/assets\//, { timeout: 30000 });
}

// Find an asset id through the app's own API (same token the UI uses), then open
// its detail page in the browser. Cards do not show the file name or MIME type,
// so this is the reliable way to pick the PDF (not the same-titled TXT).
async function openAssetByApi(page, query, pick) {
  // The app token lives in localStorage; read it here, then call the API from
  // Node (fetch). Call the same API origin the client is configured with.
  const token = await page.evaluate(() => localStorage.getItem('vaultsearch.token'));
  const res = await fetch(`${API_URL}/assets?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`asset lookup failed: HTTP ${res.status}`);
  const data = await res.json();
  const found = pick(data.items || []);
  if (!found) throw new Error(`no asset found for query ${query}`);
  await page.goto(`${BASE_URL}/assets/${found.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/assets\//, { timeout: 30000 });
  return found.id;
}

async function waitReady(page, timeoutMs = 180000) {
  // The new upload card is first in the list. Wait until the first card's
  // status badge says Ready (other seeded assets are already ready).
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // If the detail page is open, it polls itself; the badge text flips to Ready.
    const firstCard = page.locator('a[href^="/assets/"]').first();
    const text = (await firstCard.innerText().catch(() => '')).toLowerCase();
    if (text.includes('ready')) return;
    await page.waitForTimeout(1500);
  }
  throw new Error('timed out waiting for assets to become ready');
}

async function uploadViaUi(page, filePath) {
  const input = page.locator('input[type="file"]').first();
  await input.setInputFiles(filePath);
}

// --- Individual captures -------------------------------------------------

async function captureRegister(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE_URL}/register`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: /create your workspace/i }).waitFor({ timeout: 30000 });
  await shot(page, 'register.png');
  await ctx.close();
}

async function captureLibraryList(page) {
  await page.goto(`${BASE_URL}/library`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /^list$/i }).first().click();
  await page.waitForTimeout(1200);
  await shot(page, 'library-list.png');
}

async function captureNewNote(page) {
  await page.goto(`${BASE_URL}/library`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /new note/i }).first().click();
  await page.getByPlaceholder(/title/i).first().waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  await shot(page, 'new-note.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
}

async function captureAssetDetailPdf(page) {
  await page.goto(`${BASE_URL}/library`, { waitUntil: 'domcontentloaded' });
  await openAssetByApi(
    page,
    'type=document&limit=50',
    (items) => items.find((a) => a.mimeType === 'application/pdf' && /invoice/i.test(a.title)),
  );
  await page.waitForTimeout(2500); // let the PDF preview load (or its fallback text)
  await shot(page, 'asset-detail-pdf.png');
}

// Throttle the upload route so the progress bar is visible long enough to shoot.
// A 6 s delay froze the bar at 0%: route.fulfill would jump to 100%. Instead we
// abort the real request after the shot (server saw nothing) — the queue item
// then shows an error, which is fine: the capture is the in-flight state.
async function captureUploadProgress(page) {
  await page.goto(`${BASE_URL}/library`, { waitUntil: 'domcontentloaded' });
  await page.route('**/assets/upload', async (route) => {
    await new Promise((r) => setTimeout(r, 8000));
    await route.abort().catch(() => {});
  });
  await uploadViaUi(page, path.join(FIXTURES, 'textless.pdf'));
  try {
    await page
      .getByRole('progressbar')
      .first()
      .waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(800);
    await shot(page, 'upload-progress.png');
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
}

async function captureAssetFailed(page) {
  await page.goto(`${BASE_URL}/library`, { waitUntil: 'domcontentloaded' });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await uploadViaUi(page, TEXTLESS_PDF);
  // The upload itself succeeds (202); ingestion then fails with 422 (no text).
  await page.waitForTimeout(1500);
  // Open the newest asset that contains the fixture name, or the first Failed card.
  // The upload is the newest asset, so it is first in the library list.
  const failedLink = page.locator('a[href^="/assets/"]', { hasText: /textless|failed/i }).first();
  const fallback = page.locator('a[href^="/assets/"]').first();
  const target = (await failedLink.count()) > 0 ? failedLink : fallback;
  await target.waitFor({ state: 'visible', timeout: 30000 });
  await target.click();
  await page.waitForURL(/\/assets\//, { timeout: 30000 });
  // Ingestion retries, then marks the asset failed with the 422 message.
  await page.getByText(/no extractable text/i).first().waitFor({ timeout: 180000 });
  await page.getByRole('button', { name: /reprocess/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(600);
  await shot(page, 'asset-failed.png');
}

// Member login -> /team redirects to /. Capture that landed page.
async function captureMemberBlocked(browser) {
  const memberEmail = process.env.MEMBER_EMAIL;
  const memberPassword = process.env.MEMBER_PASSWORD;
  if (!memberEmail || !memberPassword) {
    console.log('  skipped member-blocked.png (set MEMBER_EMAIL + MEMBER_PASSWORD)');
    return;
  }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel(/email/i).first().fill(memberEmail);
  await page.getByLabel(/password/i).first().fill(memberPassword);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30000 });
  await page.goto(`${BASE_URL}/team`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await shot(page, 'member-blocked.png');
  await ctx.close();
}

// --- Demo walkthrough video (exact script from the task) ------------------

async function recordWalkthrough(browser) {
  const videoDir = path.join('/tmp', `vaultsearch-video-${Date.now()}`);
  await fsp.mkdir(videoDir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();

  console.log('  video: login');
  await login(page);
  await pause(page, 3000);

  console.log('  video: library (ready assets)');
  await page.goto(`${BASE_URL}/library`, { waitUntil: 'domcontentloaded' });
  await page.locator('a[href^="/assets/"]').first().waitFor({ state: 'visible', timeout: 30000 });
  await pause(page, 7000);

  console.log('  video: upload a PDF and watch it become ready');
  await uploadViaUi(page, path.join(ROOT, 'server', 'scripts', 'demo-data', 'docs', 'invoice-payment-terms.pdf'));
  await page.getByText(/uploading/i).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await waitReady(page);
  await pause(page, 5000);

  console.log('  video: search "invoice payment terms"');
  await page.goto(`${BASE_URL}/search`, { waitUntil: 'domcontentloaded' });
  const box = page.locator('#search-input');
  await box.waitFor({ state: 'visible', timeout: 30000 });
  await box.fill('invoice payment terms');
  await page.getByText(/results? in/i).first().waitFor({ timeout: 60000 });
  await pause(page, 7000);

  console.log('  video: search "red circular logo" with Images filter');
  await box.fill('red circular logo');
  await page.getByRole('button', { name: /^images$/i }).first().click();
  await page.waitForTimeout(5000);
  await pause(page, 4000);

  console.log('  video: open an image');
  const img = page.locator('a[href^="/assets/"]').first();
  await img.waitFor({ state: 'visible', timeout: 30000 });
  await img.click();
  await page.waitForURL(/\/assets\//, { timeout: 30000 });
  await page.waitForTimeout(6000);

  console.log('  video: find similar');
  await page.getByRole('link', { name: /find similar/i }).first().click();
  await page.waitForURL(/similar=/, { timeout: 30000 });
  await page.getByText(/results? in/i).first().waitFor({ timeout: 60000 }).catch(() => {});
  await pause(page, 8000);

  console.log('  video: team page');
  await page.goto(`${BASE_URL}/team`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(8000);

  const video = page.video();
  await ctx.close();
  const webm = await video.path();
  console.log(`  recorded ${webm}`);
  return { webm, videoDir };
}

// --- main ------------------------------------------------------------------

async function main() {
  // Fail clearly when the app is not reachable.
  try {
    const res = await fetch(BASE_URL, { signal: AbortSignal.timeout(8000) });
    if (!res.ok && res.status >= 500) throw new Error(`HTTP ${res.status}`);
  } catch (error) {
    fail(
      `cannot reach the app at ${BASE_URL} (${error.message}).\n` +
        'Start the API and client first, and load the demo seed:\n' +
        '  npm run dev:memory --workspace server   # terminal 1\n' +
        '  npm run dev --workspace client          # terminal 2\n' +
        '  node server/scripts/seed-demo.js --queries\n' +
        'Then run this script with BASE_URL, EMAIL and PASSWORD set.',
    );
  }

  const browser = await chromium.launch();
  try {
    if (want('register')) {
      console.log('register.png');
      await captureRegister(browser);
    }

    if (want('member-blocked')) {
      console.log('member-blocked.png');
      await captureMemberBlocked(browser);
    }

    const needSession =
      want('library-list') || want('new-note') || want('asset-detail-pdf') ||
      want('upload-progress') || want('asset-failed') || want('video');

    if (needSession) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      console.log('login (shared session)');
      await login(page);

      if (want('library-list')) {
        console.log('library-list.png');
        await captureLibraryList(page);
      }
      if (want('new-note')) {
        console.log('new-note.png');
        await captureNewNote(page);
      }
      if (want('asset-detail-pdf')) {
        console.log('asset-detail-pdf.png');
        await captureAssetDetailPdf(page);
      }
      if (want('upload-progress')) {
        console.log('upload-progress.png');
        await captureUploadProgress(page);
      }
      if (want('asset-failed')) {
        console.log('asset-failed.png');
        await captureAssetFailed(page);
      }
      await ctx.close();

      if (want('video') && !args['video-only']) {
        // fallthrough handled below
      }
    }

    if (want('video')) {
      console.log('demo walkthrough video');
      const { webm } = await recordWalkthrough(browser);
      const outWebm = path.join(SHOTS, 'demo.webm');
      await fsp.copyFile(webm, outWebm);
      console.log(`  wrote demo.webm (${Math.round((await fsp.stat(outWebm)).size / 1024)} KB)`);
      console.log('  converting with scripts/make-gif.sh ...');
      await new Promise((resolve, reject) => {
        const child = spawn('bash', [path.join(HERE, 'make-gif.sh'), outWebm], {
          stdio: 'inherit',
        });
        child.on('error', reject);
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`make-gif.sh exited ${code}`))));
      }).catch((error) => {
        console.error(`  make-gif.sh failed (${error.message}). demo.webm is kept; run: bash scripts/make-gif.sh docs/screenshots/demo.webm`);
      });
    }
  } finally {
    await browser.close();
  }
  console.log('capture-media: done');
}

main().catch((error) => fail(error.stack || error.message));
