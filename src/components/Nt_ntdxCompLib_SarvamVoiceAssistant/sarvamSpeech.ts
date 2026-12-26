// Browser-direct Sarvam speech: realtime speech-to-text and streaming text-to-speech over WebSockets.
// INTERNAL DEMO ONLY: the API key comes from a Pega data page and is visible in the browser. A production
// build must move these calls behind a server-side relay.

import logDebug from './logger';
import {
  base64ToBytes,
  downsample,
  floatToPcm16Base64,
  pcm16ToFloat,
  STT_SAMPLE_RATE
} from './sarvamAudio';
import type { ListenHandlers, ListenOptions } from './useSpeech';
import { isLikelyEcho, toSpeakableText } from './utils';

const STT_URL = 'wss://api.sarvam.ai/speech-to-text-realtime/ws';
const TTS_URL = 'wss://api.sarvam.ai/text-to-speech/ws';
/** Sarvam reads the key from this WebSocket subprotocol in browsers; it never goes in a URL. */
const keyProtocol = (apiKey: string) => [`api-subscription-key.${apiKey}`];

/** A turn with no speech at all ends after this long. */
const NO_SPEECH_MS = 12000;
/** Safety net: send what was heard if Sarvam's final transcript has not arrived this long after the last result. */
const FINAL_WAIT_MS = 1500;
/** Sarvam's voice activity detection: this much silence ends the user's turn (Sarvam then sends its final transcript). */
const UTTERANCE_SILENCE_MS = 800;
/** Sarvam's limit for one text message. */
const MAX_TEXT = 2400;
const TTS_SAMPLE_RATE = 24000;
/** If no audio arrives this long after asking, the voice is treated as unavailable. */
const FIRST_AUDIO_TIMEOUT_MS = 8000;
/** If Sarvam goes quiet after audio started, playback is treated as finished this long after the last chunk ends. */
const STREAM_IDLE_MS = 2000;
/** WebSocket subprotocol tokens allow only these characters; anything else makes the browser throw. */
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export interface SarvamConfig {
  apiKey: string;
  sttModel: string;
  ttsModel: string;
  speaker: string;
  language: string;
  pace: number;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * Reads the Sarvam settings from the config data page response (APIKey, optional STTModel, TTSModel,
 * Speaker, LanguageCode, Pace). Authoring values win over the data page. Returns null without a key.
 */
export const readSarvamConfig = (
  response: unknown,
  speaker: string,
  language: string
): SarvamConfig | null => {
  const page = (response && typeof response === 'object' ? response : {}) as Record<
    string,
    unknown
  >;
  const data = (page.data && typeof page.data === 'object' ? page.data : page) as Record<
    string,
    unknown
  >;
  const apiKey = text(data.APIKey) || text(page.APIKey);
  if (!apiKey || !TOKEN.test(apiKey)) return null;
  const pace = Number(data.Pace);
  return {
    apiKey,
    sttModel: text(data.STTModel) || 'saaras:v4',
    ttsModel: text(data.TTSModel) || 'bulbul:v3',
    speaker: speaker.trim() || text(data.Speaker) || 'shubh',
    language: language.trim() || text(data.LanguageCode) || 'en-IN',
    pace: pace >= 0.5 && pace <= 2 ? pace : 1
  };
};

/** Name to show for a Sarvam speaker ID: "aditya" gives "Aditya", "simran_en_customer" gives "Simran". */
export const speakerDisplayName = (speaker: string): string => {
  const first = speaker.trim().split(/[_-]/)[0];
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : '';
};

type AudioContextConstructor = new () => AudioContext;
const getAudioContextConstructor = (): AudioContextConstructor | undefined => {
  const audioWindow = window as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
};

export const sarvamSupport = () => ({
  canSpeak:
    typeof window !== 'undefined' &&
    typeof WebSocket !== 'undefined' &&
    Boolean(getAudioContextConstructor()),
  canListen:
    typeof window !== 'undefined' &&
    typeof WebSocket !== 'undefined' &&
    Boolean(getAudioContextConstructor()) &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
});

/** Maps a getUserMedia failure to the error codes the component already explains to the user. */
const micErrorCode = (error: unknown): string => {
  const { name, message } = (error ?? {}) as { name?: string; message?: string };
  if (message === 'closed' || message === 'unsupported-rate') return message;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'not-allowed';
  if (name === 'NotFoundError' || name === 'NotReadableError') return 'audio-capture';
  return 'start-failed';
};

type ChunkListener = (base64Pcm: string) => void;

/**
 * The microphone for the whole voice session, as 16 kHz PCM chunks of about 100 ms. Browser echo
 * cancellation is on, which removes much of the assistant's own voice from the signal.
 */
export class MicStream {
  private stream: MediaStream | null = null;

  private context: AudioContext | null = null;

  private processor: ScriptProcessorNode | null = null;

  private opening: Promise<void> | null = null;

  private listener: ChunkListener | null = null;

  /** Bumped by close(), so a microphone that finishes opening after close() is stopped at once. */
  private generation = 0;

  private pending: Float32Array[] = [];

  private pendingLength = 0;

  /** Opens the microphone once; later calls reuse it. Rejects with a component error code. */
  open(): Promise<void> {
    if (this.stream) return Promise.resolve();
    if (!this.opening) {
      const generation = this.generation;
      this.opening = navigator.mediaDevices
        .getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1
          }
        })
        .then(stream => {
          if (generation !== this.generation) {
            stream.getTracks().forEach(track => track.stop());
            throw new Error('closed');
          }
          const AudioContextImpl = getAudioContextConstructor() as AudioContextConstructor;
          const context = new AudioContextImpl();
          // Created after the permission prompt, outside the click: Safari starts it paused.
          context.resume().catch(() => undefined);
          if (context.sampleRate < STT_SAMPLE_RATE) {
            stream.getTracks().forEach(track => track.stop());
            context.close().catch(() => undefined);
            throw new Error('unsupported-rate');
          }
          const source = context.createMediaStreamSource(stream);
          // ScriptProcessor needs no extra module file, which keeps the component a single bundle.
          const processor = context.createScriptProcessor(4096, 1, 1);
          processor.onaudioprocess = event =>
            this.take(event.inputBuffer.getChannelData(0), context.sampleRate);
          source.connect(processor);
          processor.connect(context.destination);
          this.stream = stream;
          this.context = context;
          this.processor = processor;
        })
        .catch(error => {
          this.opening = null;
          throw micErrorCode(error);
        });
    }
    return this.opening;
  }

  subscribe(listener: ChunkListener): void {
    this.listener = listener;
  }

  unsubscribe(listener: ChunkListener): void {
    if (this.listener === listener) this.listener = null;
  }

  close(): void {
    this.generation += 1;
    this.listener = null;
    if (this.processor) this.processor.onaudioprocess = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.context?.close().catch(() => undefined);
    this.stream = null;
    this.context = null;
    this.processor = null;
    this.opening = null;
  }

  private take(samples: Float32Array, rate: number) {
    const resampled = downsample(new Float32Array(samples), rate);
    this.pending.push(resampled);
    this.pendingLength += resampled.length;
    if (this.pendingLength < STT_SAMPLE_RATE / 10) return;
    const joined = new Float32Array(this.pendingLength);
    let offset = 0;
    this.pending.forEach(part => {
      joined.set(part, offset);
      offset += part.length;
    });
    this.pending = [];
    this.pendingLength = 0;
    this.listener?.(floatToPcm16Base64(joined));
  }
}

