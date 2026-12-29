import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  Banner,
  Button,
  Card,
  CardContent,
  FieldValueList,
  Flex,
  Icon,
  Image,
  Input,
  Option,
  Select,
  Text,
  useTheme,
  withConfiguration
} from '@pega/cosmos-react-core';
import type { PConnFieldProps } from '../shared/PConnProps';
import '../shared/create-nonce';

import './icons';

import StyledNtCompLibSarvamVoiceAssistantWrapper, { HidePortalChrome } from './styles';
import useVoice, { voiceSupport } from './useVoice';
import { readAgentResponse } from './agentStream';
import resolveHeroImage from './heroImages';
import logDebug from './logger';
import RichText from './RichText';
import {
  LANGUAGES,
  agentGreetingInstruction,
  agentLanguageInstruction,
  findLanguage
} from './languages';
import {
  findCaseID,
  chooseCaseID,
  isResolvedStatus,
  parseAgentPayload,
  parseHeroImages,
  readCaseFields,
  readCaseStatus,
  readCurrentStep,
  readStepNames,
  resolveStepIndex,
  sanitizeColor,
  stepForReply
} from './utils';
import type { CapturedField, HeroSlide, ParsedReply } from './utils';

interface NtCompLibSarvamVoiceAssistantProps extends PConnFieldProps {
  /** The agent's pxInsName, which the agent APIs expect (not the pzInsKey). */
  agentID?: string;
  stepDataPage?: string;
  stepsDataPage?: string;
  assistantName?: string;
  welcomeMessage?: string;
  sarvamConfigDataPage?: string;
  sarvamSpeaker?: string;
  speechLanguage?: string;
  enableChat?: boolean | string;
  heroImages?: string;
  consentText?: string;
  brandColor?: string;
  hidePortalChrome?: boolean | string;
}

type Mode = 'choose' | 'voice' | 'chat';
type Phase = 'idle' | 'connecting' | 'speaking' | 'listening' | 'thinking';

interface ChatMessage {
  id: number;
  role: 'agent' | 'user';
  text: string;
  hint?: string;
}

interface ErrorInfo {
  message: string;
  retry?: () => void;
}

const HERO_INTERVAL_MS = 6000;
/**
 * Last-resort limit for the final reply after a completed booking. The session normally closes when the speech
 * itself ends (both voices have their own timeouts); this only guards against a voice that never reports the
 * end, so it allows generously for the length of the text.
 */
const finishSpeechSafetyMs = (text: string): number =>
  15000 + 1000 * text.split(/\s+/).filter(Boolean).length;
/** Time to read the last message before the session closes when nothing is being spoken. */
const FINISH_READ_MS = 3000;
/** Hidden first message that asks the agent for its welcome in a language other than English. */
const GREETING_REQUEST = 'Hello';

