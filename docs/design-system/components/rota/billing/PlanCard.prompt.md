Rota subscription plan card plus SeatUsage, SeatStepper and ProrationSummary.

```jsx
<PlanCard plan="Team" price={50} includedSeats={15} extraSeatPrice={3} seats={17} seatsUsed={7} renews="1 Nov 2026" />
```

Plans: Starter $20.00 (5 seats, can't add seats) · Team $50.00 (15 seats, extra $3.00 each) · Business $120.00 (40 seats, extra $2.00 each). Max 200 seats. Monthly total = plan price + (seats beyond included × extra seat price); `planTotal()` is exported. A quote says whether the change applies now or at the end of this period; a change that doesn't raise the price always waits for the end of the period. No refunds. All money in USD via Intl.NumberFormat; tabular figures. Payment happens on a hosted checkout page, so never show card details. Billing is Owner only.