/** Parses a WebSocket message; returns null when it is not JSON. */
const parseMessage = <T>(data: unknown): T | null => {
  try {
    return JSON.parse(String(data)) as T;
  } catch {
    return null;
  }
};

/** Detaches the handlers and closes the connection, sending the farewell first if it is open. */
const releaseSocket = (socket: WebSocket, farewell?: string) => {
  socket.onmessage = null;
  socket.onerror = null;
  socket.onclose = null;
  if (farewell && socket.readyState === WebSocket.OPEN) socket.send(farewell);
  if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
    socket.close(1000);
};

export interface SarvamTurn {
  finish: () => void;
  cancel: () => void;
  speakingDone: () => void;
}

interface SarvamMessage {
  event?: string;
  utterance_idx?: number;
  text?: string;
  code?: string;
  is_fatal?: boolean;
  message?: string;
}

/**
 * Collects what the user says in one turn, by utterance, and leaves out the assistant's own voice.
 * spokenText is what the assistant is reading out while the turn listens, or '' when it is silent.
 */
const createTranscript = (spokenText: string, onSpeechStart: () => void) => {
  /** Set while the assistant is talking and the user has not yet spoken over it. */
  let echoOf = spokenText;
  let firstUserUtterance = -1;
  let lastEcho = '';
  const echoUtterances = new Set<number>();
  const finals = new Map<number, string>();
  const partials = new Map<number, string>();

  /** Returns false for a result that is the assistant's own voice (only while it is speaking). */
  const isUserSpeech = (index: number, value: string): boolean => {
    if (!echoOf) {
      // An utterance that began as echo may continue with the user's reply once the assistant stops.
      if (!echoUtterances.has(index) || isLikelyEcho(value, spokenText))
        return !echoUtterances.has(index);
      echoUtterances.delete(index);
      return true;
    }
    if (isLikelyEcho(value, echoOf)) {
      echoUtterances.add(index);
      if (value !== lastEcho) logDebug('Heard while speaking, ignored as echo', value);
      lastEcho = value;
      return false;
    }
    echoUtterances.delete(index);
    echoOf = '';
    if (firstUserUtterance < 0) firstUserUtterance = index;
    onSpeechStart();
    return true;
  };

  return {
    /** Everything the user has said so far in this turn. */
    heard: () =>
      [...new Set([...finals.keys(), ...partials.keys()])]
        .filter(
          index =>
            index >= firstUserUtterance && firstUserUtterance >= 0 && !echoUtterances.has(index)
        )
        .sort((a, b) => a - b)
        .map(index => finals.get(index) ?? partials.get(index) ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    /** Stores a result. Returns false if it was empty or the assistant's own voice. */
    record: (index: number, value: string, isFinal: boolean): boolean => {
      if (!value || !isUserSpeech(index, value)) return false;
      if (firstUserUtterance < 0) firstUserUtterance = index;
      if (isFinal) {
        finals.set(index, value);
        partials.delete(index);
      } else partials.set(index, value);
      return true;
    },
    /** True if the user has already begun a later utterance than this one. */
    hasNewerPartial: (index: number) => [...partials.keys()].some(other => other > index),
    userHasSpoken: () => !echoOf && firstUserUtterance >= 0,
    /** The assistant stopped talking; new utterances are the user's. */
    speakingDone: () => {
      echoOf = '';
    }
  };
};

/**
 * Listens for one turn through Sarvam's realtime speech-to-text. Behaves like the browser listener:
 * live text through onInterim, the turn is sent as soon as Sarvam finalises what the user said, and with
 * options.speakingText it opens during the assistant's speech for barge-in. onUnavailable is called
 * instead of any handler if Sarvam cannot be reached before the user has said anything.
 */
export const sarvamListen = (
  config: SarvamConfig,
  mic: MicStream,
  handlers: ListenHandlers,
  options: ListenOptions,
  onUnavailable: (reason: string) => void
): SarvamTurn => {
  let closed = false;
  let opened = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const queue: string[] = [];

  const params = new URLSearchParams({
    language_code: config.language,
    model: config.sttModel,
    sample_rate: String(STT_SAMPLE_RATE),
    silence_duration_ms: String(UTTERANCE_SILENCE_MS)
  });
  let socket: WebSocket;
  try {
    socket = new WebSocket(`${STT_URL}?${params.toString()}`, keyProtocol(config.apiKey));
  } catch {
    // Blocked by a content security policy, or an invalid key: let the caller use the browser instead.
    setTimeout(() => onUnavailable('could not open a connection'), 0);
    return { finish: () => undefined, cancel: () => undefined, speakingDone: () => undefined };
  }
  const transcript = createTranscript(options.speakingText ?? '', () => handlers.onSpeechStart?.());

  const send = (chunk: string) => {
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ event: 'audio_input', audio: chunk }));
    else if (socket.readyState === WebSocket.CONNECTING) queue.push(chunk);
  };

  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(silenceTimer);
    mic.unsubscribe(send);
    releaseSocket(socket, JSON.stringify({ event: 'end' }));
  };

  const finish = () => {
    if (closed) return;
    const spoken = transcript.heard();
    close();
    if (spoken) handlers.onFinal(spoken);
    else handlers.onNoSpeech();
  };

  const armTimer = (ms: number, onFire: () => void) => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(onFire, ms);
  };

  const unavailable = (reason: string) => {
    if (closed) return;
    close();
    onUnavailable(reason);
  };

  /** The connection failed: send what was heard, or hand the turn back if nothing was. */
  const finishOrGiveUp = (reason: string) => {
    if (transcript.heard()) finish();
    else unavailable(reason);
  };

  const onTranscript = (index: number, value: string, isFinal: boolean) => {
    if (!transcript.record(index, value, isFinal)) return;
    handlers.onInterim(transcript.heard());
    // Sarvam finalises an utterance once the user stops talking: send at once, unless a newer one has begun.
    if (isFinal && !transcript.hasNewerPartial(index)) finish();
    else armTimer(FINAL_WAIT_MS, finish);
  };

  socket.onopen = () => {
    opened = true;
    queue.splice(0).forEach(send);
  };

  socket.onmessage = event => {
    const message = parseMessage<SarvamMessage>(event.data);
    if (!message) return;
    switch (message.event) {
      case 'transcript.partial':
      case 'transcript.final':
        onTranscript(
          message.utterance_idx ?? 0,
          (message.text ?? '').trim(),
          message.event === 'transcript.final'
        );
        break;
      case 'vad.speech_start':
        // The user is talking: hold the safety-net timer (ignored while only the assistant can be heard).
        if (transcript.userHasSpoken()) clearTimeout(silenceTimer);
        break;
      case 'vad.speech_end':
        if (transcript.userHasSpoken()) armTimer(FINAL_WAIT_MS, finish);
        break;
      case 'error':
        logDebug('Sarvam speech-to-text error', {
          code: message.code,
          fatal: message.is_fatal,
          message: message.message
        });
        if (message.is_fatal) finishOrGiveUp(message.code ?? 'error');
        break;
      default:
    }
  };

  socket.onerror = () => finishOrGiveUp(opened ? 'connection lost' : 'could not connect');
  socket.onclose = () => finishOrGiveUp('closed');

  mic.subscribe(send);
  if (!options.speakingText) armTimer(NO_SPEECH_MS, finish);

  return {
    finish,
    cancel: close,
    speakingDone: () => {
      transcript.speakingDone();
      if (!transcript.userHasSpoken()) armTimer(NO_SPEECH_MS, finish);
    }
  };
};

