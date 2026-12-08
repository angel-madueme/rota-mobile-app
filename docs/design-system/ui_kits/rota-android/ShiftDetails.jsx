// Shift details and request swap bottom sheets. Uses window.R from UI kit preview.
const emailFromName = (name) => (name ? name.toLowerCase().replace(/\s+/g, '.') + '@harbourcafe.com' : null);

function RequestSwapSheet({ open, shift, data, role, onClose, onConfirm }) {
  const [query, setQuery] = React.useState('');
  const [selectedEmail, setSelectedEmail] = React.useState(null);
  React.useEffect(() => {
    setQuery('');
    setSelectedEmail(null);
  }, [shift && shift.id, open]);
  if (!open || !shift) return null;

  const me = role === 'owner' ? 'Amara Okafor' : role === 'manager' ? 'Sofia Martins' : 'Liam Chen';
  const myEmail = emailFromName(me);
  const members = (data.team || [])
    .map((m) => ({ name: m.name, email: emailFromName(m.name) }))
    .filter((m) => m.email && m.email !== myEmail)
    .sort((a, b) => a.email.localeCompare(b.email));
  const needle = query.trim().toLowerCase();
  const visibleMembers = needle ? members.filter((m) => m.email.toLowerCase().includes(needle)) : members;

  const fmtTime = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const shortDate = shift.start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/^([A-Za-z]+)\s/, '$1, ');
  const shiftWhen = shortDate + ' · ' + fmtTime(shift.start) + ' - ' + fmtTime(shift.end);

  const footer = (
    <div style={{ display: 'flex', gap: 12, width: '100%' }}>
      <div style={{ flex: 1 }}><R.Button variant="outlined" fullWidth onClick={onClose}>Cancel</R.Button></div>
      <div style={{ flex: 1 }}><R.Button variant="filled" fullWidth disabled={!selectedEmail} onClick={() => onConfirm(selectedEmail)}>Send request</R.Button></div>
    </div>
  );

  return (
    <R.BottomSheet open onClose={onClose} title="Request swap" actions={footer}>
      <div style={{ padding: '0 24px 8px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ padding: 14, borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--rota-card-surface)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>{shift.role}</div>
          <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums', color: 'var(--md-sys-color-on-surface-variant)' }}>{shiftWhen}</div>
        </div>
        <R.TextField label="Swap with" leadingIcon="search" placeholder="Search team member" value={query} onChange={setQuery} />
        <div style={{ borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--rota-card-surface)', overflow: 'hidden', maxHeight: 240, overflowY: 'auto' }}>
          {members.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>No other team members available to swap with.</div>
          ) : visibleMembers.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>No team members match your search.</div>
          ) : visibleMembers.map((m, idx) => (
            <R.ListItem
              key={m.email}
              leading={<R.Avatar name={m.email} size={32} />}
              headline={m.email}
              lines={1}
              divider={idx < visibleMembers.length - 1}
              selected={selectedEmail === m.email}
              onClick={() => setSelectedEmail(m.email)}
            />
          ))}
        </div>
      </div>
    </R.BottomSheet>
  );
}

