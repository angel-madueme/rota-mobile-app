// Rota sample data — Harbour Street Café. Week of Mon 12 Oct 2026; "today" = Thu 15 Oct.
(function () {
  const D = (d, h, m) => new Date(2026, 9, d, h, m || 0);
  const shifts = [
    { id: 's1', day: 15, start: D(15, 6, 30), end: D(15, 14, 30), role: 'Barista', location: 'Harbour Street', assignee: 'Amara Okafor' },
    { id: 's2', day: 15, start: D(15, 7), end: D(15, 12), role: 'Barista', location: 'Harbour Street', assignee: 'Liam Chen' },
    { id: 's3', day: 15, start: D(15, 11), end: D(15, 19), role: 'Kitchen', location: 'Harbour Street', assignee: 'Dev Patel' },
    { id: 's4', day: 15, start: D(15, 16), end: D(15, 22), role: 'Supervisor', location: 'Quay Road', assignee: null, status: 'unassigned' },
    { id: 's5', day: 15, start: D(15, 12), end: D(15, 20), role: 'Barista', location: 'Harbour Street', assignee: 'Sofia Martins' },
    { id: 's6', day: 16, start: D(16, 6, 30), end: D(16, 14, 30), role: 'Barista', location: 'Harbour Street', assignee: 'Liam Chen', status: 'swap-pending' },
    { id: 's7', day: 16, start: D(16, 9), end: D(16, 17), role: 'Supervisor', location: 'Harbour Street', assignee: 'Amara Okafor' },
    { id: 's8', day: 16, start: D(16, 12), end: D(16, 20), role: 'Kitchen', location: 'Quay Road', assignee: 'Grace Kim', status: 'swap-pending' },
    { id: 's9', day: 17, start: D(17, 8), end: D(17, 16), role: 'Barista', location: 'Harbour Street', assignee: 'Tom Byrne' },
    { id: 's10', day: 17, start: D(17, 10), end: D(17, 18), role: 'Kitchen', location: 'Harbour Street', assignee: 'Dev Patel' },
    { id: 's11', day: 13, start: D(13, 6, 30), end: D(13, 14, 30), role: 'Barista', location: 'Harbour Street', assignee: 'Amara Okafor' },
    { id: 's12', day: 18, start: D(18, 12), end: D(18, 20), role: 'Barista', location: 'Harbour Street', assignee: 'Sofia Martins' },
  ];
  const team = [
    { name: 'Amara Okafor', jobTitle: 'Owner', role: 'owner', location: 'Harbour Street' },
    { name: 'Liam Chen', jobTitle: 'Barista', location: 'Harbour Street' },
    { name: 'Sofia Martins', jobTitle: 'Shift supervisor', role: 'manager', location: 'Harbour Street' },
    { name: 'Dev Patel', jobTitle: 'Kitchen porter', location: 'Quay Road' },
    { name: 'Grace Kim', jobTitle: 'Kitchen', location: 'Quay Road' },
    { name: 'Tom Byrne', jobTitle: 'Barista', location: 'Harbour Street' },
  ];
  const swaps = [
    { id: 'w1', from: 'Liam Chen', to: 'Sofia Martins', fromShift: { start: D(16, 6, 30), end: D(16, 14, 30), role: 'Barista' }, toShift: { start: D(18, 12), end: D(18, 20), role: 'Barista' }, reason: 'Hospital appointment Friday morning', status: 'swap-pending' },
    { id: 'w2', from: 'Grace Kim', to: 'Dev Patel', fromShift: { start: D(16, 12), end: D(16, 20), role: 'Kitchen' }, reason: 'Family visiting', status: 'swap-pending' },
    { id: 'w3', from: 'Tom Byrne', to: 'Liam Chen', fromShift: { start: D(10, 8), end: D(10, 16), role: 'Barista' }, status: 'swap-approved' },
    { id: 'w4', from: 'Sofia Martins', to: 'Amara Okafor', fromShift: { start: D(9, 12), end: D(9, 20), role: 'Barista' }, status: 'swap-cancelled' },
  ];
  window.ROTA_DATA = { D, shifts, team, swaps, today: D(15, 9, 30), weekStart: new Date(2026, 9, 12) };
})();
