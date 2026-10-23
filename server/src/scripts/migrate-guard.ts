import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

export interface DatabaseTarget {
  name: string;
  host: string;
  database: string;
}

export function parseDirectUrlTarget(rawUrl: string): { host: string; database: string } {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.host;
    const database = parsed.pathname.replace(/^\//, '');
    if (!host || !database) {
      throw new Error('URL must contain both a host and a database path');
    }
    return { host, database };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse database direct URL: ${msg}`);
  }
}

export function formatTargetSummary(target: DatabaseTarget): string {
  // Strictly format only host and database name; never include username, password, or query params
  return `  - ${target.name}: host="${target.host}", database="${target.database}"`;
}

export function checkDistinctTargets(targets: DatabaseTarget[]): void {
  for (let i = 0; i < targets.length; i++) {
    for (let j = i + 1; j < targets.length; j++) {
      const a = targets[i]!;
      const b = targets[j]!;
      if (
        a.host.toLowerCase() === b.host.toLowerCase() &&
        a.database.toLowerCase() === b.database.toLowerCase()
      ) {
        throw new Error(
          `Target database collision detected: ${a.name} and ${b.name} both target host "${a.host}" and database "${a.database}". Every shard and global database must have a distinct database name.`
        );
      }
    }
  }
}

export function shouldAutoApprove(argv: string[] = process.argv): boolean {
  return argv.includes('--yes');
}

export async function promptForApproval(): Promise<boolean> {
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question('Apply migrations to these 3 databases? Type yes to continue: ');
    return answer.trim() === 'yes';
  } finally {
    rl.close();
  }
}
