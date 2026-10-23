import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDbConfig } from '../config/db-env.js';
import {
  parseDirectUrlTarget,
  formatTargetSummary,
  checkDistinctTargets,
  shouldAutoApprove,
  promptForApproval,
  type DatabaseTarget,
} from './migrate-guard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, '../..');

function maskSecrets(str: string, secrets: string[]): string {
  let masked = str;
  for (const s of secrets) {
    if (s && s.length > 2) {
      masked = masked.split(s).join('***');
    }
  }
  return masked;
}

function runPrismaMigrate(name: string, schemaRelativePath: string, directUrl: string, secrets: string[]) {
  console.log(`\n========================================`);
  console.log(`Running migration for: ${name}`);
  console.log(`========================================`);

  const schemaPath = path.resolve(serverDir, schemaRelativePath);
  const prismaBin = path.resolve(serverDir, 'node_modules/prisma/build/index.js');

  const env = {
    ...process.env,
    DATABASE_URL: directUrl,
    DIRECT_URL: directUrl,
    SHARD_0_URL: directUrl,
    SHARD_0_DIRECT_URL: directUrl,
  };

  try {
    const output = execFileSync(
      process.execPath,
      [prismaBin, 'migrate', 'deploy', `--schema=${schemaPath}`],
      {
        cwd: serverDir,
        env,
        encoding: 'utf8',
      }
    );
    console.log(maskSecrets(output, secrets));
    console.log(`✔ Migration succeeded for ${name}`);
  } catch (error: unknown) {
    const err = error as { stderr?: string; stdout?: string; message?: string };
    const errorMsg = err.stderr || err.stdout || err.message;
    console.error(`✖ Migration FAILED for ${name}:`);
    console.error(maskSecrets(String(errorMsg), secrets));
    process.exit(1);
  }
}

async function migrateAll() {
  const cfg = getDbConfig();

  console.log('\n========================================');
  console.log('Database Migration Pre-Flight Guard');
  console.log('========================================');
  console.log(`Environment file: ${cfg.ENV_FILE_NAME}`);
  console.log('Target databases:');

  const targets: DatabaseTarget[] = [
    { name: 'Global Database', ...parseDirectUrlTarget(cfg.DIRECT_URL) },
    { name: 'Shard 0 Database', ...parseDirectUrlTarget(cfg.SHARD_0_DIRECT_URL) },
    { name: 'Shard 1 Database', ...parseDirectUrlTarget(cfg.SHARD_1_DIRECT_URL) },
  ];

  for (const t of targets) {
    console.log(formatTargetSummary(t));
  }

  // Abort if any two targets share the same host and database name
  checkDistinctTargets(targets);

  if (shouldAutoApprove()) {
    console.log('\n--yes flag detected. Proceeding without interactive prompt.');
  } else {
    console.log('');
    const confirmed = await promptForApproval();
    if (!confirmed) {
      console.log('Migration cancelled by user. No migrations were applied.');
      process.exit(0);
    }
  }

  // Collect passwords to mask them from any error output
  const secrets: string[] = [];
  const urls = [cfg.DIRECT_URL, cfg.SHARD_0_DIRECT_URL, cfg.SHARD_1_DIRECT_URL];
  for (const u of urls) {
    try {
      const p = new URL(u).password;
      if (p) secrets.push(decodeURIComponent(p));
    } catch {
      // ignore
    }
  }

  // Fixed order: global -> shard 0 -> shard 1
  runPrismaMigrate('Global Database (rota_global)', 'prisma/global/schema.prisma', cfg.DIRECT_URL, secrets);
  runPrismaMigrate('Shard 0 Database (rota_shard_0)', 'prisma/shard/schema.prisma', cfg.SHARD_0_DIRECT_URL, secrets);
  runPrismaMigrate('Shard 1 Database (rota_shard_1)', 'prisma/shard/schema.prisma', cfg.SHARD_1_DIRECT_URL, secrets);

  console.log(`\n✔ All database migrations completed successfully.`);
}

migrateAll().catch((err) => {
  console.error('\n✖ Fatal error during migration guard/execution:');
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
