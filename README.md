# Pega VoiceFlow

**A multilingual, voice-first AI assistant that turns conversations into
completed business workflows.**

Pega VoiceFlow is a reusable voice experience for enterprise
applications. Customers can speak naturally in supported Indian
languages, explain what they need, and interact with business processes
without navigating complex forms or portals.

The solution combines **Sarvam AI Saaras** for speech-to-text (STT),
**Sarvam AI Bulbul** for text-to-speech (TTS), and **Pega Infinity** for
GenAI Agent orchestration, business rules, case management and workflow
automation.

> **The idea:** Voice should not just be another way to interact with an
> application. It should become a way to get things done.

> ⚠️ **Internal demos only for now.** The component currently connects to
> Sarvam directly from the browser, so the Sarvam API key is visible to
> anyone who can open the page. Add a server-side relay before using it in
> production. See the [component guide](docs/COMPONENT.md).

This is an independent project. It is not made, endorsed or supported by
Pegasystems or Sarvam.

## Why VoiceFlow?

Many voice assistants can answer questions, but customers often need to
complete an action: book a holiday, report an insurance claim, schedule
an appointment or raise a service request.

VoiceFlow aims to bridge that gap:

-   Speak naturally instead of navigating multiple screens.
-   Interact in supported Indian languages.
-   Capture information conversationally.
-   Use Pega GenAI Agents and workflows to execute business tasks.
-   Receive spoken updates and clear task-status feedback.

## Current proof of concept

The initial implementation builds on a custom **Pega Constellation React
DX component** integrated with Sarvam Saaras and Bulbul APIs.

The component has been published in Pega and used in a holiday-booking
application powered by a Pega GenAI Agent and workflow.

The hackathon direction is to evolve this foundation into a reusable
voice assistant that can be configured for multiple business domains.

## Example use cases

  -----------------------------------------------------------------------
  Domain                  Example voice           Pega outcome
                          interaction             
  ----------------------- ----------------------- -----------------------
  Travel and holidays     Plan a family holiday   Start and progress a
                          and provide traveller   holiday-booking
                          details                 workflow

  Insurance claims        Report an incident and  Capture claim details
                          describe what happened  and initiate a claim

  Appointments            Book, reschedule or     Execute the relevant
                          cancel an appointment   scheduling workflow

  Customer service        Ask about a complaint   Retrieve case
                          or raise a service      information or create a
                          request                 service case
  -----------------------------------------------------------------------

These are target scenarios; availability depends on the business
application, configured Agent tools and workflows.

## How it works

``` text
                  Customer
                     |
             Speaks in a language
                     |
                     v
       Pega Constellation React DX Component
                     |
          +----------+-----------+
          |                      |
          v                      v
    Sarvam Saaras           Voice interaction
      STT                   and transcript UI
          |
          v
    Recognised text
          |
          v
      Pega Infinity
   GenAI Agent + Workflow
          |
   Business rules, data,
   validation and case work
          |
          v
     Verified outcome
          |
          v
      Sarvam Bulbul
          TTS
          |
          v
  Spoken response to customer
```

**High-level responsibilities**

-   **React DX component:** Voice controls, microphone interaction,
    transcript presentation and integration with the Pega application.
-   **Sarvam Saaras:** Converts customer speech into text.
-   **Pega Infinity:** Maintains business context, validates
    information, invokes the configured GenAI Agent and advances
    workflows.
-   **Sarvam Bulbul:** Converts the assistant's response into spoken
    audio.

The exact API invocation pattern and credential handling should follow
the current Sarvam API documentation and the deployment architecture. Do
not expose long-lived API keys in browser code.

## Technology stack

-   Pega Infinity 26.1.1
-   Pega Constellation React DX component
-   Pega GenAI Agents and workflows
-   Sarvam AI Saaras Speech-to-Text
-   Sarvam AI Bulbul Text-to-Speech
-   TypeScript / React (for the DX component)

## Repository structure

``` text
.
├── src/
│   └── components/
│       ├── Nt_ntdxCompLib_SarvamVoiceAssistant/   the component and its tests
│       └── shared/
├── docs/
│   └── COMPONENT.md                               setup, settings, data pages
├── .storybook/
├── tasks.config.example.json                      copy to tasks.config.json
├── LICENSE
├── NOTICE.md
└── package.json
```

