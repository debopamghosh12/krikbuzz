// Shows the page that belongs to the address, and keeps the login for all pages.
import { Component, Suspense, lazy, useState } from 'react';
import HomePage from './HomePage.jsx';
import LoginDialog from './LoginDialog.jsx';
import MissingPage from './MissingPage.jsx';
import { pageOf } from './pages.js';
import { usePath } from './router.jsx';
import { themeOf } from './teams.js';
import { useSession } from './useSession.js';

// Their code is loaded when they are opened, or in advance by the home page.
const loadMatchPage = () => import('./MatchPage.jsx');
const loadFinishedPage = () => import('./FinishedPage.jsx');
const MatchPage = lazy(loadMatchPage);
const FinishedPage = lazy(loadFinishedPage);

function loadInAdvance() {
  const load = () => Promise.all([loadMatchPage(), loadFinishedPage()]).catch(() => {}); // opening them tries again
  if (window.requestIdleCallback) window.requestIdleCallback(load);
  else setTimeout(load, 1_000); // Safari
}

export default function App() {
  const page = pageOf(usePath());
  const session = useSession();
  const { user, notice, logOut } = session;
  const [loginMode, setLoginMode] = useState(null); // null, 'login' or 'signup'
  const account = { user, logOut, openLogin: setLoginMode };
  // Every page puts this inside itself, where it wears the colours of the page.
  const loginParts = (
    <>
      {notice && <p className="notice" role="alert">{notice}</p>}
      {loginMode && (
        <LoginDialog
          mode={loginMode}
          onChangeMode={setLoginMode}
          session={session}
          onClose={() => setLoginMode(null)}
        />
      )}
    </>
  );
  const shared = { account, loginParts };

  return (
    <LoadError key={page.name}>
      <Suspense fallback={<p className="page-loading">Loading…</p>}>
        {page.name === 'home' && <HomePage {...shared} onIdle={loadInAdvance} />}
        {page.name === 'match' && <MatchPage {...shared} session={session} />}
        {page.name === 'finished' && <FinishedPage {...shared} key={page.runId} runId={page.runId} />}
        {page.name === 'missing' && <MissingPage {...shared} />}
      </Suspense>
    </LoadError>
  );
}

// The code of a page may not load: without a connection, or because a new
// version of the site has replaced it. Loading the page again repairs both.
class LoadError extends Component {
  state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  render() {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <div className="page-loading themed" style={themeOf()} role="alert">
        <p>This page could not be loaded.</p>
        <button type="button" onClick={() => window.location.reload()}>Try again</button>
      </div>
    );
  }
}
