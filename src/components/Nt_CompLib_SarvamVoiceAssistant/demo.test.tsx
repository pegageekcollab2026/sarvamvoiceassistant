import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { composeStories } from '@storybook/react';
import { ServerStyleSheet } from 'styled-components';
import { Configuration } from '@pega/cosmos-react-core';
import '@testing-library/jest-dom';

import * as DemoStories from './demo.stories';
import { isEventStream, parseAgentStream, readAgentResponse } from './agentStream';
import NtCompLibSarvamVoiceAssistant from './index';
import logDebug, { setDebugLogs } from './logger';
import { agentReply, configProps, formattedReply } from './mock';
import {
  LANGUAGES,
  agentGreetingInstruction,
  agentLanguageInstruction,
  findLanguage
} from './languages';
import { base64ToBytes, downsample, floatToPcm16Base64, pcm16ToFloat } from './sarvamAudio';
import { readSarvamConfig, speakerDisplayName } from './sarvamSpeech';
import {
  extractAgentText,
  findCaseID,
  chooseCaseID,
  formatFieldValue,
  humanizeFieldName,
  parseAgentPayload,
  parseAgentReply,
  isLikelyEcho,
  parseHeroImages,
  pickVoice,
  isResolvedStatus,
  sanitizeColor,
  readCaseFields,
  readCaseStatus,
  readCurrentStep,
  stepForReply,
  toSpeechChunks,
  resolveStepIndex,
  splitSentences,
  toSpeakableText
} from './utils';

// In Jest, styled-components runs its server build, which never writes global styles into the page. The
// portal-hiding style is therefore swapped for a marker here, and its CSS is checked on its own below.
jest.mock('./styles', () => {
  const actual = jest.requireActual('./styles');
  const { createElement } = jest.requireActual('react');
  return {
    __esModule: true,
    ...actual,
    HidePortalChrome: () => createElement('span', { 'data-testid': 'hide-portal-chrome' })
  };
});
const { HidePortalChrome: RealHidePortalChrome } = jest.requireActual('./styles');

const {
  BaseNtCompLibSarvamVoiceAssistant,
  ChatDisabled,
  BookingResolves,
  CustomBrandColor,
  NoHeroImages,
  NotConfigured,
  GenAIDisabled,
  AgentUnavailable
} = composeStories(DemoStories);

type FakePCore = {
  getDataPageUtils: () => { getPageDataAsync: jest.Mock; getDataAsync?: jest.Mock };
  getAssetLoader: () => { getSvcImageUrl: jest.Mock };
  getGenAIAssistantUtils: () => {
    createConversationForAgent: jest.Mock;
    sendMessageForAgent: jest.Mock;
  };
};
const pcore = () => (globalThis as unknown as { PCore: FakePCore }).PCore;

/** Replaces the story's agent calls with spies after the first render. */
const spyAgent = (create: jest.Mock, send: jest.Mock) => {
  pcore().getGenAIAssistantUtils = () => ({
    createConversationForAgent: create,
    sendMessageForAgent: send
  });
};

const welcomeText = /could you give me the last name/i;

// Diagnostic logs are checked where it matters and kept out of the test output.
let infoSpy: jest.SpyInstance;
beforeEach(() => {
  infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  setDebugLogs(true);
});
afterEach(() => infoSpy.mockRestore());

const startChat = async () => {
  fireEvent.click(screen.getByRole('button', { name: /chat with volly/i }));
  expect(await screen.findByText(welcomeText)).toBeVisible();
};

const languagePicker = () => screen.getByRole('combobox', { name: 'Language' });

const typeAndSend = (text: string) => {
  const input = screen.getByRole('textbox', { name: 'Message' });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
};

