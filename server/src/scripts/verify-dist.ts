import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, '../..');

export async function verifyDist(): Promise<void> {
  const distDir = path.resolve(serverDir, 'dist');
  const distDbPath = path.resolve(distDir, 'lib/db.js');
  const distAppPath = path.resolve(distDir, 'app.js');
  const distGlobalPath = path.resolve(distDir, 'generated/global/index.js');
  const distShardPath = path.resolve(distDir, 'generated/shard/index.js');

  console.log('Verifying built distribution (dist/)...');

  // 1. Check generated clients exist in dist
  if (!fs.existsSync(distGlobalPath)) {
    throw new Error(`Verification failed: Missing global client at "${distGlobalPath}"`);
  }
  if (!fs.existsSync(distShardPath)) {
    throw new Error(`Verification failed: Missing shard client at "${distShardPath}"`);
  }

  // 2. Import dist/lib/db.js to verify module resolution of Prisma generated clients
  const dbModule = await import(pathToFileURL(distDbPath).href);
  if (typeof dbModule.getGlobal !== 'function' || typeof dbModule.getShardClient !== 'function') {
    throw new Error('Verification failed: dist/lib/db.js did not export getGlobal and getShardClient');
  }

  // 3. Import dist/app.js to verify route and middleware resolution
  const appModule = await import(pathToFileURL(distAppPath).href);
  if (!appModule.app) {
    throw new Error('Verification failed: dist/app.js did not export app');
  }

  console.log('✔ Verified built distribution: dist/generated, dist/lib/db.js, and dist/app.js load cleanly.');
}

verifyDist().catch((err) => {
  console.error('\n✖ Built distribution verification failed:');
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
