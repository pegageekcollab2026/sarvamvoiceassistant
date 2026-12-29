// Pure helpers: config parsing, agent reply handling and text preparation for speech.

export interface HeroSlide {
  url: string;
  title: string;
  subtitle: string;
}

export interface CapturedField {
  name: string;
  value: string;
}

export interface ParsedReply {
  text: string;
  step?: string;
  caseID?: string;
  /** Fields the agent has filled in so far (structured replies only). */
  fields?: CapturedField[];
  /** A short tip on how to answer, shown but not spoken (structured replies only). */
  hint?: string;
  /** The first field the agent still needs; locates the step when `currentStep` is not a step label. */
  pendingField?: string;
  /** The agent reports the workflow as finished. */
  complete?: boolean;
}

/** Only http(s) web addresses are used as typed; anything else is treated as a binary file key. */
export const isWebUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

/** A binary file key such as WEBWB!PZCHATGPT!PNG. */
const BINARY_KEY = /^[\w.-]+(?:![\w.-]+)+$/;

/**
 * Hero images are authored as comma-separated entries, each a binary file key (WEBWB!NAME!PNG) or an
 * https URL, optionally followed by |Title|Subtitle. Empty, malformed and repeated entries are dropped.
 */
export const parseHeroImages = (value: string): HeroSlide[] =>
  value
    .split(',')
    .map(entry => entry.split('|').map(part => part.trim()))
    .filter(
      ([source], index, all) =>
        Boolean(source) &&
        (isWebUrl(source) || BINARY_KEY.test(source)) &&
        all.findIndex(([other]) => other === source) === index
    )
    .map(([source, title = '', subtitle = '']) => ({ url: source, title, subtitle }));

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Returns the authored colour if it is a valid CSS colour, else ''. The value is placed in a stylesheet,
 * so anything the browser does not accept as a colour (including injected CSS) is rejected.
 */
export const sanitizeColor = (value: string): string => {
  const color = value.trim();
  if (!color) return '';
  if (HEX_COLOR.test(color)) return color;
  const canCheck = typeof CSS !== 'undefined' && typeof CSS.supports === 'function';
  return canCheck && !/[;{}]/.test(color) && CSS.supports('color', color) ? color : '';
};

const TEXT_KEYS = ['response', 'message', 'content', 'text', 'pyResponse', 'answer'];

/**
 * Finds the agent's reply text in a sendMessageForAgent payload. The typedefs leave the payload untyped,
 * so the common shapes are checked: a plain string, a `response`-like field, a nested `data` object,
 * or a list of messages (the last one wins).
 */
export const extractAgentText = (payload: unknown, depth = 0): string => {
  if (depth > 3 || payload === null || payload === undefined) return '';
  if (typeof payload === 'string') return payload.trim();
  if (Array.isArray(payload)) {
    for (let index = payload.length - 1; index >= 0; index -= 1) {
      const found = extractAgentText(payload[index], depth + 1);
      if (found) return found;
    }
    return '';
  }
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const direct = TEXT_KEYS.map(key => record[key]).find(
      item => typeof item === 'string' && item.trim()
    );
    if (typeof direct === 'string') return direct.trim();
    return extractAgentText(record.data ?? record.messages, depth + 1);
  }
  return '';
};

const MARKER = /\[\[\s*(step|case)\s*:\s*([^\]]+?)\s*\]\]/gi;

/**
 * Reads the optional `[[step:Dates]]` and `[[case:B-1001]]` markers the agent can add,
 * and returns the reply without them.
 */
