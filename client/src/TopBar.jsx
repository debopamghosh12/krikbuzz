import { HOME } from './pages.js';
import { Link } from './router.jsx';

// The site's name, which goes home, and the login. It lies on the flood of the
// page below it. heading: the ref from usePage, if the name is also the heading
// of the page. pageName: what screen readers hear after it.
// account: { user, logOut, openLogin(mode) }
export default function TopBar({ heading, pageName, account, children }) {
  const { user, logOut, openLogin } = account;
  const name = <Link to={HOME}>Krikbuzz Live</Link>;
  return (
    <header className="top-bar">
      {heading
        ? <h1 className="logo" ref={heading} tabIndex={-1}>{name}<span className="visually-hidden"> {pageName}</span></h1>
        : <p className="logo">{name}</p>}
      {children}
      {user ? (
        <p>
          <span className="user-name">{user.name}</span>
          <button type="button" className="quiet" onClick={logOut}>Log out</button>
        </p>
      ) : (
        <p>
          <button type="button" className="quiet" onClick={() => openLogin('login')}>Log in</button>
          <button type="button" className="quiet" onClick={() => openLogin('signup')}>Sign up</button>
        </p>
      )}
    </header>
  );
}
