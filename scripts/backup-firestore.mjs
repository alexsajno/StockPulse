import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp, GeoPoint, DocumentReference } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'backup-config.json');
const BACKUP_FILE_PATTERN = /^stockpulse-backup-\d{4}-\d{2}-\d{2}\.json$/;

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(`Missing config file at ${CONFIG_PATH}`);
  }
  const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

  const backupIntervalHours = parseNumberEnv(
    process.env.BACKUP_INTERVAL_HOURS,
    raw.backup_interval_hours,
    'backup_interval_hours'
  );
  const intervalGraceMinutes = parseNumberEnv(
    process.env.INTERVAL_GRACE_MINUTES,
    raw.interval_grace_minutes ?? 0,
    'interval_grace_minutes'
  );
  const maxCapacityMb = parseNumberEnv(
    process.env.MAX_CAPACITY_MB,
    raw.max_capacity_mb,
    'max_capacity_mb'
  );
  const maxBackups = parseNumberEnv(
    process.env.MAX_BACKUPS,
    raw.max_backups ?? 3,
    'max_backups'
  );
  const backupsDirRel = (process.env.BACKUPS_DIR || raw.backups_dir || 'backups').trim();

  if (backupIntervalHours < 0) {
    throw new Error('backup_interval_hours must be >= 0');
  }
  if (intervalGraceMinutes < 0) {
    throw new Error('interval_grace_minutes must be >= 0');
  }
  if (maxCapacityMb <= 0) {
    throw new Error('max_capacity_mb must be > 0');
  }
  if (!Number.isInteger(maxBackups) || maxBackups < 1) {
    throw new Error('max_backups must be an integer >= 1');
  }

  return {
    backupIntervalHours,
    intervalGraceMinutes,
    maxCapacityMb,
    maxCapacityBytes: Math.floor(maxCapacityMb * 1024 * 1024),
    maxBackups,
    backupsDirRel,
    backupsDirAbs: path.resolve(REPO_ROOT, backupsDirRel)
  };
}

