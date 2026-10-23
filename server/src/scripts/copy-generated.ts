import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, '../..');

const srcGenerated = path.resolve(serverDir, 'src/generated');
const distGenerated = path.resolve(serverDir, 'dist/generated');

export function copyGeneratedClients(): void {
  if (!fs.existsSync(srcGenerated)) {
    throw new Error(
      `Cannot copy generated Prisma clients: "${srcGenerated}" does not exist. Run "npm run db:generate:all" first.`
    );
  }

  const globalDir = path.resolve(srcGenerated, 'global');
  const shardDir = path.resolve(srcGenerated, 'shard');

  if (!fs.existsSync(globalDir) || !fs.existsSync(shardDir)) {
    throw new Error(
      `Cannot copy generated Prisma clients: Expected both "global" and "shard" in "${srcGenerated}". Run "npm run db:generate:all".`
    );
  }

  fs.mkdirSync(distGenerated, { recursive: true });
  fs.cpSync(srcGenerated, distGenerated, { recursive: true });
  console.log('✔ Copied Prisma generated clients from src/generated to dist/generated');
}

copyGeneratedClients();
