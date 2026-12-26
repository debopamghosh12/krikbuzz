import { useState } from 'react';
import { callApi } from './api.js';

const MAX_LENGTH = 300;
const EXAMPLES = ['Who is the top scorer?', 'What is the run rate?', 'What happened in the last over?'];

export default function Ask({ matchId, session }) {
  const { user, callAsUser } = session;
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState(null); // { question, answer, source } or { question, problem }

  async function ask(asked) {
    setQuestion(asked);
    setBusy(true);
    try {
      const call = user ? callAsUser : callApi;
      const { answer, source } = await call(`/api/matches/${matchId}/ask`, { body: { question: asked } });
      setReply({ question: asked, answer, source });
    } catch (err) {
      setReply({ question: asked, problem: err.message });
    }
    setBusy(false);
  }

  return (
    <>
      <h2>Ask the match</h2>
      <form
        className="message-form"
        onSubmit={(event) => {
          event.preventDefault();
          ask(question);
        }}
      >
        <input
          aria-label="Your question"
          placeholder="Ask about this match"
          maxLength={MAX_LENGTH}
          autoComplete="off"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <button type="submit" disabled={busy || question.trim() === ''}>Ask</button>
      </form>
      <div className="examples">
        {EXAMPLES.map((example) => (
          <button key={example} type="button" disabled={busy} onClick={() => ask(example)}>{example}</button>
        ))}
      </div>
      <div className="reply" role="status">
        {busy && <p>Looking it up…</p>}
        {!busy && !reply && <p className="empty">Ask about the score, a player, an over or the chase.</p>}
        {!busy && reply && (
          <>
            <p className="note">{reply.question}</p>
            {reply.problem
              ? <p className="error">{reply.problem}</p>
              : <p className={reply.source === 'refused' ? 'refused' : 'answer'}>{reply.answer}</p>}
          </>
        )}
      </div>
      <p className="note">An AI service reads your question. The answer comes from the scorecard.</p>
    </>
  );
}
