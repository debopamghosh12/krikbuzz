import { useEffect, useRef, useState } from 'react';
import { callApi } from './api.js';
import { mergeMessages } from './chatState.js';

const MAX_LENGTH = 300;

export default function Chat({ matchId, session, isLive, subscribe }) {
  const { user, callAsUser } = session;
  const [messages, setMessages] = useState(null); // null while loading
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const url = `/api/matches/${matchId}/chat`;

  useEffect(() => subscribe((message) => {
    if (message.type === 'chat') setMessages((known) => mergeMessages(known ?? [], [message.message]));
  }), [subscribe]);

  // Chat is not replayed, so load the recent messages again each time the
  // connection is back. Messages we already have are recognised by their id.
  useEffect(() => {
    let active = true;
    callApi(url).then((loaded) => {
      if (!active) return;
      setMessages((known) => mergeMessages(known ?? [], loaded.messages));
      setLoadFailed(false);
    }, () => active && setLoadFailed(true));
    return () => { active = false; };
  }, [url, isLive, attempt]);

  async function send(text) {
    const { message } = await callAsUser(url, { body: { text } });
    setMessages((known) => mergeMessages(known ?? [], [message]));
  }

  return (
    <section className="card">
      <h2 id="chat-title">Fan chat</h2>
      {loadFailed && (
        <p className="error">
          Can't load the chat.{' '}
          <button type="button" onClick={() => setAttempt(attempt + 1)}>Try again</button>
        </p>
      )}
      {!messages && !loadFailed && <p>Loading…</p>}
      {messages?.length === 0 && <p>No messages yet. Say hello!</p>}
      {messages?.length > 0 && <MessageList messages={messages} userId={user?.id} />}
      {user ? <MessageForm send={send} /> : <p>Log in or sign up above to join in.</p>}
    </section>
  );
}

function MessageList({ messages, userId }) {
  const list = useRef(null);
  const atBottom = useRef(true);

  // Follow new messages, unless someone has scrolled up to read.
  useEffect(() => {
    if (atBottom.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);

  return (
    // Not announced by screen readers: a busy chat would talk over everything.
    <ol
      className="messages"
      ref={list}
      tabIndex={0}
      aria-labelledby="chat-title"
      onScroll={({ currentTarget: el }) => {
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
    >
      {messages.map(({ id, user_id, name, text }) => (
        <li key={id} data-id={id}>
          <strong>{name}{user_id === userId && ' (you)'}</strong> {text}
        </li>
      ))}
    </ol>
  );
}

function MessageForm({ send }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [waiting, setWaiting] = useState(0); // seconds, after a 429

  useEffect(() => {
    if (waiting === 0) return undefined;
    const timer = setTimeout(() => {
      setWaiting(0);
      setProblem('');
    }, waiting * 1_000);
    return () => clearTimeout(timer);
  }, [waiting]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      await send(text);
      setText('');
    } catch (err) {
      setProblem(err.message); // the text stays, so it can be changed
      setWaiting(err.retryAfter);
    }
    setBusy(false);
  }

  return (
    <form className="message-form" onSubmit={submit}>
      <input
        aria-label="Your message"
        placeholder="Your message"
        maxLength={MAX_LENGTH}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" disabled={busy || waiting > 0 || text.trim() === ''}>
        {busy ? 'Sending…' : 'Send'}
      </button>
      {problem && <p className="error" role="alert">{problem}</p>}
      <p className="note">Messages are checked by an AI service before they appear.</p>
    </form>
  );
}
