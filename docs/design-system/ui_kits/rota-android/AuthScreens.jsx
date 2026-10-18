// Account screens (batch A): welcome, sign up, log in, magic link, password reset, create team, accept invite, member detail.
const T = {
  h: { margin: 0, font: '600 24px/32px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' },
  p: { margin: 0, font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)', textWrap: 'pretty' },
};
const pwOk = (p) => p.length >= 10;
const emailOk = (e) => /^\S+@\S+\.\S+$/.test(e);

function AuthLayout({ onBack, title, sub, children, footer }) {
  return (
    <>
      {onBack ? <R.TopAppBar title="" onNav={onBack} /> : <div style={{ height: 48, flex: 'none' }} />}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 24px 24px', display: 'flex', flexDirection: 'column', gap: 24, scrollbarWidth: 'none' }}>
        {(title || sub) && <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{title && <h1 style={T.h}>{title}</h1>}{sub && <p style={T.p}>{sub}</p>}</div>}
        {children}
      </div>
      {footer && <div style={{ padding: '12px 24px 24px', display: 'flex', flexDirection: 'column', gap: 8, flex: 'none', background: 'var(--md-sys-color-surface)' }}>{footer}</div>}
    </>
  );
}

function Welcome({ nav }) {
  return (
    <AuthLayout footer={<>
      <R.Button size="large" fullWidth onClick={() => nav('signup')}>Create an account</R.Button>
      <R.Button size="large" fullWidth variant="outlined" onClick={() => nav('login')}>Log in</R.Button>
    </>}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16 }}>
        <div style={{ font: '700 40px/48px var(--md-ref-typeface-brand)', letterSpacing: '-0.5px', color: 'var(--md-sys-color-on-surface)' }}>Rota</div>
        <h1 style={{ ...T.h, font: '600 28px/36px var(--md-ref-typeface-brand)' }}>Shift scheduling for small teams</h1>
        <p style={T.p}>Build the weekly rota, swap shifts and keep everyone up to date, even offline.</p>
      </div>
    </AuthLayout>
  );
}

function SignUp({ nav, email, setEmail }) {
  const [pw, setPw] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const badE = email && !emailOk(email);
  const badP = pw && !pwOk(pw);
  return (
    <AuthLayout onBack={() => nav('welcome')} title="Create your account" sub="You’ll set up your team next."
      footer={<>
        <R.Button size="large" fullWidth loading={busy} disabled={!emailOk(email) || !pwOk(pw)} onClick={() => { setBusy(true); setTimeout(() => nav('createTeam'), 700); }}>{busy ? 'Creating account…' : 'Create account'}</R.Button>
        <R.Button variant="text" fullWidth onClick={() => nav('login')}>I already have an account</R.Button>
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <R.TextField label="Email" type="email" leadingIcon="mail" value={email} onChange={setEmail} error={badE ? 'Enter an email like name@business.com' : null} />
        <R.TextField label="Password" type="password" leadingIcon="lock" value={pw} onChange={setPw} supportingText="At least 10 characters" error={badP ? 'Use at least 10 characters' : null} />
      </div>
    </AuthLayout>
  );
}

function LogIn({ nav, email, setEmail, onSignIn }) {
  const [pw, setPw] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const badE = email && !emailOk(email);
  return (
    <AuthLayout onBack={() => nav('welcome')} title="Log in"
      footer={<>
        <R.Button size="large" fullWidth loading={busy} disabled={!emailOk(email) || !pw} onClick={() => { setBusy(true); setTimeout(onSignIn, 700); }}>{busy ? 'Logging in…' : 'Log in'}</R.Button>
        <R.Button variant="text" fullWidth leadingIcon="mail" disabled={!emailOk(email)} onClick={() => nav('linkSent')}>Email me a link</R.Button>
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <R.TextField label="Email" type="email" leadingIcon="mail" value={email} onChange={setEmail} error={badE ? 'Enter an email like name@business.com' : null} />
        <R.TextField label="Password" type="password" leadingIcon="lock" value={pw} onChange={setPw} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -8 }}><R.Button variant="text" size="small" onClick={() => nav('forgot')}>Forgot password?</R.Button></div>
      </div>
    </AuthLayout>
  );
}

