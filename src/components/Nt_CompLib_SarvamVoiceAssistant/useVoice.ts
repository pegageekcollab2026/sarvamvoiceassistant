import { useCallback, useEffect, useRef, useState } from 'react';

import logDebug from './logger';
import {
  createPlaybackContext,
  MicStream,
  readSarvamConfig,
  sarvamListen,
  sarvamSpeak,
  sarvamSupport,
  speakerDisplayName
} from './sarvamSpeech';
import type { SarvamConfig, SarvamTurn } from './sarvamSpeech';
import useSpeech, { speechSupport } from './useSpeech';
import type { ListenHandlers, ListenOptions } from './useSpeech';

/** Voice works if either Sarvam (microphone + WebSocket + audio) or the browser's own speech can run. */
export const voiceSupport = () => {
  const browser = speechSupport();
  const sarvam = sarvamSupport();
  return {
    canSpeak: browser.canSpeak || sarvam.canSpeak,
    canListen: browser.canListen || sarvam.canListen
  };
};

interface VoiceSettings {
  /** Page data page returning APIKey (and optional STTModel, TTSModel, Speaker, LanguageCode, Pace). */
  configDataPage: string;
  context: string;
  speaker: string;
  /** Language for the browser voice and recognition (always set). */
  language: string;
  /** Authored language for Sarvam; blank lets the config data page's LanguageCode decide. */
  sarvamLanguage: string;
}

/** Tells D_SarvamConfig the request comes from this component. */
const CONFIG_PARAMETERS = { Mode: 'Component' };

/** After this many Sarvam failures in a row, the session stays on the browser voice. */
const MAX_SARVAM_FAILURES = 2;
/** Microphone problems the user must fix; anything else falls back to browser recognition. */
const MIC_BLOCKED = ['not-allowed', 'audio-capture'];

/**
 * Speech for the assistant: Sarvam when its config data page supplies a key, otherwise (or whenever a
 * Sarvam call fails) the browser's speech synthesis and recognition. Same interface as useSpeech.
 */
