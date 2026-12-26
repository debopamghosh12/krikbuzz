import { useEffect, useRef, useState } from 'react';
import { LANGUAGES } from './voice.js';

// onText(text): what was said, complete. onPartial(text): the words so far.
export default function VoiceButton({ voice, disabled, isMuted, onMute, onPartial, onText }) {
  const [language, setLanguage] = useState(LANGUAGES[0].code);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState('');
  const cancel = useRef(null);
  useEffect(() => () => cancel.current?.(), []); // stop when the page goes away

  if (!voice.canListen) {
    return <p className="note">This browser has no speech recognition, so please type. It works in Chrome, Edge and Safari.</p>;
  }

  function toggle() {
    if (listening) {
      cancel.current();
      setListening(false);
      return;
    }
    setProblem('');
    setListening(true);
    cancel.current = voice.listen({
      language,
      onPartial,
      onEnd: ({ text, problem: reason }) => {
        setListening(false);
        if (text) onText(text);
        else setProblem(reason);
      },
    });
  }

  return (
    <div className="voice">
      <button type="button" className="mic" aria-pressed={listening} disabled={disabled} onClick={toggle}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 15a4 4 0 0 0 4-4V6a4 4 0 0 0-8 0v5a4 4 0 0 0 4 4Zm7-4a7 7 0 0 1-6 6.9V21h-2v-3.1A7 7 0 0 1 5 11h2a5 5 0 0 0 10 0h2Z" fill="currentColor" />
        </svg>
        {listening ? 'Listening…\nstop' : 'Speak'}
      </button>
      <div className="voice-options">
        <label>
          <span className="visually-hidden">Language you speak</span>
          <select value={language} disabled={listening} onChange={(event) => setLanguage(event.target.value)}>
            {LANGUAGES.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
        {voice.canSpeak && (
          <button type="button" className="quiet" onClick={onMute}>
            {isMuted ? 'Unmute' : 'Mute'}<span className="visually-hidden"> spoken answers</span>
          </button>
        )}
      </div>
      <p className="error" role="alert">{problem}</p>
    </div>
  );
}
