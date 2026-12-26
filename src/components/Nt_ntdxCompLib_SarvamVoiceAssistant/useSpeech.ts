import { useCallback, useEffect, useRef } from 'react';

import logDebug from './logger';
import { isLikelyEcho, pickVoice, toSpeechChunks } from './utils';

// Minimal typings for the Web Speech API recognition object (not in lib.dom for every TS target).
interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  0: RecognitionAlternative;
}
interface RecognitionEvent {
  results: ArrayLike<RecognitionResult>;
}

/** Errors that mean the microphone cannot be used at all, as opposed to a passing glitch. */
const MIC_BLOCKED = ['not-allowed', 'service-not-allowed', 'audio-capture'];
interface RecognitionErrorEvent {
  error: string;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}
type RecognitionConstructor = new () => Recognition;

const getRecognitionConstructor = (): RecognitionConstructor | undefined => {
  const speechWindow = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
};

/** Index of the first result, starting at `from`, that is not the assistant's own voice. */
const skipEcho = (results: RecognitionEvent['results'], from: number, spokenText: string) => {
  let index = from;
  while (index < results.length && isLikelyEcho(results[index][0].transcript, spokenText))
    index += 1;
  return index;
};

const joinTranscripts = (results: RecognitionEvent['results'], from: number) => {
  let transcript = '';
  for (let index = from; index < results.length; index += 1)
    transcript += results[index][0].transcript;
  return transcript;
};

/** Logs the latest ignored echo, once for each new text. */
const createEchoLogger = () => {
  let lastEcho = '';
  return (results: RecognitionEvent['results']) => {
    const echo = results[results.length - 1]?.[0].transcript.trim() ?? '';
    if (echo && echo !== lastEcho) logDebug('Heard while speaking, ignored as echo', echo);
    lastEcho = echo;
  };
};

/** Stops a recognition session without any further callbacks. */
const releaseRecognition = (session: Recognition) => {
  session.onresult = null;
  session.onerror = null;
  session.onend = null;
  session.abort();
};

export interface ListenHandlers {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  /** Called when the turn ends without any speech. */
  onNoSpeech: () => void;
  onError: (code: string) => void;
  /** Barge-in only: the user started talking over the assistant. */
  onSpeechStart?: () => void;
}

export interface ListenOptions {
  /**
   * Text the assistant is reading out while this turn listens (barge-in). Until the user says something
   * else, results that match it are treated as the speakers' echo and ignored, and the turn keeps waiting.
   */
  speakingText?: string;
}

export const speechSupport = () => ({
  canSpeak: typeof window !== 'undefined' && 'speechSynthesis' in window,
  canListen: typeof window !== 'undefined' && Boolean(getRecognitionConstructor())
});

/** Reading speed: 1 is the voice's normal rate; slightly slower is easier to follow. */
const SPEECH_RATE = 0.9;
/** Short silence between spoken pieces so pauses land where the text breaks. */
const PAUSE_MS = 250;
/** How long the user may pause before their turn is sent. */
export const SILENCE_MS = 3000;
/** The browser ends long recognition sessions on its own; resume this many times within one turn. */
const MAX_RESTARTS = 5;

/** Upper bound for one piece, so a lost `end` event (a known Chrome issue) never stalls the loop. */
const watchdogMs = (sentence: string) => 4000 + sentence.split(/\s+/).length * 700;
const WATCHDOG_RETRY_MS = 1000;
const MAX_WATCHDOG_RETRIES = 30;

interface ActiveListen {
  /** Ends the turn now and sends what was heard. */
  finish: () => void;
  /** Ends the turn and discards what was heard. */
  cancel: () => void;
  /** The assistant finished reading out; from now on silence ends the turn as usual. */
  speakingDone: () => void;
}

