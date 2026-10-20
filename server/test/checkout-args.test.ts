import { describe, it, expect } from 'vitest';
import { parseCheckoutArgs } from '../src/lib/flutterwave/checkout-args.js';

describe('parseCheckoutArgs', () => {
  it('returns defaults when no arguments are provided', () => {
    const parsed = parseCheckoutArgs([]);
    expect(parsed.paymentAmountCents).toBe(2000);
    expect(parsed.renewalAmountCents).toBe(2000);
    expect(parsed.reference).toBeUndefined();
    expect(parsed.country).toBeUndefined();
    expect(parsed.dryRun).toBe(false);
  });

  it('parses --amount and defaults renewalAmount to payment amount', () => {
    const parsed = parseCheckoutArgs(['--amount', '100']);
    expect(parsed.paymentAmountCents).toBe(100);
    expect(parsed.renewalAmountCents).toBe(100);
  });

  it('parses npm-forwarded syntax (-- --amount 100)', () => {
    const parsed = parseCheckoutArgs(['--', '--amount', '100']);
    expect(parsed.paymentAmountCents).toBe(100);
    expect(parsed.renewalAmountCents).toBe(100);
  });

  it('parses equals syntax (--amount=100)', () => {
    const parsed = parseCheckoutArgs(['--amount=100']);
    expect(parsed.paymentAmountCents).toBe(100);
    expect(parsed.renewalAmountCents).toBe(100);
  });

  it('allows overriding --renewal-amount', () => {
    const parsed = parseCheckoutArgs(['--amount', '100', '--renewal-amount', '300']);
    expect(parsed.paymentAmountCents).toBe(100);
    expect(parsed.renewalAmountCents).toBe(300);
  });

  it('parses --reference and --dry-run', () => {
    const parsed = parseCheckoutArgs(['--reference', 'spike_ref_123', '--dry-run']);
    expect(parsed.reference).toBe('spike_ref_123');
    expect(parsed.dryRun).toBe(true);
  });

  it('parses --country override', () => {
    const parsed = parseCheckoutArgs(['--country', 'NG']);
    expect(parsed.country).toBe('NG');
  });
});