function NtCompLibSarvamVoiceAssistant(props: NtCompLibSarvamVoiceAssistantProps) {
  const {
    getPConnect,
    agentID = '',
    stepDataPage = 'D_BookingCurrentStep',
    stepsDataPage = 'D_BookingSteps',
    assistantName = 'Volly',
    welcomeMessage = '',
    sarvamConfigDataPage = 'D_SarvamConfig',
    sarvamSpeaker = '',
    speechLanguage = 'en-IN',
    enableChat = true,
    heroImages = '',
    brandColor = '',
    hidePortalChrome = false,
    consentText = ''
  } = props;

  const pConn = getPConnect();
  const context = pConn.getContextName();
  const localization = pConn.getLocalizationService();
  const t = useCallback(
    (text: string, value = '') => localization.getLocalizedText(text).replace('{0}', value),
    [localization]
  );

  const palette = useTheme().base.palette;
  /** The language the user converses in; chosen on the start screen and locked during a session. */
  const [languageCode, setLanguageCode] = useState(() => findLanguage(speechLanguage).code);
  const chosenLanguage = findLanguage(languageCode);
  // A new Default language setting applies straight away (App Studio preview, Storybook).
  useEffect(() => {
    setLanguageCode(findLanguage(speechLanguage).code);
  }, [speechLanguage]);
  const genAIEnabled = PCore.getEnvironmentInfo().isGenAIEnabled();
  const { canSpeak, canListen } = voiceSupport();
  // Constellation can pass a BOOLEAN property as the string "false".
  const chatOn = enableChat === true || enableChat === 'true';
  const hideChrome = hidePortalChrome === true || hidePortalChrome === 'true';

  const stepsSource = stepsDataPage.trim();
  /** Tracker steps from the steps data page; empty while loading or when it gives nothing, which hides the tracker. */
  const [steps, setSteps] = useState<string[]>([]);
  const heroSources = useMemo(() => parseHeroImages(heroImages), [heroImages]);
  /** Hero slides whose images have been resolved to addresses the browser can show. */
  const [slides, setSlides] = useState<HeroSlide[]>([]);

  const [mode, setMode] = useState<Mode>('choose');
  const [phase, setPhase] = useState<Phase>('idle');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [interim, setInterim] = useState('');
  const [speakingID, setSpeakingID] = useState<number | null>(null);
  const [error, setError] = useState<ErrorInfo | null>(null);
  const [draft, setDraft] = useState('');
  /** -1 until a case exists: nothing on the tracker is highlighted while the user is only being welcomed. */
  const [stepIndex, setStepIndex] = useState(-1);
  const [caseID, setCaseID] = useState('');
  const [fields, setFields] = useState<CapturedField[]>([]);
  const [slideIndex, setSlideIndex] = useState(0);
  const [slidesPaused, setSlidesPaused] = useState(false);
  const [heroHovered, setHeroHovered] = useState(false);
  /** True while a completed booking closes its session. */
  const [closing, setClosing] = useState(false);
  /** Shown on the start screen after a booking completes: the confirmation and the assistant's last message. */
  const [notice, setNotice] = useState<{ title: string; lastMessage: string } | null>(null);

  const {
    speak,
    stopSpeaking,
    listen,
    stopListening,
    finishListening,
    isListening,
    speakingDone,
    prime,
    prepare,
    release,
    speakerName
  } = useVoice({
    configDataPage: sarvamConfigDataPage,
    context,
    speaker: sarvamSpeaker,
    language: chosenLanguage.code,
    sarvamLanguage: chosenLanguage.code
  });
  /** The assistant takes the name of the Sarvam speaker; the Assistant name setting is the fallback. */
  const displayName = speakerName || assistantName;

  // Load the Sarvam settings up front so the speaker's name shows on the welcome screen.
  useEffect(() => {
    prepare();
  }, [prepare]);

  const modeRef = useRef<Mode>('choose');
  const conversationRef = useRef('');
  const busyRef = useRef(false);
  const nextIDRef = useRef(1);
  const sessionRef = useRef(0);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const focusPendingRef = useRef(false);
  const caseIDRef = useRef('');
  /** Streaming carries the tool events, the only place the agent's case ID appears. */
  const streamingRef = useRef(false);
  const stepLookupRef = useRef(0);
  /** ID of the message being spoken, mirrored from speakingID for callbacks that run outside a render. */
  const speakingRef = useRef<number | null>(null);
  /** Set once the case is resolved: no new turns, and the session closes after the last sentence. */
  const completingRef = useRef(false);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** True from sending a message until its reply (or failure) is handled; that handling decides when to close. */
  const awaitingReplyRef = useRef(false);
  /** The assistant's latest message, kept on the start screen after a completed booking. */
  const lastAgentTextRef = useRef('');
  const noticeRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const micButtonRef = useRef<HTMLButtonElement>(null);
  const voiceCardRef = useRef<HTMLElement>(null);
  const chatCardRef = useRef<HTMLElement>(null);

  // Load the tracker steps once from the steps data page.
  useEffect(() => {
    setSteps([]);
    if (!stepsSource) {
      logDebug('Steps not loaded: no steps data page set, so the tracker is hidden');
      return undefined;
    }
    let current = true;
    PCore.getDataPageUtils()
      .getDataAsync(stepsSource, context)
      .then(response => {
        const names = readStepNames(response);
        logDebug(
          names.length
            ? 'Steps loaded'
            : 'Steps not loaded: data page returned no steps, so the tracker is hidden',
          {
            dataPage: stepsSource,
            rows: response?.data,
            steps: names
          }
        );
        if (current) setSteps(names);
      })
      .catch(loadError => {
        logDebug('Steps not loaded: data page failed, so the tracker is hidden', {
          dataPage: stepsSource,
          error: loadError
        });
      });
    return () => {
      current = false;
    };
  }, [stepsSource, context]);

  // Keep the newest message in view.
  useEffect(() => {
    const node = transcriptRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, interim, phase]);

  // Resolve the hero images (binary file keys through the asset loader); entries that fail are left out.
  useEffect(() => {
    let current = true;
    const created: string[] = [];
    setSlides([]);
    setSlideIndex(0);
    if (heroSources.length === 0) return undefined;
    Promise.all(
      heroSources.map(slide =>
        resolveHeroImage(slide.url)
          .then(image => {
            if (image?.created) {
              if (current) created.push(image.url);
              else URL.revokeObjectURL(image.url);
            }
            if (!image)
              logDebug('Hero image skipped: nothing usable returned', { source: slide.url });
            return image ? { ...slide, url: image.url } : null;
          })
          .catch(imageError => {
            logDebug('Hero image skipped: could not be loaded', {
              source: slide.url,
              error: imageError
            });
            return null;
          })
      )
    ).then(results => {
      const ready = results.filter((slide): slide is HeroSlide => slide !== null);
      logDebug('Hero images loaded', { requested: heroSources.length, shown: ready.length });
      if (current) setSlides(ready);
    });
    return () => {
      current = false;
      created.forEach(url => URL.revokeObjectURL(url));
    };
  }, [heroSources]);

  // Rotate the hero images unless paused, hovered or the user prefers less motion.
  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    // The hero is hidden once the case exists, so the slideshow stops too.
    if (caseID || slides.length < 2 || slidesPaused || heroHovered || reducedMotion)
      return undefined;
    const timer = setInterval(
      () => setSlideIndex(index => (index + 1) % slides.length),
      HERO_INTERVAL_MS
    );
    return () => clearInterval(timer);
  }, [caseID, heroHovered, reducedMotion, slides.length, slidesPaused]);

  // Move focus to the control that replaced the one the user just activated.
  useEffect(() => {
    if (!focusPendingRef.current) return;
    focusPendingRef.current = false;
    if (mode === 'chat') chatInputRef.current?.focus();
    else if (mode === 'voice') micButtonRef.current?.focus();
    // After a completed booking, focus the confirmation so it is read out.
    else if (notice) noticeRef.current?.focus();
    else
      (voiceCardRef.current?.matches(':disabled')
        ? chatCardRef.current
        : voiceCardRef.current
      )?.focus();
  }, [mode, notice]);

  // Ignore any agent reply or speech callback that arrives after the widget unmounts.
  useEffect(
    () => () => {
      sessionRef.current += 1;
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    },
    []
  );

  const setSpeaking = useCallback((id: number | null) => {
    speakingRef.current = id;
    setSpeakingID(id);
  }, []);

  // Declared before use through refs: booking completion is detected in callbacks defined further down.
  const completeRef = useRef<() => void>(() => undefined);
  const finishRef = useRef<() => void>(() => undefined);

  /** Closes the completed booking after the given time, unless the session has already moved on. */
  const scheduleFinish = useCallback((delay: number) => {
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    const session = sessionRef.current;
    finishTimerRef.current = setTimeout(() => {
      if (session === sessionRef.current) finishRef.current();
    }, delay);
  }, []);

  const addMessage = useCallback((role: ChatMessage['role'], text: string, hint?: string) => {
    const id = nextIDRef.current;
    nextIDRef.current += 1;
    if (role === 'agent') lastAgentTextRef.current = text;
    setMessages(current => [...current, { id, role, text, hint }]);
    return id;
  }, []);

  /**
   * Asks the step data page which flow action the case is on and moves the tracker there. Runs after every
   * reply once a case ID is known; only the latest lookup counts. A failure is logged and otherwise ignored.
   */
  const syncStepFromCase = useCallback(() => {
    const dataPage = stepDataPage.trim();
    const id = caseIDRef.current;
    if (!dataPage) {
      logDebug('Step lookup skipped: the Step data page setting is blank');
      return;
    }
    if (!id) {
      logDebug('Step lookup skipped: no case ID received from the agent yet');
      return;
    }
    stepLookupRef.current += 1;
    const lookup = stepLookupRef.current;
    const session = sessionRef.current;
    const parameters = { CaseID: id };
    logDebug(`Step lookup: calling ${dataPage}`, parameters);
    PCore.getDataPageUtils()
      .getPageDataAsync(dataPage, context, parameters, { invalidateCache: true })
      .then(response => {
        const currentStep = readCurrentStep(response);
        const caseStatus = readCaseStatus(response);
        // Neither a step nor a status means the data page did not find the case: its empty details are ignored.
        const caseFound = Boolean(currentStep || caseStatus);
        const caseFields = caseFound ? readCaseFields(response) : undefined;
        const index = resolveStepIndex(currentStep, steps);
        const stale = session !== sessionRef.current || lookup !== stepLookupRef.current;
        logDebug(`Step lookup: ${dataPage} responded`, {
          response,
          currentStep: currentStep || '(none)',
          caseStatus: caseStatus || '(none)',
          caseFound,
          capturedFields: caseFields ?? '(not returned)',
          matchedStep: index >= 0 ? steps[index] : '(no match)',
          applied: !stale && index >= 0
        });
        if (stale) return;
        if (index >= 0) setStepIndex(index);
        if (caseFields) setFields(caseFields);
        if (isResolvedStatus(caseStatus)) completeRef.current();
      })
      .catch(lookupError => logDebug(`Step lookup: ${dataPage} failed`, lookupError));
  }, [context, stepDataPage, steps]);

  /**
   * Applies the progress data in a reply (step, case reference, captured fields), then asks the step data
   * page for the case's real step and captured fields, which win when it answers.
   */
  const applyProgress = useCallback(
    (reply: ParsedReply) => {
      if (reply.caseID) {
        const id = chooseCaseID(caseIDRef.current, reply.caseID);
        caseIDRef.current = id;
        setCaseID(id);
      }
      // The tracker only starts once the agent has created the case.
      const index = caseIDRef.current ? stepForReply(reply, steps) : -1;
      if (index >= 0) setStepIndex(index);
      // An empty list from the agent never clears what is shown; a new session starts with no details.
      if (reply.fields?.length) setFields(reply.fields);
      logDebug('Reply understood as', {
        message: reply.text,
        currentStep: reply.step ?? '(none)',
        caseIdInReply: reply.caseID ?? '(none)',
        caseIdInUse: caseIDRef.current || '(none yet)',
        missingField: reply.pendingField ?? '(none)',
        complete: Boolean(reply.complete),
        trackerFromReply: caseIDRef.current
          ? (steps[index] ?? '(unchanged)')
          : '(waiting for a case)',
        capturedFields: reply.fields ?? []
      });
      if (reply.complete && caseIDRef.current) completeRef.current();
      syncStepFromCase();
    },
    [steps, syncStepFromCase]
  );

  // Declared before use through a ref so listening and sending can call each other.
  const sendRef = useRef<(text: string) => void>(() => undefined);

  /**
   * Opens the user's turn. With speakingText it opens while the assistant reads that text out, so the user
   * can interrupt: the phase stays 'speaking' until they talk, then speech stops and their words are kept.
   */
  const beginListening = useCallback(
    (speakingText?: string) => {
      const session = sessionRef.current;
      setError(null);
      setInterim('');
      if (!speakingText) setPhase('listening');
      listen(
        {
          onSpeechStart: () => {
            if (session !== sessionRef.current) return;
            logDebug('User spoke over the assistant: speech stopped, recording the user');
            stopSpeaking();
            setSpeaking(null);
            setPhase('listening');
          },
          onInterim: text => {
            if (session === sessionRef.current) setInterim(text);
          },
          onFinal: text => {
            if (session !== sessionRef.current) return;
            setInterim('');
            sendRef.current(text);
          },
          onNoSpeech: () => {
            if (session !== sessionRef.current) return;
            setInterim('');
            setPhase('idle');
          },
          onError: code => {
            if (session !== sessionRef.current) return;
            stopSpeaking();
            setSpeaking(null);
            setInterim('');
            setPhase('idle');
            const denied = code === 'not-allowed' || code === 'service-not-allowed';
            if (denied && chatOn) {
              modeRef.current = 'chat';
              setMode('chat');
            }
            setError({
              message: denied
                ? t(
                    chatOn
                      ? 'Microphone access was blocked. Allow the microphone in your browser, or type your message instead.'
                      : 'Microphone access was blocked. Allow the microphone in your browser and try again.'
                  )
                : t('Voice input stopped unexpectedly. Tap the microphone to try again.')
            });
          }
        },
        { speakingText }
      );
    },
    [chatOn, listen, setSpeaking, stopSpeaking, t]
  );

  /** Shows an agent message (and its hint) and, in voice mode, reads the message out and then listens. */
  const deliverAgentMessage = useCallback(
    (text: string, hint?: string) => {
      const session = sessionRef.current;
      const id = addMessage('agent', text, hint);
      if (modeRef.current !== 'voice' || !canSpeak) {
        setPhase('idle');
        // The booking is complete: leave time to read this last message, then close.
        if (completingRef.current) scheduleFinish(FINISH_READ_MS);
        return;
      }
      setSpeaking(id);
      setPhase('speaking');
      let finished = false;
      speak(text, () => {
        finished = true;
        if (session !== sessionRef.current) return;
        setSpeaking(null);
        // The booking is complete: close once the last sentence has been said.
        if (completingRef.current) {
          finishRef.current();
          return;
        }
        if (modeRef.current !== 'voice' || !canListen) {
          setPhase('idle');
          return;
        }
        // The barge-in turn is already open: carry on listening without restarting the microphone.
        if (isListening()) {
          speakingDone();
          setPhase('listening');
        } else beginListening();
      });
      if (finished) return;
      // The booking is complete: no new turn, and a long last sentence is cut off after a while.
      if (completingRef.current) scheduleFinish(finishSpeechSafetyMs(text));
      // Listen while speaking so the user can interrupt at any point.
      else if (canListen) beginListening(text);
    },
    [
      addMessage,
      beginListening,
      canListen,
      canSpeak,
      isListening,
      scheduleFinish,
      setSpeaking,
      speak,
      speakingDone
    ]
  );

  const postToAgent = useCallback(
    (text: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      const session = sessionRef.current;
      setError(null);
      setPhase('thinking');
      awaitingReplyRef.current = true;
      const enableStreaming = streamingRef.current;
      logDebug('Sending to agent', {
        agentID,
        conversationID: conversationRef.current,
        text,
        enableStreaming,
        language: chosenLanguage.code
      });
      PCore.getGenAIAssistantUtils()
        .sendMessageForAgent(agentID, conversationRef.current, text, context, [], {
          enableStreaming,
          additionalInstruction: agentLanguageInstruction(chosenLanguage)
        })
        .then(readAgentResponse)
        .then(({ payload, caseID: streamCaseID, events }) => {
          logDebug('Agent reply received', {
            streamed: events.length > 0,
            events: events.map(event => event.name),
            toolEvents: events.filter(event => event.name.startsWith('toolCall')),
            caseIdFromToolEvents: streamCaseID || '(none)',
            payload
          });
          if (session !== sessionRef.current) return;
          const parsed = parseAgentPayload(payload);
          const reply = streamCaseID ? { ...parsed, caseID: streamCaseID } : parsed;
          applyProgress(reply);
          awaitingReplyRef.current = false;
          if (!reply.text) {
            setPhase('idle');
            if (completingRef.current) {
              scheduleFinish(FINISH_READ_MS);
              return;
            }
            setError({
              message: t('The assistant sent an empty reply.'),
              retry: () => postToAgent(text)
            });
            return;
          }
          deliverAgentMessage(reply.text, reply.hint);
        })
        .catch(sendError => {
          logDebug('Sending to agent failed', sendError);
          if (session !== sessionRef.current) return;
          awaitingReplyRef.current = false;
          setPhase('idle');
          if (completingRef.current) {
            scheduleFinish(FINISH_READ_MS);
            return;
          }
          setError({
            message: t('The assistant could not be reached.'),
            retry: () => postToAgent(text)
          });
        })
        .finally(() => {
          if (session === sessionRef.current) busyRef.current = false;
        });
    },
    [agentID, applyProgress, chosenLanguage, context, deliverAgentMessage, scheduleFinish, t]
  );

  const sendUserMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || busyRef.current || completingRef.current) return;
      addMessage('user', trimmed);
      postToAgent(trimmed);
    },
    [addMessage, postToAgent]
  );
  sendRef.current = sendUserMessage;

  const connect = useCallback(() => {
    if (busyRef.current) return;
    busyRef.current = true;
    const session = sessionRef.current;
    setError(null);
    setPhase('connecting');
    logDebug('Starting conversation', { agentID, context, language: chosenLanguage.code });
    PCore.getGenAIAssistantUtils()
      .createConversationForAgent('', agentID, context)
      // In voice mode the Sarvam settings must be ready before the greeting is spoken.
      .then(conversation =>
        modeRef.current === 'voice' ? prepare().then(() => conversation) : conversation
      )
      .then(conversation => {
        logDebug('Conversation started (raw response)', conversation);
        if (session !== sessionRef.current) return;
        conversationRef.current = conversation.data.ID;
        streamingRef.current = Boolean(conversation.data.supportedCapabilities?.stream?.isEnabled);
        const agentGreeting = parseAgentPayload(
          welcomeMessage.trim() ||
            conversation.data.welcomeMessage ||
            conversation.data.response ||
            t('Hi! How can I help you today?')
        );
        const startCaseID = agentGreeting.caseID || findCaseID(conversation) || undefined;
        const deliverGreeting = (greeting: ParsedReply) => {
          if (session !== sessionRef.current) return;
          applyProgress({ ...greeting, caseID: greeting.caseID || startCaseID });
          deliverAgentMessage(greeting.text, greeting.hint);
        };
        if (!chosenLanguage.greeting) {
          deliverGreeting(agentGreeting);
          return undefined;
        }
        // The configured greeting is in English: a hidden first message asks the agent to give it in the
        // chosen language. The built-in greeting stands in if that fails.
        const builtIn = {
          ...agentGreeting,
          text: chosenLanguage.greeting.replace('{0}', displayName),
          hint: undefined
        };
        logDebug('Asking the agent for its greeting', { language: chosenLanguage.code });
        return PCore.getGenAIAssistantUtils()
          .sendMessageForAgent(agentID, conversation.data.ID, GREETING_REQUEST, context, [], {
            enableStreaming: streamingRef.current,
            additionalInstruction: agentGreetingInstruction(chosenLanguage, agentGreeting.text)
          })
          .then(readAgentResponse)
          .then(({ payload }) => {
            const translated = parseAgentPayload(payload);
            logDebug('Agent greeting received', {
              language: chosenLanguage.code,
              usedBuiltIn: !translated.text,
              payload
            });
            deliverGreeting(translated.text ? translated : builtIn);
          })
          .catch(greetingError => {
            logDebug('Agent greeting failed, using the built-in greeting', greetingError);
            deliverGreeting(builtIn);
          });
      })
      .catch(connectError => {
        logDebug('Starting conversation failed', connectError);
        if (session !== sessionRef.current) return;
        setPhase('idle');
        setError({ message: t('The assistant could not be reached.'), retry: connect });
      })
      .finally(() => {
        if (session === sessionRef.current) busyRef.current = false;
      });
  }, [
    agentID,
    applyProgress,
    chosenLanguage,
    context,
    deliverAgentMessage,
    displayName,
    prepare,
    t,
    welcomeMessage
  ]);

  const startSession = (nextMode: 'voice' | 'chat') => {
    if (nextMode === 'voice') {
      prime();
      prepare();
    }
    setNotice(null);
    focusPendingRef.current = true;
    modeRef.current = nextMode;
    setMode(nextMode);
    if (!conversationRef.current) connect();
  };

  const switchMode = () => {
    const nextMode = mode === 'voice' ? 'chat' : 'voice';
    stopSpeaking();
    stopListening();
    setSpeaking(null);
    setInterim('');
    focusPendingRef.current = true;
    modeRef.current = nextMode;
    setMode(nextMode);
    if (phase === 'speaking' || phase === 'listening') setPhase('idle');
    if (nextMode === 'voice') {
      prime();
      prepare();
    } else release();
  };

  const endSession = () => {
    sessionRef.current += 1;
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    finishTimerRef.current = null;
    completingRef.current = false;
    awaitingReplyRef.current = false;
    stopSpeaking();
    release();
    busyRef.current = false;
    conversationRef.current = '';
    caseIDRef.current = '';
    streamingRef.current = false;
    focusPendingRef.current = true;
    modeRef.current = 'choose';
    setMode('choose');
    setPhase('idle');
    setMessages([]);
    setInterim('');
    setSpeaking(null);
    setError(null);
    setDraft('');
    setStepIndex(-1);
    setCaseID('');
    setFields([]);
    setClosing(false);
    setHeroHovered(false);
    lastAgentTextRef.current = '';
  };

  /** Closes the session after a completed booking and returns to the start screen with a confirmation. */
  const finishBooking = () => {
    const reference = caseIDRef.current.split(' ').pop() ?? '';
    const lastMessage = lastAgentTextRef.current;
    logDebug('Booking complete: session closed', { caseID: caseIDRef.current });
    endSession();
    setNotice({ title: t('Your booking {0} is complete', reference), lastMessage });
  };
  finishRef.current = finishBooking;

  /**
   * The case is resolved (or the agent reports the booking complete): stop listening at once, let the
   * assistant finish speaking its last reply, then close the session. While a reply
   * is on its way, its delivery decides when to close.
   */
  const completeBooking = () => {
    if (completingRef.current || !caseIDRef.current) return;
    completingRef.current = true;
    logDebug('Booking complete: closing the session', { caseID: caseIDRef.current });
    stopListening();
    setInterim('');
    setPhase(current => (current === 'listening' ? 'idle' : current));
    setClosing(true);
    if (!awaitingReplyRef.current)
      scheduleFinish(
        speakingRef.current === null
          ? FINISH_READ_MS
          : finishSpeechSafetyMs(lastAgentTextRef.current)
      );
  };
  completeRef.current = completeBooking;

  const onMicClick = () => {
    if (phase === 'listening') {
      // Sends what was heard without waiting for the pause.
      finishListening();
      return;
    }
    if (phase === 'speaking') {
      stopSpeaking();
      setSpeaking(null);
      // Keep the turn that was already listening during speech.
      if (isListening()) {
        speakingDone();
        setPhase('listening');
        return;
      }
    }
    beginListening();
  };

  const submitDraft = () => {
    if (phase === 'thinking' || phase === 'connecting') return;
    sendUserMessage(draft);
    setDraft('');
  };

  const onDraftKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitDraft();
    }
  };

  const statusText: Record<Phase, string> = {
    idle: mode === 'voice' ? t('Tap the microphone to talk') : t('Ready'),
    connecting: t('Connecting…'),
    speaking: canListen
      ? t('{0} is speaking. Start talking any time to interrupt', displayName)
      : t('{0} is speaking', displayName),
    listening: interim ? t('Listening… tap the mic to send now') : t('Listening…'),
    thinking: t('{0} is thinking…', displayName)
  };
  const status = closing ? t('Booking complete. Closing…') : statusText[phase];

  const notConfigured = !agentID.trim();
  const voiceAvailable = canListen && genAIEnabled && !notConfigured;
  const chatAvailable = chatOn && genAIEnabled && !notConfigured;
  const waiting = phase === 'thinking' || phase === 'connecting';
  const micBusy = waiting || closing;
  const activeSlide = slides[slideIndex % Math.max(slides.length, 1)];
  const initial = displayName.charAt(0).toUpperCase();

  const errorBanner = error ? (
    <Banner
      variant='urgent'
      messages={[
        error.retry
          ? { label: error.message, action: { text: t('Retry'), onClick: error.retry } }
          : error.message
      ]}
      onDismiss={() => setError(null)}
    />
  ) : null;

  /** The progress block appears with the conversation; from then on the language shows as a banner in it. */
  const showProgress = Boolean(caseID || messages.length > 0 || fields.length > 0);

  return (
    <StyledNtCompLibSarvamVoiceAssistantWrapper
      $brand={sanitizeColor(brandColor)}
      $surface={palette['primary-background']}
      $muted={palette['secondary-background']}
      $text={palette['foreground-color']}
    >
      {hideChrome && <HidePortalChrome />}
      {/* The tracker belongs to the booking, so it appears once the agent has created the case. */}
      {caseID && steps.length > 0 && (
        <nav aria-label={t('Progress')}>
          <ol className='vaa-stepper'>
            {steps.map((label, index) => {
              let state = 'upcoming';
              if (index < stepIndex) state = 'done';
              else if (index === stepIndex) state = 'current';
              return (
                <li
                  key={label}
                  className={`vaa-step vaa-step--${state}`}
                  aria-current={index === stepIndex ? 'step' : undefined}
                >
                  <span className='vaa-step-dot'>
                    {state === 'done' ? <Icon name='check' /> : <Text>{index + 1}</Text>}
                  </span>
                  <Text className='vaa-step-label'>{label}</Text>
                </li>
              );
            })}
          </ol>
        </nav>
      )}

      <Flex
        container={{ direction: 'column', gap: 2 }}
        // Side by side, both cards share the height of the row.
        md={{ container: { direction: 'row', alignItems: 'stretch' } }}
      >
        <Flex item={{ grow: 1, basis: '0' }} className='vaa-column'>
          <Card className='vaa-card'>
            <CardContent>
              <Flex container={{ direction: 'column', gap: 2 }}>
                {/* The heading and images are for the start; once the workflow has a case they make way. */}
                {/* The pill and the language picker are for the start; a case or the progress block replaces them. */}
                {!caseID && (
                  <div className='vaa-toolbar'>
                    <span className='vaa-pill'>
                      <Icon name='polaris-solid' />
                      <Text>{t('AI-powered assistant')}</Text>
                    </span>
                    {!showProgress && (
                      <div className='vaa-language'>
                        <Select
                          label={t('Language')}
                          labelHidden
                          value={chosenLanguage.code}
                          disabled={mode !== 'choose'}
                          info={
                            mode === 'choose'
                              ? undefined
                              : t('End the conversation to change the language')
                          }
                          onChange={event => {
                            setLanguageCode(event.target.value);
                            logDebug('Language chosen', event.target.value);
                          }}
                        >
                          {LANGUAGES.map(option => (
                            <Option key={option.code} value={option.code}>
                              {option.label}
                            </Option>
                          ))}
                        </Select>
                      </div>
                    )}
                  </div>
                )}
                {!caseID && (
                  <Text variant='h2' className='vaa-display vaa-gradient-text'>
                    {t('Welcome to Holiday booking')}
                  </Text>
                )}
                {!caseID && activeSlide && (
                  <div
                    className='vaa-hero'
                    onMouseEnter={() => setHeroHovered(true)}
                    onMouseLeave={() => setHeroHovered(false)}
                  >
                    {slides.map((slide, index) => {
                      const active = index === slideIndex % slides.length;
                      return (
                        <Image
                          key={slide.url}
                          src={slide.url}
                          alt={active ? slide.title : ''}
                          aria-hidden={active ? undefined : true}
                          className={active ? 'vaa-hero-img is-active' : 'vaa-hero-img'}
                        />
                      );
                    })}
                    {slides.length > 1 && !reducedMotion && (
                      <span className='vaa-hero-toggle'>
                        <Button
                          variant='secondary'
                          icon
                          compact
                          label={slidesPaused ? t('Play slideshow') : t('Pause slideshow')}
                          onClick={() => setSlidesPaused(paused => !paused)}
                        >
                          <Icon name={slidesPaused ? 'play' : 'pause'} />
                        </Button>
                      </span>
                    )}
                    {(activeSlide.title || activeSlide.subtitle) && (
                      <div className='vaa-hero-caption'>
                        <Text variant='h3' className='vaa-display vaa-hero-title'>
                          {activeSlide.title}
                        </Text>
                        <Text className='vaa-hero-subtitle'>{activeSlide.subtitle}</Text>
                      </div>
                    )}
                  </div>
                )}
                {/* Shown once the conversation starts, whether or not the steps data page gave steps. */}
                {showProgress && (
                  <Flex container={{ direction: 'column', gap: 0.5 }} className='vaa-progress'>
                    {/* Only the saved details are shown; the tracker above already shows the step. */}
                    <div className='vaa-progress-head'>
                      {/* Same shape as the conversation header: round icon, heading, subtext. */}
                      <Flex container={{ alignItems: 'center', gap: 1.5 }}>
                        <span className='vaa-details-icon' aria-hidden='true'>
                          <Icon name='clipboard-check' size='font-size' />
                        </span>
                        <Flex container={{ direction: 'column' }}>
                          <Text variant='h3'>{t('Details saved so far')}</Text>
                          {mode !== 'choose' && (
                            <Text variant='secondary'>
                              {t('End the conversation to change the language')}
                            </Text>
                          )}
                        </Flex>
                      </Flex>
                      {mode !== 'choose' && (
                        <span className='vaa-language-note'>
                          <Icon name='globe' />
                          <Text>{chosenLanguage.label}</Text>
                        </span>
                      )}
                    </div>
                    {fields.length > 0 ? (
                      <FieldValueList
                        variant='inline'
                        fields={fields.map(field => ({
                          id: field.name,
                          name: field.name,
                          value: field.value
                        }))}
                      />
                    ) : (
                      <Text variant='secondary'>{t('No details saved yet')}</Text>
                    )}
                  </Flex>
                )}
              </Flex>
            </CardContent>
          </Card>
        </Flex>

        <Flex
          item={{ grow: 1, basis: '0' }}
          className={mode === 'choose' ? 'vaa-column' : 'vaa-column vaa-column--chat'}
        >
          {mode === 'choose' ? (
            <Card className='vaa-card vaa-card--start'>
              <CardContent className='vaa-start-content'>
                {/* Roomy spacing between the heading, the two choices and the consent, which sits at the bottom. */}
                <Flex container={{ direction: 'column', gap: 3 }} className='vaa-start'>
                  <Flex container={{ direction: 'column', gap: 0.5 }}>
                    <Text variant='h2' className='vaa-display vaa-gradient-text'>
                      {t('Talk to {0}', displayName)}
                    </Text>
                    <Text variant='secondary'>
                      {t(
                        '{0} will guide you through your holiday booking, step by step.',
                        displayName
                      )}
                    </Text>
                  </Flex>
                  {notice && (
                    <div ref={noticeRef} tabIndex={-1} className='vaa-notice'>
                      <Flex container={{ direction: 'column', gap: 1 }}>
                        <Banner
                          variant='success'
                          messages={[notice.title]}
                          onDismiss={() => setNotice(null)}
                        />
                        {notice.lastMessage && (
                          <div className='vaa-consent'>
                            <Text variant='h4'>{t('Last message from {0}', displayName)}</Text>
                            <RichText text={notice.lastMessage} />
                          </div>
                        )}
                      </Flex>
                    </div>
                  )}
                  {notConfigured && (
                    <Banner
                      variant='warning'
                      messages={[t('This assistant is not configured yet. Set the agent ID.')]}
                    />
                  )}
                  {!notConfigured && !genAIEnabled && (
                    <Banner
                      variant='warning'
                      messages={[t('GenAI is not enabled for this application.')]}
                    />
                  )}
                  {errorBanner}
                  <Flex
                    container={{ direction: 'column', gap: 2 }}
                    sm={{ container: { direction: 'row' } }}
                  >
                    <Card
                      ref={voiceCardRef}
                      as='button'
                      type='button'
                      interactive
                      disabled={!voiceAvailable}
                      onClick={() => startSession('voice')}
                      className='vaa-mode vaa-mode--voice'
                    >
                      <span className='vaa-mode-icon'>
                        <Icon name='mic' size='font-size' />
                      </span>
                      <Text className='vaa-display vaa-mode-title'>
                        {t('Speak with {0}', displayName)}
                      </Text>
                      <Text>{t('Voice conversation')}</Text>
                      <Text variant='secondary'>
                        {canListen
                          ? t('Natural, hands-free interaction')
                          : t('Voice needs Chrome or Edge')}
                      </Text>
                    </Card>
                    {chatOn && (
                      <Card
                        ref={chatCardRef}
                        as='button'
                        type='button'
                        interactive
                        disabled={!chatAvailable}
                        onClick={() => startSession('chat')}
                        className='vaa-mode vaa-mode--chat'
                      >
                        <span className='vaa-mode-icon'>
                          <Icon name='chat' size='font-size' />
                        </span>
                        <Text className='vaa-display vaa-mode-title'>
                          {t('Chat with {0}', displayName)}
                        </Text>
                        <Text>{t('Text conversation')}</Text>
                        <Text variant='secondary'>{t('Quick, convenient messaging')}</Text>
                      </Card>
                    )}
                  </Flex>
                  {consentText && (
                    <div className='vaa-consent vaa-consent--bottom'>
                      <Text variant='secondary'>{consentText}</Text>
                    </div>
                  )}
                </Flex>
              </CardContent>
            </Card>
          ) : (
            <Card className='vaa-card vaa-conversation'>
              <Flex
                container={{ alignItems: 'center', justify: 'between', gap: 1, pad: 2 }}
                className='vaa-header'
              >
                <Flex container={{ alignItems: 'center', gap: 1.5 }}>
                  <span className={`vaa-orb vaa-orb--${phase}`} aria-hidden='true'>
                    <Icon name={mode === 'voice' ? 'mic' : 'chat'} size='font-size' />
                  </span>
                  <Flex container={{ direction: 'column' }}>
                    <Text variant='h3'>
                      {mode === 'voice'
                        ? t('Speak with {0}', displayName)
                        : t('Chat with {0}', displayName)}
                    </Text>
                    <Text
                      variant='secondary'
                      role='status'
                      aria-live='polite'
                      className={`vaa-status vaa-status--${phase}`}
                    >
                      {status}
                    </Text>
                  </Flex>
                </Flex>
                <Flex container={{ alignItems: 'center', gap: 0.5 }}>
                  {mode === 'voice' && (
                    <span className={`vaa-mic-wrap vaa-mic-wrap--${phase}`}>
                      <Button
                        ref={micButtonRef}
                        variant='secondary'
                        icon
                        className='vaa-mic'
                        disabled={micBusy}
                        label={phase === 'listening' ? t('Send now') : t('Start talking')}
                        onClick={onMicClick}
                      >
                        <Icon name={phase === 'speaking' ? 'mic-off' : 'mic'} size='font-size' />
                      </Button>
                    </span>
                  )}
                  {chatOn && canListen && (
                    <Button
                      variant='simple'
                      icon
                      disabled={closing}
                      label={mode === 'voice' ? t('Switch to chat') : t('Switch to voice')}
                      onClick={switchMode}
                    >
                      <Icon name={mode === 'voice' ? 'chat' : 'mic'} />
                    </Button>
                  )}
                  <Button variant='simple' icon label={t('End conversation')} onClick={endSession}>
                    <Icon name='times' />
                  </Button>
                </Flex>
              </Flex>

              <div className='vaa-transcript' ref={transcriptRef} lang={chosenLanguage.code}>
                <div className='vaa-log' role='log' aria-label={t('Conversation')}>
                  {messages.map(message => (
                    <div
                      key={message.id}
                      className={`vaa-row vaa-row--${message.role}${speakingID === message.id ? ' is-speaking' : ''}`}
                    >
                      {message.role === 'agent' && (
                        <span className='vaa-avatar' aria-hidden='true'>
                          {initial}
                        </span>
                      )}
                      <div className='vaa-bubble'>
                        {message.role === 'agent' ? (
                          <RichText text={message.text} />
                        ) : (
                          <Text>{message.text}</Text>
                        )}
                        {message.hint && (
                          <Text variant='secondary' className='vaa-hint'>
                            {message.hint}
                          </Text>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {interim && (
                  <div className='vaa-row vaa-row--user is-interim'>
                    <div className='vaa-bubble'>
                      <Text>{interim}</Text>
                    </div>
                  </div>
                )}
                {waiting && (
                  <div className='vaa-row vaa-row--agent'>
                    <span className='vaa-avatar' aria-hidden='true'>
                      {initial}
                    </span>
                    <span className='vaa-typing' aria-hidden='true'>
                      <span />
                      <span />
                      <span />
                    </span>
                  </div>
                )}
              </div>

              {errorBanner && <div className='vaa-error'>{errorBanner}</div>}

              {/* Voice needs no bottom bar: the status is in the header, with the microphone. */}
              {mode === 'chat' && (
                <Flex container={{ alignItems: 'center', gap: 1, pad: 2 }} className='vaa-footer'>
                  <Flex item={{ grow: 1 }}>
                    <Input
                      ref={chatInputRef}
                      label={t('Message')}
                      labelHidden
                      placeholder={t('Type your message…')}
                      value={draft}
                      disabled={closing}
                      onChange={event => setDraft(event.target.value)}
                      onKeyDown={onDraftKeyDown}
                    />
                  </Flex>
                  <Button
                    variant='primary'
                    icon
                    className='vaa-send'
                    label={t('Send message')}
                    disabled={!draft.trim() || micBusy}
                    onClick={submitDraft}
                  >
                    <Icon name='send' />
                  </Button>
                </Flex>
              )}
            </Card>
          )}
        </Flex>
      </Flex>
    </StyledNtCompLibSarvamVoiceAssistantWrapper>
  );
}

export default withConfiguration(NtCompLibSarvamVoiceAssistant);
