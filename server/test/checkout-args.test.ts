import { describe, it, expect } from 'vitest';
import { parseCheckoutArgs, resolveEffectiveAmounts } from '../src/lib/flutterwave/checkout-args.js';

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

  it('tracks whether renewal amount was explicitly provided', () => {
    const defaultArgs = parseCheckoutArgs(['--amount', '100']);
    expect(defaultArgs.hasExplicitRenewalAmount).toBe(false);

    const explicitArgs = parseCheckoutArgs(['--amount', '100', '--renewal-amount', '300']);
    expect(explicitArgs.hasExplicitRenewalAmount).toBe(true);
  });
});

describe('resolveEffectiveAmounts', () => {
  it('returns parsed amounts when no verified transaction amount is provided', () => {
    const parsed = parseCheckoutArgs(['--amount', '100']);
    const resolved = resolveEffectiveAmounts(parsed);
    expect(resolved.paymentAmountCents).toBe(100);
    expect(resolved.renewalAmountCents).toBe(100);
  });

  it('sets payment amount and defaults renewal amount to verified transaction amount in --reference mode', () => {
    // In reference mode, default parsed payment is 2000 cents, but verified tx is $1.00 (100 cents)
    const parsed = parseCheckoutArgs(['--reference', 'spike_s1_100c_UQ_MxEiS']);
    expect(parsed.paymentAmountCents).toBe(2000);
    expect(parsed.hasExplicitRenewalAmount).toBe(false);

    const resolved = resolveEffectiveAmounts(parsed, 1.0);
    expect(resolved.paymentAmountCents).toBe(100);
    expect(resolved.renewalAmountCents).toBe(100);
  });

  it('respects explicit --renewal-amount override even when verified amount differs', () => {
    // In reference mode with explicit override --renewal-amount 500, verified tx is $1.00 (100 cents)
    const parsed = parseCheckoutArgs(['--reference', 'spike_s1_100c_UQ_MxEiS', '--renewal-amount', '500']);
    expect(parsed.hasExplicitRenewalAmount).toBe(true);

    const resolved = resolveEffectiveAmounts(parsed, 1.0);
    expect(resolved.paymentAmountCents).toBe(100);
    expect(resolved.renewalAmountCents).toBe(500);
  });
});
