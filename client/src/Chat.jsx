import { useEffect, useRef, useState } from 'react';
import { callApi } from './api.js';
import { initialsOf, mergeMessages } from './chatState.js';
import LoginPrompt from './LoginPrompt.jsx';

const MAX_LENGTH = 300;

export default function Chat({ matchId, session, isLive, isVisible, subscribe, onLogin }) {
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
    <>
      <h2 id="chat-title">Fan chat</h2>
      {loadFailed && (
        <p className="error">
          Can't load the chat.{' '}
          <button type="button" onClick={() => setAttempt(attempt + 1)}>Try again</button>
        </p>
      )}
      <MessageList messages={messages} loadFailed={loadFailed} userId={user?.id} isVisible={isVisible} />
      {user
        ? <MessageForm send={send} />
        : <LoginPrompt onLogin={onLogin}>Log in to join the chat.</LoginPrompt>}
    </>
  );
}

// messages is null while loading.
function MessageList({ messages, loadFailed, userId, isVisible }) {
  const list = useRef(null);
  const atBottom = useRef(true);

  // Follow new messages, unless someone has scrolled up to read. A hidden list
  // cannot scroll, so also do it when the section is opened.
  useEffect(() => {
    if (isVisible && atBottom.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, isVisible]);

  // The keyboard of a phone makes the list lower: keep the newest in view then too.
  useEffect(() => {
    const observer = new ResizeObserver(([{ target }]) => {
      if (atBottom.current) target.scrollTop = target.scrollHeight;
    });
    observer.observe(list.current);
    return () => observer.disconnect();
  }, []);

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
      {!messages && !loadFailed && <li className="empty">Loading…</li>}
      {messages?.length === 0 && <li className="empty">No messages yet. Say hello!</li>}
      {messages?.map(({ id, user_id, name, text }, i) => {
        // Several messages in a row by one fan show the name once.
        const isNext = messages[i - 1]?.user_id === user_id;
        return (
          <li key={id} data-id={id} className={`${user_id === userId ? 'mine' : ''} ${isNext ? 'next' : ''}`}>
            <span className={`avatar color-${Number(user_id) % 6}`} aria-hidden="true">{initialsOf(name)}</span>
            <strong>{name}{user_id === userId && ' (you)'}</strong> <span className="bubble">{text}</span>
          </li>
        );
      })}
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
        readOnly={busy} // so that nothing typed meanwhile is lost
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" disabled={busy || waiting > 0 || text.trim() === ''}>
        {busy ? 'Sending…' : 'Send'}
      </button>
      <div className="form-foot">
        <p className="error" role="alert">{problem}</p>
        {!problem && <p className="note">An AI service checks every message before it appears.</p>}
      </div>
    </form>
  );
}
