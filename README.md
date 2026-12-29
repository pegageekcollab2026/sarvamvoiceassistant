# Pega VoiceFlow

**A multilingual, voice-first AI assistant that turns conversations into
completed business workflows.**

Pega VoiceFlow is a reusable voice experience for enterprise applications. Customers can speak naturally in supported Indian languages, explain what they need, and interact with business processes without navigating complex forms or portals.

The solution combines **Sarvam AI Saaras** for speech-to-text (STT), **Sarvam AI Bulbul** for text-to-speech (TTS), and **Pega Infinity** for GenAI Agent orchestration, business rules, case management and workflow automation.

> **The idea:** Voice should not just be another way to interact with an
> application. It should become a way to get things done.

This is an independent project. It is not made, endorsed or supported by Pegasystems or Sarvam.

## Why VoiceFlow?

Many voice assistants can answer questions, but customers often need to complete an action: book a holiday, report an insurance claim, schedule an appointment or raise a service request.

VoiceFlow aims to bridge that gap:

-   Speak naturally instead of navigating multiple screens.
-   Interact in supported Indian languages.
-   Capture information conversationally.
-   Use Pega GenAI Agents and workflows to execute business tasks.
-   Receive spoken updates and clear task-status feedback.

## Current proof of concept

The initial implementation builds on a custom **Pega Constellation React DX component** integrated with Sarvam Saaras and Bulbul APIs.

The component has been published in Pega and used in a holiday-booking application powered by a Pega GenAI Agent and workflow.

The hackathon direction is to evolve this foundation into a reusable voice assistant that can be configured for multiple business domains.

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

-   **React DX component:** Voice controls, microphone interaction, transcript presentation and integration with the Pega application.
-   **Sarvam Saaras:** Converts customer speech into text.
-   **Pega Infinity:** Maintains business context, validates information, invokes the configured GenAI Agent and advances workflows.
-   **Sarvam Bulbul:** Converts the assistant's response into spoken audio.

The exact API invocation pattern and credential handling should follow the current Sarvam API documentation and the deployment architecture. Do not expose long-lived API keys in browser code.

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
│       ├── Nt_CompLib_SarvamVoiceAssistant/       the component and its tests
│       └── shared/
├── docs/
│   └── COMPONENT.md                               setup, settings, data pages
├── .storybook/
├── tasks.config.example.json                      copy to tasks.config.json
├── LICENSE
├── NOTICE.md
└── package.json
```

## Roadmap

-   [x] Build a custom Pega Constellation voice component using Sarvam Saaras and Bulbul.
-   [x] Publish and use the component in a Pega holiday-booking application.
-   [ ] Improve reusable configuration for multiple business applications.
-   [x] Demonstrate an end-to-end voice-driven booking workflow.
-   [ ] Add an insurance claim reporting scenario.
-   [x] Improve multilingual conversation handling and recovery from STT errors.
-   [ ] Add task progress, confirmation and audit feedback to the voice experience.
-   [ ] Evaluate telephone-channel integration.

## Demo

Below are demo video, hosted application link details

-   **Demo video:** *[Demo Video](https://drive.google.com/file/d/1LzOYawGrk4O3peDX3sAwsB0fhD8aRtBc/view?usp=sharing)*
-   **Live application:** *[Live Application](https://wam7lly3.pegace.net/prweb/PRWebLDAP1)*

## Built for the Sarvam AI Hackathon

This project uses Sarvam AI speech capabilities, including:

-   **Saaras** --- speech-to-text.
-   **Bulbul-v4-flash** --- text-to-speech.

The project combines these voice capabilities with Pega's enterprise workflow and GenAI Agent capabilities to demonstrate how spoken conversations can initiate and complete real business processes.

## Contributing

Contributions, suggestions and feedback are welcome. Please open an issue to discuss significant changes before submitting a pull request.

## License

The original code is under the [MIT License](LICENSE). Files from Pega's project template and the Pega packages have their own terms, which limit them to use with Pega software. See [NOTICE.md](NOTICE.md).