function ShiftDetails({ shift, back, role, go, toast, data, setData }) {
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [requestSwapOpen, setRequestSwapOpen] = React.useState(false);
  const s = shift;
  const fullDate = s.start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^([A-Za-z]+)\s/, '$1, ');
  const assigneeEmail = emailFromName(s.assignee);
  const isMine = (role === 'staff' && s.assignee === 'Liam Chen') || (role === 'owner' && s.assignee === 'Amara Okafor') || (role === 'manager' && s.assignee === 'Sofia Martins');
  const badgeStatus = isMine ? 'mine' : !s.assignee ? 'unassigned' : null;
  const canManage = role === 'owner' || role === 'manager';
  const pendingSwap = (data && data.swaps || []).find((w) => w.shiftId === s.id && w.status === 'PENDING') || null;
  const isFuture = s.start > ((data && data.today) || new Date(0));
  const canRequestSwap = isMine && isFuture && !pendingSwap;

  const manageRow = canManage ? (
    <div style={{ display: 'flex', gap: 12, width: '100%' }}>
      <div style={{ flex: 1 }}><R.Button variant="outlined" destructive fullWidth leadingIcon="delete" onClick={() => setConfirmDelete(true)}>Delete</R.Button></div>
      <div style={{ flex: 1 }}><R.Button variant="filled" fullWidth leadingIcon="edit" onClick={() => go('edit', s)}>Edit shift</R.Button></div>
    </div>
  ) : null;

  const requestSwapButton = canRequestSwap ? (
    <R.Button variant={canManage ? 'tonal' : 'filled'} size={canManage ? 'medium' : 'large'} fullWidth leadingIcon="swap_horiz" onClick={() => setRequestSwapOpen(true)}>Request swap</R.Button>
  ) : null;

  const footer = requestSwapButton && manageRow ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
      {requestSwapButton}
      {manageRow}
    </div>
  ) : (requestSwapButton || manageRow);

  const handleConfirmSwap = (targetEmail) => {
    const newId = 'w-' + Date.now();
    const myEmail = assigneeEmail || emailFromName(role === 'owner' ? 'Amara Okafor' : role === 'manager' ? 'Sofia Martins' : 'Liam Chen');
    const newSwap = {
      id: newId,
      shiftId: s.id,
      status: 'PENDING',
      isOptimistic: true,
      shift: { id: s.id, title: s.role, startsAt: s.start.toISOString(), endsAt: s.end.toISOString() },
      requesterEmail: myEmail,
      targetEmail,
      createdAt: ((data && data.today) || new Date()).toISOString(),
    };
    setData((prev) => ({
      ...prev,
      swaps: [newSwap].concat(prev.swaps),
    }));
    setTimeout(() => {
      setData((prev) => ({
        ...prev,
        swaps: prev.swaps.map((w) => (w.id === newId ? { ...w, isOptimistic: false } : w)),
      }));
    }, 900);
    setRequestSwapOpen(false);
    back();
  };

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, background: 'var(--md-sys-color-background)' }}>
      {!requestSwapOpen && (
        <R.BottomSheet open onClose={back} title="Shift details" actions={footer}>
          <div style={{ padding: '0 24px 8px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', font: '400 16px/24px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>
                <R.Icon name="calendar_today" size={20} color="var(--md-sys-color-on-surface-variant)" />
                <span>{fullDate}</span>
              </div>
              <R.TimeRange start={s.start} end={s.end} size="large" />
              {(badgeStatus || pendingSwap) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  {badgeStatus && <R.StatusBadge status={badgeStatus} size="medium" />}
                  {pendingSwap && <R.StatusBadge status="swap-pending" label={pendingSwap.isOptimistic ? 'Swap requested' : undefined} size="medium" />}
                </div>
              )}
            </div>
            <div style={{ width: '100%', borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--rota-card-surface)', overflow: 'hidden' }}>
              <R.ListItem leadingIcon="badge" overline="Shift" headline={s.role} lines={2} divider />
              <R.ListItem leading={assigneeEmail ? <R.Avatar name={assigneeEmail} size={32} /> : <R.Icon name="person_off" color="var(--md-sys-color-on-surface-variant)" />} overline="Assigned to" headline={assigneeEmail || 'Unassigned'} lines={2} divider={Boolean(pendingSwap || s.note)} />
              {pendingSwap && <R.ListItem leadingIcon="swap_horiz" overline="Swap" headline={'Swap with ' + (pendingSwap.targetEmail || 'Former team member')} lines={2} divider={Boolean(s.note)} />}
              {s.note && <R.ListItem leadingIcon="sticky_note_2" overline="Note" headline={s.note} lines={2} />}
            </div>
          </div>
        </R.BottomSheet>
      )}
      <RequestSwapSheet open={requestSwapOpen} shift={s} data={data} role={role} onClose={() => setRequestSwapOpen(false)} onConfirm={handleConfirmSwap} />
      {confirmDelete && (
        <R.Dialog icon="delete" destructive title="Delete this shift?" confirmLabel="Delete shift" dismissLabel="Cancel" onClose={() => setConfirmDelete(false)} onDismiss={() => setConfirmDelete(false)} onConfirm={() => { setConfirmDelete(false); back(); toast('Shift deleted.'); }}>
          {s.role + ' on ' + fullDate + ' will be permanently removed.' + (pendingSwap ? ' Any pending swap request for this shift will be cancelled.' : '')}
        </R.Dialog>
      )}
    </div>
  );
}

Object.assign(window, { ShiftDetails, RequestSwapSheet });
