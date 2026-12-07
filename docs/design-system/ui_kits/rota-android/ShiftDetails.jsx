// Shift details bottom sheet. Uses window.R and Scroll from ManagerScreens.jsx.
function ShiftDetails({ shift, back, role, go, toast }) {
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const s = shift;
  const fullDate = s.start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^([A-Za-z]+)\s/, '$1, ');
  const assigneeEmail = s.assignee ? s.assignee.toLowerCase().replace(/\s+/g, '.') + '@harbourcafe.com' : null;
  const isMine = (role === 'staff' && s.assignee === 'Liam Chen') || (role === 'owner' && s.assignee === 'Amara Okafor') || (role === 'manager' && s.assignee === 'Sofia Martins');
  const badgeStatus = isMine ? 'mine' : !s.assignee ? 'unassigned' : null;
  const canManage = role === 'owner' || role === 'manager';
  const footer = canManage ? (
    <div style={{ display: 'flex', gap: 12, width: '100%' }}>
      <div style={{ flex: 1 }}><R.Button variant="outlined" destructive fullWidth leadingIcon="delete" onClick={() => setConfirmDelete(true)}>Delete</R.Button></div>
      <div style={{ flex: 1 }}><R.Button variant="filled" fullWidth leadingIcon="edit" onClick={() => go('edit', s)}>Edit shift</R.Button></div>
    </div>
  ) : null;
  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, background: 'var(--md-sys-color-background)' }}>
      <R.BottomSheet open onClose={back} title="Shift details" actions={footer}>
        <div style={{ padding: '0 24px 8px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', font: '400 16px/24px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>
              <R.Icon name="calendar_today" size={20} color="var(--md-sys-color-on-surface-variant)" />
              <span>{fullDate}</span>
            </div>
            <R.TimeRange start={s.start} end={s.end} size="large" />
            {badgeStatus && <R.StatusBadge status={badgeStatus} size="medium" />}
          </div>
          <div style={{ width: '100%', borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--rota-card-surface)', overflow: 'hidden' }}>
            <R.ListItem leadingIcon="badge" overline="Shift" headline={s.role} lines={2} divider />
            <R.ListItem leadingIcon="location_on" overline="Location" headline={s.location + ', 14 Harbour Street'} lines={2} divider trailingIcon="directions" onClick={() => {}} />
            <R.ListItem leading={assigneeEmail ? <R.Avatar name={assigneeEmail} size={32} /> : <R.Icon name="person_off" color="var(--md-sys-color-on-surface-variant)" />} overline="Assigned to" headline={assigneeEmail || 'Unassigned'} lines={2} divider />
            <R.ListItem leadingIcon="sticky_note_2" overline="Note" headline={s.note || 'Bring keys'} lines={2} divider />
            <R.ListItem leadingIcon="coffee" overline="Break" headline="30 min unpaid" lines={2} />
          </div>
        </div>
      </R.BottomSheet>
      {confirmDelete && (
        <R.Dialog icon="delete" destructive title="Delete this shift?" confirmLabel="Delete shift" dismissLabel="Cancel" onClose={() => setConfirmDelete(false)} onDismiss={() => setConfirmDelete(false)} onConfirm={() => { setConfirmDelete(false); back(); toast('Shift deleted.'); }}>
          {s.role + ' on ' + fullDate + ' will be permanently removed.'}
        </R.Dialog>
      )}
    </div>
  );
}

Object.assign(window, { ShiftDetails });
