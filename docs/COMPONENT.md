# Sarvam Voice Assistant for Pega Constellation

A Constellation DX component that lets people talk or type to a Pega GenAI agent to make a booking. It speaks and listens through [Sarvam](https://www.sarvam.ai/) and falls back to the browser's own speech features when Sarvam is unavailable.

> **Unofficial.** This is an independent community project. It is not made, endorsed or supported by Pegasystems or Sarvam. Their names are trademarks of their owners.

> ⚠️ **Do not use the Sarvam connection in production as it stands.** The browser connects directly to Sarvam, so your Sarvam API key is sent to the browser and **anyone who can open the page can read it**. Use it for internal demos only, with a key you can revoke. For production, put a server-side relay between the browser and Sarvam. To avoid Sarvam altogether, leave **Sarvam config data page** blank and the component uses the browser's speech features.

## Features

- Voice conversation: users can interrupt the assistant while it speaks
- Conversations in English, Hindi or Telugu, chosen on the start screen
- Text chat, with an automatic switch to chat if the microphone is blocked
- Step tracker and a list of captured details, kept in step with the case
- Closes the session with a confirmation when the case is resolved
- Hero images, brand colour, and localizable interface text

## Requirements

- Pega Infinity 26.1 or later with GenAI enabled, and a configured agent
- Node.js 24.4.1 or later, npm 11.4.2 or later
- A browser with microphone support. Without Sarvam, voice needs Chrome or Edge

## Install and publish

1. Clone the repository and run `npm install`.
2. Copy `tasks.config.example.json` to `tasks.config.json` and set `server`, `rulesetName` and `rulesetVersion` for your environment. Git ignores this file, so keep any credentials there.
3. Create a local HTTPS certificate for the sign-in redirect:

   ```sh
   mkdir keys
   openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost" -keyout keys/dxcb.key -out keys/dxcb.crt
   ```

4. Run `npm run authenticate`, then publish with the DX Component Builder. See [Pega's documentation](https://docs.pega.com/bundle/constellation-dx-components/page/constellation-dx-components/custom-components/whats-new-constellation-dx-component-builder.html) for the publishing steps.
5. In App Studio, add **Sarvam Voice Assistant** to a page and set the **Agent ID**.

## Settings

| Setting | Default | Purpose |
| --- | --- | --- |
| Agent ID | none (required) | The agent's `pxInsName`, for example `MYORG-MYAPP-UIPAGES!BOOKINGAGENT` |
| Step data page | `D_BookingCurrentStep` | Reports the case's current step |
| Steps data page | `D_BookingSteps` | Lists the tracker's steps |
| Assistant name | `Volly` | Used when no Sarvam speaker is in use |
| Welcome message | the agent's own | Spoken or shown first |
| Allow text chat | on | Offers chat as well as voice |
| Sarvam config data page | `D_SarvamConfig` | Supplies the Sarvam key and voice options. Blank uses the browser voice |
| Sarvam speaker | from the data page, then `shubh` | Sarvam voice |
| Default language | English (`en-IN`) | Language selected at first. Users can pick another before a conversation starts |
| Brand colour | warm palette | Any CSS colour |
| Hero images | none | Comma-separated binary file keys or https URLs, each with optional `\|Title\|Subtitle` |
| Consent text | none | Shown under the voice and chat choices |
| Hide portal header and account button | off | For self-service portals with anonymous access. Hides them while the component is shown |

## Data pages

Create these in your application, or blank the matching setting.

| Data page | Type | Parameters | Returns |
| --- | --- | --- | --- |
| `D_BookingSteps` | List | none | One row per step, in order, with `StepName` (or `pyLabel`) |
| `D_BookingCurrentStep` | Page | `CaseID` | `CurrentStep`, and optionally `CaseStatus`. A status starting with `Resolved` ends the session. Can also return `CapturedFields`, a list of rows with `Label` and `Value` (or `pyName` and `pyValue`), which replaces the details from the agent |
| `D_SarvamConfig` | Page | `Mode` (always `Component`) | `APIKey`, and optionally `STTModel`, `TTSModel`, `Speaker`, `LanguageCode`, `Pace` (0.5 to 2) |

## Agent replies

Plain text replies work. To drive the tracker and the captured details, have the agent reply with JSON:

```json
{
  "status": "NEEDS_INPUT",
  "caseId": "B-1001",
  "currentStep": "Destination",
  "capturedFields": { "Package": "Desert Escape", "NumberOfTravelers": 2 },
  "missingFields": ["Destination"],
  "message": "Which destination would you like to visit?",
  "nextInstruction": "Reply with a destination."
}
```

`message` is shown and spoken. `nextInstruction` is shown as a hint but not spoken. A `status` such as `COMPLETED` ends the session once there is a case.

## Privacy

- With Sarvam, microphone audio and the assistant's replies are sent to Sarvam's servers.
- With the browser's speech features, some browsers send audio to their vendor's cloud service.
- Messages go to your Pega GenAI agent, and may be stored there.
- Diagnostic logs are off by default because they include conversation text and captured details. To debug, change `debugLogs` in `logger.ts`, and do not publish that change.

Set **Consent text** to match your own privacy notice.

## Development

| Command | Purpose |
| --- | --- |
| `npm run startStorybook` | Try the component with a fake agent, no Pega server needed |
| `npm test` | Run the tests |
| `npm run lint` | Check the code |

This guide describes `src/components/Nt_CompLib_SarvamVoiceAssistant`. The earlier version, in `src/components/Nt_ntdxCompLib_SarvamVoiceAssistant`, has no language picker or portal setting.

## License

The original code is under the [MIT License](../LICENSE). Files from Pega's project template, and the Pega packages this project depends on, have their own terms, which limit them to use with Pega software. See [NOTICE.md](../NOTICE.md).