describe('choose screen', () => {
  test('shows the welcome, the language picker beside the label, and both modes; no tracker yet', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    expect(screen.getByText('Welcome to Holiday booking')).toBeVisible();
    expect(await screen.findByRole('img', { name: 'Mountain retreat' })).toBeInTheDocument();
    // The tracker waits for the booking case.
    expect(screen.queryByRole('navigation', { name: 'Progress' })).not.toBeInTheDocument();
    // The picker shares the row with the AI-powered assistant label.
    const row = screen.getByText('AI-powered assistant').closest('.vaa-toolbar') as HTMLElement;
    expect(within(row).getByRole('combobox', { name: 'Language' })).toBeEnabled();
    expect(
      screen.getByText('Volly will guide you through your holiday booking, step by step.')
    ).toBeVisible();
    expect(screen.getByText(/have your conversation saved as a transcript/i)).toBeVisible();
    expect(screen.getByRole('button', { name: /chat with volly/i })).toBeEnabled();
  });

  test.each(['budicon', 'streamline'])(
    'draws the mode icons in a theme that uses the %s icon set',
    iconSet => {
      render(
        <Configuration theme={{ base: { 'icon-set': iconSet } }}>
          <BaseNtCompLibSarvamVoiceAssistant />
        </Configuration>
      );
      ['mic', 'chat', 'polaris-solid'].forEach(name => {
        const icon = document.querySelector(`svg[data-icon-name="${name}"]`);
        expect(icon?.childElementCount).toBeGreaterThan(0);
      });
    }
  );

  test('disables voice when the browser cannot recognise speech', () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    expect(screen.getByRole('button', { name: /speak with volly/i })).toBeDisabled();
    expect(screen.getByText('Voice needs Chrome or Edge')).toBeVisible();
  });

  test('hides the chat choice when chat is not allowed', () => {
    render(<ChatDisabled />);
    expect(screen.queryByRole('button', { name: /chat with volly/i })).not.toBeInTheDocument();
  });

  test('treats the string "false" as chat not allowed', () => {
    render(<BaseNtCompLibSarvamVoiceAssistant {...({ enableChat: 'false' } as object)} />);
    expect(screen.queryByRole('button', { name: /chat with volly/i })).not.toBeInTheDocument();
  });

  test('the slideshow can be paused and hides inactive slides', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    expect(await screen.findAllByRole('img')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Pause slideshow' }));
    expect(screen.getByRole('button', { name: 'Play slideshow' })).toBeVisible();
  });

  test('closes the session and returns to the start screen when the case is resolved', async () => {
    render(<BookingResolves />);
    fireEvent.click(await screen.findByRole('button', { name: /chat with volly/i }));
    const input = await screen.findByRole('textbox', { name: 'Message' });
    fireEvent.change(input, { target: { value: 'Desert Escape for two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    // The case exists: the tracker appears, the heading and images make way, the progress stays.
    expect(await screen.findByRole('navigation', { name: 'Progress' })).toBeVisible();
    expect(screen.queryByText(/Reference:/)).not.toBeInTheDocument();
    expect(screen.queryByText('Welcome to Holiday booking')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getAllByText('Booking complete. Closing…').length).toBeGreaterThan(0);
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeDisabled();
    // After the last message has had time to be read, the start screen returns with a confirmation.
    expect(
      await screen.findByText('Your booking B-1001 is complete', undefined, { timeout: 5000 })
    ).toBeVisible();
    expect(screen.getByText('Welcome to Holiday booking')).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Progress' })).not.toBeInTheDocument();
    // The last message stays readable, and the confirmation takes focus so it is read out.
    expect(screen.getByText('Last message from Volly')).toBeVisible();
    expect(screen.getByText(/which destination would you like to visit\?/i)).toBeVisible();
    expect(
      screen.getByText('Your booking B-1001 is complete').closest('.vaa-notice')
    ).toHaveFocus();
  });

  test('renders with a brand colour', () => {
    render(<CustomBrandColor />);
    expect(screen.getByText('Welcome to Holiday booking')).toBeVisible();
  });

  test('renders without hero images', () => {
    render(<NoHeroImages />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  test('explains a missing agent ID', () => {
    render(<NotConfigured />);
    expect(screen.getByText(/not configured yet/i)).toBeVisible();
    expect(screen.getByRole('button', { name: /chat with volly/i })).toBeDisabled();
  });

  test('explains when GenAI is off', () => {
    render(<GenAIDisabled />);
    expect(screen.getByText(/GenAI is not enabled/i)).toBeVisible();
    expect(screen.getByRole('button', { name: /chat with volly/i })).toBeDisabled();
  });
});

describe('chat conversation', () => {
  test('sends a message, shows the reply and follows the agent markers', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    typeAndSend('I want to book a room');
    expect(screen.getByText('I want to book a room')).toBeVisible();
    expect(await screen.findByText(/which destination would you like to visit\?$/i)).toBeVisible();
    expect(screen.queryByText(/NEEDS_INPUT|capturedFields/)).not.toBeInTheDocument();
    const steps = within(screen.getByRole('navigation', { name: 'Progress' })).getAllByRole(
      'listitem'
    );
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('Desert Escape')).toBeVisible();
    expect(screen.getByText('Number of travelers')).toBeVisible();
    expect(screen.queryByText('Check in date')).not.toBeInTheDocument();
    expect(screen.getByText(/Reply with a destination/)).toBeVisible();
  });

  test('the tracker follows currentStep through every flow action', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const names = ['Package', 'Destination', 'Dates', 'Stay', 'Confirm'];
    for (const [index, currentStep] of names.entries()) {
      const message = `Now on ${currentStep}.`;
      spyAgent(
        jest.fn(),
        jest.fn(() =>
          Promise.resolve({
            data: {
              response: JSON.stringify({
                message,
                currentStep,
                caseId: 'B-1001',
                capturedFields: {}
              })
            }
          })
        )
      );
      typeAndSend(`Answer ${index}`);
      // eslint-disable-next-line no-await-in-loop
      await screen.findByText(message);
      const steps = within(screen.getByRole('navigation', { name: 'Progress' })).getAllByRole(
        'listitem'
      );
      expect(steps[index]).toHaveAttribute('aria-current', 'step');
      expect(steps.filter(step => step.className.includes('vaa-step--done'))).toHaveLength(index);
    }
  });

  /** A reply for case B-1001 with the given currentStep (blank by default). */
  const replyWithStep = (message: string, currentStep = '') => ({
    data: {
      response: JSON.stringify({ message, currentStep, caseId: 'B-1001', capturedFields: {} })
    }
  });
  const trackerSteps = () =>
    within(screen.getByRole('navigation', { name: 'Progress' })).getAllByRole('listitem');

  test('calls the step data page after every reply and its answer wins', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const lookup = jest.fn(() => Promise.resolve({ CurrentStep: 'Confirm' }));
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    typeAndSend('Desert Escape please');
    await screen.findByText(/which destination/i);
    await waitFor(() => expect(trackerSteps()[4]).toHaveAttribute('aria-current', 'step'));
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(replyWithStep('Second reply', 'Dates')))
    );
    typeAndSend('Next');
    await screen.findByText('Second reply');
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
  });

  test('shows the captured fields from the step data page in place of the agent details', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const lookup = jest.fn(() =>
      Promise.resolve({
        CurrentStep: 'Destination',
        CapturedFields: [
          { pyName: 'Package', pyValue: 'Lakeside Harvest Break' },
          { pyName: 'Destination', pyValue: '' },
          { Label: 'Travellers', Value: 2 }
        ]
      })
    );
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    typeAndSend('Desert Escape please');
    expect(
      await screen.findByText('Lakeside Harvest Break', { selector: 'dd *, dd' })
    ).toBeVisible();
    expect(screen.getByText('Travellers')).toBeVisible();
    expect(screen.queryByText('Desert Escape', { selector: 'dd *, dd' })).not.toBeInTheDocument();
    expect(screen.queryByText('Destination', { selector: 'dt *, dt' })).not.toBeInTheDocument();
  });

  test('keeps the details shown when a later reply is plain text and the case sends no fields', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const lookup = jest.fn(() => Promise.resolve({ CurrentStep: 'Destination' }));
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    typeAndSend('Desert Escape please');
    expect(await screen.findByText('Desert Escape', { selector: 'dd *, dd' })).toBeVisible();
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve({ data: { response: 'Which destination would you like?' } }))
    );
    typeAndSend('Next');
    await screen.findByText('Which destination would you like?');
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Desert Escape', { selector: 'dd *, dd' })).toBeVisible();
  });

  test('keeps the full case ID when the agent shortens it, so the details stay', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const lookup = jest.fn((_name: string, _context: string, parameters: { CaseID: string }) =>
      Promise.resolve(
        parameters.CaseID === 'MYORG-MYAPP-WORK B-9'
          ? {
              CurrentStep: 'Destination',
              CaseStatus: 'New',
              CapturedFields: [{ pyName: 'Package', pyValue: 'City Lights Weekend' }]
            }
          : { CapturedFields: [] }
      )
    );
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    const reply = (message: string, caseId: string) =>
      Promise.resolve({ data: { response: JSON.stringify({ message, caseId }) } });
    spyAgent(
      jest.fn(),
      jest.fn(() => reply('Which destination?', 'MYORG-MYAPP-WORK B-9'))
    );
    typeAndSend('City Lights Weekend');
    expect(await screen.findByText('City Lights Weekend', { selector: 'dd *, dd' })).toBeVisible();
    spyAgent(
      jest.fn(),
      jest.fn(() => reply('Noted. Anything else?', 'B-9'))
    );
    typeAndSend('Lisbon');
    await screen.findByText('Noted. Anything else?');
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
    expect(lookup).toHaveBeenLastCalledWith(
      'D_BookingCurrentStep',
      'app/primary_1',
      { CaseID: 'MYORG-MYAPP-WORK B-9' },
      { invalidateCache: true }
    );
    expect(screen.getByText('City Lights Weekend', { selector: 'dd *, dd' })).toBeVisible();
  });

  test('ignores a step lookup that does not find the case instead of clearing the details', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const lookup = jest
      .fn()
      .mockResolvedValueOnce({
        CurrentStep: 'Destination',
        CapturedFields: [{ pyName: 'Package', pyValue: 'City Lights Weekend' }]
      })
      .mockResolvedValue({ CapturedFields: [] });
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    typeAndSend('City Lights Weekend');
    expect(await screen.findByText('City Lights Weekend', { selector: 'dd *, dd' })).toBeVisible();
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(replyWithStep('Next?', 'Dates')))
    );
    typeAndSend('Lisbon');
    await screen.findByText('Next?');
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
    expect(screen.getByText('City Lights Weekend', { selector: 'dd *, dd' })).toBeVisible();
    expect(screen.queryByText('No details saved yet')).not.toBeInTheDocument();
  });

  test('asks the step data page when currentStep is blank', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const lookup = jest.fn(() => Promise.resolve({ data: { CurrentStep: 'Dates' } }));
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(replyWithStep('When would you like to travel?')))
    );
    typeAndSend('Scottsdale');
    await screen.findByText('When would you like to travel?');
    await waitFor(() => expect(trackerSteps()[2]).toHaveAttribute('aria-current', 'step'));
    expect(lookup).toHaveBeenCalledWith(
      'D_BookingCurrentStep',
      'app/primary_1',
      { CaseID: 'B-1001' },
      { invalidateCache: true }
    );
  });

  test('only the latest step lookup counts', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const resolvers: ((value: unknown) => void)[] = [];
    pcore().getDataPageUtils = () => ({
      getPageDataAsync: jest.fn(
        () =>
          new Promise(resolve => {
            resolvers.push(resolve);
          })
      )
    });
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(replyWithStep('First reply')))
    );
    typeAndSend('One');
    await screen.findByText('First reply');
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(replyWithStep('Second reply', 'Stay')))
    );
    typeAndSend('Two');
    await screen.findByText('Second reply');
    expect(resolvers).toHaveLength(2);
    await act(async () => resolvers[0]({ CurrentStep: 'Package' }));
    expect(trackerSteps()[3]).toHaveAttribute('aria-current', 'step');
    await act(async () => resolvers[1]({ CurrentStep: 'Confirm' }));
    expect(trackerSteps()[4]).toHaveAttribute('aria-current', 'step');
  });

  test('finds the case ID outside the message JSON and logs each reply', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const lookup = jest.fn(() => Promise.resolve({ CurrentStep: 'Dates' }));
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    const reply = {
      data: {
        response: JSON.stringify({
          message: 'Booked the package.',
          currentStep: '',
          caseId: '',
          capturedFields: {}
        }),
        toolResults: [
          { name: 'CreateCase', output: { pzInsKey: 'MYORG-MYAPP-WORK-BOOKING B-2002' } }
        ]
      }
    };
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(reply))
    );
    typeAndSend('Desert Escape');
    await screen.findByText('Booked the package.');
    await waitFor(() =>
      expect(lookup).toHaveBeenCalledWith(
        'D_BookingCurrentStep',
        'app/primary_1',
        { CaseID: 'MYORG-MYAPP-WORK-BOOKING B-2002' },
        { invalidateCache: true }
      )
    );
    const labels = infoSpy.mock.calls.map(call => call[0]);
    expect(labels).toEqual(
      expect.arrayContaining([
        '[VoiceAgent] Sending to agent',
        '[VoiceAgent] Agent reply received',
        '[VoiceAgent] Reply understood as',
        '[VoiceAgent] Step lookup: calling D_BookingCurrentStep'
      ])
    );
    await waitFor(() =>
      expect(infoSpy.mock.calls.map(call => call[0])).toContain(
        '[VoiceAgent] Step lookup: D_BookingCurrentStep responded'
      )
    );
  });

  test('shows the captured details as soon as the agent captures them, even before a case exists', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    expect(screen.queryByText('Desert Escape')).not.toBeInTheDocument();
    spyAgent(
      jest.fn(),
      jest.fn(() =>
        Promise.resolve({
          data: {
            response: JSON.stringify({
              message: 'Great choice. Where to?',
              capturedFields: { Package: 'Desert Escape', ContactName: '' }
            })
          }
        })
      )
    );
    typeAndSend('Desert Escape');
    await screen.findByText('Great choice. Where to?');
    // The details head the block: icon and heading, the language badge at the far end of that row, and
    // the language banner below it; no step line (the tracker shows it).
    const headRow = screen
      .getByRole('heading', { name: 'Details saved so far' })
      .closest('.vaa-progress-head') as HTMLElement;
    expect(headRow.querySelector('svg[data-icon-name="clipboard-check"]')).toBeInTheDocument();
    expect(within(headRow).getByText('English')).toBeVisible();
    // The language note is the heading's subtext, like the status under the conversation title.
    expect(within(headRow).getByText('End the conversation to change the language')).toBeVisible();
    expect(screen.queryByText('Your progress')).not.toBeInTheDocument();
    expect(screen.queryByText(/Current step/)).not.toBeInTheDocument();
    expect(screen.getByText('Desert Escape', { selector: 'dd *, dd' })).toBeVisible();
    // No case yet: the heading and images stay above the progress.
    expect(screen.getByText('Welcome to Holiday booking')).toBeVisible();
  });

  test('shows the details saved so far even when the steps data page gives no steps', async () => {
    renderWithPCore(fake => {
      fake.getDataPageUtils = () => ({
        getDataAsync: jest.fn(() => Promise.resolve({ data: [] })),
        getPageDataAsync: jest.fn(() => Promise.resolve({}))
      });
    });
    await startChat();
    expect(screen.getByText('No details saved yet')).toBeVisible();
    typeAndSend('Desert Escape for two');
    expect(await screen.findByText('Desert Escape', { selector: 'dd *, dd' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Details saved so far' })).toBeVisible();
    expect(screen.queryByText('No details saved yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Progress' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Current step/)).not.toBeInTheDocument();
  });

  test('the tracker and the heading wait until the agent creates the case', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    expect(screen.getByText('Welcome to Holiday booking')).toBeVisible();
    // Only the saved-details block shows once the chat begins, empty for now.
    expect(screen.getByRole('heading', { name: 'Details saved so far' })).toBeVisible();
    expect(screen.getByText('No details saved yet')).toBeVisible();
    expect(screen.queryByText('Your progress')).not.toBeInTheDocument();
    expect(screen.getByText('AI-powered assistant')).toBeVisible();
    spyAgent(
      jest.fn(),
      jest.fn(() =>
        Promise.resolve({
          data: { response: JSON.stringify({ message: 'Which package?', currentStep: 'Package' }) }
        })
      )
    );
    typeAndSend('I want a holiday');
    await screen.findByText('Which package?');
    expect(screen.queryByRole('navigation', { name: 'Progress' })).not.toBeInTheDocument();
    expect(screen.getByText('Welcome to Holiday booking')).toBeVisible();
    const input = screen.getByRole('textbox', { name: 'Message' });
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(replyWithStep('Case created. Which package?', 'Package')))
    );
    typeAndSend('Go ahead');
    await screen.findByText('Case created. Which package?');
    expect(trackerSteps()).toHaveLength(5);
    expect(trackerSteps()[0]).toHaveAttribute('aria-current', 'step');
    // The picker has made way for the language banner in the progress block.
    expect(screen.queryByRole('combobox', { name: 'Language' })).not.toBeInTheDocument();
    expect(screen.getByText('End the conversation to change the language')).toBeVisible();
    expect(screen.queryByText(/Current step/)).not.toBeInTheDocument();
    // The pill, heading and images make way, while the conversation (and its input) stays in place.
    expect(screen.queryByText('Welcome to Holiday booking')).not.toBeInTheDocument();
    expect(screen.queryByText('AI-powered assistant')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBe(input);
    expect(screen.getByText('Which package?')).toBeVisible();
  });

  test('logs why the step lookup is skipped before a case exists', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    expect(infoSpy.mock.calls.map(call => call[0])).toContain(
      '[VoiceAgent] Step lookup skipped: no case ID received from the agent yet'
    );
  });

  test('a failed step lookup keeps the tracker quietly', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    pcore().getDataPageUtils = () => ({
      getPageDataAsync: jest.fn(() => Promise.reject(new Error('no access')))
    });
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(replyWithStep('Anything else?')))
    );
    typeAndSend('Hi');
    await screen.findByText('Anything else?');
    trackerSteps().forEach(step => expect(step).not.toHaveAttribute('aria-current'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/could not be reached/i)).not.toBeInTheDocument();
  });

  test('no step lookup before the agent reports a case', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const lookup = jest.fn(() => Promise.resolve({ CurrentStep: 'Stay' }));
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(formattedReply))
    );
    typeAndSend('Hello');
    await screen.findByText('holiday package');
    expect(lookup).not.toHaveBeenCalled();
  });

  test('no step lookup when the data page setting is blank', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant {...({ stepDataPage: '' } as object)} />);
    await startChat();
    const lookup = jest.fn(() => Promise.resolve({ CurrentStep: 'Stay' }));
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(replyWithStep('No step here')))
    );
    typeAndSend('Hello');
    await screen.findByText('No step here');
    expect(lookup).not.toHaveBeenCalled();
  });

  test('renders formatting in an agent message', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve(formattedReply))
    );
    typeAndSend('Hi');
    expect(await screen.findByText('holiday package')).toContainHTML(
      '<strong>holiday package</strong>'
    );
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual(
      expect.arrayContaining(['a package', 'a destination', 'your dates and travellers'])
    );
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument();
  });

  test('sends once on a double submit', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const send = jest.fn(() => Promise.resolve(agentReply));
    spyAgent(jest.fn(), send);
    typeAndSend('First');
    typeAndSend('Second');
    await screen.findByText(/which destination/i);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('a failed send offers Retry without repeating the message', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    const send = jest.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(agentReply);
    spyAgent(jest.fn(), send);
    typeAndSend('Hello');
    expect(await screen.findByText('The assistant could not be reached.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/which destination/i)).toBeVisible();
    expect(screen.getAllByText('Hello')).toHaveLength(1);
    expect(send).toHaveBeenLastCalledWith(
      'MYORG-MYAPP-UIPAGES!BOOKINGAGENT',
      'CON-1001',
      'Hello',
      'app/primary_1',
      [],
      expect.objectContaining({ enableStreaming: false })
    );
  });

  test('an empty reply shows an error', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    spyAgent(
      jest.fn(),
      jest.fn(() => Promise.resolve({ data: {} }))
    );
    typeAndSend('Hello');
    expect(await screen.findByText('The assistant sent an empty reply.')).toBeVisible();
  });

  test('ending the conversation returns to the choice screen', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    fireEvent.click(screen.getByRole('button', { name: 'End conversation' }));
    expect(screen.getByRole('button', { name: /chat with volly/i })).toBeVisible();
    expect(screen.queryByText(welcomeText)).not.toBeInTheDocument();
  });

  test('a reply from an ended session does not unlock the next session', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    let resolveOld: (value: unknown) => void = () => undefined;
    spyAgent(
      jest.fn(),
      jest.fn(
        () =>
          new Promise(resolve => {
            resolveOld = resolve;
          })
      )
    );
    typeAndSend('Old question');
    fireEvent.click(screen.getByRole('button', { name: 'End conversation' }));
    let resolveCreate: (value: unknown) => void = () => undefined;
    const send = jest.fn(() => Promise.resolve(agentReply));
    spyAgent(
      jest.fn(
        () =>
          new Promise(resolve => {
            resolveCreate = resolve;
          })
      ),
      send
    );
    fireEvent.click(screen.getByRole('button', { name: /chat with volly/i }));
    await act(async () => resolveOld(agentReply));
    typeAndSend('Too early');
    expect(send).not.toHaveBeenCalled();
    await act(async () => resolveCreate({ data: { ID: 'CON-3', response: 'New session' } }));
    expect(screen.getByText('New session')).toBeVisible();
    expect(screen.queryByText(/which destination/i)).not.toBeInTheDocument();
  });

  test('moves focus to the input on start and back to the choices on end', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'End conversation' }));
    expect(screen.getByRole('button', { name: /chat with volly/i })).toHaveFocus();
  });

  test('ignores a reply that arrives after unmount', async () => {
    const { unmount } = render(<BaseNtCompLibSarvamVoiceAssistant />);
    await startChat();
    let resolveReply: (value: unknown) => void = () => undefined;
    spyAgent(
      jest.fn(),
      jest.fn(
        () =>
          new Promise(resolve => {
            resolveReply = resolve;
          })
      )
    );
    typeAndSend('Hello');
    unmount();
    await act(async () => resolveReply(agentReply));
    expect(screen.queryByText(/which destination/i)).not.toBeInTheDocument();
  });
});