export const parseAgentReply = (raw: string): ParsedReply => {
  const result: ParsedReply = { text: '' };
  result.text = raw
    .replace(MARKER, (_match, kind: string, value: string) => {
      if (kind.toLowerCase() === 'step') result.step = value;
      else result.caseID = value;
      return '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return result;
};

type JsonObject = Record<string, unknown>;

const asObject = (value: unknown): JsonObject | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : undefined;

const asText = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value).trim()
    : '';

/** Parses a JSON object from text, allowing a ```json fence around it. */
const parseJsonObject = (text: string): JsonObject | undefined => {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  if (!trimmed.startsWith('{')) return undefined;
  try {
    return asObject(JSON.parse(trimmed));
  } catch {
    return undefined;
  }
};

const isReply = (value: JsonObject | undefined): value is JsonObject =>
  typeof value?.message === 'string';

/**
 * Finds a structured reply inside text that has other words around it, such as a sentence of the agent's
 * own reasoning before the JSON. Only the JSON is kept, so those words are neither shown nor spoken.
 */
const findEmbeddedReply = (text: string): JsonObject | undefined => {
  const end = text.lastIndexOf('}');
  for (
    let start = text.indexOf('{');
    start >= 0 && start < end;
    start = text.indexOf('{', start + 1)
  ) {
    const parsed = parseJsonObject(text.slice(start, end + 1));
    if (isReply(parsed)) return parsed;
  }
  return undefined;
};

/** A structured agent reply is an object (or JSON text) with a string `message`. */
const findStructured = (payload: unknown, depth = 0): JsonObject | undefined => {
  if (depth > 3) return undefined;
  if (typeof payload === 'string') {
    const parsed = parseJsonObject(payload);
    return isReply(parsed) ? parsed : findEmbeddedReply(payload);
  }
  const record = asObject(payload);
  if (!record) return undefined;
  if (
    typeof record.message === 'string' &&
    ('capturedFields' in record || 'currentStep' in record || 'caseId' in record)
  ) {
    return record;
  }
  return ['response', 'data', 'message', 'content', 'text']
    .map(key => findStructured(record[key], depth + 1))
    .find(Boolean);
};

const CASE_ID_KEY = /^(caseid|casekey|caseinstancekey|pzinskey|pyid|businessid)$/i;

/**
 * Searches a whole Pega response (objects, arrays and JSON text inside them) for a case identifier under a
 * common key: caseId, caseKey, pzInsKey, pyID and similar. Returns '' when none is found.
 */
export const findCaseID = (payload: unknown, depth = 0): string => {
  if (depth > 6 || payload === null || payload === undefined) return '';
  if (typeof payload === 'string') {
    const parsed = parseJsonObject(payload);
    return parsed ? findCaseID(parsed, depth + 1) : '';
  }
  if (Array.isArray(payload)) {
    return payload.map(item => findCaseID(item, depth + 1)).find(Boolean) ?? '';
  }
  const record = asObject(payload);
  if (!record) return '';
  const direct = Object.entries(record).find(
    ([key, value]) => CASE_ID_KEY.test(key) && asText(value)
  );
  if (direct) return asText(direct[1]);
  return (
    Object.values(record)
      .map(value => findCaseID(value, depth + 1))
      .find(Boolean) ?? ''
  );
};

const PEGA_DATE = /^(\d{4})-?(\d{2})-?(\d{2})$/;
const LONG_DATE = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC'
});

/**
 * Shows a date value the way people read it: Pega's 20270402 (or 2027-04-02) becomes "April 2, 2027".
 * Anything that is not a real calendar date is returned unchanged.
 */
export const formatFieldValue = (value: string): string => {
  const match = PEGA_DATE.exec(value);
  if (!match) return value;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    year >= 1900 && year <= 2100 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? LONG_DATE.format(date) : value;
};

/** "CheckInDate" -> "Check in date", "NumberOfTravelers" -> "Number of travelers". */
export const humanizeFieldName = (name: string): string => {
  const words = name
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * Reads an agent reply. A structured reply ({ message, currentStep, caseId, capturedFields, nextInstruction })
 * gives the message plus progress data; anything else is treated as text with optional markers.
 */
export const parseAgentPayload = (payload: unknown): ParsedReply => {
  const structured = findStructured(payload);
  if (!structured) {
    const plain = parseAgentReply(extractAgentText(payload));
    return { ...plain, caseID: plain.caseID || findCaseID(payload) || undefined };
  }

  const reply = parseAgentReply(asText(structured.message));
  const fields = Object.entries(asObject(structured.capturedFields) ?? {})
    .map(([name, value]) => ({
      name: humanizeFieldName(name),
      value: formatFieldValue(asText(value))
    }))
    .filter(field => field.value);
  return {
    text: reply.text,
    step: asText(structured.currentStep) || reply.step,
    caseID: asText(structured.caseId) || findCaseID(payload) || reply.caseID,
    fields,
    hint: asText(structured.nextInstruction) || undefined,
    pendingField: Array.isArray(structured.missingFields)
      ? asText(structured.missingFields[0]) || undefined
      : undefined,
    complete: /^(complete|completed|resolved|done|success|confirmed|booked)$/i.test(
      asText(structured.status)
    )
  };
};

/** A step marker may be a label ("Dates") or a 1-based number ("3"). Returns -1 when it matches nothing. */
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const singular = (value: string) => value.replace(/s$/, '');

/**
 * Finds the step a value refers to: a 1-based number, an exact label ("Dates"), or a name that contains a
 * label or is contained in one ("Collect travel dates", "SelectDestination", "CheckInDate"). Case, spaces,
 * punctuation and plurals are ignored. Returns -1 when nothing matches.
 */
export const resolveStepIndex = (step: string, labels: string[]): number => {
  const asNumber = Number(step);
  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= labels.length) return asNumber - 1;
  const target = normalize(step);
  if (!target) return -1;
  const exact = labels.findIndex(label => normalize(label) === target);
  if (exact >= 0) return exact;
  const stem = singular(target);
  return labels.findIndex(label => {
    const labelStem = singular(normalize(label));
    return (
      labelStem.length >= 3 &&
      (stem.includes(labelStem) || (stem.length >= 3 && labelStem.includes(stem)))
    );
  });
};

