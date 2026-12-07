// App shell: role switch (owner · manager · staff), routing, snackbar, navigation bar.
// Bottom bar for every role: Schedule · Activity · Team · Settings. Billing opens from Team and is Owner only.
function App({ role, dark, offline, signedIn = true, onSignIn, onSignOut, onTheme, demo = 'default', authStart = 'welcome', authNonce = 0 }) {
  const [auth, setAuth] = React.useState(authStart);
  const [authEmail, setAuthEmail] = React.useState('amara@harbourcafe.com');
  React.useEffect(() => { setAuth(authStart); }, [authStart, authNonce]);
  const [data, setData] = React.useState(window.ROTA_DATA);
  const [tab, setTab] = React.useState('schedule');
  const [stack, setStack] = React.useState([]);
  const [snack, setSnack] = React.useState(null);
  React.useEffect(() => { setTab('schedule'); setStack([]); }, [role]);
  const toast = (m) => { setSnack(m); clearTimeout(window.__snk); window.__snk = setTimeout(() => setSnack(null), 3500); };
  const go = (screen, arg) => {
    if (['schedule', 'activity', 'team', 'settings'].includes(screen)) { setTab(screen); setStack([]); }
    else if (screen === 'billing') { setTab('team'); setStack([{ screen: 'billing' }]); }
    else setStack([...stack, { screen, arg }]);
  };
  const back = () => setStack(stack.slice(0, -1));
  const top = stack[stack.length - 1];
  const nav = [{ value: 'schedule', label: 'Schedule', icon: 'calendar_month' }, { value: 'activity', label: 'Activity', icon: 'notifications' }, { value: 'team', label: 'Team', icon: 'group' }, { value: 'settings', label: 'Settings', icon: 'settings' }];
  const props = { go, data, setData, toast, back, role, offline, demo, dark, onTheme, restricted: demo === 'restricted', onSignOut: () => { setStack([]); onSignOut && onSignOut(); } };
  const signIn = () => { setStack([]); onSignIn && onSignIn(); };
  const ap = { nav: setAuth, email: authEmail, setEmail: setAuthEmail, onSignIn: signIn, toast, role };
  let screen;
  if (!signedIn) screen = {
    welcome: <Welcome {...ap} />, signup: <SignUp {...ap} />, login: <LogIn {...ap} />, linkSent: <LinkSent {...ap} />, landing: <LinkLanding key="ok" {...ap} />, expired: <LinkLanding key="exp" expired {...ap} />,
    forgot: <ForgotPassword {...ap} />, reset: <ResetPassword {...ap} />, createTeam: <CreateTeam {...ap} />, invite: <AcceptInvite {...ap} />,
  }[auth];
  else if (top) {
    if (top.screen === 'shift') screen = <ShiftDetails shift={top.arg} {...props} />;
    else if (top.screen === 'create') screen = <CreateShift {...props} />;
    else if (top.screen === 'edit') screen = <CreateShift shift={top.arg} {...props} />;
    else if (top.screen === 'swaps' && role !== 'staff') screen = <SwapApprovals {...props} />;
    else if (top.screen === 'billing' && role === 'owner') screen = <Billing {...props} />;
    else if (top.screen === 'plans' && role === 'owner') screen = <ChoosePlan {...props} />;
    else if (top.screen === 'checkout' && role === 'owner') screen = <CheckoutResult {...props} />;
    else if (top.screen === 'history' && role === 'owner') screen = <BillingHistory {...props} />;
    else if (top.screen === 'gone') screen = <NoLongerAvailable kind={top.arg} {...props} />;
    else if (top.screen === 'member' && role === 'owner') screen = <MemberDetail member={top.arg} {...props} />;
  } else {
    screen = { schedule: <WeeklyRota {...props} />, activity: <ActivityFeed {...props} />, team: <StaffManagement {...props} />, settings: <Settings {...props} /> }[tab];
  }
  const showNav = signedIn && (!top || top.screen === 'shift');
  return (
    <AndroidDevice dark={dark} width={412} height={892}>
      {screen}
      {snack && <div style={{ position: 'absolute', left: 16, right: 16, bottom: showNav ? 88 : 16, zIndex: 60 }}><R.Snackbar message={snack} onClose={() => setSnack(null)} /></div>}
      {showNav && !top && <R.NavigationBar items={nav} value={tab} onChange={(v) => go(v)} />}
    </AndroidDevice>
  );
}
window.App = App;
