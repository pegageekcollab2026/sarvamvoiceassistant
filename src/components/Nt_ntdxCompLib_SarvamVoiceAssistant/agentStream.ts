// Reads a streamed (server-sent events) agent reply. Only the stream carries the tool events, and the
// case ID the agent creates or works on arrives in them (toolCallEnd -> displayMetadata.case.ID).
//
// Stream format, as Pega sends it:
//   event: toolCallEnd
//   data: {"toolName":"pxCreateCaseWithAssignmentDetails","displayMetadata":{"case":{"ID":"MYORG-MYAPP-WORK B-3015"}}}
//
//   event:message
//   data: {"content":"Great,"}
//   ...
//   {"response":"Great, let's get your vacation started...","messageID":"MSG-1440"}

type JsonObject = Record<string, unknown>;

export interface StreamEvent {
  name: string;
  data: unknown;
}

export interface AgentStreamResult {
  /** The message text: the final response when present, else the streamed message pieces joined. */
  text: string;
  /** The latest case ID named by a tool event, or ''. */
  caseID: string;
  /** The final JSON object sent after the events, when present. */
  final?: JsonObject;
  events: StreamEvent[];
}

const asObject = (value: unknown): JsonObject | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : undefined;

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const FIELD = /^(event|data|id|retry)\s*:/;

/** True when the text looks like a server-sent event stream rather than plain JSON. */
export const isEventStream = (text: string): boolean => /(^|\n)\s*(event|data)\s*:/.test(text);

/** Parses server-sent event text into events, the case ID, the message text and the final JSON object. */
export const parseAgentStream = (raw: string): AgentStreamResult => {
  const events: StreamEvent[] = [];
  let pieces = '';
  let caseID = '';
  let final: JsonObject | undefined;

  raw.split(/\r?\n\s*\r?\n/).forEach(block => {
    const lines = block.split(/\r?\n/).filter(line => line.trim());
    const fieldLines = lines.filter(line => FIELD.test(line.trim()));
    // A line outside the event fields is the final JSON object Pega appends after the stream.
    lines
      .filter(line => !FIELD.test(line.trim()) && !line.trim().startsWith(':'))
      .forEach(line => {
        const parsed = asObject(parseJson(line.trim()));
        if (parsed) final = parsed;
      });
    if (!fieldLines.length) return;

    const eventLine = fieldLines.find(line => /^event\s*:/.test(line.trim()));
    const name = eventLine ? eventLine.trim().replace(/^event\s*:\s*/, '') : 'message';
    const dataText = fieldLines
      .filter(line => /^data\s*:/.test(line.trim()))
      .map(line => line.trim().replace(/^data\s*:\s?/, ''))
      .join('\n');
    const data = parseJson(dataText) ?? dataText;
    events.push({ name, data });

    const record = asObject(data);
    if (name === 'message' && typeof record?.content === 'string') pieces += record.content;
    const caseInfo = asObject(asObject(record?.displayMetadata)?.case);
    if (typeof caseInfo?.ID === 'string' && caseInfo.ID.trim()) caseID = caseInfo.ID.trim();
  });

  const finalText = typeof final?.response === 'string' ? final.response : '';
  return { text: finalText.trim() || pieces.trim(), caseID, final, events };
};

interface StreamReader {
  read: () => Promise<{ done: boolean; value?: unknown }>;
}

const getReader = (value: unknown): StreamReader | undefined => {
  const candidate = value as { getReader?: () => StreamReader } | undefined;
  return candidate && typeof candidate.getReader === 'function' ? candidate.getReader() : undefined;
};

/** Reads a ReadableStream of text or bytes to the end. */
const readAll = (reader: StreamReader): Promise<string> => {
  let decoder: TextDecoder | undefined;
  let text = '';
  const pump = (): Promise<string> =>
    reader.read().then(({ done, value }) => {
      if (done) return text + (decoder ? decoder.decode() : '');
      if (typeof value === 'string') {
        text += value;
      } else if (value instanceof Uint8Array) {
        decoder = decoder ?? new TextDecoder();
        text += decoder.decode(value, { stream: true });
      }
      return pump();
    });
  return pump();
};

export interface AgentResponse {
  /** What to read the reply from: the final JSON object, a { response } built from the stream, or the plain payload. */
  payload: unknown;
  /** The case ID from the stream's tool events, or ''. */
  caseID: string;
  /** The stream's events, for logging; empty for a plain JSON reply. */
  events: StreamEvent[];
}

/**
 * Turns whatever sendMessageForAgent resolved to into a payload and case ID. Handles a ReadableStream
 * (streaming), the whole stream as text, and a plain JSON reply (no streaming).
 */
export const readAgentResponse = async (response: unknown): Promise<AgentResponse> => {
  const record = asObject(response);
  const candidates = [record?.data, record?.body, response];
  const reader = candidates.map(getReader).find(Boolean);
  const streamText =
    (reader && (await readAll(reader))) ||
    candidates.find(
      (candidate): candidate is string => typeof candidate === 'string' && isEventStream(candidate)
    );

  if (typeof streamText === 'string' && isEventStream(streamText)) {
    const stream = parseAgentStream(streamText);
    const payload = stream.final
      ? { ...stream.final, response: stream.text }
      : { response: stream.text };
    return { payload, caseID: stream.caseID, events: stream.events };
  }
  const plain =
    typeof streamText === 'string' ? (parseJson(streamText) ?? streamText) : record?.data;
  return { payload: plain, caseID: '', events: [] };
};
