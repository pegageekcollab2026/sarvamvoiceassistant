// Diagnostic logging to the browser console, prefixed [VoiceAgent]. Off by default because the logs can
// include conversation text and captured booking details. Turn it on only while developing.
let debugLogs = false;

/** Turns diagnostic logging on or off for this page. */
export const setDebugLogs = (on: boolean) => {
  debugLogs = on;
};

const logDebug = (label: string, details?: unknown) => {
  if (!debugLogs) return;
  console.info(`[VoiceAgent] ${label}`, details ?? '');
};

export default logDebug;
