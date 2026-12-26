import { useEffect, useRef, useState } from 'react';

// A real <dialog>: the browser keeps the focus inside, closes it with Escape
// and then returns the focus to where it was.
export default function LoginDialog({ mode, onChangeMode, session, onClose }) {
  const dialog = useRef(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const isSignup = mode === 'signup';

  useEffect(() => dialog.current.showModal(), []);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(null);
    try {
      await (isSignup ? session.signUp : session.logIn)(form);
      dialog.current?.close();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="login-title">
      <form onSubmit={handleSubmit}>
        <div className="dialog-top">
          <h2 id="login-title">{isSignup ? 'Sign up' : 'Log in'}</h2>
          <p>To predict overs and join the chat</p>
        </div>
        {isSignup && (
          <label>
            Name, as other fans see it
            <input name="name" autoComplete="nickname" maxLength={40} required />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          {isSignup ? 'Password, at least 8 characters' : 'Password'}
          <input
            name="password"
            type="password"
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            minLength={isSignup ? 8 : undefined}
            required
          />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="big-button" disabled={busy}>
          {busy ? 'Please wait…' : isSignup ? 'Create account' : 'Log in'}
        </button>
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() => {
            setError(null);
            onChangeMode(isSignup ? 'login' : 'signup');
          }}
        >
          {isSignup ? 'I already have an account' : 'I am new here'}
        </button>
        <button type="button" className="quiet" onClick={() => dialog.current.close()}>Cancel</button>
      </form>
    </dialog>
  );
}
