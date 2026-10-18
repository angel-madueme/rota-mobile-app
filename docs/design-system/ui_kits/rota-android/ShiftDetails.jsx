// Shift details with the request-swap sheet. Uses window.R and Scroll from ManagerScreens.jsx.
function ShiftDetails({ shift, back, role, go, toast }) {
  const [sheet, setSheet] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const s = shift;
  return (
    <>
      <R.TopAppBar variant="center" title="Shift details" onNav={back} actions={role !== 'staff' ? [{ icon: 'edit', label: 'Edit shift', onClick: () => go('edit', s) }] : [{ icon: 'more_vert', label: 'More' }]} />
      <Scroll gap={16}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{s.start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <R.TimeRange start={s.start} end={s.end} size="large" />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{(role === 'staff' ? (sent ? 'swap-pending' : 'mine') : s.status) && <R.StatusBadge status={role === 'staff' ? (sent ? 'swap-pending' : 'mine') : s.status} size="medium" />}</div>
        </div>
        {sent && <R.Alert tone="warning" title="Swap request sent">Waiting for Sofia and your manager. You’re still on this shift until it’s approved.</R.Alert>}
        <div style={{ borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--md-sys-color-surface)', overflow: 'hidden' }}>
          <R.ListItem leadingIcon="badge" overline="Role" headline={s.role} lines={2} divider />
          <R.ListItem leadingIcon="location_on" overline="Location" headline={s.location + ', 14 Harbour Street'} lines={2} divider trailingIcon="directions" onClick={() => {}} />
          <R.ListItem leading={s.assignee ? <R.Avatar name={s.assignee} /> : <R.Icon name="person_off" color="var(--md-sys-color-on-surface-variant)" />} overline="Assigned to" headline={s.assignee || 'Nobody yet'} lines={2} divider />
          <R.ListItem leadingIcon="coffee" overline="Break" headline="30 min unpaid" lines={2} />
        </div>
      </Scroll>
      {role === 'staff' && !sent && <div style={{ padding: '12px 16px 16px', background: 'var(--md-sys-color-surface)', borderTop: '1px solid var(--md-sys-color-outline-variant)', flex: 'none' }}><R.Button size="large" fullWidth leadingIcon="swap_horiz" onClick={() => setSheet(true)}>Request swap</R.Button></div>}
      <R.BottomSheet open={sheet} onClose={() => setSheet(false)} title="Swap with…">
        {['Sofia Martins', 'Tom Byrne', 'Amara Okafor'].map((n, i) => <R.ListItem key={n} leading={<R.Avatar name={n} />} headline={n} supporting={i === 0 ? 'Sun 18 Oct · 12:00–20:00' : i === 1 ? 'Free on this day' : 'Already working 09:00–17:00'} disabled={i === 2} onClick={() => { setSheet(false); setSent(true); toast('Swap request sent to ' + n.split(' ')[0]); }} />)}
      </R.BottomSheet>
    </>
  );
}

Object.assign(window, { ShiftDetails });