## Getting started

### Prerequisites

-   Access to a Pega Infinity environment with a Constellation
    application.
-   A compatible Pega Constellation DX component development setup.
-   Sarvam AI API access for the Saaras and Bulbul services used by your
    implementation.
-   Node.js and npm versions supported by the DX component build
    tooling.

### 1. Clone the repository

``` bash
git clone https://github.com/pegageekcollab2026/sarvamvoiceassistant.git
```

### 2. Install dependencies

``` bash
npm install
```

### 3. Configure API access

The component reads the Sarvam key from a Pega data page
(`D_SarvamConfig` by default). Leave that setting blank to use the
browser's own speech features instead. Never commit API keys, access
tokens or production secrets.

Copy `tasks.config.example.json` to `tasks.config.json` and set your Pega
server. Git ignores that file.

### 4. Try and check the component

``` bash
npm run startStorybook   # runs with a fake agent, no Pega server needed
npm test
npm run lint
```

### 5. Publish and configure in Pega

1.  Build the DX component using the supported Pega DX component
    tooling.
2.  Publish/import the component into the target Pega environment using
    the applicable Constellation component deployment process.
3.  Add the component to the relevant Constellation view.
4.  Configure the application-specific Pega Agent and workflow.
5.  Configure Sarvam connectivity and verify microphone permissions, STT
    transcription and TTS playback.

## Configuration

The component is intended to be reusable across applications.
Business-specific behaviour should be configured through the Pega
application, Agent instructions, data model and workflows rather than
hard-coded into the voice UI.

Typical configuration concerns include:

-   Supported language and voice.
-   Sarvam STT/TTS model and API settings.
-   Pega application and service endpoints.
-   Agent capabilities and permitted business actions.
-   Required fields and confirmation rules.
-   Error handling and session timeouts.

The property names, data pages and agent reply format are in the
[component guide](docs/COMPONENT.md).

## Security and responsible use

-   Keep API keys and long-lived credentials out of browser bundles and
    source control.
-   Authenticate users through the host Pega application.
-   Resolve customer identity and permissions on the trusted Pega side.
-   Validate all business actions in Pega; do not rely on transcript
    text as proof of identity or authorisation.
-   Require explicit confirmation for consequential actions such as
    submitting claims or making bookings.
-   Avoid logging sensitive voice transcripts unless required and
    approved.
-   Apply appropriate data-retention, consent and privacy policies.

## Roadmap

-   [x] Build a custom Pega Constellation voice component using Sarvam
    Saaras and Bulbul.
-   [x] Publish and use the component in a Pega holiday-booking
    application.
-   [ ] Improve reusable configuration for multiple business
    applications.
-   [ ] Demonstrate an end-to-end voice-driven booking workflow.
-   [ ] Add an insurance claim reporting scenario.
-   [ ] Improve multilingual conversation handling and recovery from STT
    errors.
-   [ ] Add task progress, confirmation and audit feedback to the voice
    experience.
-   [ ] Evaluate telephone-channel integration.

## Demo

Add your demo video, hosted application link and screenshots here when
available.

-   **Demo video:** *[Demo Video](https://drive.google.com/file/d/1LzOYawGrk4O3peDX3sAwsB0fhD8aRtBc/view?usp=sharing)*
-   **Live application:** *[Live Application](https://wam7lly3.pegace.net/prweb/PRWebLDAP1)*
-   **Screenshots:** See `docs/screenshots/` when populated.
-   Please drop me an email at pegageekcollab@gmail.com if you want to access the live application with Sarvam STT and TTS as we have limited credits. Currently its running with Java voice api with browser voice support.

## Built for the Sarvam AI Hackathon

This project uses Sarvam AI speech capabilities, including:

-   **Saaras** --- speech-to-text.
-   **Bulbul** --- text-to-speech.
-   **bulbul:v4-pro** --- Early access.

The project combines these voice capabilities with Pega's enterprise
workflow and GenAI Agent capabilities to demonstrate how spoken
conversations can initiate and complete real business processes.

## Contributing

Contributions, suggestions and feedback are welcome. Please open an
issue to discuss significant changes before submitting a pull request.

## License

The original code is under the [MIT License](LICENSE). Files from Pega's
project template and the Pega packages have their own terms, which limit
them to use with Pega software. See [NOTICE.md](NOTICE.md).
