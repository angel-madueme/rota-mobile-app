import {
  validatePasswordRules,
  isPasswordValid,
  PasswordRuleResult,
} from '../src/lib/passwordRules';

describe('passwordRules (Decision 0027)', () => {
  interface TestCase {
    name: string;
    input: string;
    expectedMet: Record<PasswordRuleResult['id'], boolean>;
    expectedValid: boolean;
  }

  const tableTests: TestCase[] = [
    {
      name: 'meets all 5 rules (standard valid password)',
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
      name: 'valid password with space (space alone is not symbol, but ! provides symbol)',
      input: 'Valid Pass 123 !',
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
      name: 'password with space but NO symbol (space is not counted as a symbol)',
      input: 'Valid Password 123',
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
});