function LinkSent({ nav, email, toast }) {
  return (
    <AuthLayout onBack={() => nav('login')}
      footer={<>
        <R.Button size="large" fullWidth leadingIcon="open_in_new" onClick={() => nav('landing')}>Open email app</R.Button>
        <R.Button variant="text" fullWidth onClick={() => nav('login')}>Use a different email</R.Button>
      </>}>
      <R.EmptyState icon="mark_email_read" tone="primary" title="Check your email" actions={<R.Button variant="outlined" leadingIcon="refresh" onClick={() => toast('New link sent to ' + email)}>Resend link</R.Button>}>
        We sent a sign-in link to {email}. Tap it on this phone to log in. The link works once.
      </R.EmptyState>
    </AuthLayout>
  );
}

function LinkLanding({ nav, email, onSignIn, expired }) {
  React.useEffect(() => { if (!expired) { const t = setTimeout(onSignIn, 1600); return () => clearTimeout(t); } }, [expired]);
  if (expired) return (
    <AuthLayout footer={<R.Button variant="text" fullWidth onClick={() => nav('login')}>Back to log in</R.Button>}>
      <R.EmptyState icon="link_off" tone="error" title="This link has expired or was already used" actions={<R.Button leadingIcon="mail" onClick={() => nav('linkSent')}>Send a new link</R.Button>}>
        Sign-in links work once. We’ll send a new one to {email}.
      </R.EmptyState>
    </AuthLayout>
  );
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, background: 'var(--md-sys-color-surface)' }}>
      <R.CircularProgress label="Signing you in" />
      <p role="status" aria-live="polite" style={{ ...T.p, font: '600 16px/24px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>Signing you in…</p>
    </div>
  );
}

function ForgotPassword({ nav, email, setEmail }) {
  const [sent, setSent] = React.useState(false);
  const badE = email && !emailOk(email);
  return (
    <AuthLayout onBack={() => nav('login')} title="Forgot your password?" sub="Enter the email you use for Rota and we’ll send you a link to reset your password."
      footer={sent
        ? <R.Button size="large" fullWidth leadingIcon="open_in_new" onClick={() => nav('reset')}>Open email app</R.Button>
        : <R.Button size="large" fullWidth disabled={!emailOk(email)} onClick={() => setSent(true)}>Send reset link</R.Button>}>
      <R.TextField label="Email" type="email" leadingIcon="mail" value={email} onChange={(v) => { setEmail(v); setSent(false); }} error={badE ? 'Enter an email like name@business.com' : null} />
      {sent && <R.Alert tone="success" title="Check your email">If {email} has a Rota account, we’ve sent a reset link to it.</R.Alert>}
    </AuthLayout>
  );
}