/** Reads `CurrentStep` from a step data page response (the page itself, or the page under `data`). */
/** Reads ordered step names from a list data page response: each row's StepName, else pyLabel. */
export const readStepNames = (response: unknown): string[] => {
  const rows = asObject(response)?.data;
  if (!Array.isArray(rows)) return [];
  return [
    ...new Set(
      rows
        .map(row => asText(asObject(row)?.StepName) || asText(asObject(row)?.pyLabel))
        .filter(Boolean)
    )
  ];
};

export const readCurrentStep = (response: unknown): string => {
  const page = asObject(response);
  return asText(page?.CurrentStep) || asText(asObject(page?.data)?.CurrentStep);
};

/** Reads CaseStatus (the case's pyStatusWork) from the step data page response, top level or under data. */
export const readCaseStatus = (response: unknown): string => {
  const page = asObject(response);
  return asText(page?.CaseStatus) || asText(asObject(page?.data)?.CaseStatus);
};

/**
 * Reads CapturedFields from the step data page response (top level or under data): a list of rows named
 * either { Label, Value } or Pega's { pyName, pyValue } (pyLabel is also accepted for the name). Rows without
 * a name or value are left out. Returns undefined when the response has no such list, so the details from the
 * agent's reply are kept.
 */
export const readCaseFields = (response: unknown): CapturedField[] | undefined => {
  const page = asObject(response);
  const list = page?.CapturedFields ?? asObject(page?.data)?.CapturedFields;
  if (!Array.isArray(list)) return undefined;
  return list
    .map(item => asObject(item))
    .map(row => ({
      name: asText(row?.Label) || asText(row?.pyLabel) || asText(row?.pyName),
      value: formatFieldValue(asText(row?.Value) || asText(row?.pyValue))
    }))
    .filter(field => field.name && field.value);
};

/**
 * The case ID to keep when a reply names one. The agent sometimes shortens the full ID it was given
 * ("MYORG-MYAPP-WORK B-9" to "B-9"); the short form names the same case but the step data page cannot find it,
 * so the full ID is kept.
 */
export const chooseCaseID = (current: string, incoming: string): string =>
  current && current.endsWith(` ${incoming}`) ? current : incoming;

/** True for a resolved case status such as Resolved-Completed. */
export const isResolvedStatus = (status: string): boolean => /^resolved/i.test(status.trim());

/**
 * Chooses the step for a reply: `currentStep`, else the first missing field, else the last step when the
 * agent reports the workflow complete. Returns -1 to keep the tracker where it is.
 */
export const stepForReply = (reply: ParsedReply, labels: string[]): number => {
  const fromStep = reply.step ? resolveStepIndex(reply.step, labels) : -1;
  if (fromStep >= 0) return fromStep;
  const fromField = reply.pendingField ? resolveStepIndex(reply.pendingField, labels) : -1;
  if (fromField >= 0) return fromField;
  return reply.complete ? labels.length - 1 : -1;
};

/** Removes markdown so the voice does not read symbols aloud. */
const echoWords = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** True when two words differ by at most one letter (a typical mishearing, e.g. "volly" / "polly"). */
const nearlySame = (a: string, b: string): boolean => {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const [longer, shorter] = a.length >= b.length ? [a, b] : [b, a];
  const rest = longer.length === shorter.length ? i + 1 : i;
  return longer.slice(i + 1) === shorter.slice(rest);
};

/**
 * Short phrases speech recognition tends to invent from noise or silence ("Thank you.", "Bye."). Heard on their
 * own while the assistant speaks, they are not taken as the user interrupting.
 */
const PHANTOM_WORDS = new Set(['thank', 'thanks', 'you', 'very', 'much', 'bye', 'for', 'watching']);
const isPhantomPhrase = (words: string[]): boolean =>
  words.length <= 4 && words.every(word => PHANTOM_WORDS.has(word));

/**
 * Words that pick an option on their own: a number, or a number word or ordinal in English, Hindi or Telugu.
 * One new one is enough to interrupt, so "Option two" gets through while the options are read out. (A lone
 * "yes" is not: it is too often a stray word.)
 */
const ANSWER_WORD = new RegExp(
  '^(?:\\p{N}+|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|' +
    'एक|दो|तीन|चार|पांच|पाँच|ఒకటి|రెండు|మూడు|నాలుగు|ఐదు)$',
  'u'
);

