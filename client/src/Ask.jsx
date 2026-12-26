import { useRef, useState } from 'react';
import VoiceButton from './VoiceButton.jsx';
import { callApi } from './api.js';
import { createVoice } from './voice.js';

const MAX_LENGTH = 300;
const EXAMPLES = ['Who is the top scorer?', 'What is the run rate?', 'What happened in the last over?'];

export default function Ask({ matchId, session }) {
  const { user, callAsUser } = session;
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [voice] = useState(() => createVoice());
  const [isMuted, setMuted] = useState(false);
  const muted = useRef(false); // the same, readable while an answer is on its way
  const [reply, setReply] = useState(null); // { question, answer, source } or { question, problem }

  // Only a spoken question gets a spoken answer.
  async function ask(asked, { aloud = false } = {}) {
    voice.stopSpeaking();
    setQuestion(asked);
    setBusy(true);
    try {
      const call = user ? callAsUser : callApi;
      const { answer, source } = await call(`/api/matches/${matchId}/ask`, { body: { question: asked } });
      setReply({ question: asked, answer, source });
      if (aloud && !muted.current) voice.speak(answer);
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
      <VoiceButton
        voice={voice}
        disabled={busy}
        isMuted={isMuted}
        onMute={() => {
          voice.stopSpeaking();
          muted.current = !isMuted;
          setMuted(muted.current);
        }}
        onPartial={setQuestion}
        onText={(text) => ask(text.slice(0, MAX_LENGTH), { aloud: true })}
      />
      <div className="reply" role="status">
        {busy && <p>Looking it up…</p>}
        {!busy && !reply && <p className="empty">Ask about the score, a player, an over or the chase.</p>}
        {!busy && reply && (
          <>
            <p className="asked">{reply.question}</p>
            {reply.problem
              ? <p className="error">{reply.problem}</p>
              : <p className={reply.source === 'refused' ? 'refused' : 'answer'}>{reply.answer}</p>}
          </>
        )}
      </div>
      <div className="examples">
        {EXAMPLES.map((example) => (
          <button key={example} type="button" disabled={busy} onClick={() => ask(example)}>{example}</button>
        ))}
      </div>
      <p className="note">An AI service reads your question. The answer comes from the scorecard, in English.
        {voice.canListen && ' When you press Speak, your browser may send the sound to its own speech service.'}
      </p>
    </>
  );
}
