// Schedule, shift form, swaps, team and billing screens. Components come from window.R (Rota design-system namespace).
const dayKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const Section = ({ title, action, onAction, children }) => (
  <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
    <div style={{ display: 'flex', alignItems: 'center', minHeight: 40 }}>
      <h2 style={{ flex: 1, margin: 0, font: '600 22px/28px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>{title}</h2>
      {action && <R.Button variant="text" onClick={onAction}>{action}</R.Button>}
    </div>
    {children}
  </section>
);
const Scroll = ({ children, pad = true, gap = 24, bottom = 96 }) => (
  <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: pad ? '8px 16px ' + bottom + 'px' : '0 0 ' + bottom + 'px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gridAutoRows: 'max-content', alignContent: 'start', gap, scrollbarWidth: 'none' }}>{children}</div>
);

function WeeklyRota({ go, data, toast, restricted, role, offline }) {
  const me = role === 'staff' ? 'Liam Chen' : null;
  const [sel, setSel] = React.useState(new Date(2026, 9, 15));
  const [filter, setFilter] = React.useState(me ? ['My shifts'] : []);
  const [view, setView] = React.useState('list');
  const [menu, setMenu] = React.useState(false);
  const mineOnly = filter.includes('My shifts');
  const roles = filter.filter((f) => f !== 'My shifts');
  const base = mineOnly ? data.shifts.filter((s) => s.assignee === me) : data.shifts;
  const counts = {};
  base.forEach((s) => { const k = dayKey(s.start); counts[k] = (counts[k] || 0) + 1; });
  let list = base.filter((s) => s.day === sel.getDate()).sort((a, b) => a.start - b.start);
  if (roles.length) list = list.filter((s) => roles.includes(s.role));
  const st = (s) => (me && s.assignee === me ? s.status || 'mine' : s.status);
  const chips = (me ? ['My shifts'] : []).concat(['Barista', 'Kitchen', 'Supervisor']);
  const manage = role !== 'staff';
  return (
    <>
      <R.TopAppBar title="Schedule" navIcon={null} actions={[{ icon: view === 'list' ? 'view_timeline' : 'view_agenda', label: 'Switch view', onClick: () => setView(view === 'list' ? 'timeline' : 'list') }].concat(manage ? [{ icon: 'more_vert', label: 'More options', onClick: () => setMenu(!menu) }] : [])} />
      {menu && <div style={{ position: 'absolute', right: 8, top: 56, zIndex: 30 }}><R.Menu onClose={() => setMenu(false)} onSelect={(v) => toast(v === 'Copy last week' ? 'Copied 42 shifts from week 41' : v)} items={[{ label: 'Copy last week', icon: 'content_copy' }, { label: 'Export PDF', icon: 'picture_as_pdf' }, { divider: true }, { label: 'Clear week', icon: 'delete_sweep', destructive: true }]} /></div>}
      {restricted && <RestrictedBanner role={role} go={go} />}
      {offline && <R.SyncStatus state="offline" lastUpdated="Thu 08:42" />}
      <R.WeekSelector weekStart={data.weekStart} selected={sel} onSelect={setSel} today={data.today} counts={counts} />
      <div style={{ display: 'flex', gap: 8, padding: '0 16px', overflowX: 'auto', flex: 'none', scrollbarWidth: 'none' }}>
        {chips.map((r) => <R.Chip key={r} type="filter" label={r} selected={filter.includes(r)} onClick={() => setFilter(filter.includes(r) ? filter.filter((x) => x !== r) : [...filter, r])} />)}
      </div>
      <Scroll gap={12}>
        {list.length === 0 && <R.EmptyState icon="event_available" title={mineOnly ? 'No shifts for you on this day' : filter.length ? 'No matching shifts' : 'No shifts on this day'} actions={filter.length ? <R.Button variant="outlined" onClick={() => setFilter([])}>Clear filters</R.Button> : manage && !restricted ? <R.Button leadingIcon="add" onClick={() => go('create')}>Add shift</R.Button> : null}>{filter.length ? 'Pick another day or clear the filters.' : manage ? 'Add a shift or copy last week’s rota.' : 'Shifts for this day will show here.'}</R.EmptyState>}
        {view === 'list' ? list.map((s) => <R.ShiftCard key={s.id} {...s} status={st(s)} onClick={() => go('shift', s)} />) : list.length > 0 && (
          <div style={{ display: 'flex', borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--md-sys-color-surface)', overflow: 'hidden' }}>
            <div style={{ width: 36, flex: 'none' }}>{[6, 8, 10, 12, 14, 16, 18, 20].map((h) => <div key={h} style={{ height: 64, font: '400 11px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)', textAlign: 'right', paddingRight: 4, fontVariantNumeric: 'tabular-nums' }}>{String(h).padStart(2, '0')}</div>)}</div>
            {list.map((s) => <div key={s.id} style={{ position: 'relative', flex: 1, height: 512, borderLeft: '1px solid var(--md-sys-color-outline-variant)' }}><R.ShiftBlock start={s.start} end={s.end} label={s.assignee ? s.assignee.split(' ')[0] : 'Open'} status={st(s)} hourHeight={32} onClick={() => go('shift', s)} /></div>)}
          </div>
        )}
        {offline && <div style={{ display: 'flex', justifyContent: 'center' }}><R.LastUpdated cached time="Thu 15 Oct, 08:42" /></div>}
      </Scroll>
      {manage && !restricted && <div style={{ position: 'absolute', right: 16, bottom: 96, zIndex: 5 }}><R.FAB icon="add" label="New shift" onClick={() => go('create')} /></div>}
    </>
  );
}

function CreateShift({ back, toast, shift, data }) {
  const [role, setRole] = React.useState(shift ? shift.role : 'Barista');
  const [who, setWho] = React.useState(shift ? shift.assignee : '');
  const [start, setStart] = React.useState(shift ? shift.start.toTimeString().slice(0, 5) : '06:30');
  const [end, setEnd] = React.useState(shift ? shift.end.toTimeString().slice(0, 5) : '14:30');
  const [notify, setNotify] = React.useState(true);
  const err = end <= start ? 'Enter an end time after ' + start : null;
  const day = shift ? shift.day : 16;
  const hm = (d) => d.toTimeString().slice(0, 5);
  const clash = !err && who && data.shifts.find((s) => s.assignee === who && s.day === day && (!shift || s.id !== shift.id) && start < hm(s.end) && end > hm(s.start));
  const overlap = clash ? who.split(' ')[0] + ' already works ' + hm(clash.start) + '–' + hm(clash.end) + ' that day. Change the time or choose someone else.' : null;
  return (
    <R.Dialog fullScreen open title={shift ? 'Edit shift' : 'New shift'} confirmLabel={shift ? 'Save shift' : 'Add shift'} confirmDisabled={!!err || !!overlap} onClose={back} onConfirm={() => { back(); toast(shift ? 'Shift updated' : 'New shift: Fri 16 Oct, ' + start + '–' + end); }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <R.TextField label="Date" leadingIcon="calendar_today" defaultValue={shift ? shift.start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '') : 'Fri 16 Oct 2026'} trailingIcon="arrow_drop_down" readOnly />
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
          <R.TextField label="Starts" leadingIcon="schedule" value={start} onChange={setStart} inputMode="numeric" />
          <R.TextField label="Ends" value={end} onChange={setEnd} inputMode="numeric" error={err} />
        </div>
        <R.SelectField label="Role" leadingIcon="badge" value={role} onChange={setRole} options={['Barista', 'Kitchen', 'Supervisor']} />
        <R.SelectField label="Assign to" leadingIcon="person" searchable value={who} onChange={setWho} error={overlap} supportingText="Leave empty to post as an open shift" options={['Amara Okafor', 'Liam Chen', 'Sofia Martins', 'Dev Patel', 'Grace Kim', 'Tom Byrne']} />
        <R.TextField label="Note for staff" multiline rows={2} optional maxLength={140} showCounter />
        <R.Switch checked={notify} onChange={setNotify} label="Notify assigned staff" supporting="Sent as soon as you save. Shifts are live straight away." />
        {shift && <R.Button variant="outlined" destructive leadingIcon="delete" onClick={() => { back(); toast('Shift deleted'); }}>Delete shift</R.Button>}
      </div>
    </R.Dialog>
  );
}

function SwapApprovals({ data, setData, toast, back }) {
  const [tab, setTab] = React.useState('pending');
  const [confirm, setConfirm] = React.useState(null);
  const pending = data.swaps.filter((s) => s.status === 'swap-pending');
  const done = data.swaps.filter((s) => s.status !== 'swap-pending');
  const act = (id, status) => { setData({ ...data, swaps: data.swaps.map((s) => (s.id === id ? { ...s, status } : s)) }); };
  return (
    <>
      <R.TopAppBar title="Shift swaps" onNav={back} />
      <R.Tabs value={tab} onChange={setTab} tabs={[{ value: 'pending', label: 'Pending', count: pending.length }, { value: 'history', label: 'History' }]} />
      <Scroll gap={12}>
        <div style={{ height: 4 }} />
        {tab === 'pending' && pending.length === 0 && <R.EmptyState icon="done_all" title="You’re all caught up" tone="primary">New swap requests from your team will appear here.</R.EmptyState>}
        {tab === 'pending' && pending.map((s) => <R.SwapRequestCard key={s.id} {...s} onApprove={() => setConfirm(s)} onDecline={() => { act(s.id, 'swap-rejected'); toast('Request declined · ' + s.from + ' notified'); }} />)}
        {tab === 'history' && done.map((s) => <R.SwapRequestCard key={s.id} {...s} history />)}
      </Scroll>
      {confirm && (
        <R.Dialog icon="swap_horiz" title="Approve this swap?" confirmLabel="Approve swap" onClose={() => setConfirm(null)} onConfirm={() => { act(confirm.id, 'swap-approved'); setConfirm(null); toast('Swap approved · both staff notified'); }}>
          {confirm.to} will work {confirm.from.split(' ')[0]}’s shift on {confirm.fromShift.start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}. The rota updates straight away.
        </R.Dialog>
      )}
    </>
  );
}

function StaffManagement({ data, go, role, toast }) {
  const [q, setQ] = React.useState('');
  const list = data.team.filter((t) => t.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <R.TopAppBar title="Team" navIcon={null} actions={[{ icon: 'person_add', label: 'Invite staff', onClick: () => toast('Invite sent') }]} />
      <div style={{ padding: '0 16px 8px' }}><R.SearchBar placeholder="Search team" value={q} onChange={setQ} /></div>
      <Scroll pad={false} gap={0}>
        {role === 'owner' && <div style={{ padding: '0 16px 8px' }}><div style={{ borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--rota-card-surface)', overflow: 'hidden' }}><R.ListItem leadingIcon="credit_card" headline="Billing" supporting="Team plan · 17 seats" trailingIcon="chevron_right" onClick={() => go('billing')} /></div></div>}
        {list.length === 0 && <R.EmptyState icon="person_search" title={'No one called “' + q + '”'}>Check the spelling or invite them to your team.</R.EmptyState>}
        {list.map((t) => <R.EmployeeRow key={t.name} {...t} onClick={role === 'owner' && t.role !== 'owner' ? () => go('member', t) : undefined} />)}
        <R.EmployeeRow name="Priya Shah" invite="2 days ago" onResend={() => {}} />
        <div style={{ padding: 16 }}><R.TeamInviteCard seatsFree={10} onInvite={() => toast('Invites sent')} /></div>
      </Scroll>
    </>
  );
}

function Billing({ go, back, restricted, role }) {
  return (
    <>
      <R.TopAppBar title="Billing" onNav={back} actions={[{ icon: 'receipt_long', label: 'Billing history', onClick: () => go('history') }]} />
      {restricted && <RestrictedBanner role={role} go={go} />}
      <Scroll gap={16}>
        <R.PlanCard status={restricted ? 'restricted' : 'active'} plan="Team" price={50} includedSeats={15} extraSeatPrice={3} seats={17} seatsUsed={7} renews="1 Nov 2026" onManage={() => go('plans')} />
      </Scroll>
    </>
  );
}

Object.assign(window, { WeeklyRota, CreateShift, SwapApprovals, StaffManagement, Billing, Section, Scroll, dayKey });