const useSpeech = (language: string) => {
  const activeListenRef = useRef<ActiveListen | null>(null);
  const speakRunRef = useRef(0);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clearWatchdog = () => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = undefined;
  };

  const stopSpeaking = useCallback(() => {
    speakRunRef.current += 1;
    clearWatchdog();
    if (speechSupport().canSpeak) window.speechSynthesis.cancel();
  }, []);

  const stopListening = useCallback(() => activeListenRef.current?.cancel(), []);

  const finishListening = useCallback(() => activeListenRef.current?.finish(), []);

  /** True while a turn is open, including one opened for barge-in while the assistant speaks. */
  const isListening = useCallback(() => activeListenRef.current !== null, []);

  /** Tells an open barge-in turn that the assistant has stopped reading out. */
  const speakingDone = useCallback(() => activeListenRef.current?.speakingDone(), []);

  /** Must run inside a click handler: unlocks speech output for the rest of the session. */
  const prime = useCallback(() => {
    if (!speechSupport().canSpeak) return;
    const silent = new SpeechSynthesisUtterance('');
    silent.volume = 0;
    window.speechSynthesis.speak(silent);
  }, []);

  /** Speaks text piece by piece, with short pauses, and calls onDone once, when finished or skipped. */
  const speak = useCallback(
    (text: string, onDone: () => void) => {
      stopSpeaking();
      const chunks = toSpeechChunks(text);
      if (!speechSupport().canSpeak || chunks.length === 0) {
        onDone();
        return;
      }
      const run = speakRunRef.current;
      const voice = pickVoice(window.speechSynthesis.getVoices(), language);

      const speakAt = (index: number) => {
        if (run !== speakRunRef.current) return;
        if (index >= chunks.length) {
          clearWatchdog();
          onDone();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        utterance.lang = voice?.lang ?? language;
        utterance.rate = SPEECH_RATE;
        if (voice) utterance.voice = voice;
        let advanced = false;
        const next = () => {
          if (advanced) return;
          advanced = true;
          clearWatchdog();
          if (index + 1 >= chunks.length) speakAt(index + 1);
          else watchdogRef.current = setTimeout(() => speakAt(index + 1), PAUSE_MS);
        };
        utterance.onend = next;
        utterance.onerror = next;
        // If the voice is still talking when the watchdog fires, wait longer instead of opening the mic.
        const arm = (attempt: number) => {
          watchdogRef.current = setTimeout(
            () => {
              if (window.speechSynthesis.speaking && attempt < MAX_WATCHDOG_RETRIES)
                arm(attempt + 1);
              else next();
            },
            attempt === 0 ? watchdogMs(chunks[index]) / SPEECH_RATE : WATCHDOG_RETRY_MS
          );
        };
        clearWatchdog();
        arm(0);
        window.speechSynthesis.speak(utterance);
      };
      speakAt(0);
    },
    [language, stopSpeaking]
  );

  /**
   * Listens for one turn. Recognition stays open through pauses; the turn is sent after SILENCE_MS without
   * new speech, or at once when finishListening() is called. If the user says nothing, onNoSpeech is called.
   * With options.speakingText the turn opens while the assistant talks: echo is ignored, the first real
   * words call onSpeechStart, and the turn never ends for silence until the user speaks or speakingDone().
   */
  const listen = useCallback(
    (handlers: ListenHandlers, options: ListenOptions = {}) => {
      stopListening();
      const RecognitionImpl = getRecognitionConstructor();
      if (!RecognitionImpl) {
        handlers.onError('not-supported');
        return;
      }
      let recognition: Recognition | null = null;
      let committed = ''; // text heard in earlier recognition sessions of this turn
      let heard = ''; // everything heard so far in this turn
      let restarts = 0;
      let silenceTimer: ReturnType<typeof setTimeout> | undefined;
      /** Set while the assistant is talking and the user has not yet spoken over it. */
      let echoOf = options.speakingText ?? '';
      const logEcho = createEchoLogger();
      // Identifies this turn; its methods are filled in below because they refer to it.
      const active = {} as ActiveListen;

      const close = () => {
        clearTimeout(silenceTimer);
        silenceTimer = undefined;
        if (activeListenRef.current === active) activeListenRef.current = null;
        const current = recognition;
        recognition = null;
        if (current) releaseRecognition(current);
      };

      const finish = () => {
        if (activeListenRef.current !== active) return;
        close();
        const spoken = heard.trim();
        if (spoken) handlers.onFinal(spoken);
        else handlers.onNoSpeech();
      };

      active.finish = finish;
      active.cancel = close;
      active.speakingDone = () => {
        echoOf = '';
      };

      const startSession = () => {
        const session = new RecognitionImpl();
        session.lang = language;
        session.continuous = true;
        session.interimResults = true;
        // Results before this index were the assistant's own voice picked up by the mic; they are dropped.
        let firstUserResult = 0;
        session.onresult = event => {
          if (echoOf) {
            firstUserResult = skipEcho(event.results, firstUserResult, echoOf);
            if (firstUserResult >= event.results.length) {
              logEcho(event.results);
              return;
            }
          }
          if (options.speakingText && !heard) handlers.onSpeechStart?.();
          echoOf = '';
          const transcript = joinTranscripts(event.results, firstUserResult);
          heard = `${committed} ${transcript}`.replace(/\s+/g, ' ').trim();
          handlers.onInterim(heard);
          clearTimeout(silenceTimer);
          silenceTimer = setTimeout(finish, SILENCE_MS);
        };
        session.onerror = event => {
          if (event.error === 'no-speech' || event.error === 'aborted') return;
          // While only waiting to be interrupted, a passing glitch just closes the turn; the assistant opens
          // a normal one when it finishes speaking.
          const passingGlitch = echoOf && !MIC_BLOCKED.includes(event.error);
          close();
          if (!passingGlitch) handlers.onError(event.error);
        };
        session.onend = () => {
          if (activeListenRef.current !== active) return;
          // Still waiting to be interrupted: the browser ends quiet sessions, so open a fresh one.
          if (echoOf && !heard) {
            startSession();
            return;
          }
          // The browser ended the session by itself; keep listening if the user had started talking.
          if (heard && restarts < MAX_RESTARTS) {
            restarts += 1;
            committed = heard;
            startSession();
            return;
          }
          finish();
        };
        recognition = session;
        try {
          session.start();
        } catch {
          close();
          handlers.onError('start-failed');
        }
      };

      activeListenRef.current = active;
      startSession();
    },
    [language, stopListening]
  );

  // Voices load asynchronously in Chrome; asking once warms the list before the first reply.
  useEffect(() => {
    if (speechSupport().canSpeak) window.speechSynthesis.getVoices();
  }, []);

  useEffect(
    () => () => {
      stopSpeaking();
      stopListening();
    },
    [stopListening, stopSpeaking]
  );

  return {
    speak,
    stopSpeaking,
    listen,
    stopListening,
    finishListening,
    isListening,
    speakingDone,
    prime
  };
};

export default useSpeech;