/** Splits text into pieces within Sarvam's per-message limit, at paragraph or sentence breaks. */
const textPieces = (value: string): string[] => {
  const pieces: string[] = [];
  let rest = value;
  while (rest.length > MAX_TEXT) {
    const window = rest.slice(0, MAX_TEXT);
    const cut = Math.max(
      window.lastIndexOf('\n'),
      window.lastIndexOf('. '),
      window.lastIndexOf(' ')
    );
    const at = cut > 0 ? cut + 1 : MAX_TEXT;
    pieces.push(rest.slice(0, at).trim());
    rest = rest.slice(at);
  }
  if (rest.trim()) pieces.push(rest.trim());
  return pieces;
};

interface TtsMessage {
  type?: string;
  data?: { audio?: string; event_type?: string; message?: string; code?: number };
}

/** Turns Sarvam's base64 audio chunks into samples, across chunks that split a sample in two. */
const createChunkDecoder = () => {
  let started = false;
  let leftover: Uint8Array | null = null;
  return (base64: string) => {
    let bytes = base64ToBytes(base64);
    // A WAV header on the first chunk is skipped; an odd trailing byte is kept for the next chunk.
    if (!started && bytes.length > 44 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF')
      bytes = bytes.subarray(44);
    if (leftover) {
      const joined = new Uint8Array(leftover.length + bytes.length);
      joined.set(leftover);
      joined.set(bytes, leftover.length);
      bytes = joined;
    }
    leftover = bytes.length % 2 ? bytes.slice(-1) : null;
    const samples = pcm16ToFloat(bytes);
    if (samples.length > 0) started = true;
    return samples;
  };
};

/** Sends the voice settings, then the text, then asks Sarvam to speak it. */
const requestSpeech = (socket: WebSocket, config: SarvamConfig, pieces: string[]) => {
  socket.send(
    JSON.stringify({
      type: 'config',
      data: {
        language_code: config.language,
        speaker: config.speaker,
        pace: config.pace,
        speech_sample_rate: TTS_SAMPLE_RATE,
        output_audio_codec: 'linear16'
      }
    })
  );
  pieces.forEach(piece => socket.send(JSON.stringify({ type: 'text', data: { text: piece } })));
  socket.send(JSON.stringify({ type: 'flush' }));
};

/** Stops queued audio at once, without reporting that it ended. */
const stopSources = (sources: Set<AudioBufferSourceNode>) => {
  sources.forEach(source => {
    source.onended = null;
    try {
      source.stop();
    } catch {
      // already stopped
    }
  });
  sources.clear();
};

/**
 * Speaks text through Sarvam's streaming text-to-speech, playing audio as it arrives. Calls onDone
 * once when playback ends. If Sarvam fails before any audio plays, onUnavailable is called instead so
 * the caller can use another voice. Returns a function that stops speech at once.
 */
export const sarvamSpeak = (
  config: SarvamConfig,
  context: AudioContext,
  value: string,
  onDone: () => void,
  onUnavailable: (reason: string) => void
): (() => void) => {
  const pieces = textPieces(toSpeakableText(value));
  if (pieces.length === 0) {
    onDone();
    return () => undefined;
  }
  let stopped = false;
  let finished = false;
  let streamDone = false;
  let started = false;
  let nextStart = 0;
  const decode = createChunkDecoder();
  const sources = new Set<AudioBufferSourceNode>();

  const params = new URLSearchParams({ model: config.ttsModel, send_completion_event: 'true' });
  let socket: WebSocket;
  try {
    socket = new WebSocket(`${TTS_URL}?${params.toString()}`, keyProtocol(config.apiKey));
  } catch {
    let cancelled = false;
    setTimeout(() => {
      if (!cancelled) onUnavailable('could not open a connection');
    }, 0);
    return () => {
      cancelled = true;
    };
  }
  const timers: {
    firstAudio?: ReturnType<typeof setTimeout>;
    idle?: ReturnType<typeof setTimeout>;
  } = {};

  const closeSocket = () => {
    if (timers.firstAudio) clearTimeout(timers.firstAudio);
    if (timers.idle) clearTimeout(timers.idle);
    releaseSocket(socket);
  };

  const done = () => {
    if (finished || stopped) return;
    finished = true;
    closeSocket();
    onDone();
  };

  /** No more audio will arrive: finish now, or when the queued audio has played. */
  const endStream = () => {
    streamDone = true;
    if (sources.size === 0) done();
  };

  const fail = (reason: string) => {
    if (finished || stopped) return;
    logDebug('Sarvam text-to-speech failed', reason);
    if (started) {
      // Some audio already played: finish what is queued rather than repeat it in another voice.
      endStream();
      return;
    }
    finished = true;
    closeSocket();
    onUnavailable(reason);
  };

  const play = (base64: string) => {
    const samples = decode(base64);
    if (samples.length === 0) return;
    if (timers.firstAudio) clearTimeout(timers.firstAudio);
    // A longer lead for the first chunk absorbs network jitter between chunks.
    const lead = started ? 0.05 : 0.2;
    started = true;
    const buffer = context.createBuffer(1, samples.length, TTS_SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => {
      sources.delete(source);
      if (streamDone && sources.size === 0) done();
    };
    nextStart = Math.max(nextStart, context.currentTime + lead);
    source.start(nextStart);
    nextStart += buffer.duration;
    sources.add(source);
    // Safety net: if Sarvam never sends its completion event, finish once the queued audio has played.
    if (timers.idle) clearTimeout(timers.idle);
    timers.idle = setTimeout(endStream, (nextStart - context.currentTime) * 1000 + STREAM_IDLE_MS);
  };

  socket.onopen = () => requestSpeech(socket, config, pieces);
  socket.onmessage = event => {
    const message = parseMessage<TtsMessage>(event.data);
    if (!message) return;
    if (message.type === 'audio' && message.data?.audio) play(message.data.audio);
    else if (message.type === 'event' && message.data?.event_type === 'final') endStream();
    else if (message.type === 'error')
      fail(`${message.data?.code ?? ''} ${message.data?.message ?? ''}`.trim());
  };
  socket.onerror = () => fail('connection error');
  socket.onclose = () => {
    if (!streamDone) fail('connection closed');
  };
  timers.firstAudio = setTimeout(() => fail('no audio received'), FIRST_AUDIO_TIMEOUT_MS);

  return () => {
    if (stopped) return;
    stopped = true;
    closeSocket();
    stopSources(sources);
  };
};

/** Creates (or resumes) the playback context; must run inside a click so the browser allows sound. */
export const createPlaybackContext = (existing: AudioContext | null): AudioContext | null => {
  const AudioContextImpl = getAudioContextConstructor();
  if (!AudioContextImpl) return null;
  const context = existing && existing.state !== 'closed' ? existing : new AudioContextImpl();
  if (context.state === 'suspended') context.resume().catch(() => undefined);
  return context;
};
