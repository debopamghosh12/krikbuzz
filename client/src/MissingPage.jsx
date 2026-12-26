import TopBar from './TopBar.jsx';
import { HOME } from './pages.js';
import { Link, usePage } from './router.jsx';
import { themeOf } from './teams.js';

export default function MissingPage({ account, loginParts }) {
  const heading = usePage('Page not found | Krikbuzz Live');
  return (
    <div className="themed" style={themeOf()}>
      <div className="stage"><TopBar account={account} /></div>
      {loginParts}
      <main className="missing">
        <h1 ref={heading} tabIndex={-1}>Page not found</h1>
        <p>There is nothing at this address.</p>
        <Link to={HOME} className="link-button">Go to the home page</Link>
      </main>
    </div>
  );
}
