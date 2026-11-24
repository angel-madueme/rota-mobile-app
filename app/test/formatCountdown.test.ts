import { formatCountdown } from '../src/lib/formatCountdown';

describe('formatCountdown', () => {
  const cases: [number, string][] = [
    [0, '0s'],
    [1, '1s'],
    [59, '59s'],
    [60, '1:00'],
    [61, '1:01'],
    [569, '9:29'],
    [900, '15:00'],
  ];

  test.each(cases)('given %p seconds, returns %p', (seconds, expected) => {
    expect(formatCountdown(seconds)).toBe(expected);
  });
});
