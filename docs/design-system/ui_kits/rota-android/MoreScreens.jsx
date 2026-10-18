// Activity and Settings tabs, plan + seats, checkout result, billing history, restricted banner, no longer available.
const ICON_DOT = (i, unread) => <span style={{ width: 40, height: 40, borderRadius: 20, background: unread ? 'var(--md-sys-color-primary-container)' : 'var(--md-sys-color-surface-container-high)', color: unread ? 'var(--md-sys-color-on-primary-container)' : 'var(--md-sys-color-on-surface-variant)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><R.Icon name={i} /></span>;

function RestrictedBanner({ role, go }) {
  return role === 'owner'
    ? <R.Banner tone="error" icon="block" actions={[{ label: 'Pay now', onClick: () => go('plans') }]}>Your team is restricted because a payment is overdue. Changes are turned off until you pay.</R.Banner>
    : <R.Banner tone="error" icon="block">Changes are turned off until the team owner pays the subscription. You can still view shifts.</R.Banner>;
}

function ActivityFeed({ back, go, role, offline, demo }) {
  const [loading, setLoading] = React.useState(true);
  const [failed, setFailed] = React.useState(demo === 'error');
  React.useEffect(() => { setFailed(demo === 'error'); setLoading(true); if (demo === 'loading') return; const t = setTimeout(() => setLoading(false), 800); return () => clearTimeout(t); }, [demo]);
  // Shift, swap and member events only. Every role sees the same feed.
  const all = [
    { i: 'swap_horiz', h: 'Liam wants to swap Fri 16 Oct', s: 'With Sofia Martins · Hospital appointment', t: '09:12', unread: true, to: role !== 'staff' ? () => go('swaps') : null },
    { i: 'check_circle', h: 'Swap approved: Sat 10 Oct', s: 'Liam Chen takes Tom Byrne’s shift', t: '08:40', unread: true },
    { i: 'event', h: 'New shift: Fri 16 Oct, 06:30–14:30', s: 'Barista · Harbour Street', t: 'Mon' },
    { i: 'event_busy', h: 'Shift deleted: Wed 14 Oct, 12:00–20:00', s: 'Kitchen · Quay Road', t: 'Mon', to: () => go('gone', 'shift') },
    { i: 'undo', h: 'Grace cancelled her swap request', s: 'Fri 16 Oct, 12:00–20:00', t: 'Sun', to: () => go('gone', 'swap') },
    { i: 'person_add', h: 'Priya Shah was invited', s: 'Staff · invite sent by Amara', t: 'Sat' },
    { i: 'group', h: 'Sofia Martins is now a Manager', s: 'Changed by Amara', t: 'Fri' },
  ];
  const items = demo === 'empty' ? [] : all;
  return (
    <>
      <R.TopAppBar title="Activity" navIcon={null} actions={[{ icon: 'done_all', label: 'Mark all as read' }]} />
      {offline && <R.SyncStatus state="offline" lastUpdated="Thu 08:42" />}
      <Scroll pad={false} gap={0}>
        {loading ? [0, 1, 2, 3].map((k) => <div key={k} style={{ display: 'flex', gap: 16, alignItems: 'center', padding: '12px 16px' }}><R.Skeleton circle height={40} /><div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}><R.Skeleton width="70%" height={16} /><R.Skeleton width="45%" height={12} /></div></div>)
          : failed ? <R.EmptyState icon="error" tone="error" title="Couldn’t load activity" actions={<R.Button leadingIcon="refresh" onClick={() => { setFailed(false); setLoading(true); setTimeout(() => setLoading(false), 800); }}>Retry</R.Button>}>Check your connection and try again.</R.EmptyState>
          : items.length === 0 ? <R.EmptyState icon="notifications_none" title="No activity yet">Shift, swap and team updates will show here.</R.EmptyState>
          : <>
            {items.map((x) => <R.ListItem key={x.h} leading={ICON_DOT(x.i, x.unread)} headline={<span style={{ fontWeight: x.unread ? 600 : 400 }}>{x.h}</span>} supporting={x.s} trailing={x.t} divider onClick={x.to || (() => {})} />)}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '24px 16px' }}>
              <R.Icon name="done_all" color="var(--md-sys-color-on-surface-variant)" />
              <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>You are all caught up</div>
              {offline && <R.LastUpdated cached time="Thu 15 Oct, 08:42" />}
            </div>
          </>}
      </Scroll>
    </>
  );
}

