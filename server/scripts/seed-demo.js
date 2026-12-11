// Seeds one demo organization and ingests sample documents, notes and images.
// Usage: node scripts/seed-demo.js [--bulk=0] [--queries] [--email=...]
// --bulk=N adds N long synthetic documents, useful for a 1k-chunk timing check.
import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { Asset } from '../src/models/Asset.js';
import { registerOrganization } from '../src/services/authService.js';
import { enqueueIngestion } from '../src/services/ingestionQueue.js';
import { search } from '../src/services/searchService.js';
import * as storageService from '../src/services/storageService.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(HERE, 'demo-data');
const PASSWORD = 'Demo1234';

const TAGS = {
  'invoice-payment-terms': ['finance', 'invoices'],
  'quarterly-revenue-summary': ['finance', 'reports'],
  'security-policy': ['security', 'policy'],
  'backup-schedule': ['operations', 'backups'],
  'data-retention-policy': ['security', 'policy'],
  'remote-work-policy': ['people', 'policy'],
  'hiring-interview-rubric': ['people', 'hiring'],
  'onboarding-checklist': ['people', 'onboarding'],
  'customer-support-sla': ['support', 'policy'],
  'incident-response-runbook': ['operations', 'security'],
  'api-rate-limits': ['engineering', 'policy'],
  'release-process': ['engineering', 'process'],
  'brand-voice-guidelines': ['design', 'writing'],
  'design-system-colors': ['design', 'brand'],
  'product-roadmap': ['product', 'planning'],
  'marketing-campaign-brief': ['marketing', 'campaign'],
  'procurement-vendors': ['operations', 'vendors'],
  'expense-reimbursement': ['finance', 'policy'],
  'accessibility-checklist': ['engineering', 'design'],
  'office-floor-plan': ['operations', 'office'],
};

const NOTES = [
  {
    title: 'Weekly design sync notes',
    content:
      'We reviewed the new search page. The team agreed to show snippets under each title. Typography needs one more contrast pass. The green button stays for the primary action. Next week we test the empty state with five people.',
    tags: ['design', 'notes'],
  },
  {
    title: 'Team offsite planning',
    content:
      'The offsite is in October. Morning sessions cover the product roadmap and customer support. The afternoon is for workshops. Travel is booked through the company portal and meals follow the expense policy.',
    tags: ['people', 'planning'],
  },
];

const QUERIES = [
  'invoice payment terms',
  'how long are database backups kept',
  'password rotation security policy',
  'red circular logo',
  'remote work from home policy',
];

const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.png': 'image/png',
};

function parseArgs() {
  const args = {};
  for (const raw of process.argv.slice(2)) {
    const [key, value] = raw.replace(/^--/, '').split('=');
    args[key] = value ?? 'true';
  }
  return args;
}

const titleFromName = (name) => path.basename(name, path.extname(name)).replaceAll('-', ' ');

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function copyIntoVault(orgId, sourcePath) {
  const extension = path.extname(sourcePath);
  const relativePath = `${orgId}/${randomUUID()}${extension}`;
  const absolutePath = storageService.resolvePath(relativePath);
  storageService.ensureDir(path.dirname(absolutePath));
  await fsp.copyFile(sourcePath, absolutePath);
  return { relativePath, sizeBytes: (await fsp.stat(absolutePath)).size };
}

async function createFileAsset(orgId, ownerId, sourcePath, type, meta) {
  const { relativePath, sizeBytes } = await copyIntoVault(orgId, sourcePath);
  const asset = await Asset.create({
    orgId,
    ownerId,
    type,
    title: meta.title,
    description: meta.description ?? '',
    tags: meta.tags ?? [],
    originalName: path.basename(sourcePath),
    mimeType: MIME_BY_EXT[path.extname(sourcePath)] ?? 'application/octet-stream',
    sizeBytes,
    storagePath: relativePath,
    status: 'pending',
  });
  enqueueIngestion(asset);
  return asset;
}

function bulkDocumentText(index) {
  const openings = [
    'The operations reference explains how the team handles requests.',
    'This chapter records the agreed process for the vault.',
    'The guidance below comes from the internal handbook.',
  ];
  const topics = [
    'invoices and payment terms',
    'database backups and restore drills',
    'password rotation and access review',
    'search results and ranking quality',
    'customer support response times',
    'release checks and rollback steps',
  ];
  const lines = [];
  for (let i = 0; i < 160; i += 1) {
    const opening = openings[i % openings.length];
    const topic = topics[(i + index) % topics.length];
    lines.push(`${opening} Paragraph ${i + 1} covers ${topic} in the demo vault.`);
  }
  return lines.join(' ');
}