/** The stream an agent sent when it created a case (metadata events shortened). */
const capturedStream = [
  'event:metadata',
  'data: {"x-genai-assistant-request-total-time-ms":"1104.14"}',
  '',
  'event: toolCallStart',
  'data: {"toolType":"CREATE_CASE","toolName":"pxCreateCaseWithAssignmentDetails","displayMetadata":{"casetype":{"ID":"MYORG-MYAPP-Work-Booking","label":"Booking"}}}',
  '',
  'event: toolCallEnd',
  'data: {"toolType":"CREATE_CASE","toolName":"pxCreateCaseWithAssignmentDetails","displayMetadata":{"casetype":{"ID":"MYORG-MYAPP-Work-Booking","label":"Booking"},"case":{"ID":"MYORG-MYAPP-WORK B-3015","label":"Booking"}},"output":{"status":"SUCCESS"}}',
  '',
  'event:message',
  'data: {"content":"Great,"}',
  '',
  'event:message',
  'data: {"content":" let\\u0027s get started. Which package would you like?"}',
  '',
  'event:metadata',
  'data: {"x-genai-assistant-request-total-time-ms":"1407.25"}',
  '',
  '{"aiGuidedQuestions":[],"response":"Great, let\'s get your vacation started. Which package would you like?","toolsNeedConfirmation":[],"messageID":"MSG-1440"}'
].join('\n');

const getPConnect = () => ({
  getContextName: () => 'app/primary_1',
  getLocalizationService: () => ({ getLocalizedText: (value: string) => value })
});

/** Installs the story's fake PCore, lets the test change it, then renders the component with those fakes. */
const renderWithPCore = (change: (fake: FakePCore) => void, props: object = {}) => {
  render(<BaseNtCompLibSarvamVoiceAssistant />);
  cleanup();
  change(pcore());
  const allProps = { ...configProps, getPConnect, ...props } as unknown as Parameters<
    typeof NtCompLibSarvamVoiceAssistant
  >[0];
  return render(<NtCompLibSarvamVoiceAssistant {...allProps} />);
};

describe('self-service portal chrome', () => {
  /** Stand-in for the portal markup around the component. */
  const addPortal = () => {
    const portal = document.createElement('div');
    portal.innerHTML = `
      <app-root>
        <header>
          <button aria-label="Account - Anonymous User">Account</button>
          <button aria-label="Help">Help</button>
        </header>
        <main>
          <header data-testid="portal-header">Portal header</header>
          <div>
            <header data-testid="nested-header">
              <div data-testid=":summary-item:">Summary</div>
              <div data-testid="other-item">Other</div>
            </header>
          </div>
          <section><header data-testid="card-header">Card header</header></section>
          <div data-testid=":summary-item:" id="summary-outside">Not in a header</div>
        </main>
      </app-root>`;
    document.body.appendChild(portal);
    return portal;
  };

  test('adds the hiding style only when the option is on, and removes it with the component', () => {
    const { unmount, rerender } = render(<BaseNtCompLibSarvamVoiceAssistant />);
    expect(screen.queryByTestId('hide-portal-chrome')).not.toBeInTheDocument();
    rerender(<BaseNtCompLibSarvamVoiceAssistant hidePortalChrome />);
    expect(screen.getByTestId('hide-portal-chrome')).toBeInTheDocument();
    rerender(<BaseNtCompLibSarvamVoiceAssistant {...({ hidePortalChrome: 'true' } as object)} />);
    expect(screen.getByTestId('hide-portal-chrome')).toBeInTheDocument();
    unmount();
    expect(screen.queryByTestId('hide-portal-chrome')).not.toBeInTheDocument();
  });

  test('the hiding style hides the portal header and the anonymous account button, and only those', () => {
    // The real stylesheet, as styled-components writes it, applied to the stand-in portal.
    const sheet = new ServerStyleSheet();
    render(sheet.collectStyles(<RealHidePortalChrome />));
    const style = document.createElement('style');
    style.textContent = sheet.getStyleTags().replace(/<[^>]+>/g, '');
    sheet.seal();
    const portal = addPortal();
    // Found by attribute: a hidden element has no accessible name to search by.
    const account = () =>
      portal.querySelector('button[aria-label="Account - Anonymous User"]') as HTMLElement;
    expect(screen.getByTestId('portal-header')).toBeVisible();
    expect(account()).toBeVisible();
    document.head.appendChild(style);
    expect(screen.getByTestId('portal-header')).not.toBeVisible();
    expect(account()).not.toBeVisible();
    expect(screen.getByTestId('card-header')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Help' })).toBeVisible();
    // The summary item heading a header in main goes; the rest of that header, and summary items
    // elsewhere, stay.
    expect(
      portal.querySelector('[data-testid="nested-header"] > [data-testid=":summary-item:"]')
    ).not.toBeVisible();
    expect(screen.getByTestId('other-item')).toBeVisible();
    expect(portal.querySelector('#summary-outside')).toBeVisible();
    style.remove();
    portal.remove();
  });
});

describe('conversation language', () => {
  const agentCalls = () => {
    const send = jest.fn(() => Promise.resolve(agentReply));
    const create = jest.fn(() =>
      Promise.resolve({
        data: { ID: 'CON-9', welcomeMessage: 'Hi there! Where would you like to go?' }
      })
    );
    spyAgent(create, send);
    return send;
  };

  test('offers English, Hindi and Telugu with English selected', () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    expect(languagePicker()).toHaveValue('en-IN');
    expect(languagePicker()).toBeEnabled();
    expect(
      within(languagePicker())
        .getAllByRole('option')
        .map(option => option.textContent)
    ).toEqual(['English', 'हिन्दी (Hindi)', 'తెలుగు (Telugu)']);
  });

  test('the Default language setting picks the starting language', () => {
    render(<BaseNtCompLibSarvamVoiceAssistant speechLanguage='te-IN' />);
    expect(languagePicker()).toHaveValue('te-IN');
  });

  test('English keeps the agent greeting and asks the agent for English replies', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    const send = agentCalls();
    fireEvent.click(screen.getByRole('button', { name: /chat with volly/i }));
    expect(await screen.findByText('Hi there! Where would you like to go?')).toBeVisible();
    expect(send).not.toHaveBeenCalled();
    typeAndSend('Goa');
    await screen.findByText(/which destination/i);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      'MYORG-MYAPP-UIPAGES!BOOKINGAGENT',
      'CON-9',
      'Goa',
      'app/primary_1',
      [],
      {
        enableStreaming: false,
        additionalInstruction: agentLanguageInstruction(findLanguage('en-IN'))
      }
    );
  });

  test('Hindi asks the agent for its greeting in Hindi; the picker locks until the end', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    const send = agentCalls();
    send.mockImplementationOnce(() =>
      Promise.resolve({ data: { response: 'नमस्ते! आप कहाँ जाना चाहेंगे?' } } as never)
    );
    fireEvent.change(languagePicker(), { target: { value: 'hi-IN' } });
    fireEvent.click(screen.getByRole('button', { name: /chat with volly/i }));
    expect(await screen.findByText('नमस्ते! आप कहाँ जाना चाहेंगे?')).toBeVisible();
    // The hidden request carries the configured greeting and the language, and is not shown.
    expect(send).toHaveBeenNthCalledWith(
      1,
      'MYORG-MYAPP-UIPAGES!BOOKINGAGENT',
      'CON-9',
      'Hello',
      'app/primary_1',
      [],
      {
        enableStreaming: false,
        additionalInstruction: agentGreetingInstruction(
          findLanguage('hi-IN'),
          'Hi there! Where would you like to go?'
        )
      }
    );
    expect(screen.queryByText('Hello')).not.toBeInTheDocument();
    expect(screen.queryByText('Hi there! Where would you like to go?')).not.toBeInTheDocument();
    // During the conversation the picker gives way to a banner beside the progress heading.
    expect(screen.queryByRole('combobox', { name: 'Language' })).not.toBeInTheDocument();
    const headRow = screen
      .getByRole('heading', { name: 'Details saved so far' })
      .closest('.vaa-progress-head') as HTMLElement;
    expect(within(headRow).getByText('हिन्दी (Hindi)')).toBeVisible();
    expect(screen.getByText('End the conversation to change the language')).toBeVisible();
    expect(screen.getByRole('log', { name: 'Conversation' }).closest('[lang]')).toHaveAttribute(
      'lang',
      'hi-IN'
    );

    typeAndSend('गोवा');
    await screen.findByText(/which destination/i);
    expect(send).toHaveBeenCalledWith(
      'MYORG-MYAPP-UIPAGES!BOOKINGAGENT',
      'CON-9',
      'गोवा',
      'app/primary_1',
      [],
      expect.objectContaining({
        additionalInstruction: expect.stringContaining('converse in Hindi (hi-IN)')
      })
    );

    fireEvent.click(screen.getByRole('button', { name: 'End conversation' }));
    expect(languagePicker()).toBeEnabled();
    expect(languagePicker()).toHaveValue('hi-IN');
    expect(screen.queryByText(/End the conversation/)).not.toBeInTheDocument();
  });

  test('uses the built-in greeting when the agent cannot give its own in the language', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    const send = agentCalls();
    send.mockImplementationOnce(() => Promise.reject(new Error('agent busy')));
    fireEvent.change(languagePicker(), { target: { value: 'te-IN' } });
    fireEvent.click(screen.getByRole('button', { name: /chat with volly/i }));
    expect(await screen.findByText(/హాలిడే బుకింగ్‌కు స్వాగతం. నేను Volly./)).toBeVisible();
    expect(screen.queryByText('The assistant could not be reached.')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeEnabled();
  });

  test('finds a language by code and falls back to English', () => {
    expect(LANGUAGES.map(language => language.code)).toEqual(['en-IN', 'hi-IN', 'te-IN']);
    expect(findLanguage('TE-in').name).toBe('Telugu');
    expect(findLanguage(' hi-IN ').name).toBe('Hindi');
    expect(findLanguage('fr-FR').code).toBe('en-IN');
    expect(findLanguage('').code).toBe('en-IN');
    const instruction = agentLanguageInstruction(findLanguage('te-IN'));
    expect(instruction).toContain('Telugu (te-IN)');
    expect(instruction).toMatch(/currentStep, status, caseId and missingFields.*in English/);
    const greeting = agentGreetingInstruction(findLanguage('hi-IN'), 'Hello there!');
    expect(greeting).toContain('Hindi (hi-IN)');
    expect(greeting).toContain('translated into Hindi, and nothing else: "Hello there!"');
    expect(greeting).toContain('Do not start a booking');
  });
});