const Group = ({ title, children }) => (
  <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <h2 style={{ margin: '0 4px', font: '600 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px', color: 'var(--md-sys-color-text-primary-accessible)' }}>{title}</h2>
    <div style={{ borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--rota-card-surface)', overflow: 'hidden' }}>{children}</div>
  </section>
);

function Settings({ back, role, toast, dark, onTheme, onSignOut }) {
  const [quiet, setQuiet] = React.useState(true);
  const [qs, setQs] = React.useState('22:00');
  const [qe, setQe] = React.useState('07:00');
  const [tz, setTz] = React.useState(PHONE_TZ);
  const [types, setTypes] = React.useState({ shifts: true, swaps: true, billing: true });
  const [theme, setTheme] = React.useState(dark ? 'dark' : 'light');
  const [team, setTeam] = React.useState('Harbour Street Café');
  const [devices, setDevices] = React.useState([['Pixel 8', 'This device', true], ['Galaxy A54', 'Last active 3 Oct', false]]);
  const [allOut, setAllOut] = React.useState(false);
  const bad = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : 'Use 24-hour time, like 22:00');
  const pickTheme = (v) => { setTheme(v); onTheme && onTheme(v === 'system' ? 'light' : v); };
  const pad = { padding: '4px 16px' };
  return (
    <>
      <R.TopAppBar title="Settings" navIcon={null} />
      <Scroll gap={24}>
        <Group title="Notifications">
          <div style={pad}>
            <R.Switch checked={quiet} onChange={setQuiet} label="Quiet hours" supporting={quiet ? 'No push alerts ' + qs + '–' + qe : 'Off'} />
            {quiet && <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12, padding: '8px 0 12px' }}>
              <R.TextField label="Starts" leadingIcon="bedtime" value={qs} onChange={setQs} inputMode="numeric" error={bad(qs)} />
              <R.TextField label="Ends" value={qe} onChange={setQe} inputMode="numeric" error={bad(qe)} />
            </div>}
          </div>
          <R.Divider />
          <div style={pad}>
            <R.Switch checked={types.shifts} onChange={(v) => setTypes({ ...types, shifts: v })} label="Shift changes" />
            <R.Switch checked={types.swaps} onChange={(v) => setTypes({ ...types, swaps: v })} label="Swaps" />
            {role === 'owner' && <R.Switch checked={types.billing} onChange={(v) => setTypes({ ...types, billing: v })} label="Billing" />}
          </div>
        </Group>
        <Group title="Region and display">
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <R.SelectField label="Time zone" leadingIcon="schedule" searchable value={tz} onChange={setTz} options={ZONES} />
            <R.SelectField label="Language" leadingIcon="language" value="English" options={['English']} supportingText="More languages are coming" />
            <div>
              <div style={{ font: '600 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)', marginBottom: 8 }}>Theme</div>
              <R.SegmentedButton value={theme} onChange={pickTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} />
            </div>
          </div>
        </Group>
        <Group title="Team">
          <div style={{ padding: 16 }}><R.SelectField label="Active team" leadingIcon="storefront" value={team} onChange={(v) => { setTeam(v); toast('Switched to ' + v); }} options={['Harbour Street Café', 'Quay Road Kitchen']} /></div>
        </Group>
        <Group title="My devices">
          {devices.map(([n, s, me], i) => <R.ListItem key={n} leadingIcon="smartphone" headline={n} supporting={s} divider={i < devices.length - 1} trailing={me ? undefined : <R.Button variant="text" size="small" onClick={() => { setDevices(devices.filter((d) => d[0] !== n)); toast(n + ' logged out'); }}>Log out</R.Button>} />)}
        </Group>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <R.Button size="large" fullWidth variant="outlined" leadingIcon="logout" onClick={onSignOut}>Log out</R.Button>
          <R.Button size="large" fullWidth variant="text" destructive onClick={() => setAllOut(true)}>Log out of all devices</R.Button>
        </div>
      </Scroll>
      {allOut && <R.Dialog destructive icon="devices" title="Log out of all devices?" confirmLabel="Log out everywhere" onClose={() => setAllOut(false)} onConfirm={() => { setAllOut(false); onSignOut(); }}>You’ll be logged out on {devices.length} device{devices.length > 1 ? 's' : ''}, including this one. You’ll need to log in again on each.</R.Dialog>}
    </>
  );
}

// Plan rules: monthly total = price + (seats beyond included × extra). Starter can't add seats. Max 200 seats.
const PLANS = [['starter', 'Starter', 20, 5, null], ['team', 'Team', 50, 15, 3], ['business', 'Business', 120, 40, 2]];
const CURRENT = { plan: 'team', seats: 17, renews: '1 Nov 2026' };
const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);

