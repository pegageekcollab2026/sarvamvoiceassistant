import type { Meta, StoryObj } from '@storybook/react';

import NtCompLibSarvamVoiceAssistant from './index';
import { agentReply, configProps, conversationResponse } from './mock';

type Scenario = 'ready' | 'genAIOff' | 'agentDown' | 'resolved';

/** Installs a fake PCore whose agent behaves as the scenario says. */
const installFakePCore = (scenario: Scenario) => {
  (globalThis as unknown as { PCore: unknown }).PCore = {
    getEnvironmentInfo: () => ({
      getLocale: () => 'en-US',
      isGenAIEnabled: () => scenario !== 'genAIOff'
    }),
    // The step data page has no answer by default, so the tracker follows the agent's currentStep. In the
    // resolved scenario it reports the case resolved, which closes the session after the reply.
    getDataPageUtils: () => ({
      getDataAsync: () =>
        Promise.resolve({
          data: ['Package', 'Destination', 'Dates', 'Stay', 'Confirm'].map(StepName => ({
            StepName
          }))
        }),
      getPageDataAsync: () =>
        Promise.resolve(
          scenario === 'resolved'
            ? { CurrentStep: 'Confirm', CaseStatus: 'Resolved-Completed' }
            : {}
        )
    }),
    // Stands in for Pega's binary file rules: every key resolves to the same sample photo.
    getAssetLoader: () => ({
      getSvcImageUrl: () => Promise.resolve('https://picsum.photos/id/1018/1200/700')
    }),
    getGenAIAssistantUtils: () => ({
      createConversationForAgent: () =>
        scenario === 'agentDown'
          ? Promise.reject(new Error('Agent unavailable'))
          : Promise.resolve(conversationResponse),
      sendMessageForAgent: () => Promise.resolve(agentReply)
    })
  };
};

const getPConnect = () =>
  ({
    getContextName: () => 'app/primary_1',
    getLocalizationService: () => ({ getLocalizedText: (value: string) => value })
  }) as any;

const renderWith = (scenario: Scenario) =>
  function Render(args: typeof configProps) {
    installFakePCore(scenario);
    return <NtCompLibSarvamVoiceAssistant {...(args as any)} getPConnect={getPConnect} />;
  };

const meta: Meta<typeof NtCompLibSarvamVoiceAssistant> = {
  title: 'NtCompLibSarvamVoiceAssistant',
  component: NtCompLibSarvamVoiceAssistant,
  excludeStories: /.*Data$/,
  argTypes: {
    agentID: { control: 'text' },
    stepDataPage: { control: 'text' },
    stepsDataPage: { control: 'text' },
    assistantName: { control: 'text' },
    welcomeMessage: { control: 'text' },
    enableChat: { control: 'boolean' },
    sarvamConfigDataPage: { control: 'text' },
    sarvamSpeaker: { control: 'text' },
    speechLanguage: { control: 'select', options: ['en-IN', 'hi-IN', 'te-IN'] },
    heroImages: { control: 'text' },
    consentText: { control: 'text' },
    brandColor: { control: 'color' },
    hidePortalChrome: { control: 'boolean' },
    getPConnect: { table: { disable: true } }
  },
  args: configProps as any
};

export default meta;
type Story = StoryObj<typeof NtCompLibSarvamVoiceAssistant>;

export const BaseNtCompLibSarvamVoiceAssistant: Story = { render: renderWith('ready') as any };

export const CustomBrandColor: Story = {
  render: renderWith('ready') as any,
  args: { brandColor: '#0b6bcb' } as any
};

export const BookingResolves: Story = { render: renderWith('resolved') as any };

export const ChatDisabled: Story = {
  render: renderWith('ready') as any,
  args: { enableChat: false } as any
};

export const NoHeroImages: Story = {
  render: renderWith('ready') as any,
  args: { heroImages: '' } as any
};

export const NotConfigured: Story = {
  render: renderWith('ready') as any,
  args: { agentID: '' } as any
};

export const GenAIDisabled: Story = { render: renderWith('genAIOff') as any };

export const AgentUnavailable: Story = { render: renderWith('agentDown') as any };