describe('hero images from binary file rules', () => {
  const heroImages =
    'WEBWB!BEACH!PNG|Beach|Sun,WEBWB!BROKEN!PNG|Broken,https://a.test/city.jpg|City';

  test('resolves each key through the asset loader and keeps the authored order', async () => {
    const getSvcImageUrl = jest.fn((key: string) =>
      key === 'WEBWB!BROKEN!PNG'
        ? Promise.reject(new Error('not found'))
        : Promise.resolve('blob:https://pega.test/beach')
    );
    const { container } = renderWithPCore(
      fake => {
        fake.getAssetLoader = () => ({ getSvcImageUrl });
      },
      { heroImages }
    );
    expect(await screen.findByRole('img', { name: 'Beach' })).toHaveAttribute(
      'src',
      'blob:https://pega.test/beach'
    );
    // The broken key is left out; the inactive City slide follows Beach.
    expect([...container.querySelectorAll('img')].map(image => image.getAttribute('src'))).toEqual([
      'blob:https://pega.test/beach',
      'https://a.test/city.jpg'
    ]);
    expect(getSvcImageUrl.mock.calls.map(call => call[0])).toEqual([
      'WEBWB!BEACH!PNG',
      'WEBWB!BROKEN!PNG'
    ]);
    expect(infoSpy.mock.calls.map(call => call[0])).toContain(
      '[VoiceAgent] Hero image skipped: could not be loaded'
    );
  });

  test('makes an object URL for a Blob and revokes it on unmount', async () => {
    const createObjectURL = jest.fn(() => 'blob:made-here');
    const revokeObjectURL = jest.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const { unmount } = renderWithPCore(
      fake => {
        fake.getAssetLoader = () => ({
          getSvcImageUrl: jest.fn(() => Promise.resolve(new Blob(['png'])))
        });
      },
      { heroImages: 'WEBWB!BEACH!PNG|Beach' }
    );
    expect(await screen.findByRole('img', { name: 'Beach' })).toHaveAttribute(
      'src',
      'blob:made-here'
    );
    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:made-here');
  });

  test('drops an answer that is not an image address', async () => {
    renderWithPCore(
      fake => {
        fake.getAssetLoader = () => ({
          getSvcImageUrl: jest.fn(() => Promise.resolve('javascript:alert(1)'))
        });
      },
      { heroImages: 'WEBWB!BEACH!PNG|Beach' }
    );
    await act(async () => {});
    expect(screen.queryByRole('img', { name: 'Beach' })).not.toBeInTheDocument();
  });
});

describe('steps data page', () => {
  /** Renders with a steps data page that answers with the given promise. */
  const renderWithSteps = (answer: Promise<unknown>, props: object = {}) => {
    const getDataAsync = jest.fn(() => answer);
    renderWithPCore(fake => {
      fake.getDataPageUtils = () => ({
        getDataAsync,
        getPageDataAsync: jest.fn(() => Promise.resolve({}))
      });
    }, props);
    return getDataAsync;
  };
  /** Starts a chat and lets the agent create the case, which shows the tracker. */
  const labels = async () => {
    await startChat();
    typeAndSend('Desert Escape');
    return within(await screen.findByRole('navigation', { name: 'Progress' }))
      .getAllByRole('listitem')
      .map(step => step.textContent);
  };

  test('loads the tracker steps from the data page in order', async () => {
    const getDataAsync = renderWithSteps(
      Promise.resolve({
        data: [{ StepName: 'Trip' }, { pyLabel: 'Travellers' }, { StepName: 'Pay' }]
      })
    );
    expect(await labels()).toEqual(['1Trip', '2Travellers', '3Pay']);
    expect(getDataAsync).toHaveBeenCalledWith('D_BookingSteps', 'app/primary_1');
  });

  test('drops repeated step names', async () => {
    renderWithSteps(
      Promise.resolve({ data: [{ StepName: 'Trip' }, { StepName: 'Trip' }, { StepName: 'Pay' }] })
    );
    expect(await labels()).toEqual(['1Trip', '2Pay']);
  });

  /** Lets pending promises settle, then checks that no tracker is shown. */
  const expectNoTracker = async () => {
    await act(async () => {});
    expect(screen.queryByRole('navigation', { name: 'Progress' })).not.toBeInTheDocument();
    expect(screen.getByText('Welcome to Holiday booking')).toBeVisible();
  };

  test('hides the tracker quietly when the data page fails or is empty', async () => {
    renderWithSteps(Promise.reject(new Error('no access')));
    await expectNoTracker();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(infoSpy.mock.calls.map(call => call[0])).toContain(
      '[VoiceAgent] Steps not loaded: data page failed, so the tracker is hidden'
    );
    cleanup();
    renderWithSteps(Promise.resolve({ data: [] }));
    await expectNoTracker();
  });

  test('hides the tracker without a call when the setting is blank', async () => {
    const getDataAsync = renderWithSteps(Promise.resolve({ data: [{ StepName: 'Ignored' }] }), {
      stepsDataPage: ''
    });
    await expectNoTracker();
    expect(getDataAsync).not.toHaveBeenCalled();
  });
});