function ChoosePlan({ back, go, toast, data }) {
  const used = data.team.length + 1;
  const [plan, setPlan] = React.useState(CURRENT.plan);
  const [seatsPick, setSeats] = React.useState(CURRENT.seats);
  const [, name, price, inc, extra] = PLANS.find((x) => x[0] === plan);
  const seats = extra ? Math.max(seatsPick, used) : inc;
  const cur = PLANS.find((x) => x[0] === CURRENT.plan);
  const was = R.planTotal(cur[2], cur[3], cur[4], CURRENT.seats);
  const now = R.planTotal(price, inc, extra, seats);
  const changed = plan !== CURRENT.plan || seats !== CURRENT.seats;
  const tooMany = !extra && used > inc;
  const applyNow = now > was;
  const extraN = Math.max(0, seats - inc);
  return (
    <>
      <R.TopAppBar title="Choose plan and seats" onNav={back} />
      <Scroll gap={16}>
        <div role="radiogroup" aria-label="Plan" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {PLANS.map(([id, n, pr, ic, ex]) => (
            <R.Card key={id} selected={plan === id} onClick={() => setPlan(id)} direction="row" ariaLabel={n + ', ' + usd(pr) + ' a month, ' + ic + ' seats included'}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)' }}>{n}{id === CURRENT.plan && <span style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}> · Current</span>}</div>
                <div style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)', fontVariantNumeric: 'tabular-nums' }}>{ic} seats included · {ex ? 'extra seats ' + usd(ex) + ' each' : 'can’t add seats'}</div>
              </div>
              <div style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}><span style={{ font: '600 16px/24px var(--md-ref-typeface-brand)' }}>{usd(pr)}</span><span style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}> / month</span></div>
              {plan === id && <R.Icon name="check_circle" fill color="var(--md-sys-color-text-primary-accessible)" />}
            </R.Card>
          ))}
        </div>
        <Section title="Seats">
          <R.SeatStepper value={seats} min={used} max={200} onChange={setSeats} total={now} disabled={!extra} message={!extra ? 'Starter is limited to 5 seats.' : null} />
          {tooMany && <R.Alert tone="error" title="Too many members for Starter">Your team has {used} members. Remove {used - inc} before switching to Starter.</R.Alert>}
          {changed && !tooMany && <R.ProrationSummary totalLabel="New monthly total" lines={[{ label: name + ' plan', detail: inc + ' seats included', amount: price }].concat(extraN ? [{ label: extraN + ' extra seat' + (extraN === 1 ? '' : 's'), detail: usd(extra) + ' × ' + extraN, amount: extraN * extra }] : [])}
            note={applyNow ? 'Applies now. You’ll pay for the rest of this period on a secure checkout page.' : 'Applies at the end of this period, on ' + CURRENT.renews + '. Your current plan stays until then.'} />}
        </Section>
        {applyNow
          ? <R.Button size="large" fullWidth leadingIcon="open_in_new" disabled={!changed || tooMany} onClick={() => go('checkout')}>Continue to checkout</R.Button>
          : <R.Button size="large" fullWidth disabled={!changed || tooMany} onClick={() => { back(); toast('Change scheduled for ' + CURRENT.renews); }}>Schedule change</R.Button>}
      </Scroll>
    </>
  );
}

function CheckoutResult({ back, go, demo }) {
  const r = demo === 'checkout-failed' ? 'failed' : demo === 'checkout-pending' ? 'pending' : 'success';
  return (
    <>
      <R.TopAppBar title="" navIcon="close" navLabel="Close" onNav={() => go('billing')} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 16px 96px' }}>
        {r === 'success' && <R.EmptyState icon="check_circle" tone="primary" title="Payment complete" actions={<R.Button onClick={() => go('billing')}>Back to billing</R.Button>}>Your new plan is active. We’ve emailed your receipt.</R.EmptyState>}
        {r === 'failed' && <R.EmptyState icon="error" tone="error" title="Payment didn’t go through" actions={<><R.Button leadingIcon="open_in_new" onClick={() => go('checkout')}>Try again</R.Button><R.Button variant="text" onClick={() => go('billing')}>Back to billing</R.Button></>}>Nothing was charged. Try again or use a different payment method on the checkout page.</R.EmptyState>}
        {r === 'pending' && <R.EmptyState icon="hourglass_top" title="Still confirming. We will notify you." actions={<R.Button variant="outlined" onClick={() => go('billing')}>Back to billing</R.Button>}>This can take a few minutes. You can keep using Rota.</R.EmptyState>}
      </div>
    </>
  );
}

function BillingHistory({ back }) {
  const rows = [[56, 'Team plan · 17 seats · monthly', '1 Oct 2026'], [3, 'Extra seat added', '22 Sep 2026'], [53, 'Team plan · 16 seats · monthly', '1 Sep 2026'], [20, 'Starter plan · monthly', '1 Aug 2026']];
  return (
    <>
      <R.TopAppBar title="Billing history" onNav={back} />
      <Scroll pad={false} gap={0}>
        {rows.map(([a, reason, date], i) => <R.ListItem key={i} leadingIcon="receipt_long" headline={<span style={{ fontVariantNumeric: 'tabular-nums' }}>{usd(a)}</span>} supporting={reason} trailing={date} divider />)}
        <div style={{ padding: '16px', textAlign: 'center', font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>All amounts in USD</div>
      </Scroll>
    </>
  );
}

function NoLongerAvailable({ back, go, kind, role }) {
  const swap = kind === 'swap';
  return (
    <>
      <R.TopAppBar title="" onNav={back} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 16px 96px' }}>
        <R.EmptyState icon={swap ? 'swap_horiz' : 'event_busy'} title={swap ? 'This swap is no longer available' : 'This shift is no longer available'}
          actions={<R.Button variant="outlined" onClick={() => (swap && role !== 'staff' ? go('swaps') : go('schedule'))}>{swap && role !== 'staff' ? 'Go to swaps' : 'Go to schedule'}</R.Button>}>
          It was deleted, or you no longer have access to it.
        </R.EmptyState>
      </div>
    </>
  );
}

Object.assign(window, { RestrictedBanner, ActivityFeed, Settings, ChoosePlan, CheckoutResult, BillingHistory, NoLongerAvailable });
