// The languages a user can converse in. The code goes to Sarvam (speech to text and text to speech), the
// browser voice, and the Pega agent's per-message instruction.

export interface ChatLanguage {
  /** BCP 47 code, as Sarvam and the browser expect it. */
  code: string;
  /** Shown in the picker, in the language itself and in English. */
  label: string;
  /** English name, used in the instruction to the agent. */
  name: string;
  /**
   * Built-in greeting, used when the agent cannot give its own in this language; {0} is the assistant's
   * name. Blank (English) means the agent's configured greeting is used as it is.
   */
  greeting: string;
}

export const LANGUAGES: ChatLanguage[] = [
  { code: 'en-IN', label: 'English', name: 'English', greeting: '' },
  {
    code: 'hi-IN',
    label: 'हिन्दी (Hindi)',
    name: 'Hindi',
    greeting:
      'नमस्ते! हॉलिडे बुकिंग में आपका स्वागत है। मैं {0} हूँ। बताइए, मैं आपकी कैसे मदद करूँ?'
  },
  {
    code: 'te-IN',
    label: 'తెలుగు (Telugu)',
    name: 'Telugu',
    greeting: 'నమస్కారం! హాలిడే బుకింగ్‌కు స్వాగతం. నేను {0}. చెప్పండి, మీకు ఎలా సహాయం చేయగలను?'
  }
];

/** The language for a code such as hi-IN (case ignored); anything unknown gives English. */
export const findLanguage = (code: string): ChatLanguage =>
  LANGUAGES.find(language => language.code.toLowerCase() === code.trim().toLowerCase()) ??
  LANGUAGES[0];

/**
 * Instruction sent with every message so the agent answers in the chosen language. The machine-read parts
 * of a structured reply stay in English: the tracker matches English step names and the session closes on
 * an English status.
 */
export const agentLanguageInstruction = ({ name, code }: ChatLanguage): string =>
  `The customer has chosen to converse in ${name} (${code}). Write "message" and "nextInstruction" in ` +
  `${name} only, whatever language the customer writes in. Keep the JSON keys and the values of ` +
  `currentStep, status, caseId and missingFields, and the capturedFields keys, in English.`;

/**
 * Instruction for the hidden first message of a non-English conversation: the agent repeats its configured
 * greeting in the chosen language and does nothing else.
 */
export const agentGreetingInstruction = (language: ChatLanguage, greeting: string): string =>
  `${agentLanguageInstruction(language)} This message only opens the conversation. Reply with this ` +
  `welcome translated into ${language.name}, and nothing else: "${greeting}". Do not start a booking, ` +
  `ask for booking details or call any tools.`;