/** The user must say at least this many words that are not in the assistant's text to interrupt it. */
const MIN_NEW_WORDS = 2;
/** ...and those words must be at least this share of what was heard. */
const MIN_NEW_SHARE = 0.5;

/**
 * True unless a recognition result is clearly the user talking over the assistant rather than the
 * assistant's own voice coming back through the speakers. Echo is recognised imperfectly, so a result
 * only counts as the user when it has at least two words (and half of what was heard) that are not, or
 * nearly not, in the text being read out. A single word never interrupts; the mic button still does.
 */
export const isLikelyEcho = (heard: string, spoken: string): boolean => {
  const words = echoWords(heard);
  if (words.length === 0 || isPhantomPhrase(words)) return true;
  const spokenWords = [...new Set(echoWords(spoken))];
  const newWords = words.filter(
    word => !spokenWords.some(spokenWord => nearlySame(word, spokenWord))
  );
  if (newWords.some(word => ANSWER_WORD.test(word))) return false;
  return newWords.length < MIN_NEW_WORDS || newWords.length / words.length < MIN_NEW_SHARE;
};

export const toSpeakableText = (text: string): string =>
  text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*#+\s*/gm, '')
    .replace(/[*_`~>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Splits text into sentences so speech starts quickly and long replies are not cut off. */
const ABBREVIATION = /\b(?:e\.g|i\.e|etc|mr|mrs|ms|dr|st|vs|approx|no)\.$/i;

/** Splits at sentence ends (. ! ? …) followed by a space, so "1.5" and "e.g." stay whole. */
export const splitSentences = (text: string): string[] => {
  const sentences: string[] = [];
  const end = /[.!?…]+["')\]]*(?=\s|$)/g;
  let start = 0;
  let match = end.exec(text);
  while (match) {
    const stop = match.index + match[0].length;
    const candidate = text.slice(start, stop).trim();
    if (!ABBREVIATION.test(candidate)) {
      if (candidate) sentences.push(candidate);
      start = stop;
    }
    match = end.exec(text);
  }
  const rest = text.slice(start).trim();
  if (rest) sentences.push(rest);
  return sentences;
};

/** Longest piece read in one breath; longer sentences are broken at natural points. */
const MAX_CHUNK = 120;

/** Breaks a long sentence at commas, semicolons, colons or before a conjunction, else between words. */
const splitLong = (sentence: string): string[] => {
  if (sentence.length <= MAX_CHUNK) return [sentence];
  const clauses = sentence
    .split(/(?<=[,;:])\s+|\s+(?=(?:and|but|or|so|because|which|then|while|with)\s)/i)
    .flatMap(clause => {
      if (clause.length <= MAX_CHUNK) return [clause];
      const words: string[] = [];
      clause.split(/\s+/).forEach(word => {
        const last = words[words.length - 1];
        if (last && `${last} ${word}`.length <= MAX_CHUNK)
          words[words.length - 1] = `${last} ${word}`;
        else words.push(word);
      });
      return words;
    });
  // Regroup short clauses so the voice does not pause after every comma.
  return clauses.reduce<string[]>((pieces, clause) => {
    const last = pieces[pieces.length - 1];
    if (last && `${last} ${clause}`.length <= MAX_CHUNK)
      pieces[pieces.length - 1] = `${last} ${clause}`;
    else pieces.push(clause);
    return pieces;
  }, []);
};

/**
 * Prepares a reply for speech: each line (paragraph or list item) is read separately and closed with a full
 * stop if it has no ending punctuation, sentences are split, and long ones are broken at natural points.
 */
export const toSpeechChunks = (text: string): string[] =>
  text
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\r?\n+/)
    .map(toSpeakableText)
    .filter(Boolean)
    .flatMap(line => {
      const chunks = splitSentences(line).flatMap(splitLong);
      const last = chunks.length - 1;
      if (!/[.!?…:;]["')\]]*$/.test(chunks[last]))
        chunks[last] = `${chunks[last].replace(/,$/, '')}.`;
      return chunks;
    });

interface VoiceLike {
  name: string;
  lang: string;
}

/**
 * Chooses the voice: the authored name (exact, then partial), else a natural-sounding voice
 * for the language, else any voice for the language.
 */
export const pickVoice = <T extends VoiceLike>(voices: T[], language: string): T | undefined => {
  const base = language.split('-')[0].toLowerCase();
  const forLanguage = voices.filter(voice => voice.lang.toLowerCase().startsWith(base));
  return (
    forLanguage.find(voice => /natural|neural/i.test(voice.name)) ??
    forLanguage.find(voice => /google/i.test(voice.name)) ??
    forLanguage[0]
  );
};
