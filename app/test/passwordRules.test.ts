/**
 * ROTA — Password Rules Tests (Decisions 0027 & 0029)
 *
 * Note: This test table must stay in sync with server/test/password-rules.test.ts
 */

import {
  validatePasswordRules,
  isPasswordValid,
  hasWhitespace,
  PasswordRuleResult,
  PASSWORD_NO_SPACES_ERROR,
} from '../src/lib/passwordRules';

describe('passwordRules (Decisions 0027 & 0029)', () => {
  interface TestCase {
    name: string;
    input: string;
    expectedMet: Record<PasswordRuleResult['id'], boolean>;
    expectedValid: boolean;
  }

  // Note: This test table must stay in sync with server/test/password-rules.test.ts
  const tableTests: TestCase[] = [
    {
      name: 'meets all rules (standard valid password)',
      input: 'ValidPass1!',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: true,
    },
    {
      name: 'misses length rule (< 10 characters, 9 chars)',
      input: 'Val1Pass!',
      expectedMet: {
        length: false,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: false,
    },
    {
      name: 'boundary 10 characters (exactly meets length)',
      input: 'Val1Pass!!',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: true,
    },
    {
      name: 'misses uppercase letter',
      input: 'validpass1!',
      expectedMet: {
        length: true,
        uppercase: false,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: false,
    },
    {
      name: 'misses lowercase letter',
      input: 'VALIDPASS1!',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: false,
        number: true,
        symbol: true,
      },
      expectedValid: false,
    },
    {
      name: 'misses number',
      input: 'ValidPassword!',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: false,
        symbol: true,
      },
      expectedValid: false,
    },
    {
      name: 'misses symbol (alphanumeric only)',
      input: 'ValidPassword123',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: false,
      },
      expectedValid: false,
    },
    {
      name: '128-character valid boundary password',
      input: 'A1!' + 'a'.repeat(125),
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: true,
    },
    {
      name: '129-character password (exceeds 128 max length)',
      input: 'A1!' + 'a'.repeat(126),
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: false, // length is >= 10 so length rule is true, but isPasswordValid rejects > 128
    },
    {
      name: 'space at start (rule 6 invalid)',
      input: ' ValidPass1!',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: false,
    },
    {
      name: 'space at end (rule 6 invalid)',
      input: 'ValidPass1! ',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: false,
    },
    {
      name: 'space in middle (rule 6 invalid)',
      input: 'Valid Pass1!',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: false,
    },
    {
      name: 'tab whitespace character (rule 6 invalid)',
      input: 'Valid\tPass1!',
      expectedMet: {
        length: true,
        uppercase: true,
        lowercase: true,
        number: true,
        symbol: true,
      },
      expectedValid: false,
    },
    {
      name: 'password of only spaces (rule 6 invalid)',
      input: '          ',
      expectedMet: {
        length: true,
        uppercase: false,
        lowercase: false,
        number: false,
        symbol: false, // whitespace is excluded from symbol regex [^A-Za-z0-9\s]
      },
      expectedValid: false,
    },
    {
      name: 'empty string',
      input: '',
      expectedMet: {
        length: false,
        uppercase: false,
        lowercase: false,
        number: false,
        symbol: false,
      },
      expectedValid: false,
    },
  ];

  tableTests.forEach(({ name, input, expectedMet, expectedValid }) => {
    it(`evaluates rules correctly for: ${name}`, () => {
      const results = validatePasswordRules(input);
      expect(results).toHaveLength(5);

      const resultMap = Object.fromEntries(
        results.map((r) => [r.id, r.met])
      ) as Record<PasswordRuleResult['id'], boolean>;

      expect(resultMap).toEqual(expectedMet);
      expect(isPasswordValid(input)).toBe(expectedValid);
    });
  });

  it('hasWhitespace detects whitespace characters correctly', () => {
    expect(hasWhitespace('hello world')).toBe(true);
    expect(hasWhitespace('hello\tworld')).toBe(true);
    expect(hasWhitespace('hello\nworld')).toBe(true);
    expect(hasWhitespace('helloworld')).toBe(false);
    expect(hasWhitespace('')).toBe(false);
  });

  it('exports PASSWORD_NO_SPACES_ERROR matching contract specification', () => {
    expect(PASSWORD_NO_SPACES_ERROR).toBe("Passwords can't contain spaces.");
  });
});
