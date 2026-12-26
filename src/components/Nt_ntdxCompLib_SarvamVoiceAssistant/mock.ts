// Authoring values (matching config.json defaults where it has them) and fake agent replies.
export const configProps = {
  agentID: 'MYORG-MYAPP-UIPAGES!BOOKINGAGENT',
  stepDataPage: 'D_BookingCurrentStep',
  stepsDataPage: 'D_BookingSteps',
  assistantName: 'Volly',
  welcomeHeading: 'Welcome to your booking assistant',
  welcomeMessage: '',
  enableChat: true,
  sarvamConfigDataPage: 'D_SarvamConfig',
  sarvamSpeaker: '',
  speechLanguage: 'en-IN',
  brandColor: '',
  heroImages:
    'WEBWB!MOUNTAINRETREAT!JPG|Mountain retreat|Relaxation mode on,' +
    'https://picsum.photos/id/1015/1200/700|River valley escape|Adventure awaits',
  consentText:
    'By continuing you agree to interact with our AI booking assistant and to have your conversation saved as a transcript.'
};

export const conversationResponse = {
  data: {
    ID: 'CON-1001',
    response: '',
    welcomeMessage:
      "Hi there! I'm Volly, your AI booking assistant. To get started, could you give me the last name and phone number linked to your booking?",
    suggestedPrompts: [],
    initialInstruction: ''
  }
};

const emptyFields = {
  Package: '',
  Destination: '',
  CheckInDate: '',
  NumberOfNights: '',
  NumberOfTravelers: '',
  ContactName: '',
  ContactEmail: '',
  ContactPhone: '',
  BookingDecision: '',
  TermsAccepted: '',
  CheckOutDate: '',
  TotalPrice: ''
};

/** The agent replies with a JSON document as its text; this one moves the tracker and reports the case. */
export const agentReply = {
  data: {
    response: JSON.stringify({
      status: 'NEEDS_INPUT',
      caseId: 'B-1001',
      currentStep: 'Destination',
      outcome: '',
      capturedFields: { ...emptyFields, Package: 'Desert Escape', NumberOfTravelers: 2 },
      missingFields: ['Destination'],
      message: 'Thanks! I found your package. Which destination would you like to visit?',
      nextInstruction: "Reply with a destination, for example 'Scottsdale, Arizona'."
    })
  }
};

/** A first reply in the same shape, with formatting in the message. */
export const formattedReply = {
  data: {
    response: JSON.stringify({
      status: 'NEEDS_INPUT',
      caseId: '',
      currentStep: 'Package',
      capturedFields: emptyFields,
      missingFields: ['Package'],
      message:
        'Hello Alex! I can book a **holiday package** for you, which covers:\n- a package\n- a destination\n- your dates and travellers\n\nWould you like to start a vacation booking?',
      nextInstruction: "Please reply 'Yes, start a vacation booking'."
    })
  }
};