function ResetPassword({ nav, toast }) {
  const [pw, setPw] = React.useState('');
  const [pw2, setPw2] = React.useState('');
  const badP = pw && !pwOk(pw);
  const mismatch = pw2 && pw2 !== pw;
  return (
    <AuthLayout title="Choose a new password"
      footer={<R.Button size="large" fullWidth disabled={!pwOk(pw) || pw !== pw2} onClick={() => { nav('login'); toast('Password updated. Log in with your new password.'); }}>Save password</R.Button>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <R.TextField label="New password" type="password" leadingIcon="lock" value={pw} onChange={setPw} supportingText="At least 10 characters" error={badP ? 'Use at least 10 characters' : null} />
        <R.TextField label="Confirm new password" type="password" leadingIcon="lock" value={pw2} onChange={setPw2} error={mismatch ? 'Passwords don’t match' : null} />
      </div>
    </AuthLayout>
  );
}

// Full IANA world list, searchable. Defaults to the phone's time zone (e.g. Africa/Lagos).
const PHONE_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos';
const ZONES = (() => { try { const z = Intl.supportedValuesOf('timeZone'); return z.includes(PHONE_TZ) ? z : [PHONE_TZ, ...z]; } catch (e) { return [PHONE_TZ, 'Africa/Lagos', 'Africa/Nairobi', 'America/New_York', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'Europe/Paris'].filter((v, i, a) => a.indexOf(v) === i); } })();

function CreateTeam({ nav, onSignIn, toast }) {
  const [name, setName] = React.useState('');
  const [tz, setTz] = React.useState(PHONE_TZ);
  return (
    <AuthLayout onBack={() => nav('signup')} title="Create your team" sub="You’ll be the Owner. You can invite managers and staff next."
      footer={<R.Button size="large" fullWidth disabled={!name.trim()} onClick={() => { onSignIn(); toast(name.trim() + ' is ready'); }}>Create team</R.Button>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <R.TextField label="Team name" leadingIcon="storefront" value={name} onChange={setName} placeholder="Harbour Street Café" maxLength={40} showCounter />
        <R.SelectField label="Team time zone" leadingIcon="schedule" searchable value={tz} onChange={setTz} options={ZONES} supportingText="Everyone sees shift times in this time zone" />
      </div>
    </AuthLayout>
  );
}

function AcceptInvite({ role, onSignIn }) {
  const invited = role === 'manager' ? 'manager' : 'staff';
  const email = invited === 'manager' ? 'sofia@harbourcafe.com' : 'liam@harbourcafe.com';
  const [pw, setPw] = React.useState('');
  const badP = pw && !pwOk(pw);
  return (
    <AuthLayout title="You’re invited"
      footer={<R.Button size="large" fullWidth disabled={!pwOk(pw)} onClick={onSignIn}>Accept invite</R.Button>}>
      <R.Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ width: 40, height: 40, borderRadius: 20, background: 'var(--md-sys-color-primary-container)', color: 'var(--md-sys-color-on-primary-container)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><R.Icon name="storefront" /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>Harbour Street Café</div>
            <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>Invited by Amara Okafor</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>You’ll join as <R.StatusBadge status={invited} /></div>
      </R.Card>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <R.TextField label="Email" type="email" leadingIcon="mail" value={email} readOnly trailingIcon="lock" supportingText="This invite only works for this email" />
        <R.TextField label="Create a password" type="password" leadingIcon="lock" value={pw} onChange={setPw} supportingText="At least 10 characters" error={badP ? 'Use at least 10 characters' : null} />
      </div>
    </AuthLayout>
  );
}

function MemberDetail({ member, data, setData, back, toast }) {
  const cur = data.team.find((t) => t.name === member.name) || member;
  const [confirm, setConfirm] = React.useState(false);
  const first = cur.name.split(' ')[0];
  const setRole = (r) => {
    setData({ ...data, team: data.team.map((t) => (t.name === cur.name ? { ...t, role: r === 'staff' ? undefined : r } : t)) });
    toast(first + ' is now ' + (r === 'manager' ? 'a Manager' : 'Staff'));
  };
  return (
    <>
      <R.TopAppBar title="Member" onNav={back} />
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 16px 24px', display: 'flex', flexDirection: 'column', gap: 24, scrollbarWidth: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <R.Avatar name={cur.name} size={56} />
          <div style={{ minWidth: 0 }}>
            <div style={{ font: '600 22px/28px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>{cur.name}</div>
            <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{first.toLowerCase()}@harbourcafe.com</div>
          </div>
        </div>
        <div style={{ borderRadius: 16, border: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--rota-card-surface)', padding: '8px 0' }}>
          <R.RadioGroup label="Role" name="member-role" value={cur.role === 'manager' ? 'manager' : 'staff'} onChange={setRole} options={[
            { value: 'manager', label: 'Manager', supporting: 'Creates shifts, assigns staff and approves swaps' },
            { value: 'staff', label: 'Staff', supporting: 'Sees their own shifts and requests swaps' },
          ]} />
        </div>
        <R.Button variant="outlined" destructive leadingIcon="person_remove" onClick={() => setConfirm(true)}>Remove from team</R.Button>
      </div>
      {confirm && <R.Dialog destructive icon="person_remove" title={'Remove ' + cur.name + '?'} confirmLabel="Remove member" onClose={() => setConfirm(false)}
        onConfirm={() => { setConfirm(false); setData({ ...data, team: data.team.filter((t) => t.name !== cur.name) }); back(); toast(cur.name + ' removed from the team'); }}>
        {first} will lose access to Harbour Street Café straight away. Their upcoming shifts will become unassigned, and their pending swap requests will be cancelled.
      </R.Dialog>}
    </>
  );
}

Object.assign(window, { Welcome, SignUp, LogIn, LinkSent, LinkLanding, ForgotPassword, ResetPassword, CreateTeam, AcceptInvite, MemberDetail });