function parseNumberEnv(envVal, fallback, fieldName) {
  if (envVal !== undefined && String(envVal).trim() !== '') {
    const parsed = Number(envVal);
    if (!Number.isFinite(parsed)) {
      throw new Error(`Invalid numeric value for ${fieldName}: "${envVal}"`);
    }
    return parsed;
  }
  const parsed = Number(fallback);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid numeric config value for ${fieldName}: "${fallback}"`);
  }
  return parsed;
}

function setGitHubOutput(name, value) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  fs.appendFileSync(outputPath, `${name}=${String(value)}\n`, 'utf8');
}

function appendStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  fs.appendFileSync(summaryPath, `${markdown.trim()}\n\n`, 'utf8');
}

function formatBytesToMB(bytes) {
  return Number((bytes / (1024 * 1024)).toFixed(4));
}

function findLastBackupTimestamp(backupsDirAbs) {
  const metaPath = path.join(backupsDirAbs, 'backup-meta.json');
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta.lastBackupAt) {
        const ms = Date.parse(meta.lastBackupAt);
        if (Number.isFinite(ms)) {
          return { timestampMs: ms, source: meta.lastBackupFile || 'backup-meta.json' };
        }
      }
    } catch (err) {
      console.warn(`Warning: Failed to parse ${metaPath}: ${err.message}`);
    }
  }

  if (!fs.existsSync(backupsDirAbs)) return null;

  const files = fs
    .readdirSync(backupsDirAbs)
    .filter((name) => BACKUP_FILE_PATTERN.test(name))
    .sort();

  if (files.length === 0) return null;

  const latestFile = files[files.length - 1];
  const fullPath = path.join(backupsDirAbs, latestFile);
  try {
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    if (parsed.createdAt) {
      const ms = Date.parse(parsed.createdAt);
      if (Number.isFinite(ms)) {
        return { timestampMs: ms, source: latestFile };
      }
    }
  } catch (_) {
    // Fall back to file mtime
  }

  const stat = fs.statSync(fullPath);
  return { timestampMs: stat.mtimeMs, source: latestFile };
}

function checkBackupInterval(config, forceBackup) {
  if (forceBackup || config.backupIntervalHours === 0) {
    return { shouldSkip: false };
  }

  const last = findLastBackupTimestamp(config.backupsDirAbs);
  if (!last) {
    return { shouldSkip: false };
  }

  const nowMs = Date.now();
  const elapsedMs = nowMs - last.timestampMs;
  const intervalMs = config.backupIntervalHours * 60 * 60 * 1000;

  // Apply grace window only for intervals >= 12h so daily cron jitter does not skip runs.
  const graceMs =
    intervalMs >= 12 * 60 * 60 * 1000
      ? Math.min(config.intervalGraceMinutes * 60 * 1000, intervalMs * 0.1)
      : 0;
  const thresholdMs = Math.max(0, intervalMs - graceMs);

  if (elapsedMs < thresholdMs) {
    const remainingMs = thresholdMs - elapsedMs;
    const elapsedHours = (elapsedMs / (60 * 60 * 1000)).toFixed(2);
    const remainingHours = (remainingMs / (60 * 60 * 1000)).toFixed(2);
    return {
      shouldSkip: true,
      lastBackupAt: new Date(last.timestampMs).toISOString(),
      elapsedHours,
      remainingHours
    };
  }

  return { shouldSkip: false };
}

function loadServiceAccount() {
  const rawSecret = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (rawSecret && rawSecret.trim()) {
    const trimmed = rawSecret.trim();
    if (trimmed.startsWith('{')) {
      return JSON.parse(trimmed);
    }
    if (fs.existsSync(trimmed)) {
      return JSON.parse(fs.readFileSync(trimmed, 'utf8'));
    }
    throw new Error('FIREBASE_SERVICE_ACCOUNT is neither valid JSON nor an existing file path.');
  }

  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credPath && fs.existsSync(credPath)) {
    return JSON.parse(fs.readFileSync(credPath, 'utf8'));
  }

  throw new Error(
    'Missing Firebase credentials. Set the FIREBASE_SERVICE_ACCOUNT GitHub Secret to your Firebase Admin SDK service account JSON.'
  );
}

function serializeFirestoreValue(value) {
  if (value === null || value === undefined) return value;

  if (
    value instanceof Timestamp ||
    (typeof value === 'object' &&
      typeof value.toDate === 'function' &&
      typeof value.seconds === 'number' &&
      typeof value.nanoseconds === 'number')
  ) {
    return {
      __type: 'timestamp',
      iso: value.toDate().toISOString(),
      seconds: value.seconds,
      nanoseconds: value.nanoseconds
    };
  }

  if (
    value instanceof GeoPoint ||
    (typeof value === 'object' &&
      Object.keys(value).length === 2 &&
      typeof value.latitude === 'number' &&
      typeof value.longitude === 'number' &&
      value.constructor?.name === 'GeoPoint')
  ) {
    return {
      __type: 'geopoint',
      latitude: value.latitude,
      longitude: value.longitude
    };
  }

  if (
    value instanceof DocumentReference ||
    (typeof value === 'object' &&
      typeof value.path === 'string' &&
      typeof value.listCollections === 'function')
  ) {
    return {
      __type: 'reference',
      path: value.path
    };
  }

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return {
      __type: 'bytes',
      base64: Buffer.from(value).toString('base64')
    };
  }

  if (Array.isArray(value)) {
    return value.map((item) => serializeFirestoreValue(item));
  }

  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) {
        out[key] = serializeFirestoreValue(v);
      }
    }
    return out;
  }

  return value;
}

async function exportCollectionRecursive(collectionRef, stats) {
  stats.collectionCount += 1;
  const snapshot = await collectionRef.get();
  const docs = [...snapshot.docs].sort((a, b) => a.id.localeCompare(b.id));
  const result = {};

  for (const docSnap of docs) {
    stats.documentCount += 1;
    const data = serializeFirestoreValue(docSnap.data());
    const subcollectionsList = (await docSnap.ref.listCollections()).sort((a, b) =>
      a.id.localeCompare(b.id)
    );

    const entry = { data };
    if (subcollectionsList.length > 0) {
      const subcollections = {};
      for (const subColRef of subcollectionsList) {
        subcollections[subColRef.id] = await exportCollectionRecursive(subColRef, stats);
      }
      entry.subcollections = subcollections;
    }

    result[docSnap.id] = entry;
  }

  return result;
}

export function pruneOldBackups(backupsDirAbs, maxBackups) {
  if (!fs.existsSync(backupsDirAbs)) return [];

  const files = fs
    .readdirSync(backupsDirAbs)
    .filter((name) => BACKUP_FILE_PATTERN.test(name))
    .sort();

  if (files.length <= maxBackups) {
    return [];
  }

  const toDelete = files.slice(0, files.length - maxBackups);
  for (const fileName of toDelete) {
    fs.unlinkSync(path.join(backupsDirAbs, fileName));
  }

  return toDelete;
}

async function main() {
  const config = loadConfig();
  const forceBackup = String(process.env.FORCE_BACKUP || '').toLowerCase() === 'true';

  console.log(
    `StockPulse Backup Config -> backup_interval_hours=${config.backupIntervalHours}, max_capacity_mb=${config.maxCapacityMb}, max_backups=${config.maxBackups}, backups_dir=${config.backupsDirRel}, force_backup=${forceBackup}`
  );

  const intervalCheck = checkBackupInterval(config, forceBackup);
  if (intervalCheck.shouldSkip) {
    const msg = `SKIPPED: Only ${intervalCheck.elapsedHours}h elapsed since last backup (${intervalCheck.lastBackupAt}); backup_interval_hours is ${config.backupIntervalHours}h (~${intervalCheck.remainingHours}h remaining).`;
    console.log(msg);
    setGitHubOutput('backup_created', 'false');
    setGitHubOutput('skipped_reason', 'backup_interval_not_elapsed');
    appendStepSummary(
      `### StockPulse Backup Skipped\n- **Reason:** \`backup_interval\` (${config.backupIntervalHours}h) has not elapsed yet\n- **Last backup:** ${intervalCheck.lastBackupAt}\n- **Elapsed:** ${intervalCheck.elapsedHours}h`
    );
    return;
  }

  const serviceAccount = loadServiceAccount();
  const app = initializeApp({
    credential: cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
  const db = getFirestore(app);

  const stats = {
    collectionCount: 0,
    documentCount: 0
  };

  const rootCollections = (await db.listCollections()).sort((a, b) => a.id.localeCompare(b.id));
  const collections = {};
  for (const colRef of rootCollections) {
    collections[colRef.id] = await exportCollectionRecursive(colRef, stats);
  }

  const databaseSizeBytes = Buffer.byteLength(JSON.stringify(collections), 'utf8');
  const databaseSizeMB = formatBytesToMB(databaseSizeBytes);
  const usagePct = ((databaseSizeBytes / config.maxCapacityBytes) * 100).toFixed(2);

  console.log(
    `Database snapshot stats -> collections=${stats.collectionCount}, documents=${stats.documentCount}, size=${databaseSizeMB} MB (${databaseSizeBytes} bytes), max_capacity=${config.maxCapacityMb} MB (${usagePct}%)`
  );

  if (databaseSizeBytes >= config.maxCapacityBytes) {
    const msg = `SKIPPED: Database size (${databaseSizeMB} MB) has reached max_capacity (${config.maxCapacityMb} MB). Backup was not saved or committed.`;
    console.warn(msg);
    setGitHubOutput('backup_created', 'false');
    setGitHubOutput('skipped_reason', 'max_capacity_reached');
    setGitHubOutput('database_size_mb', databaseSizeMB);
    setGitHubOutput('max_capacity_mb', config.maxCapacityMb);
    appendStepSummary(
      `### StockPulse Backup Skipped (Max Capacity Reached)\n- **Database size:** ${databaseSizeMB} MB (${databaseSizeBytes} bytes)\n- **Configured \`max_capacity\`:** ${config.maxCapacityMb} MB (${config.maxCapacityBytes} bytes)\n- **Documents:** ${stats.documentCount} across ${stats.collectionCount} collections\n- **Action:** Backup skipped per capacity guard.`
    );
    return;
  }

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const fileName = `stockpulse-backup-${dateStr}.json`;
  const backupFileAbs = path.join(config.backupsDirAbs, fileName);
  const backupFileRel = `${config.backupsDirRel}/${fileName}`.replace(/\\/g, '/');

  const backupPayload = {
    backupSchemaVersion: 1,
    app: 'StockPulse',
    projectId: serviceAccount.project_id || null,
    createdAt: now.toISOString(),
    stats: {
      collectionCount: stats.collectionCount,
      documentCount: stats.documentCount,
      databaseSizeBytes,
      databaseSizeMB
    },
    collections
  };

  fs.mkdirSync(config.backupsDirAbs, { recursive: true });
  fs.writeFileSync(backupFileAbs, `${JSON.stringify(backupPayload, null, 2)}\n`, 'utf8');

  const prunedBackups = pruneOldBackups(config.backupsDirAbs, config.maxBackups);
  if (prunedBackups.length > 0) {
    console.log(
      `Pruned ${prunedBackups.length} old backup(s) (keeping latest ${config.maxBackups}): ${prunedBackups.join(', ')}`
    );
  }

  const metaPayload = {
    lastBackupAt: now.toISOString(),
    lastBackupFile: backupFileRel,
    projectId: serviceAccount.project_id || null,
    collectionCount: stats.collectionCount,
    documentCount: stats.documentCount,
    databaseSizeBytes,
    databaseSizeMB,
    maxCapacityMB: config.maxCapacityMb,
    maxBackups: config.maxBackups,
    backupIntervalHours: config.backupIntervalHours
  };
  fs.writeFileSync(
    path.join(config.backupsDirAbs, 'backup-meta.json'),
    `${JSON.stringify(metaPayload, null, 2)}\n`,
    'utf8'
  );

  console.log(`Backup written successfully to ${backupFileRel}`);
  setGitHubOutput('backup_created', 'true');
  setGitHubOutput('backup_date', dateStr);
  setGitHubOutput('backup_file', backupFileRel);
  setGitHubOutput('pruned_backups', prunedBackups.join(','));
  setGitHubOutput('database_size_mb', databaseSizeMB);
  setGitHubOutput('document_count', stats.documentCount);

  const prunedSummaryLine =
    prunedBackups.length > 0
      ? `\n- **Pruned old backups (limit ${config.maxBackups}):** ${prunedBackups.map((name) => `\`${name}\``).join(', ')}`
      : '';
  appendStepSummary(
    `### StockPulse Daily Backup Completed\n- **Backup file:** \`${backupFileRel}\`\n- **Collections:** ${stats.collectionCount}\n- **Documents:** ${stats.documentCount}\n- **Database size:** ${databaseSizeMB} MB / ${config.maxCapacityMb} MB (${usagePct}%)${prunedSummaryLine}`
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('Backup failed:', err);
    process.exit(1);
  });
}
