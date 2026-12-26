export default function LoginPrompt({ children, onLogin }) {
  return (
    <div className="login-prompt">
      <p>{children}</p>
      <button type="button" onClick={onLogin}>Log in or sign up</button>
    </div>
  );
}
