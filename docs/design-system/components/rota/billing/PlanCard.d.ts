import * as React from 'react';

/**
 * Rota subscription plan card plus SeatUsage, SeatStepper and ProrationSummary.
 * @startingPoint section="Billing" subtitle="Plan, seats, change quote" viewport="700x620"
 */
export interface PlanCardProps {
  plan?: string;
  status?: 'pending-payment'|'active'|'past-due'|'restricted';
  seatsUsed: number;
  seats: number;
  price: number;
  includedSeats: number;
  /** Price per seat beyond includedSeats. Omit for plans that can't add seats (Starter). */
  extraSeatPrice?: number;
  renews: string;
  currency?: string;
  locale?: string;
  onManage?: () => void;
}

export declare function PlanCard(props: PlanCardProps): React.ReactElement | null;
