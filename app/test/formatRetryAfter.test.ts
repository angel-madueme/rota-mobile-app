import { formatRetryAfter } from '../src/lib/formatRetryAfter';

describe('formatRetryAfter (Decision 0032)', () => {
  const cases: [number, string][] = [
    [1, '1 second'],
    [59, '59 seconds'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [119, '2 minutes'],
    [120, '2 minutes'],
    [569, '10 minutes'],
    [900, '15 minutes'],
  ];

  test.each(cases)('given %p seconds, returns %p', (seconds, expected) => {
    expect(formatRetryAfter(seconds)).toBe(expected);
  });
});