const useVoice = ({
  configDataPage,
  context,
  speaker,
  language,
  sarvamLanguage
}: VoiceSettings) => {
  const {
    speak: browserSpeak,
    stopSpeaking: browserStopSpeaking,
    listen: browserListen,
    stopListening: browserStopListening,
    finishListening: browserFinishListening,
    isListening: browserIsListening,
    speakingDone: browserSpeakingDone,
    prime: browserPrime
  } = useSpeech(language);
  /** undefined: not loaded yet; null: Sarvam not available, use the browser. */
  const configRef = useRef<SarvamConfig | null | undefined>(undefined);
  const loadingRef = useRef<Promise<void> | null>(null);
  const micRef = useRef<MicStream | null>(null);
  const playbackRef = useRef<AudioContext | null>(null);
  const stopSarvamSpeechRef = useRef<(() => void) | null>(null);
  const turnRef = useRef<SarvamTurn | null>(null);
  const speakRunRef = useRef(0);
  const failuresRef = useRef(0);
  /** Display name of the Sarvam speaker in use; blank when Sarvam is not used. Kept after release. */
  const [speakerName, setSpeakerName] = useState('');

  /** Counts a Sarvam failure; after too many, Sarvam is switched off until the next session. */
  const noteFailure = useCallback((what: string, reason: string) => {
    failuresRef.current += 1;
    logDebug(`Sarvam ${what} unavailable, using the browser instead`, reason);
    if (failuresRef.current >= MAX_SARVAM_FAILURES && configRef.current) {
      configRef.current = null;
      logDebug('Sarvam switched off for this session after repeated failures');
    }
  }, []);

  useEffect(() => {
    configRef.current = undefined;
    loadingRef.current = null;
  }, [configDataPage, speaker, sarvamLanguage]);

  /** Loads the Sarvam settings once per session. Never rejects; the key itself is never logged. */
  const prepare = useCallback((): Promise<void> => {
    if (configRef.current !== undefined) return Promise.resolve();
    if (loadingRef.current) return loadingRef.current;
    const source = configDataPage.trim();
    if (!source || !sarvamSupport().canSpeak) {
      configRef.current = null;
      setSpeakerName('');
      logDebug(
        'Sarvam not used: no config data page set (or audio not supported), using the browser voice'
      );
      return Promise.resolve();
    }
    loadingRef.current = PCore.getDataPageUtils()
      .getPageDataAsync(source, context, CONFIG_PARAMETERS)
      .then(response => {
        const config = readSarvamConfig(response, speaker, sarvamLanguage);
        configRef.current = config;
        setSpeakerName(config ? speakerDisplayName(config.speaker) : '');
        if (config) {
          const { sttModel, ttsModel, speaker: voice, language: code, pace } = config;
          logDebug('Sarvam ready (internal demo: API key is held in the browser)', {
            sttModel,
            ttsModel,
            speaker: voice,
            language: code,
            pace
          });
        } else
          logDebug(
            'Sarvam not used: config data page returned no usable APIKey, using the browser voice',
            { dataPage: source }
          );
      })
      .catch(() => {
        configRef.current = null;
        setSpeakerName('');
        logDebug('Sarvam not used: config data page failed, using the browser voice', {
          dataPage: source
        });
      });
    return loadingRef.current;
  }, [configDataPage, context, sarvamLanguage, speaker]);

  /** Must run inside a click: unlocks audio output for both voices. */
  const prime = useCallback(() => {
    browserPrime();
    playbackRef.current = createPlaybackContext(playbackRef.current);
  }, [browserPrime]);

  const stopSpeaking = useCallback(() => {
    speakRunRef.current += 1;
    stopSarvamSpeechRef.current?.();
    stopSarvamSpeechRef.current = null;
    browserStopSpeaking();
  }, [browserStopSpeaking]);

  const speak = useCallback(
    (text: string, onDone: () => void) => {
      stopSpeaking();
      const config = configRef.current;
      const playback = playbackRef.current;
      if (!config || !playback) {
        logDebug('Speaking with the browser voice', {
          reason: config ? 'audio output not ready' : 'Sarvam not ready or not used',
          language
        });
        browserSpeak(text, onDone);
        return;
      }
      const run = speakRunRef.current;
      stopSarvamSpeechRef.current = sarvamSpeak(
        config,
        playback,
        text,
        () => {
          if (run !== speakRunRef.current) return;
          stopSarvamSpeechRef.current = null;
          failuresRef.current = 0;
          onDone();
        },
        reason => {
          if (run !== speakRunRef.current) return;
          stopSarvamSpeechRef.current = null;
          noteFailure('voice', reason);
          logDebug('Speaking with the browser voice', { reason: 'Sarvam voice failed', language });
          browserSpeak(text, onDone);
        }
      );
    },
    [browserSpeak, language, noteFailure, stopSpeaking]
  );

  const stopListening = useCallback(() => {
    turnRef.current?.cancel();
    turnRef.current = null;
    browserStopListening();
  }, [browserStopListening]);

  const finishListening = useCallback(() => {
    if (turnRef.current) turnRef.current.finish();
    else browserFinishListening();
  }, [browserFinishListening]);

  const isListening = useCallback(
    () => turnRef.current !== null || browserIsListening(),
    [browserIsListening]
  );

  const speakingDone = useCallback(() => {
    turnRef.current?.speakingDone();
    browserSpeakingDone();
  }, [browserSpeakingDone]);

  const listen = useCallback(
    (handlers: ListenHandlers, options: ListenOptions = {}) => {
      stopListening();
      const config = configRef.current;
      if (!config || !sarvamSupport().canListen) {
        browserListen(handlers, options);
        return;
      }
      const mic = micRef.current ?? new MicStream();
      micRef.current = mic;
      // The turn exists at once (callers check isListening); Sarvam starts once the microphone is open.
      let turn: SarvamTurn | null = null;
      let cancelled = false;
      let finishRequested = false;
      let speechOver = false;
      const placeholder: SarvamTurn = {
        finish: () => {
          if (turn) turn.finish();
          else finishRequested = true;
        },
        cancel: () => {
          cancelled = true;
          turn?.cancel();
        },
        speakingDone: () => {
          speechOver = true;
          turn?.speakingDone();
        }
      };
      const release = () => {
        if (turnRef.current === placeholder) turnRef.current = null;
      };
      const tracked: ListenHandlers = {
        ...handlers,
        onFinal: text => {
          release();
          failuresRef.current = 0;
          handlers.onFinal(text);
        },
        onNoSpeech: () => {
          release();
          handlers.onNoSpeech();
        },
        onError: code => {
          release();
          handlers.onError(code);
        }
      };
      turnRef.current = placeholder;
      mic
        .open()
        .then(() => {
          if (cancelled) return;
          turn = sarvamListen(config, mic, tracked, options, reason => {
            release();
            if (cancelled) return;
            noteFailure('speech-to-text', reason);
            browserListen(handlers, speechOver ? {} : options);
          });
          if (speechOver) turn.speakingDone();
          if (finishRequested) turn.finish();
        })
        .catch((code: unknown) => {
          release();
          if (cancelled) return;
          const reason = typeof code === 'string' ? code : 'start-failed';
          if (MIC_BLOCKED.includes(reason)) handlers.onError(reason);
          else {
            noteFailure('microphone', reason);
            browserListen(handlers, speechOver ? {} : options);
          }
        });
    },
    [browserListen, noteFailure, stopListening]
  );

  /** Closes the microphone (leaving voice mode or the session); settings are reloaded next time. */
  const release = useCallback(() => {
    stopListening();
    micRef.current?.close();
    micRef.current = null;
    configRef.current = undefined;
    loadingRef.current = null;
    failuresRef.current = 0;
  }, [stopListening]);

  useEffect(
    () => () => {
      stopSarvamSpeechRef.current?.();
      turnRef.current?.cancel();
      micRef.current?.close();
      playbackRef.current?.close().catch(() => undefined);
    },
    []
  );

  return {
    speakerName,
    prepare,
    speak,
    stopSpeaking,
    listen,
    stopListening,
    finishListening,
    isListening,
    speakingDone,
    prime,
    release
  };
};

export default useVoice;
