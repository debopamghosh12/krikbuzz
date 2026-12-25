import { useState } from 'react';

export default function AuthPanel({ session }) {
  const { user, notice, signUp, logIn, logOut } = session;
  const [mode, setMode] = useState(null); // null, 'login' or 'signup'

  if (user) {
    return (
      <p className="account">
        Hi, {user.name} <button type="button" onClick={logOut}>Log out</button>
      </p>
    );
  }
  return (
    <div className="account">
      {notice && <p role="alert">{notice}</p>}
      <button type="button" aria-expanded={mode === 'signup'} onClick={() => setMode('signup')}>
        Sign up
      </button>{' '}
      <button type="button" aria-expanded={mode === 'login'} onClick={() => setMode('login')}>
        Log in
      </button>
      {mode && (
        <AuthForm
          key={mode} // a fresh form when switching
          isSignup={mode === 'signup'}
          submit={mode === 'signup' ? signUp : logIn}
          onDone={() => setMode(null)}
        />
      )}
    </div>
  );
}

function AuthForm({ isSignup, submit, onDone }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(null);
    try {
      await submit(form);
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      {isSignup && (
        <label>
          Name
          <input name="name" autoComplete="nickname" maxLength={40} required />
        </label>
      )}
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          minLength={isSignup ? 8 : undefined}
          required
        />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>
        {busy ? 'Please wait…' : isSignup ? 'Create account' : 'Log in'}
      </button>
    </form>
  );
}
