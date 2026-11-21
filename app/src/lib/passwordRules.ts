/**
 * ROTA — Password Rules (Decisions 0027 & 0029)
 * Shared pure functions for password validation.
 * Enforces 6 explicit rules (5 checklist items + rule 6 no whitespace):
 * 1. At least 10 characters (length >= 10)
 * 2. One uppercase letter ([A-Z])
 * 3. One lowercase letter ([a-z])
 * 4. One number ([0-9])
 * 5. One symbol (like ! ? # $) ([^A-Za-z0-9\s])
 * 6. No whitespace anywhere (!/\s/.test(password))
 *
 * Maximum length is 128 characters, enforced via input maxLength and error display.
 * The server mirrors these exact 6 rules in Phase 10b-5 (Decision 0029).
 */

export const PASSWORD_NO_SPACES_ERROR = "Passwords can't contain spaces.";

/**
 * Returns true if the string contains any whitespace character (spaces, tabs, newlines).
 */
export function hasWhitespace(password: string): boolean {
  return /\s/.test(password ?? '');
}

export interface PasswordRuleResult {
  id: 'length' | 'uppercase' | 'lowercase' | 'number' | 'symbol';
  label: string;
  met: boolean;
}

export const PASSWORD_RULE_DEFINITIONS: { id: PasswordRuleResult['id']; label: string }[] = [
  { id: 'length', label: 'At least 10 characters' },
  { id: 'uppercase', label: 'One uppercase letter' },
  { id: 'lowercase', label: 'One lowercase letter' },
  { id: 'number', label: 'One number' },
  { id: 'symbol', label: 'One symbol (like ! ? # $)' },
];

/**
 * Validates a password against the 5 individual password requirements.
 * Returns an array of rule evaluation results in display order.
 */
export function validatePasswordRules(password: string): PasswordRuleResult[] {
  const p = password ?? '';
  return [
    {
      id: 'length',
      label: 'At least 10 characters',
      met: p.length >= 10,
    },
    {
      id: 'uppercase',
      label: 'One uppercase letter',
      met: /[A-Z]/.test(p),
    },
    {
      id: 'lowercase',
      label: 'One lowercase letter',
      met: /[a-z]/.test(p),
    },
    {
      id: 'number',
      label: 'One number',
      met: /[0-9]/.test(p),
    },
    {
      id: 'symbol',
      label: 'One symbol (like ! ? # $)',
      met: /[^A-Za-z0-9\s]/.test(p),
    },
  ];
}

/**
 * Returns true if the password meets all 6 rules and does not exceed 128 characters.
 */
export function isPasswordValid(password: string): boolean {
  if (!password || password.length < 10 || password.length > 128) {
    return false;
  }
  if (hasWhitespace(password)) {
    return false;
  }
  const results = validatePasswordRules(password);
  return results.every((r) => r.met);
}