describe('streamed agent replies', () => {
  const streamingConversation = {
    data: {
      ID: 'CON-9',
      response: 'Hello!',
      supportedCapabilities: { stream: { isEnabled: true } }
    }
  };

  const startStreamingChat = async (send: jest.Mock) => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    const lookup = jest.fn(() => Promise.resolve({ CurrentStep: 'Package' }));
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    spyAgent(
      jest.fn(() => Promise.resolve(streamingConversation)),
      send
    );
    fireEvent.click(screen.getByRole('button', { name: /chat with volly/i }));
    await screen.findByText('Hello!');
    return lookup;
  };

  test('asks for streaming and takes the case ID from the tool events', async () => {
    const send = jest.fn(() => Promise.resolve({ data: capturedStream }));
    const lookup = await startStreamingChat(send);
    typeAndSend('I want to book a vacation');
    expect(await screen.findByText(/Great, let's get your vacation started/)).toBeVisible();
    expect(send).toHaveBeenCalledWith(
      'MYORG-MYAPP-UIPAGES!BOOKINGAGENT',
      'CON-9',
      'I want to book a vacation',
      'app/primary_1',
      [],
      expect.objectContaining({ enableStreaming: true })
    );
    await waitFor(() =>
      expect(lookup).toHaveBeenCalledWith(
        'D_BookingCurrentStep',
        'app/primary_1',
        { CaseID: 'MYORG-MYAPP-WORK B-3015' },
        { invalidateCache: true }
      )
    );
  });

  test('reads a ReadableStream that splits events across chunks', async () => {
    const chunks = [
      capturedStream.slice(0, 200),
      capturedStream.slice(200, 520),
      capturedStream.slice(520)
    ];
    const stream = {
      getReader: () => ({
        read: () =>
          Promise.resolve(chunks.length ? { done: false, value: chunks.shift() } : { done: true })
      })
    };
    const send = jest.fn(() => Promise.resolve({ data: stream }));
    const lookup = await startStreamingChat(send);
    typeAndSend('Book please');
    expect(await screen.findByText(/Great, let's get your vacation started/)).toBeVisible();
    await waitFor(() =>
      expect(lookup).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { CaseID: 'MYORG-MYAPP-WORK B-3015' },
        expect.anything()
      )
    );
  });

  test('keeps the case ID for replies whose stream has no tool events', async () => {
    const later =
      'event:message\ndata: {"content":"Which dates?"}\n\n{"response":"Which dates suit you?","messageID":"MSG-2"}';
    const send = jest
      .fn()
      .mockResolvedValueOnce({ data: capturedStream })
      .mockResolvedValueOnce({ data: later });
    const lookup = await startStreamingChat(send);
    typeAndSend('Book');
    await screen.findByText(/Great, let's get your vacation started/);
    typeAndSend('Mountain Trailhead Retreat');
    expect(await screen.findByText('Which dates suit you?')).toBeVisible();
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
    expect(lookup).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      { CaseID: 'MYORG-MYAPP-WORK B-3015' },
      expect.anything()
    );
  });
});

describe('stream parsing', () => {
  test('parses the captured stream', () => {
    const result = parseAgentStream(capturedStream);
    expect(result.caseID).toBe('MYORG-MYAPP-WORK B-3015');
    expect(result.text).toBe(
      "Great, let's get your vacation started. Which package would you like?"
    );
    expect(result.final?.messageID).toBe('MSG-1440');
    expect(result.events.map(event => event.name)).toEqual([
      'metadata',
      'toolCallStart',
      'toolCallEnd',
      'message',
      'message',
      'metadata'
    ]);
  });

  test('joins the message pieces when no final object arrives', () => {
    const result = parseAgentStream(
      'event:message\ndata: {"content":"Hi"}\n\nevent:message\ndata: {"content":" there"}'
    );
    expect(result.text).toBe('Hi there');
    expect(result.caseID).toBe('');
  });

  test('tells a stream from plain JSON and passes plain replies through', async () => {
    expect(isEventStream(capturedStream)).toBe(true);
    expect(isEventStream('{"response":"Hi"}')).toBe(false);
    await expect(readAgentResponse({ data: { response: 'Plain' } })).resolves.toEqual({
      payload: { response: 'Plain' },
      caseID: '',
      events: []
    });
  });
});

describe('connection errors', () => {
  test('shows Retry when the agent cannot be reached, and retries', async () => {
    render(<AgentUnavailable />);
    fireEvent.click(screen.getByRole('button', { name: /chat with volly/i }));
    expect(await screen.findByText('The assistant could not be reached.')).toBeVisible();
    const create = jest.fn(() =>
      Promise.resolve({ data: { ID: 'CON-2', response: 'Welcome back!' } })
    );
    spyAgent(create, jest.fn());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Welcome back!')).toBeVisible();
    expect(create).toHaveBeenCalledWith('', 'MYORG-MYAPP-UIPAGES!BOOKINGAGENT', 'app/primary_1');
  });
});

describe('voice conversation', () => {
  let recognitions: FakeRecognition[] = [];
  const spoken: string[] = [];
  const rates: number[] = [];

  class FakeRecognition {
    lang = '';

    continuous = true;

    interimResults = false;

    onresult: ((event: unknown) => void) | null = null;

    onerror: ((event: { error: string }) => void) | null = null;

    onend: (() => void) | null = null;

    start = jest.fn();

    abort = jest.fn();

    constructor() {
      recognitions.push(this);
    }

    /** Reports everything heard so far in this recognition session, one result per piece. */
    hear(...pieces: string[]) {
      this.onresult?.({ results: pieces.map(transcript => ({ 0: { transcript } })) });
    }

    /** The browser ends the session by itself. */
    endSession() {
      this.onend?.();
    }
  }

  beforeEach(() => {
    recognitions = [];
    spoken.length = 0;
    rates.length = 0;
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition =
      FakeRecognition;
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance =
      class {
        text: string;

        onend: (() => void) | null = null;

        constructor(text: string) {
          this.text = text;
        }
      };
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [{ name: 'Microsoft Aria Online (Natural)', lang: 'en-US' }],
        cancel: jest.fn(),
        speak: (utterance: { text: string; rate?: number; onend: (() => void) | null }) => {
          if (utterance.text) {
            spoken.push(utterance.text);
            rates.push(utterance.rate ?? 1);
          }
          setTimeout(() => utterance.onend?.(), 0);
        }
      }
    });
  });

  afterEach(() => {
    delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
  });

  /** Starts voice mode and waits until Volly has read the welcome and is listening. */
  const startVoice = async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    fireEvent.click(screen.getByRole('button', { name: /speak with volly/i }));
    expect(await screen.findByText(welcomeText)).toBeVisible();
    await waitFor(() => expect(screen.getAllByText('Listening…').length).toBeGreaterThan(0));
    expect(recognitions).toHaveLength(1);
    const send = jest.fn(() => Promise.resolve(agentReply));
    spyAgent(jest.fn(), send);
    return send;
  };

  test('speaks the welcome slowly, waits 3 seconds of silence, sends and speaks the reply', async () => {
    jest.useFakeTimers();
    const send = await startVoice();
    expect(spoken.join(' ')).toMatch(/I'm Volly, your AI booking assistant\./);
    expect(rates.every(rate => rate === 0.9)).toBe(true);
    expect(screen.getAllByText('Listening…').length).toBeGreaterThan(0);

    act(() => recognitions[0].hear('I want to book'));
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(send).not.toHaveBeenCalled();
    act(() => recognitions[0].hear('I want to book a room'));
    act(() => {
      jest.advanceTimersByTime(2900);
    });
    expect(send).not.toHaveBeenCalled();
    expect(screen.getAllByText(/tap the mic to send now/i).length).toBeGreaterThan(0);
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(send).toHaveBeenCalledWith(
      'MYORG-MYAPP-UIPAGES!BOOKINGAGENT',
      'CON-1001',
      'I want to book a room',
      'app/primary_1',
      [],
      expect.objectContaining({ enableStreaming: false })
    );
    expect(await screen.findByText(/which destination/i)).toBeVisible();
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(spoken.join(' ')).toMatch(/Which destination would you like to visit\?/);
    expect(spoken.join(' ')).not.toMatch(/[{}]|NEEDS_INPUT|Reply with a destination/);
    jest.useRealTimers();
  });

  /** From here the browser voice only finishes a sentence when the test calls the returned functions. */
  const holdSpeech = () => {
    const pending: Array<() => void> = [];
    window.speechSynthesis.speak = ((utterance: { text: string; onend: (() => void) | null }) => {
      spoken.push(utterance.text);
      pending.push(() => utterance.onend?.());
    }) as typeof window.speechSynthesis.speak;
    return pending;
  };
  const caseReply = (message: string) =>
    jest.fn(() =>
      Promise.resolve({
        data: {
          response: JSON.stringify({
            message,
            caseId: 'B-1001',
            currentStep: 'Confirm',
            capturedFields: {}
          })
        }
      })
    );

  test('when the booking completes it stops listening, finishes the last sentence, then returns to the start screen', async () => {
    await startVoice();
    const pending = holdSpeech();
    spyAgent(
      jest.fn(),
      jest.fn(() =>
        Promise.resolve({
          data: {
            response: JSON.stringify({
              message: 'All booked. Have a great trip!',
              status: 'COMPLETED',
              caseId: 'B-1001',
              currentStep: 'Confirm',
              capturedFields: {}
            })
          }
        })
      )
    );
    act(() => recognitions[0].hear('Yes, confirm it'));
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText('All booked. Have a great trip!')).toBeVisible();
    const openedBefore = recognitions.length;
    await waitFor(() =>
      expect(screen.getAllByText('Booking complete. Closing…').length).toBeGreaterThan(0)
    );
    // No new turn is opened while the last sentence is read out, and the session is still open.
    expect(recognitions).toHaveLength(openedBefore);
    expect(screen.getByRole('button', { name: 'Start talking' })).toBeDisabled();
    expect(screen.getByRole('navigation', { name: 'Progress' })).toBeVisible();
    // Finish each sentence as it starts (the voice pauses briefly between sentences).
    await waitFor(
      () => {
        act(() => pending.splice(0).forEach(finish => finish()));
        expect(screen.getByText('Your booking B-1001 is complete')).toBeVisible();
      },
      { timeout: 4000 }
    );
    expect(screen.getByText('Welcome to Holiday booking')).toBeVisible();
    expect(screen.getByRole('button', { name: /speak with volly/i })).toBeVisible();
    expect(recognitions).toHaveLength(openedBefore);
  });

  test('a resolved case status during speech closes the open barge-in turn, then the session', async () => {
    await startVoice();
    const pending = holdSpeech();
    let resolve: (value: unknown) => void = () => undefined;
    const lookup = jest.fn(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    pcore().getDataPageUtils = () => ({ getPageDataAsync: lookup });
    spyAgent(jest.fn(), caseReply('Your stay is booked. Enjoy!'));
    act(() => recognitions[0].hear('Book it'));
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText('Your stay is booked. Enjoy!')).toBeVisible();
    // The barge-in turn is open while the reply is spoken.
    const bargeIn = recognitions[recognitions.length - 1];
    expect(bargeIn.abort).not.toHaveBeenCalled();
    await act(async () => resolve({ CurrentStep: 'Confirm', CaseStatus: 'Resolved-Completed' }));
    expect(bargeIn.abort).toHaveBeenCalled();
    expect(screen.getAllByText('Booking complete. Closing…').length).toBeGreaterThan(0);
    // Talking now does nothing: the turn is closed.
    act(() => bargeIn.hear('wait, one more thing'));
    expect(screen.queryByText('wait, one more thing')).not.toBeInTheDocument();
    await waitFor(
      () => {
        act(() => pending.splice(0).forEach(finish => finish()));
        expect(screen.getByText('Your booking B-1001 is complete')).toBeVisible();
      },
      { timeout: 4000 }
    );
  });

  test('a last reply whose voice never reports the end still closes the session', async () => {
    jest.useFakeTimers();
    await startVoice();
    holdSpeech();
    spyAgent(
      jest.fn(),
      jest.fn(() =>
        Promise.resolve({
          data: {
            response: JSON.stringify({
              message: 'All booked.',
              status: 'COMPLETED',
              caseId: 'B-1001',
              capturedFields: {}
            })
          }
        })
      )
    );
    act(() => recognitions[0].hear('Confirm'));
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
    expect(screen.getByText('All booked.')).toBeVisible();
    expect(screen.getAllByText('Booking complete. Closing…').length).toBeGreaterThan(0);
    await act(async () => {
      jest.advanceTimersByTime(20000);
    });
    expect(screen.getByText('Your booking B-1001 is complete')).toBeVisible();
    jest.useRealTimers();
  });

  test('closing is cancelled cleanly when the widget is removed', async () => {
    jest.useFakeTimers();
    const clear = jest.spyOn(global, 'clearTimeout');
    await startVoice();
    holdSpeech();
    spyAgent(jest.fn(), caseReply('Done.'));
    pcore().getDataPageUtils = () => ({
      getPageDataAsync: jest.fn(() => Promise.resolve({ CaseStatus: 'Resolved-Completed' }))
    });
    act(() => recognitions[0].hear('Confirm'));
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
    expect(screen.getAllByText('Booking complete. Closing…').length).toBeGreaterThan(0);
    const before = clear.mock.calls.length;
    cleanup();
    expect(clear.mock.calls.length).toBeGreaterThan(before);
    expect(() =>
      act(() => {
        jest.advanceTimersByTime(20000);
      })
    ).not.toThrow();
    clear.mockRestore();
    jest.useRealTimers();
  });

  test('keeps listening when the browser ends the session mid-turn', async () => {
    jest.useFakeTimers();
    const send = await startVoice();
    act(() => recognitions[0].hear('I want'));
    act(() => recognitions[0].endSession());
    expect(recognitions).toHaveLength(2);
    act(() => recognitions[1].hear('a room'));
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'I want a room',
      expect.anything(),
      [],
      expect.anything()
    );
    jest.useRealTimers();
  });

  test('tapping the mic sends at once', async () => {
    const send = await startVoice();
    act(() => recognitions[0].hear('Hello there'));
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'Hello there',
      expect.anything(),
      [],
      expect.anything()
    );
    expect(recognitions[0].abort).toHaveBeenCalled();
  });

  /** Starts voice mode with a voice that keeps talking (its end event never arrives) until `speaking` is cleared. */
  const startLongSpeech = async () => {
    const synth = window.speechSynthesis as unknown as {
      speaking: boolean;
      speak: (u: unknown) => void;
      cancel: jest.Mock;
    };
    synth.speaking = true;
    synth.speak = () => undefined;
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    fireEvent.click(screen.getByRole('button', { name: /speak with volly/i }));
    await act(async () => undefined);
    return synth;
  };

  test('waits for the voice to finish, even when the end event is lost, while already listening for interruptions', async () => {
    jest.useFakeTimers();
    const synth = await startLongSpeech();
    await act(async () => {
      jest.advanceTimersByTime(60000);
    });
    expect(recognitions).toHaveLength(1);
    expect(
      screen.getAllByText('Volly is speaking. Start talking any time to interrupt').length
    ).toBeGreaterThan(0);
    // A quiet barge-in session ended by the browser is reopened, not treated as "no speech".
    act(() => recognitions[0].endSession());
    expect(recognitions).toHaveLength(2);
    synth.speaking = false;
    await act(async () => {
      jest.advanceTimersByTime(60000);
    });
    expect(recognitions).toHaveLength(2);
    expect(screen.getAllByText('Listening…').length).toBeGreaterThan(0);
    jest.useRealTimers();
  });

  test('talking over Volly stops the voice at once, ignores the echo and records the user', async () => {
    jest.useFakeTimers();
    const synth = await startLongSpeech();
    const send = jest.fn(() => Promise.resolve(agentReply));
    spyAgent(jest.fn(), send);
    // The microphone picks up Volly's own words first: ignored.
    const cancelsBefore = synth.cancel.mock.calls.length;
    act(() => recognitions[0].hear('your AI booking assistant'));
    expect(synth.cancel.mock.calls.length).toBe(cancelsBefore);
    expect(
      screen.getAllByText('Volly is speaking. Start talking any time to interrupt').length
    ).toBeGreaterThan(0);
    // Then the user talks over it.
    act(() => recognitions[0].hear('your AI booking assistant', 'Sorry, I want Orlando'));
    expect(synth.cancel.mock.calls.length).toBeGreaterThan(cancelsBefore);
    expect(screen.getAllByText(/tap the mic to send now/).length).toBeGreaterThan(0);
    expect(screen.getByText('Sorry, I want Orlando')).toBeVisible();
    expect(infoSpy.mock.calls.map(call => call[0])).toContain(
      '[VoiceAgent] User spoke over the assistant: speech stopped, recording the user'
    );
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'Sorry, I want Orlando',
      expect.anything(),
      [],
      expect.anything()
    );
    jest.useRealTimers();
  });

  test('tapping the mic while Volly speaks keeps the open microphone', async () => {
    await startLongSpeech();
    fireEvent.click(screen.getByRole('button', { name: 'Start talking' }));
    expect(recognitions).toHaveLength(1);
    expect(screen.getAllByText('Listening…').length).toBeGreaterThan(0);
  });

  test('silence stops listening until the microphone is tapped', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    fireEvent.click(screen.getByRole('button', { name: /speak with volly/i }));
    await waitFor(() => expect(screen.getAllByText('Listening…').length).toBeGreaterThan(0));
    act(() => recognitions[0].endSession());
    expect(screen.getAllByText('Tap the microphone to talk').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Start talking' }));
    expect(recognitions).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(recognitions[1].abort).toHaveBeenCalled();
    expect(screen.getAllByText('Tap the microphone to talk').length).toBeGreaterThan(0);
  });

  test('a blocked microphone switches to chat with an explanation', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    fireEvent.click(screen.getByRole('button', { name: /speak with volly/i }));
    await waitFor(() => expect(recognitions).toHaveLength(1));
    act(() => recognitions[0].onerror?.({ error: 'not-allowed' }));
    expect(await screen.findByText(/microphone access was blocked/i)).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeVisible();
  });

  test('switching to chat stops the voice and keeps the transcript', async () => {
    render(<BaseNtCompLibSarvamVoiceAssistant />);
    fireEvent.click(screen.getByRole('button', { name: /speak with volly/i }));
    await screen.findByText(welcomeText);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to chat' }));
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeVisible();
    expect(screen.getByText(welcomeText)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to voice' }));
    expect(screen.getByRole('button', { name: 'Start talking' })).toBeVisible();
  });
});

