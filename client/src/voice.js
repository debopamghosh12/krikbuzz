// Speech in and out with the browser's own features. Plain JavaScript without
// React, so it can be tested. Nothing listens until listen() is called.

export const LANGUAGES = [
  { code: 'en-IN', name: 'English' },
  { code: 'hi-IN', name: 'हिन्दी' },
];

const PROBLEMS = {
  'not-allowed': 'The microphone is blocked. Allow it for this site in your browser settings, or type your question.',
  'service-not-allowed': 'This browser does not allow speech recognition here. Please type your question.',
  'no-speech': "I didn't hear anything. Press the microphone and try again.",
  'audio-capture': 'No microphone was found. Please type your question.',
  network: 'Speech recognition needs the internet, and it did not answer. Try again, or type your question.',
  'language-not-supported': 'This browser cannot recognise that language. Choose the other one, or type your question.',
};
const UNKNOWN_PROBLEM = 'Speech recognition did not work. Try again, or type your question.';

// browser: only replaced in tests.
export function createVoice(browser = window) {
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const speech = browser.speechSynthesis;
  let current = null;

  // Listens for one sentence. onPartial(text): the words so far. onEnd({ text })
  // or onEnd({ problem }) comes exactly once, unless cancel() is called.
  // Returns cancel().
  function listen({ language, onPartial, onEnd }) {
    current?.();
    speech?.cancel(); // or it would hear our own answer
    const recognition = new Recognition();
    let text = '';
    let problem = null;
    let ended = false;

    recognition.lang = language;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = ({ results }) => {
      text = [...results].map((result) => result[0].transcript).join('').trim();
      if (!ended) onPartial(text);
    };
    recognition.onerror = ({ error }) => {
      problem = PROBLEMS[error] ?? UNKNOWN_PROBLEM;
    };
    // Always the last event, also after an error.
    recognition.onend = () => finish(problem ? { problem } : text ? { text } : { problem: PROBLEMS['no-speech'] });

    function finish(result) {
      if (ended) return;
      ended = true;
      current = null;
      onEnd(result);
    }
    function cancel() {
      ended = true;
      current = null;
      recognition.abort();
    }

    current = cancel;
    try {
      recognition.start();
    } catch {
      finish({ problem: UNKNOWN_PROBLEM });
    }
    return cancel;
  }

  // Answers are always in English, whatever the question was in.
  function speak(text) {
    if (!speech) return;
    speech.cancel();
    const utterance = new browser.SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    speech.speak(utterance);
  }

  return {
    canListen: Boolean(Recognition),
    canSpeak: Boolean(speech),
    listen,
    speak,
    stopSpeaking: () => speech?.cancel(),
  };
}
