export interface CheckoutArgs {
  reference?: string;
  paymentAmountCents: number;
  renewalAmountCents: number;
  country?: string;
  dryRun: boolean;
}

export function parseCheckoutArgs(argv: string[]): CheckoutArgs {
  const args = argv.filter((arg) => arg !== '--');
  let reference: string | undefined;
  let paymentAmountCents = 2000;
  let renewalAmountCents: number | undefined;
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
      }
      i++;
    } else if (arg.startsWith('--renewal-amount=')) {
      const parsed = parseInt(arg.slice('--renewal-amount='.length), 10);
      if (!isNaN(parsed) && parsed > 0) {
        renewalAmountCents = parsed;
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
    country,
    dryRun,
  };
}
