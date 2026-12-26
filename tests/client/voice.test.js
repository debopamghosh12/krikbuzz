import { beforeEach, expect, it, vi } from 'vitest';
import { createVoice } from '../../client/src/voice.js';

let created;
let browser;
beforeEach(() => {
  created = [];
  browser = {
    webkitSpeechRecognition: class {
      constructor() {
        created.push(this);
        this.start = vi.fn();
        this.abort = vi.fn(() => { this.onerror({ error: 'aborted' }); this.onend(); });
      }
    },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: { speak: vi.fn(), cancel: vi.fn() },
  };
});
const listen = (voice, language = 'en-IN') => {
  const calls = { partial: [], end: [] };
  const cancel = voice.listen({
    language, onPartial: (text) => calls.partial.push(text), onEnd: (result) => calls.end.push(result),
  });
  return { calls, cancel, recognition: created.at(-1) };
};
const heard = (...texts) => ({ results: texts.map((transcript) => [{ transcript }]) });

it('nothing listens until it is asked to', () => {
  const voice = createVoice(browser);
  expect(voice.canListen).toBe(true);
  expect(created).toHaveLength(0);
});

it('shows the words as they come, and ends once with the whole text', () => {
  const { calls, recognition } = listen(createVoice(browser), 'hi-IN');
  expect(recognition.lang).toBe('hi-IN');
  expect(browser.speechSynthesis.cancel).toHaveBeenCalled(); // does not hear its own answer
  recognition.onresult(heard('स्कोर'));
  recognition.onresult(heard('स्कोर', ' क्या है'));
  recognition.onend();
  recognition.onend();
  expect(calls).toEqual({ partial: ['स्कोर', 'स्कोर क्या है'], end: [{ text: 'स्कोर क्या है' }] });
});

it.each([
  ['not-allowed', /microphone is blocked/], ['no-speech', /didn't hear/], ['audio-capture', /No microphone/],
  ['network', /needs the internet/], ['language-not-supported', /cannot recognise that language/], ['strange', /did not work/],
])('error %s is explained', (error, text) => {
  const { calls, recognition } = listen(createVoice(browser));
  recognition.onerror({ error });
  recognition.onend();
  expect(calls.end).toEqual([{ problem: expect.stringMatching(text) }]);
});

it('an end without words counts as no speech', () => {
  const { calls, recognition } = listen(createVoice(browser));
  recognition.onend();
  expect(calls.end[0].problem).toMatch(/didn't hear/);
});

it('after cancel nothing more is reported', () => {
  const { calls, cancel, recognition } = listen(createVoice(browser));
  cancel();
  expect(recognition.abort).toHaveBeenCalled();
  expect(calls.end).toEqual([]);
});

it('speaks answers, and says when the browser can do neither', () => {
  const voice = createVoice(browser);
  voice.speak('95/2');
  expect(browser.speechSynthesis.speak.mock.calls[0][0]).toMatchObject({ text: '95/2', lang: 'en-IN' });
  const none = createVoice({});
  expect([none.canListen, none.canSpeak]).toEqual([false, false]);
  none.speak('x');
  none.stopSpeaking();
});