describe('Sarvam voice (browser-direct)', () => {
  const KEY = 'test-key-123';

  class FakeSocket {
    static CONNECTING = 0;

    static OPEN = 1;

    static CLOSING = 2;

    static CLOSED = 3;

    static all: FakeSocket[] = [];

    readyState = FakeSocket.CONNECTING;

    sent: Record<string, unknown>[] = [];

    onopen: (() => void) | null = null;

    onmessage: ((event: { data: string }) => void) | null = null;

    onerror: (() => void) | null = null;

    onclose: (() => void) | null = null;

    constructor(
      public url: string,
      public protocols: string[]
    ) {
      FakeSocket.all.push(this);
    }

    send(data: string) {
      this.sent.push(JSON.parse(data));
    }

    close() {
      this.readyState = FakeSocket.CLOSED;
    }

    open() {
      this.readyState = FakeSocket.OPEN;
      this.onopen?.();
    }

    receive(message: object) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
  }

  interface FakeSource {
    start: jest.Mock;
    stop: jest.Mock;
    onended: (() => void) | null;
  }
  let sources: FakeSource[] = [];
  const originalSocket = globalThis.WebSocket;

  class FakeAudioContext {
    state = 'running';

    sampleRate = 48000;

    currentTime = 0;

    destination = {};

    createMediaStreamSource = () => ({ connect: jest.fn() });

    createScriptProcessor = () => ({ connect: jest.fn(), onaudioprocess: null });

    createBuffer = (_channels: number, length: number, rate: number) => ({
      duration: length / rate,
      getChannelData: () => new Float32Array(length)
    });

    createBufferSource = () => {
      const source = {
        connect: jest.fn(),
        start: jest.fn(),
        stop: jest.fn(),
        onended: null,
        buffer: null
      };
      sources.push(source);
      return source;
    };

    resume = () => Promise.resolve();

    close = () => Promise.resolve();
  }

  let trackStops: jest.Mock[] = [];
  /** Lets the test decide when the microphone permission prompt is answered. */
  let answerMic: ((stream: unknown) => void) | null = null;
  const tts = () => FakeSocket.all.filter(socket => socket.url.includes('/text-to-speech/ws'));
  const stt = () =>
    FakeSocket.all.filter(socket => socket.url.includes('/speech-to-text-realtime/ws'));
  const pcm = btoa(String.fromCharCode(0, 16, 0, 16));

  beforeEach(() => {
    FakeSocket.all = [];
    sources = [];
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: jest.fn(() => {
          const stop = jest.fn();
          trackStops.push(stop);
          return Promise.resolve({ getTracks: () => [{ stop }] });
        })
      }
    });
    trackStops = [];
    answerMic = null;
  });

  afterEach(() => {
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = originalSocket;
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
    delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
    jest.useRealTimers();
  });

  /** Renders with a config data page that returns the key, starts voice and opens Volly's speech socket. */
  const startSarvamVoice = async (language = '') => {
    const send = jest.fn(() => Promise.resolve(agentReply));
    renderWithPCore(fake => {
      const original = fake.getDataPageUtils();
      fake.getDataPageUtils = () => ({
        ...original,
        // The key only comes back when the component identifies itself with Mode=Component.
        getPageDataAsync: jest.fn(
          (name: string, _context: string, parameters?: { Mode?: string }) =>
            Promise.resolve(
              name === 'D_SarvamConfig' && parameters?.Mode === 'Component'
                ? { APIKey: KEY, Speaker: 'priya' }
                : {}
            )
        )
      });
      fake.getGenAIAssistantUtils = () => ({
        createConversationForAgent: jest.fn(() =>
          Promise.resolve({
            data: { ID: 'CON-7', response: "Hi! I'm Volly, your AI booking assistant. Where to?" }
          })
        ),
        sendMessageForAgent: send
      });
    });
    if (language) fireEvent.change(languagePicker(), { target: { value: language } });
    fireEvent.click(screen.getByRole('button', { name: /speak with/i }));
    await waitFor(() => expect(tts()).toHaveLength(1));
    await act(async () => tts()[0].open());
    return send;
  };

  test('a phantom "Thank you." during speech does not interrupt, but "Option two" does', async () => {
    jest.useFakeTimers();
    const send = await startSarvamVoice();
    const speech = tts()[0];
    act(() => speech.receive({ type: 'audio', data: { audio: pcm } }));
    // Listening is already open while the assistant speaks, so the user can interrupt.
    await waitFor(() => expect(stt()).toHaveLength(1));
    const listening = stt()[0];
    act(() => listening.open());

    // Recognition invents "Thank you." from noise: ignored, the assistant keeps talking, nothing is sent.
    act(() =>
      listening.receive({ event: 'transcript.final', utterance_idx: 0, text: 'Thank you.' })
    );
    await act(async () => undefined);
    expect(send).not.toHaveBeenCalled();
    expect(sources[0].stop).not.toHaveBeenCalled();
    expect(
      screen.getAllByText('Priya is speaking. Start talking any time to interrupt').length
    ).toBeGreaterThan(0);

    // Picking an option by number interrupts at once and is sent.
    act(() =>
      listening.receive({ event: 'transcript.final', utterance_idx: 1, text: 'Option two.' })
    );
    await act(async () => undefined);
    expect(sources[0].stop).toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      'CON-7',
      'Option two.',
      'app/primary_1',
      [],
      expect.anything()
    );
    expect(send).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'Thank you.',
      expect.anything(),
      expect.anything(),
      expect.anything()
    );
  });

  test('speaks and listens in the chosen language with Sarvam', async () => {
    jest.useFakeTimers();
    const send = await startSarvamVoice('te-IN');
    const speech = tts()[0];
    expect(speech.sent[0]).toEqual(
      expect.objectContaining({ data: expect.objectContaining({ language_code: 'te-IN' }) })
    );
    expect(send).toHaveBeenNthCalledWith(
      1,
      'MYORG-MYAPP-UIPAGES!BOOKINGAGENT',
      'CON-7',
      'Hello',
      'app/primary_1',
      [],
      expect.objectContaining({ additionalInstruction: expect.stringContaining('Telugu (te-IN)') })
    );
    // The agent's reply to the hidden request is what gets spoken.
    expect(JSON.stringify(speech.sent[1])).toMatch(/I found your package/);
    act(() => speech.receive({ type: 'audio', data: { audio: pcm } }));
    act(() => speech.receive({ type: 'event', data: { event_type: 'final' } }));
    act(() => sources[0].onended?.());
    expect(stt()).toHaveLength(1);
    expect(stt()[0].url).toContain('language_code=te-IN');
    expect(screen.getByText('తెలుగు (Telugu)')).toBeVisible();
    expect(screen.getByText('End the conversation to change the language')).toBeVisible();
    // Voice has no bottom bar: the microphone sits in the header, before the switch and close buttons.
    const header = document.querySelector('.vaa-header') as HTMLElement;
    const buttons = within(header).getAllByRole('button');
    expect(buttons[0]).toHaveClass('vaa-mic');
    expect(buttons.map(button => button.getAttribute('aria-label')).slice(-1)).toEqual([
      'End conversation'
    ]);
    expect(document.querySelector('.vaa-footer')).not.toBeInTheDocument();
  });

  test('speaks with Sarvam, then transcribes the reply with Sarvam and sends it as soon as Sarvam finalises it', async () => {
    jest.useFakeTimers();
    const send = await startSarvamVoice();
    const speech = tts()[0];
    expect(speech.url).toContain('model=bulbul%3Av3');
    expect(speech.protocols).toEqual([`api-subscription-key.${KEY}`]);
    expect(speech.sent[0]).toEqual({
      type: 'config',
      data: {
        language_code: 'en-IN',
        speaker: 'priya',
        pace: 1,
        speech_sample_rate: 24000,
        output_audio_codec: 'linear16'
      }
    });
    expect(JSON.stringify(speech.sent[1])).toMatch(/I'm Volly, your AI booking assistant/);
    expect(speech.sent[speech.sent.length - 1]).toEqual({ type: 'flush' });

    act(() => speech.receive({ type: 'audio', data: { audio: pcm } }));
    expect(sources).toHaveLength(1);
    expect(sources[0].start).toHaveBeenCalled();
    act(() => speech.receive({ type: 'event', data: { event_type: 'final' } }));
    // The assistant is named after the Sarvam speaker, not the Assistant name setting.
    expect(
      screen.getAllByText('Priya is speaking. Start talking any time to interrupt').length
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/Volly is speaking/)).not.toBeInTheDocument();
    act(() => sources[0].onended?.());
    expect(screen.getAllByText('Listening…').length).toBeGreaterThan(0);

    // The listening socket opened during speech (for barge-in) and carries on.
    expect(stt()).toHaveLength(1);
    const listening = stt()[0];
    expect(listening.url).toContain('language_code=en-IN');
    expect(listening.url).toContain('model=saaras%3Av4');
    expect(listening.protocols).toEqual([`api-subscription-key.${KEY}`]);
    act(() => listening.open());
    act(() =>
      listening.receive({ event: 'transcript.partial', utterance_idx: 0, text: 'I want to book' })
    );
    expect(screen.getByText('I want to book')).toBeVisible();
    act(() =>
      listening.receive({
        event: 'transcript.final',
        utterance_idx: 0,
        text: 'I want to book a room.'
      })
    );
    // No extra wait: Sarvam's final transcript (sent after its own short silence detection) goes straight to the agent.
    await act(async () => undefined);
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      'CON-7',
      'I want to book a room.',
      expect.anything(),
      [],
      expect.anything()
    );
    expect(listening.sent).toContainEqual({ event: 'end' });
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain(KEY);
  });

  test('after the booking completes, the start screen waits until Sarvam has finished speaking, however long', async () => {
    jest.useFakeTimers();
    const send = await startSarvamVoice();
    const listening = await finishGreeting();
    send.mockImplementation(() =>
      Promise.resolve({
        data: {
          response: JSON.stringify({
            message: 'Your booking is confirmed. Here is a summary of everything we arranged.',
            status: 'COMPLETED',
            caseId: 'B-1001',
            capturedFields: {}
          })
        }
      })
    );
    await act(async () =>
      listening.receive({ event: 'transcript.final', utterance_idx: 0, text: 'Yes, confirm' })
    );
    await waitFor(() => expect(tts()).toHaveLength(2));
    const lastReply = tts()[1];
    await act(async () => lastReply.open());
    // Sarvam keeps streaming the reply for well over 10 seconds.
    for (let second = 0; second < 25; second += 1) {
      act(() => lastReply.receive({ type: 'audio', data: { audio: pcm } }));
      act(() => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(screen.queryByText('Your booking B-1001 is complete')).not.toBeInTheDocument();
    expect(screen.getAllByText('Booking complete. Closing…').length).toBeGreaterThan(0);
    // Speech ends: only now does the start screen return.
    act(() => lastReply.receive({ type: 'event', data: { event_type: 'final' } }));
    await act(async () => sources.forEach(source => source.onended?.()));
    expect(screen.getByText('Your booking B-1001 is complete')).toBeVisible();
    jest.useRealTimers();
  });

  test('talking over Volly stops the Sarvam voice at once and keeps only the user words', async () => {
    jest.useFakeTimers();
    const send = await startSarvamVoice();
    const speech = tts()[0];
    act(() => speech.receive({ type: 'audio', data: { audio: pcm } }));
    await waitFor(() => expect(stt()).toHaveLength(1));
    const listening = stt()[0];
    act(() => listening.open());
    act(() =>
      listening.receive({
        event: 'transcript.final',
        utterance_idx: 0,
        text: 'your AI booking assistant'
      })
    );
    expect(sources[0].stop).not.toHaveBeenCalled();
    act(() =>
      listening.receive({
        event: 'transcript.partial',
        utterance_idx: 1,
        text: 'Sorry I want Orlando'
      })
    );
    expect(sources[0].stop).toHaveBeenCalled();
    expect(speech.readyState).toBe(FakeSocket.CLOSED);
    expect(screen.getAllByText(/tap the mic to send now/).length).toBeGreaterThan(0);
    // No final transcript yet: if none arrives shortly after the last result, the partial is sent.
    act(() => {
      jest.advanceTimersByTime(1400);
    });
    expect(send).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      'CON-7',
      'Sorry I want Orlando',
      expect.anything(),
      [],
      expect.anything()
    );
  });

  test('falls back to the browser voice when Sarvam refuses before any audio', async () => {
    const spoken: string[] = [];
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [],
        cancel: jest.fn(),
        speak: (utterance: { text: string }) => spoken.push(utterance.text)
      }
    });
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance =
      class {
        constructor(public text: string) {}
      };
    await startSarvamVoice();
    act(() =>
      tts()[0].receive({ type: 'error', data: { code: 422, message: 'Speaker not in model' } })
    );
    // The browser voice reads the greeting sentence by sentence; the fake never ends one, so only the first is heard.
    expect(spoken.join(' ')).toMatch(/Hi!/);
    expect(infoSpy.mock.calls.map(call => call[0])).toContain(
      '[VoiceAgent] Sarvam voice unavailable, using the browser instead'
    );
  });

  test('uses the browser voice when the config data page has no key', async () => {
    renderWithPCore(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: /speak with volly/i }));
    await waitFor(() =>
      expect(infoSpy.mock.calls.map(call => call[0])).toContain(
        '[VoiceAgent] Sarvam not used: config data page returned no usable APIKey, using the browser voice'
      )
    );
    expect(tts()).toHaveLength(0);
  });

  /** Plays Volly's greeting to the end so the open listening socket carries on as a normal turn. */
  const finishGreeting = async () => {
    const speech = tts()[0];
    act(() => speech.receive({ type: 'audio', data: { audio: pcm } }));
    act(() => speech.receive({ type: 'event', data: { event_type: 'final' } }));
    act(() => sources[0].onended?.());
    await waitFor(() => expect(stt()).toHaveLength(1));
    const listening = stt()[0];
    act(() => listening.open());
    return listening;
  };

  test('keeps listening while Sarvam hears the user talking, then sends on the final transcript', async () => {
    jest.useFakeTimers();
    const send = await startSarvamVoice();
    const listening = await finishGreeting();
    act(() =>
      listening.receive({ event: 'transcript.partial', utterance_idx: 0, text: 'I would like' })
    );
    act(() => listening.receive({ event: 'vad.speech_start', utterance_idx: 0 }));
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(send).not.toHaveBeenCalled();
    await act(async () =>
      listening.receive({
        event: 'transcript.final',
        utterance_idx: 0,
        text: 'I would like a beach'
      })
    );
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      'CON-7',
      'I would like a beach',
      expect.anything(),
      [],
      expect.anything()
    );
  });

  test('a dropped connection after the user spoke still sends what was heard', async () => {
    const send = await startSarvamVoice();
    const listening = await finishGreeting();
    act(() =>
      listening.receive({ event: 'transcript.partial', utterance_idx: 0, text: 'Orlando in May' })
    );
    await act(async () => listening.receive({ event: 'error', code: 'internal', is_fatal: true }));
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      'CON-7',
      'Orlando in May',
      expect.anything(),
      [],
      expect.anything()
    );
  });

  test('hands the turn to browser recognition when Sarvam speech-to-text cannot connect', async () => {
    const recognitions: unknown[] = [];
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = class {
      start = jest.fn();

      abort = jest.fn();

      constructor() {
        recognitions.push(this);
      }
    };
    await startSarvamVoice();
    const speech = tts()[0];
    act(() => speech.receive({ type: 'audio', data: { audio: pcm } }));
    act(() => speech.receive({ type: 'event', data: { event_type: 'final' } }));
    act(() => sources[0].onended?.());
    await waitFor(() => expect(stt()).toHaveLength(1));
    act(() => stt()[0].onerror?.());
    expect(recognitions).toHaveLength(1);
    expect(infoSpy.mock.calls.map(call => call[0])).toContain(
      '[VoiceAgent] Sarvam speech-to-text unavailable, using the browser instead'
    );
    delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
  });

  test('switching to chat closes the microphone and both Sarvam connections', async () => {
    await startSarvamVoice();
    act(() => tts()[0].receive({ type: 'audio', data: { audio: pcm } }));
    await waitFor(() => expect(stt()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Switch to chat' }));
    expect(tts()[0].readyState).toBe(FakeSocket.CLOSED);
    expect(stt()[0].readyState).toBe(FakeSocket.CLOSED);
    expect(trackStops[0]).toHaveBeenCalled();
    expect(sources[0].stop).toHaveBeenCalled();
  });

  test('a microphone allowed only after leaving voice mode is switched off at once', async () => {
    (navigator.mediaDevices.getUserMedia as jest.Mock).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          answerMic = resolve;
        })
    );
    await startSarvamVoice();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to chat' }));
    const stop = jest.fn();
    await act(async () => answerMic?.({ getTracks: () => [{ stop }] }));
    expect(stop).toHaveBeenCalled();
    expect(stt()).toHaveLength(0);
  });

  test('a blocked microphone explains itself and offers chat', async () => {
    (navigator.mediaDevices.getUserMedia as jest.Mock).mockImplementation(() =>
      Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    );
    await startSarvamVoice();
    expect(await screen.findByText(/microphone access was blocked/i)).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeVisible();
  });
});

