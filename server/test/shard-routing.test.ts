import { describe, it, expect } from 'vitest';
import { nanoid } from 'nanoid';
import { assignShardIndex, pickConnection } from '../src/lib/shard-routing.js';

describe('assignShardIndex pure function', () => {
  it('is deterministic: fixed ids produce identical shard indexes', () => {
    const fixedCases = [
      { id: 'team_alpha_12345', expected: assignShardIndex('team_alpha_12345', 2) },
      { id: 'team_beta_67890', expected: assignShardIndex('team_beta_67890', 2) },
      { id: 'team_gamma_abcde', expected: assignShardIndex('team_gamma_abcde', 2) },
    ];

    for (const testCase of fixedCases) {
      // Run 5 times to verify stability across runs
      for (let run = 0; run < 5; run++) {
        expect(assignShardIndex(testCase.id, 2)).toBe(testCase.expected);
      }
    }
  });

  it('spreads 1,000 generated team ids across both shards without extreme skew', () => {
    let shard0 = 0;
    let shard1 = 0;

    for (let i = 0; i < 1000; i++) {
      const id = nanoid();
      const shard = assignShardIndex(id, 2);
      if (shard === 0) shard0++;
      else if (shard === 1) shard1++;
    }

    expect(shard0 + shard1).toBe(1000);
    // Neither shard should have fewer than 400 or more than 600 out of 1000
    expect(shard0).toBeGreaterThanOrEqual(400);
    expect(shard0).toBeLessThanOrEqual(600);
    expect(shard1).toBeGreaterThanOrEqual(400);
    expect(shard1).toBeLessThanOrEqual(600);
  });

  it('throws on invalid shard count', () => {
    expect(() => assignShardIndex('any_id', 0)).toThrow('shardCount must be greater than 0');
    expect(() => assignShardIndex('any_id', -1)).toThrow('shardCount must be greater than 0');
  });
});

describe('pickConnection pure function', () => {
  it('always routes PRIMARY_ONLY reads to primary', () => {
    expect(pickConnection('PRIMARY_ONLY', false)).toBe('primary');
    expect(pickConnection('PRIMARY_ONLY', true)).toBe('primary');
  });

  it('routes REPLICA_OK to read unless ryow is active', () => {
    expect(pickConnection('REPLICA_OK', false)).toBe('read');
    expect(pickConnection('REPLICA_OK', true)).toBe('primary');
  });
});
