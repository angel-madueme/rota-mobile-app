export interface CheckoutArgs {
  reference?: string;
  paymentAmountCents: number;
  renewalAmountCents: number;
  hasExplicitRenewalAmount: boolean;
  country?: string;
  dryRun: boolean;
}

export function parseCheckoutArgs(argv: string[]): CheckoutArgs {
  const args = argv.filter((arg) => arg !== '--');
  let reference: string | undefined;
  let paymentAmountCents = 2000;
  let renewalAmountCents: number | undefined;
  let hasExplicitRenewalAmount = false;
  let country: string | undefined;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--reference' && args[i + 1]) {
      reference = args[i + 1];
      i++;
    } else if (arg.startsWith('--reference=')) {
      reference = arg.slice('--reference='.length);
    } else if (arg === '--amount' && args[i + 1]) {
      const parsed = parseInt(args[i + 1], 10);
      if (!isNaN(parsed) && parsed > 0) {
        paymentAmountCents = parsed;
      }
      i++;
    } else if (arg.startsWith('--amount=')) {
      const parsed = parseInt(arg.slice('--amount='.length), 10);
      if (!isNaN(parsed) && parsed > 0) {
        paymentAmountCents = parsed;
      }
    } else if (arg === '--renewal-amount' && args[i + 1]) {
      const parsed = parseInt(args[i + 1], 10);
      if (!isNaN(parsed) && parsed > 0) {
        renewalAmountCents = parsed;
        hasExplicitRenewalAmount = true;
      }
      i++;
    } else if (arg.startsWith('--renewal-amount=')) {
      const parsed = parseInt(arg.slice('--renewal-amount='.length), 10);
      if (!isNaN(parsed) && parsed > 0) {
        renewalAmountCents = parsed;
        hasExplicitRenewalAmount = true;
      }
    } else if (arg === '--country' && args[i + 1]) {
      country = args[i + 1];
      i++;
    } else if (arg.startsWith('--country=')) {
      country = arg.slice('--country='.length);
    }
  }

  if (renewalAmountCents === undefined) {
    renewalAmountCents = paymentAmountCents;
  }

  return {
    reference,
    paymentAmountCents,
    renewalAmountCents,
    hasExplicitRenewalAmount,
    country,
    dryRun,
  };
}

export function resolveEffectiveAmounts(
  args: Pick<CheckoutArgs, 'paymentAmountCents' | 'renewalAmountCents' | 'hasExplicitRenewalAmount'>,
  verifiedAmountDollars?: number,
): { paymentAmountCents: number; renewalAmountCents: number } {
  if (verifiedAmountDollars !== undefined) {
    const verifiedCents = Math.round(verifiedAmountDollars * 100);
    return {
      paymentAmountCents: verifiedCents,
      renewalAmountCents: args.hasExplicitRenewalAmount ? args.renewalAmountCents : verifiedCents,
    };
  }

  return {
    paymentAmountCents: args.paymentAmountCents,
    renewalAmountCents: args.renewalAmountCents,
  };
}