describe('Sarvam helpers', () => {
  test('reads the config data page; authoring values win and a missing key means no Sarvam', () => {
    expect(readSarvamConfig({ APIKey: 'k', Speaker: 'priya', Pace: '0.9' }, '', '')).toEqual({
      apiKey: 'k',
      sttModel: 'saaras:v4',
      ttsModel: 'bulbul:v3',
      speaker: 'priya',
      language: 'en-IN',
      pace: 0.9
    });
    expect(
      readSarvamConfig(
        { data: { APIKey: 'k', LanguageCode: 'hi-IN', TTSModel: 'bulbul:v4-flash' } },
        'rahul',
        'ta-IN'
      )
    ).toMatchObject({
      speaker: 'rahul',
      language: 'ta-IN',
      ttsModel: 'bulbul:v4-flash'
    });
    expect(readSarvamConfig({ APIKey: 'k', Pace: '9' }, '', '')?.pace).toBe(1);
    expect(readSarvamConfig({ Speaker: 'priya' }, '', '')).toBeNull();
  });

  test('speakerDisplayName turns a Sarvam speaker ID into a name', () => {
    expect(speakerDisplayName('aditya')).toBe('Aditya');
    expect(speakerDisplayName('simran_en_customer')).toBe('Simran');
    expect(speakerDisplayName('  ')).toBe('');
    // A key the browser cannot send as a WebSocket subprotocol is refused up front.
    expect(readSarvamConfig({ APIKey: 'bad key,with spaces' }, '', '')).toBeNull();
  });

  test('converts audio for Sarvam and back', () => {
    expect(downsample(new Float32Array([1, 1, 1, 0, 0, 0]), 48000)).toEqual(
      new Float32Array([1, 0])
    );
    const samples = new Float32Array([0, 0.5, -0.5]);
    const round = pcm16ToFloat(base64ToBytes(floatToPcm16Base64(samples)));
    expect(round[0]).toBe(0);
    expect(round[1]).toBeCloseTo(0.5, 3);
    expect(round[2]).toBeCloseTo(-0.5, 3);
  });
});