async function seedDocs(session, bulk) {
  const created = [];
  const docsDir = path.join(DATA_DIR, 'docs');
  const files = (await fsp.readdir(docsDir)).sort();

  for (const file of files) {
    const base = path.basename(file, path.extname(file));
    created.push(
      await createFileAsset(session.orgId, session.userId, path.join(docsDir, file), 'document', {
        title: titleFromName(file),
        description: `Demo document about ${titleFromName(file)}.`,
        tags: TAGS[base] ?? ['demo'],
      }),
    );
  }

  for (const note of NOTES) {
    const asset = await Asset.create({
      orgId: session.orgId,
      ownerId: session.userId,
      type: 'note',
      title: note.title,
      tags: note.tags,
      noteContent: note.content,
      status: 'pending',
    });
    enqueueIngestion(asset);
    created.push(asset);
  }

  for (let index = 1; index <= bulk; index += 1) {
    const fileName = `bulk-reference-${String(index).padStart(2, '0')}.txt`;
    const tempPath = path.join('/tmp', `vaultsearch-${randomUUID()}-${fileName}`);
    await fsp.writeFile(tempPath, bulkDocumentText(index));
    try {
      created.push(
        await createFileAsset(session.orgId, session.userId, tempPath, 'document', {
          title: `Bulk reference document ${index}`,
          description: 'Synthetic long document for performance checks.',
          tags: ['bulk'],
        }),
      );
    } finally {
      await fsp.rm(tempPath, { force: true });
    }
  }

  return created;
}

async function seedImages(session) {
  const imagesDir = path.join(DATA_DIR, 'images');
  const files = (await fsp.readdir(imagesDir)).sort();
  const created = [];

  for (const file of files) {
    created.push(
      await createFileAsset(session.orgId, session.userId, path.join(imagesDir, file), 'image', {
        title: titleFromName(file),
        description: 'Simple white shape on a coloured background.',
        tags: ['design', 'image'],
      }),
    );
  }
  return created;
}

async function waitForIngestion(orgId, expected) {
  const deadline = Date.now() + 20 * 60 * 1000;
  let lastLine = '';

  while (Date.now() < deadline) {
    const [ready, failed, unfinished] = await Promise.all([
      Asset.countDocuments({ orgId, status: 'ready' }),
      Asset.countDocuments({ orgId, status: 'failed' }),
      Asset.countDocuments({ orgId, status: { $in: ['pending', 'processing'] } }),
    ]);
    const line = `ready ${ready}/${expected}, failed ${failed}, unfinished ${unfinished}`;
    if (line !== lastLine) {
      console.log(line);
      lastLine = line;
    }
    if (unfinished === 0) return { ready, failed };
    await delay(1000);
  }
  throw new Error('Ingestion did not finish within 20 minutes');
}

async function runQueries(orgId) {
  console.log('\nSample queries:');
  for (const query of QUERIES) {
    const result = await search({ orgId, q: query, limit: 3 });
    const top = result.results
      .map(
        (item, index) =>
          `  ${index + 1}. [${item.type}] ${item.title} (score ${item.score.toFixed(4)}, ${item.matchedBy.join('+')})`,
      )
      .join('\n');
    console.log(`\n"${query}" -> ${result.total} result(s), ${result.tookMs} ms\n${top || '  (none)'}`);
  }
}

async function main() {
  const args = parseArgs();
  const bulk = Number(args.bulk ?? 0);
  const email = args.email ?? `demo-${Date.now()}@example.com`;
  const orgName = args.org ?? 'Demo Workspace';

  await connectDB(env.MONGODB_URI);
  const started = Date.now();

  // Search embeds with the real models here; the script is a manual tool, not a test.
  console.log(`Seeding "${orgName}" (${email}) into ${env.MONGODB_URI}`);

  const registered = await registerOrganization({
    orgName,
    name: 'Demo Admin',
    email,
    password: PASSWORD,
  });
  const session = {
    orgId: registered.organization.id,
    userId: registered.user.id,
  };

  const assets = [...(await seedDocs(session, bulk)), ...(await seedImages(session))];
  console.log(`Created ${assets.length} assets (${bulk} bulk docs). Waiting for ingestion...`);

  const { ready, failed } = await waitForIngestion(session.orgId, assets.length);
  const chunks = await Asset.aggregate([
    { $match: { orgId: new mongoose.Types.ObjectId(session.orgId) } },
    { $group: { _id: null, total: { $sum: '$chunkCount' } } },
  ]);

  console.log('\nSeed complete');
  console.log(`  org: ${orgName} (${session.orgId})`);
  console.log(`  login: ${email} / ${PASSWORD}`);
  console.log(`  assets ready: ${ready}, failed: ${failed}`);
  console.log(`  text chunks: ${chunks[0]?.total ?? 0}`);
  console.log(`  total time: ${Math.round((Date.now() - started) / 1000)} s`);

  if (args.queries) await runQueries(session.orgId);
}

main()
  .then(async () => {
    await disconnectDB();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('Seed failed:', error);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
