import React from 'react';
import { Icon } from '../../core/Icon.jsx';
import { IconButton } from '../../actions/IconButton.jsx';
import { Button } from '../../actions/Button.jsx';
import { LinearProgress } from '../../feedback/LinearProgress.jsx';
import { StatusBadge } from '../scheduling/StatusBadge.jsx';

const money = (n, currency = 'USD', locale = 'en-US') => new Intl.NumberFormat(locale, { style: 'currency', currency }).format(n);

/**
 * Rota current-plan card: plan, status (pending-payment · active · past-due · restricted), seats used/total, monthly total, renewal date. Owner only.
 * Monthly total = price + (seats beyond includedSeats × extraSeatPrice). extraSeatPrice null = plan can't add seats.
 */
export const planTotal = (price, includedSeats, extraSeatPrice, seats) => price + Math.max(0, seats - includedSeats) * (extraSeatPrice || 0);
export function PlanCard({ plan = 'Team', status = 'active', seatsUsed, seats, price, includedSeats, extraSeatPrice, renews, currency = 'USD', locale = 'en-US', onManage }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 16, borderRadius: 16, background: 'var(--rota-card-surface)', border: '1px solid var(--md-sys-color-outline-variant)', color: 'var(--md-sys-color-on-surface)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ font: '600 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', color: 'var(--md-sys-color-on-surface-variant)' }}>Current plan</div>
          <div style={{ font: '600 22px/28px var(--md-ref-typeface-brand)' }}>{plan}</div>
        </div>
        <StatusBadge status={status} />
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span style={{ font: '600 32px/40px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }}>{money(planTotal(price, includedSeats, extraSeatPrice, seats), currency, locale)}</span>
        <span style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>/ month</span>
      </div>
      <SeatUsage used={seatsUsed} total={seats} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1, font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{includedSeats} seats included · {extraSeatPrice ? 'extra seats ' + money(extraSeatPrice, currency, locale) + ' each' : 'no extra seats'} · Renews {renews}</span>
        {onManage && <Button variant="tonal" size="small" onClick={onManage}>Change plan or seats</Button>}
      </div>
    </div>
  );
}

/** Seat usage counter: "10 of 12 seats used" + bar. Warns at full. */
export function SeatUsage({ used, total }) {
  const full = used >= total;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', font: '400 14px/20px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }}>
        <span><b style={{ fontWeight: 600 }}>{used}</b> of {total} seats used</span>
        {full && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--md-sys-color-text-warning)', font: '600 12px/20px var(--md-ref-typeface-brand)' }}><Icon name="warning" size={16} fill />All seats in use</span>}
      </div>
      <LinearProgress value={used / total} label="Seats used" />
    </div>
  );
}

/** Add/remove seat stepper. Shows the monthly total; min = seats in use, max 200. `disabled` + `message` for plans that can't add seats. */
export function SeatStepper({ value, min = 1, max = 200, onChange, total, disabled = false, message, currency = 'USD', locale = 'en-US' }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 8px 8px 16px', borderRadius: 16, background: 'var(--md-sys-color-surface-container)' }}>
      <div style={{ flex: 1 }}>
        <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>Seats</div>
        <div style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)', fontVariantNumeric: 'tabular-nums' }}>{message || (total != null ? money(total, currency, locale) + ' / month' : null)}</div>
      </div>
      <IconButton icon="remove" variant="outlined" label="Remove a seat" disabled={disabled || value <= min} onClick={() => onChange && onChange(value - 1)} />
      <output aria-live="polite" style={{ minWidth: 32, textAlign: 'center', font: '600 22px/28px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums', color: 'var(--md-sys-color-on-surface)' }}>{value}</output>
      <IconButton icon="add" variant="filled" label="Add a seat" disabled={disabled || value >= max} onClick={() => onChange && onChange(value + 1)} />
    </div>
  );
}

/**
 * Plan or seat change quote. lines: [{ label, detail, amount }]. `note` says whether the change applies now or at the end of this period.
 * Total row uses Title Medium; all figures tabular. Rota has no refunds, so never show a credit line.
 */
export function ProrationSummary({ lines = [], totalLabel = 'Due today', note, currency = 'USD', locale = 'en-US' }) {
  const total = lines.reduce((a, l) => a + l.amount, 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--rota-card-surface)', color: 'var(--md-sys-color-on-surface)' }}>
      {lines.map((l, i) => (
        <div key={i} style={{ display: 'flex', gap: 16, padding: '12px 16px', borderBottom: '1px solid var(--md-sys-color-outline-variant)' }}>
          <div style={{ flex: 1 }}>
            <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)' }}>{l.label}</div>
            {l.detail && <div style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)', fontVariantNumeric: 'tabular-nums' }}>{l.detail}</div>}
          </div>
          <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums', color: l.amount < 0 ? 'var(--md-sys-color-text-success)' : 'inherit' }}>{l.amount < 0 ? '−' + money(-l.amount, currency, locale) : money(l.amount, currency, locale)}</div>
        </div>
      ))}
      <div style={{ display: 'flex', padding: '12px 16px', background: 'var(--md-sys-color-surface-container-low)', borderRadius: '0 0 16px 16px' }}>
        <div style={{ flex: 1, font: '600 16px/24px var(--md-ref-typeface-brand)' }}>{totalLabel}</div>
        <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }}>{money(total, currency, locale)}</div>
      </div>
      {note && <div style={{ display: 'flex', gap: 8, padding: '0 16px 12px', background: 'var(--md-sys-color-surface-container-low)', borderRadius: '0 0 16px 16px', font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}><Icon name="info" size={16} />{note}</div>}
    </div>
  );
}