describe('helpers', () => {
  test('accepts only valid brand colours', () => {
    expect(sanitizeColor(' #0B6BCB ')).toBe('#0B6BCB');
    expect(sanitizeColor('#abc')).toBe('#abc');
    expect(sanitizeColor('')).toBe('');
    expect(sanitizeColor('#12')).toBe('');
    expect(sanitizeColor('red; } body { display: none')).toBe('');
  });

  test('reads captured fields from the step data page response', () => {
    expect(
      readCaseFields({
        CapturedFields: [
          { Label: 'Package', Value: 'Coastal Sunset Escape' },
          { Label: 'Nights', Value: 4 },
          { Label: 'Destination', Value: ' ' },
          { Value: 'no label' },
          'not a row'
        ]
      })
    ).toEqual([
      { name: 'Package', value: 'Coastal Sunset Escape' },
      { name: 'Nights', value: '4' }
    ]);
    // Pega's own name and value properties, as D_BookingCurrentStep sends them.
    expect(
      readCaseFields({
        CapturedFields: [
          { pyName: 'Package', pyValue: 'City Lights Weekend' },
          { pyName: 'Number of Nights', pyValue: '' },
          { pyLabel: 'Destination', pyValue: 'Lisbon Old Town Stay' },
          { pyName: 'Check-in Date', pyValue: '20270402' }
        ]
      })
    ).toEqual([
      { name: 'Package', value: 'City Lights Weekend' },
      { name: 'Destination', value: 'Lisbon Old Town Stay' },
      { name: 'Check-in Date', value: 'April 2, 2027' }
    ]);
    expect(readCaseFields({ data: { CapturedFields: [] } })).toEqual([]);
    expect(readCaseFields({ CurrentStep: 'Dates' })).toBeUndefined();
  });

  test('shows dates as month day, year and leaves other values alone', () => {
    expect(formatFieldValue('20270402')).toBe('April 2, 2027');
    expect(formatFieldValue('2027-01-15')).toBe('January 15, 2027');
    expect(formatFieldValue('20271231')).toBe('December 31, 2027');
    // Not real calendar dates, or not dates at all.
    expect(formatFieldValue('20270230')).toBe('20270230');
    expect(formatFieldValue('20271301')).toBe('20271301');
    expect(formatFieldValue('9876543210')).toBe('9876543210');
    expect(formatFieldValue('4')).toBe('4');
    expect(formatFieldValue('City Lights Weekend')).toBe('City Lights Weekend');
    expect(formatFieldValue('')).toBe('');
  });

  test('keeps the full case ID over a shortened one', () => {
    expect(chooseCaseID('MYORG-MYAPP-WORK B-9', 'B-9')).toBe('MYORG-MYAPP-WORK B-9');
    expect(chooseCaseID('MYORG-MYAPP-WORK B-9', 'MYORG-MYAPP-WORK B-9')).toBe(
      'MYORG-MYAPP-WORK B-9'
    );
    expect(chooseCaseID('', 'B-9')).toBe('B-9');
    expect(chooseCaseID('B-9', 'MYORG-MYAPP-WORK B-9')).toBe('MYORG-MYAPP-WORK B-9');
    expect(chooseCaseID('MYORG-MYAPP-WORK B-9', 'B-10')).toBe('B-10');
    expect(chooseCaseID('MYORG-MYAPP-WORK B-19', 'B-9')).toBe('B-9');
  });

  test('reads the case status and recognises a resolved case', () => {
    expect(readCaseStatus({ CaseStatus: 'Resolved-Completed' })).toBe('Resolved-Completed');
    expect(readCaseStatus({ data: { CaseStatus: 'Open' } })).toBe('Open');
    expect(readCaseStatus({})).toBe('');
    expect(isResolvedStatus('Resolved-Completed')).toBe(true);
    expect(isResolvedStatus(' resolved-cancelled')).toBe(true);
    expect(isResolvedStatus('Open')).toBe(false);
    expect(isResolvedStatus('')).toBe(false);
  });

  test("tells the speakers' echo from the user talking", () => {
    const spoken = 'Thanks! I found your package. Which destination would you like to visit?';
    expect(isLikelyEcho('which destination would you', spoken)).toBe(true);
    expect(isLikelyEcho('', spoken)).toBe(true);
    expect(isLikelyEcho('Orlando please', spoken)).toBe(false);
    expect(isLikelyEcho('I would like Orlando in May', spoken)).toBe(false);
    // Misheard echo of the greeting: a stray word and near-misses must not interrupt.
    const greeting = 'Hi there! I\u2019m Volly, your AI booking assistant.';
    expect(isLikelyEcho('hey', greeting)).toBe(true);
    expect(isLikelyEcho("hey there I'm Wally your AI booking", greeting)).toBe(true);
    expect(isLikelyEcho('hi there im polly', greeting)).toBe(true);
    expect(isLikelyEcho('yes', greeting)).toBe(true);
    // A long echo with a few recognition errors is still echo.
    expect(
      isLikelyEcho('thanks I found your package which destination would yall like to visit', spoken)
    ).toBe(true);
    // Picking an option by number interrupts, even though "option" echoes "options" in the list.
    const list =
      'Now please pick your destination. The options are: Sedona Red Rock Retreat, Banff Mountain Lodge.';
    expect(isLikelyEcho('Option two', list)).toBe(false);
    expect(isLikelyEcho('Option 2.', list)).toBe(false);
    expect(isLikelyEcho('the second one', list)).toBe(false);
    expect(isLikelyEcho('विकल्प दो', list)).toBe(false);
    expect(isLikelyEcho('ఆప్షన్ రెండు', list)).toBe(false);
    // Phrases recognition invents from noise never interrupt.
    expect(isLikelyEcho('Thank you.', list)).toBe(true);
    expect(isLikelyEcho('Thank you very much.', list)).toBe(true);
    expect(isLikelyEcho('Thanks for watching!', list)).toBe(true);
    expect(isLikelyEcho('Bye.', list)).toBe(true);
    // ...but a real request that happens to include them still does.
    expect(isLikelyEcho('Thank you, I want Banff for four nights', list)).toBe(false);
  });

  test('parses hero images and drops unsafe URLs', () => {
    expect(
      parseHeroImages(
        'WEBWB!PZCHATGPT!PNG|One|Sub, javascript:alert(1)|Bad,,https://a.test/2.jpg,not a key,WEBWB!PZCHATGPT!PNG|Dup'
      )
    ).toEqual([
      { url: 'WEBWB!PZCHATGPT!PNG', title: 'One', subtitle: 'Sub' },
      { url: 'https://a.test/2.jpg', title: '', subtitle: '' }
    ]);
  });

  test('finds reply text in the usual payload shapes', () => {
    expect(extractAgentText('Hi')).toBe('Hi');
    expect(extractAgentText({ data: { message: 'Nested' } })).toBe('Nested');
    expect(extractAgentText({ messages: [{ content: 'Old' }, { content: 'Latest' }] })).toBe(
      'Latest'
    );
    expect(extractAgentText(null)).toBe('');
    expect(extractAgentText(42)).toBe('');
  });

  test('reads structured agent replies in their usual shapes', () => {
    const body = {
      message: 'Hi **there**',
      currentStep: 'Dates',
      caseId: 'B-7',
      capturedFields: { CheckInDate: '2027-01-05', Destination: '' },
      nextInstruction: 'Say a date.'
    };
    const expected = {
      text: 'Hi **there**',
      step: 'Dates',
      caseID: 'B-7',
      fields: [{ name: 'Check in date', value: 'January 5, 2027' }],
      hint: 'Say a date.',
      complete: false
    };
    expect(parseAgentPayload({ response: JSON.stringify(body) })).toEqual(expected);
    expect(parseAgentPayload({ data: body })).toEqual(expected);
    expect(parseAgentPayload('```json\n' + JSON.stringify(body) + '\n```')).toEqual(expected);
    expect(parseAgentPayload({ response: '{ not json' })).toEqual({ text: '{ not json' });
    // The agent's own reasoning before (or after) the JSON is dropped; only the message is kept.
    const withReasoning =
      "The traveler gave only a month, so the exact day is missing. I shouldn't guess it.\n\n" +
      JSON.stringify({ ...body, capturedFields: { Package: 'Lakeside Harvest Break' } }) +
      '\nDone.';
    expect(parseAgentPayload({ response: withReasoning })).toEqual({
      ...expected,
      fields: [{ name: 'Package', value: 'Lakeside Harvest Break' }]
    });
    expect(
      parseAgentPayload('Thinking {"a":1} then ```json\n' + JSON.stringify(body) + '\n```')
    ).toEqual(expected);
    // Braces in ordinary text are left alone.
    expect(parseAgentPayload({ response: 'Choose {any} option' })).toEqual({
      text: 'Choose {any} option'
    });
    expect(parseAgentPayload({ response: 'Plain [[step:Stay]]' })).toEqual({
      text: 'Plain',
      step: 'Stay'
    });
    expect(humanizeFieldName('NumberOfTravelers')).toBe('Number of travelers');
  });

  test('finds a case ID anywhere in a Pega response', () => {
    expect(findCaseID({ data: { caseId: 'B-1' } })).toBe('B-1');
    expect(
      findCaseID({ data: { response: JSON.stringify({ caseId: '', result: { pyID: 'B-2' } }) } })
    ).toBe('B-2');
    expect(findCaseID([{ other: 1 }, { CaseKey: 'MYORG-MYAPP-WORK B-3' }])).toBe(
      'MYORG-MYAPP-WORK B-3'
    );
    expect(findCaseID({ data: { caseId: '', ID: 'CON-1' } })).toBe('');
    expect(findCaseID(null)).toBe('');
  });

  test('reads CurrentStep from a step data page response', () => {
    expect(readCurrentStep({ CurrentStep: 'Stay' })).toBe('Stay');
    expect(readCurrentStep({ data: { CurrentStep: 'Confirm' } })).toBe('Confirm');
    expect(readCurrentStep({})).toBe('');
    expect(readCurrentStep(null)).toBe('');
  });

  test('reads markers and step numbers', () => {
    expect(parseAgentReply('Done [[STEP: 3]]')).toEqual({ text: 'Done', step: '3' });
    expect(resolveStepIndex('3', ['a', 'b', 'c'])).toBe(2);
    expect(resolveStepIndex('B', ['a', 'b'])).toBe(1);
    expect(resolveStepIndex('zzz', ['a'])).toBe(-1);
  });

  test('matches agent steps loosely and falls back to the missing field', () => {
    const labels = ['Package', 'Destination', 'Dates', 'Stay', 'Confirm'];
    expect(resolveStepIndex('destination', labels)).toBe(1);
    expect(resolveStepIndex('Select Destination', labels)).toBe(1);
    expect(resolveStepIndex('Collect travel dates', labels)).toBe(2);
    expect(resolveStepIndex('CheckInDate', labels)).toBe(2);
    expect(resolveStepIndex('Booking', labels)).toBe(-1);
    expect(stepForReply({ text: '', step: 'Booking', pendingField: 'CheckInDate' }, labels)).toBe(
      2
    );
    expect(stepForReply({ text: '', step: 'Booking', complete: true }, labels)).toBe(4);
    expect(stepForReply({ text: '', step: 'Booking' }, labels)).toBe(-1);
    expect(
      parseAgentPayload(
        JSON.stringify({
          message: 'Hi',
          currentStep: 'X',
          missingFields: ['Destination'],
          status: 'COMPLETED'
        })
      )
    ).toEqual(expect.objectContaining({ pendingField: 'Destination', complete: true }));
  });

  test('breaks replies into natural spoken pieces', () => {
    expect(toSpeechChunks('Pick one:\n- Desert Escape\n- Beach Break\nWhich do you like')).toEqual([
      'Pick one:',
      'Desert Escape.',
      'Beach Break.',
      'Which do you like.'
    ]);
    expect(toSpeechChunks('It costs 1.5 times more, e.g. in July. Fine?')).toEqual([
      'It costs 1.5 times more, e.g. in July.',
      'Fine?'
    ]);
    const long =
      'I can book a holiday package for you which covers a package and a destination and your dates and your travellers but I cannot book a hotel room on its own without a package';
    const pieces = toSpeechChunks(long);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every(piece => piece.length <= 121)).toBe(true);
    expect(pieces.join(' ').replace(/\.$/, '')).toBe(long);
  });

  test('prepares text for speech', () => {
    expect(toSpeakableText('**Hi** see [docs](https://x.test)\n- one')).toBe('Hi see docs one');
    expect(splitSentences('One. Two? Three')).toEqual(['One.', 'Two?', 'Three']);
  });

  test('chooses a voice', () => {
    const voices = [
      { name: 'Alex', lang: 'en-US' },
      { name: 'Google US English', lang: 'en-US' },
      { name: 'Amelie', lang: 'fr-FR' }
    ];
    expect(pickVoice(voices, 'en-GB')?.name).toBe('Google US English');
    expect(pickVoice(voices, 'de-DE')).toBeUndefined();
  });
});

describe('logging', () => {
  test('writes nothing when debug logs are off, which is the default', () => {
    jest.isolateModules(() => {
      jest.requireActual<typeof import('./logger')>('./logger').default('Secret', { name: 'x' });
    });
    expect(infoSpy).not.toHaveBeenCalled();
    logDebug('Shown');
    expect(infoSpy).toHaveBeenCalledWith('[VoiceAgent] Shown', '');
    setDebugLogs(false);
    logDebug('Hidden');
    expect(infoSpy).toHaveBeenCalledTimes(1);
  });
});
