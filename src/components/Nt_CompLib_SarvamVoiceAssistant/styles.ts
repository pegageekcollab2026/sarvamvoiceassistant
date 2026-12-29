// Visuals Cosmos cannot express: gradients, the step tracker, hero crossfade, chat bubbles and voice animations.
// The palette is warm sunset tones with cool accents for chat. An authored brand colour replaces the coral and
// tints the companion colours, so gradients stay in harmony. Surface and text colours come from the theme, as
// transient props, because the Cosmos theme does not reach this file.
import styled, { createGlobalStyle, css, keyframes } from 'styled-components';

interface WrapperProps {
  /** A sanitised CSS colour, or '' for the default palette. */
  $brand: string;
  $surface: string;
  $muted: string;
  $text: string;
}

const pulse = keyframes`
  0% { box-shadow: 0 0 0 0 var(--vaa-glow), 0 0 0 0 var(--vaa-glow-2); }
  70% { box-shadow: 0 0 0 1rem transparent, 0 0 0 2rem transparent; }
  100% { box-shadow: 0 0 0 0 transparent, 0 0 0 0 transparent; }
`;

const spin = keyframes`
  to { transform: rotate(360deg); }
`;

const bounce = keyframes`
  0%, 80%, 100% { transform: translateY(0); opacity: 0.5; }
  40% { transform: translateY(-0.35rem); opacity: 1; }
`;

const rise = keyframes`
  from { opacity: 0; transform: translateY(0.6rem) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
`;

const drift = keyframes`
  0%, 100% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
`;

/**
 * Hides parts of a self-service portal around the component, only while it is shown and only when the author
 * asks for it: the portal header placed directly in main, the summary item at the top of a header in main,
 * and the anonymous user's account button in the app header. Nothing is removed; unmounting the component
 * brings them back.
 */
export const HidePortalChrome = createGlobalStyle`
  main > header,
  main header > div[data-testid=':summary-item:'],
  app-root header button[aria-label='Account - Anonymous User'],
  app-root header button[label='Account - Anonymous User'] {
    display: none !important;
  }
`;

export default styled.div<WrapperProps>(
  ({ $brand, $surface, $muted, $text }) => css`
    /* Palette */
    --vaa-accent: ${$brand || '#f26b3a'};
    --vaa-pink: ${$brand ? `color-mix(in srgb, ${$brand} 55%, #e8467c)` : '#e8467c'};
    --vaa-amber: ${$brand ? `color-mix(in srgb, ${$brand} 45%, #ffb547)` : '#ffb547'};
    --vaa-teal: #14b8a6;
    --vaa-indigo: #6366f1;
    --vaa-grad: linear-gradient(135deg, var(--vaa-accent) 0%, var(--vaa-pink) 100%);
    --vaa-grad-warm: linear-gradient(
      135deg,
      var(--vaa-amber) 0%,
      var(--vaa-accent) 50%,
      var(--vaa-pink) 100%
    );
    --vaa-grad-cool: linear-gradient(135deg, var(--vaa-teal) 0%, var(--vaa-indigo) 100%);
    --vaa-glow: color-mix(in srgb, var(--vaa-accent) 45%, transparent);
    --vaa-glow-2: color-mix(in srgb, var(--vaa-pink) 25%, transparent);
    --vaa-tint: color-mix(in srgb, var(--vaa-accent) 10%, ${$surface});
    --vaa-tint-pink: color-mix(in srgb, var(--vaa-pink) 8%, ${$surface});
    --vaa-surface: ${$surface};
    --vaa-muted: ${$muted};
    --vaa-line: color-mix(in srgb, ${$text} 12%, transparent);
    --vaa-shadow:
      0 1rem 2.5rem color-mix(in srgb, var(--vaa-accent) 14%, transparent),
      0 0.25rem 0.75rem color-mix(in srgb, ${$text} 6%, transparent);

    position: relative;
    isolation: isolate;
    padding: 1.5rem;
    border-radius: 1.5rem;
    background:
      radial-gradient(
        40rem 22rem at 0% 0%,
        color-mix(in srgb, var(--vaa-amber) 22%, transparent),
        transparent 70%
      ),
      radial-gradient(
        36rem 24rem at 100% 10%,
        color-mix(in srgb, var(--vaa-pink) 18%, transparent),
        transparent 70%
      ),
      radial-gradient(
        40rem 26rem at 50% 110%,
        color-mix(in srgb, var(--vaa-teal) 14%, transparent),
        transparent 70%
      ),
      ${$muted};

    .vaa-display {
      font-family: 'Playfair Display', Georgia, 'Times New Roman', serif;
      letter-spacing: -0.01em;
    }
    .vaa-card .vaa-display.vaa-gradient-text {
      font-size: 2rem;
      line-height: 1.2;
      background: var(--vaa-grad-warm);
      background-size: 200% 200%;
      -webkit-background-clip: text;
      background-clip: text;
      -webkit-text-fill-color: transparent;
      color: transparent;
      animation: ${drift} 8s ease infinite;
    }

    /* Step tracker */
    .vaa-stepper {
      display: flex;
      list-style: none;
      margin: 0 0 1.5rem;
      padding: 1.25rem 0.5rem 1rem;
      border-radius: 1.25rem;
      background: color-mix(in srgb, ${$surface} 85%, transparent);
      backdrop-filter: blur(8px);
      box-shadow: var(--vaa-shadow);
    }
    .vaa-step {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.45rem;
      position: relative;
    }
    .vaa-step:not(:last-child)::after {
      content: '';
      position: absolute;
      top: 1.1rem;
      left: calc(50% + 1.5rem);
      right: calc(-50% + 1.5rem);
      height: 3px;
      border-radius: 3px;
      background: var(--vaa-line);
      transition: background 0.5s ease;
    }
    .vaa-step--done:not(:last-child)::after {
      background: var(--vaa-grad);
    }
    .vaa-step-dot {
      display: grid;
      place-items: center;
      inline-size: 2.3rem;
      block-size: 2.3rem;
      border-radius: 50%;
      border: 2px solid var(--vaa-line);
      background: ${$surface};
      transition:
        transform 0.3s ease,
        box-shadow 0.3s ease;
    }
    .vaa-step--done .vaa-step-dot,
    .vaa-step--current .vaa-step-dot {
      border-color: transparent;
      background: var(--vaa-grad);
      color: #fff;
    }
    .vaa-step--done .vaa-step-dot *,
    .vaa-step--current .vaa-step-dot * {
      color: inherit;
    }
    .vaa-step--current .vaa-step-dot {
      transform: scale(1.12);
      box-shadow:
        0 0 0 0.3rem var(--vaa-tint),
        0 0.4rem 1rem var(--vaa-glow);
    }
    .vaa-step--current .vaa-step-label,
    .vaa-step--done .vaa-step-label {
      color: var(--vaa-accent);
      font-weight: 600;
    }

    /* Cards */
    .vaa-column {
      min-inline-size: 0;
      inline-size: 100%;
    }
    /* A column stretched to the row's height passes that height on to its card. */
    .vaa-column > .vaa-card:not(.vaa-conversation) {
      block-size: 100%;
    }
    /*
     * The conversation fills its column instead of sizing to its messages: the row's height comes from
     * the other card (at least the minimum here), and the messages scroll inside.
     */
    .vaa-column--chat {
      position: relative;
      min-block-size: 36rem;
    }
    .vaa-column--chat > .vaa-conversation {
      position: absolute;
      inset: 0;
    }
    /* The start card's content fills that height, so the consent can sit at the bottom. */
    .vaa-card--start {
      display: flex;
      flex-direction: column;
    }
    .vaa-start-content,
    .vaa-start {
      display: flex;
      flex: 1;
      flex-direction: column;
    }
    .vaa-consent--bottom {
      margin-block-start: auto;
    }
    .vaa-card {
      border: 1px solid transparent;
      border-radius: 1.25rem;
      background:
        linear-gradient(${$surface}, ${$surface}) padding-box,
        linear-gradient(
            135deg,
            color-mix(in srgb, var(--vaa-amber) 60%, transparent),
            color-mix(in srgb, var(--vaa-pink) 40%, transparent),
            color-mix(in srgb, var(--vaa-teal) 40%, transparent)
          )
          border-box;
      box-shadow: var(--vaa-shadow);
      animation: ${rise} 0.5s ease;
    }
    .vaa-pill {
      display: inline-flex;
      align-self: flex-start;
      align-items: center;
      gap: 0.4rem;
      padding: 0.4rem 1rem;
      border-radius: 999px;
      background: var(--vaa-grad);
      color: #fff;
      box-shadow: 0 0.35rem 1rem var(--vaa-glow);
    }
    .vaa-pill * {
      color: inherit;
    }

    /* Hero carousel */
    .vaa-hero {
      position: relative;
      block-size: 18rem;
      border-radius: 1rem;
      overflow: hidden;
      background: var(--vaa-grad-warm);
      box-shadow: 0 0.75rem 2rem var(--vaa-glow);
    }
    .vaa-hero-img {
      position: absolute;
      inset: 0;
      inline-size: 100%;
      block-size: 100%;
      object-fit: cover;
      opacity: 0;
      transform: scale(1.06);
      transition:
        opacity 1.2s ease,
        transform 6s ease;
    }
    .vaa-hero-img.is-active {
      opacity: 1;
      transform: scale(1);
    }
    .vaa-hero-caption {
      position: absolute;
      inset-inline: 0;
      inset-block-end: 0;
      display: flex;
      flex-direction: column;
      padding: 2.5rem 1.5rem 1.1rem;
      background: linear-gradient(
        180deg,
        transparent 0%,
        color-mix(in srgb, var(--vaa-accent) 70%, transparent) 45%,
        color-mix(in srgb, var(--vaa-pink) 85%, transparent) 100%
      );
      color: #fff;
    }
    .vaa-hero-title {
      font-size: 1.85rem;
      color: inherit;
      text-shadow: 0 2px 12px rgb(0 0 0 / 25%);
    }
    .vaa-hero-subtitle {
      color: inherit;
      opacity: 0.95;
    }
    .vaa-hero-toggle {
      position: absolute;
      inset-block-start: 0.75rem;
      inset-inline-end: 0.75rem;
      z-index: 1;
    }
    .vaa-hero-toggle button {
      border: none;
      background: rgb(255 255 255 / 30%);
      color: #fff;
      backdrop-filter: blur(6px);
    }
    .vaa-hero-toggle button:hover {
      background: rgb(255 255 255 / 50%);
    }
    .vaa-progress-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem 1rem;
      margin-block-end: 1rem;
    }
    .vaa-details-icon {
      display: grid;
      flex-shrink: 0;
      place-items: center;
      inline-size: 3rem;
      block-size: 3rem;
      border-radius: 50%;
      background: color-mix(in srgb, var(--vaa-accent) 16%, transparent);
      color: var(--vaa-accent);
      font-size: 1.3rem;
    }
    .vaa-language-note {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.3rem 0.75rem;
      border: 1px solid var(--vaa-line);
      border-radius: 999px;
      background: ${$surface};
      font-size: 0.875rem;
    }
    .vaa-progress {
      padding: 1rem 1.25rem;
      border-radius: 1rem;
      border-inline-start: 4px solid var(--vaa-accent);
      background: linear-gradient(135deg, var(--vaa-tint) 0%, var(--vaa-tint-pink) 100%);
      animation: ${rise} 0.4s ease;
    }

    /* Mode choice */
    .vaa-mode {
      flex: 1;
      position: relative;
      overflow: hidden;
      isolation: isolate;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.4rem;
      padding: 1.75rem 1rem 1.5rem;
      border: 1px solid var(--vaa-line);
      border-radius: 1.25rem;
      background: ${$surface};
      color: inherit;
      font: inherit;
      text-align: center;
      cursor: pointer;
      transition:
        transform 0.25s ease,
        box-shadow 0.25s ease,
        border-color 0.25s ease;
    }
    .vaa-mode::before {
      content: '';
      position: absolute;
      inset-inline: 0;
      inset-block-start: 0;
      block-size: 4px;
      background: var(--vaa-card-grad);
    }
    .vaa-mode::after {
      content: '';
      position: absolute;
      inset: 0;
      z-index: -1;
      background: var(--vaa-card-grad);
      opacity: 0;
      transition: opacity 0.25s ease;
    }
    .vaa-mode--voice {
      --vaa-card-grad: var(--vaa-grad);
      --vaa-card-glow: var(--vaa-glow);
    }
    .vaa-mode--chat {
      --vaa-card-grad: var(--vaa-grad-cool);
      --vaa-card-glow: color-mix(in srgb, #6366f1 35%, transparent);
    }
    .vaa-mode:not(:disabled):hover,
    .vaa-mode:not(:disabled):focus-visible {
      transform: translateY(-0.3rem);
      border-color: transparent;
      box-shadow: 0 1rem 2rem var(--vaa-card-glow);
    }
    .vaa-mode:not(:disabled):hover::after {
      opacity: 0.06;
    }
    .vaa-mode:disabled {
      cursor: not-allowed;
      filter: grayscale(0.7);
      opacity: 0.6;
    }
    .vaa-mode-icon {
      display: grid;
      place-items: center;
      inline-size: 3.75rem;
      block-size: 3.75rem;
      margin-block-end: 0.5rem;
      border-radius: 1.1rem;
      background: var(--vaa-card-grad);
      color: #fff;
      font-size: 1.5rem;
      box-shadow: 0 0.6rem 1.25rem var(--vaa-card-glow);
      transition: transform 0.25s ease;
    }
    .vaa-mode:not(:disabled):hover .vaa-mode-icon {
      transform: rotate(-6deg) scale(1.08);
    }
    .vaa-mode-title {
      font-size: 1.25rem;
      font-weight: 700;
    }
    .vaa-consent {
      padding: 1rem 1.25rem;
      border-radius: 1rem;
      background: linear-gradient(
        135deg,
        var(--vaa-tint) 0%,
        color-mix(in srgb, var(--vaa-teal) 8%, ${$surface}) 100%
      );
    }

    /* Conversation */
    .vaa-conversation {
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .vaa-header {
      background: var(--vaa-grad-warm);
      background-size: 200% 200%;
      animation: ${drift} 10s ease infinite;
      color: #fff;
    }
    .vaa-header * {
      color: inherit;
    }
    .vaa-orb {
      position: relative;
      display: grid;
      place-items: center;
      inline-size: 3rem;
      block-size: 3rem;
      border-radius: 50%;
      background: rgb(255 255 255 / 22%);
      color: #fff;
      backdrop-filter: blur(4px);
      isolation: isolate;
    }
    .vaa-orb::before {
      content: '';
      position: absolute;
      inset: -3px;
      border-radius: 50%;
      background: conic-gradient(from 0deg, #fff, transparent 40%, #fff 70%, transparent);
      -webkit-mask: radial-gradient(
        farthest-side,
        transparent calc(100% - 3px),
        #000 calc(100% - 3px)
      );
      mask: radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px));
      opacity: 0;
      z-index: -1;
    }
    .vaa-orb--speaking::before,
    .vaa-orb--thinking::before,
    .vaa-orb--connecting::before {
      opacity: 0.9;
      animation: ${spin} 1.6s linear infinite;
    }
    .vaa-orb--listening {
      animation: ${pulse} 1.6s ease-out infinite;
    }
    .vaa-status::before {
      content: '';
      display: inline-block;
      inline-size: 0.5rem;
      block-size: 0.5rem;
      margin-inline-end: 0.4rem;
      border-radius: 50%;
      background: rgb(255 255 255 / 55%);
    }
    .vaa-status--speaking::before,
    .vaa-status--listening::before {
      background: #7cffb2;
      box-shadow: 0 0 0.5rem #7cffb2;
    }
    .vaa-transcript {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 1rem;
      padding: 1.25rem;
      overflow-y: auto;
      scroll-behavior: smooth;
      background:
        radial-gradient(20rem 12rem at 100% 0%, var(--vaa-tint-pink), transparent 70%),
        radial-gradient(
          20rem 12rem at 0% 100%,
          color-mix(in srgb, var(--vaa-teal) 7%, transparent),
          transparent 70%
        );
    }
    .vaa-log {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .vaa-row {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      animation: ${rise} 0.35s ease;
    }
    .vaa-row--user {
      justify-content: flex-end;
    }
    .vaa-avatar {
      flex: none;
      display: grid;
      place-items: center;
      inline-size: 2.3rem;
      block-size: 2.3rem;
      border-radius: 50%;
      background: var(--vaa-grad);
      color: #fff;
      font-weight: 700;
      box-shadow: 0 0.3rem 0.8rem var(--vaa-glow);
    }
    .vaa-bubble {
      max-inline-size: 80%;
      padding: 0.85rem 1.1rem;
      border-radius: 1.1rem;
      background: ${$surface};
      box-shadow: 0 0.3rem 1rem color-mix(in srgb, ${$text} 7%, transparent);
      line-height: 1.55;
      transition:
        box-shadow 0.3s ease,
        transform 0.3s ease;
    }
    .vaa-rich p {
      margin: 0 0 0.5rem;
    }
    .vaa-rich p:last-child,
    .vaa-rich ul:last-child,
    .vaa-rich ol:last-child {
      margin-block-end: 0;
    }
    .vaa-rich ul,
    .vaa-rich ol {
      margin: 0.25rem 0 0.5rem;
      padding-inline-start: 1.25rem;
    }
    .vaa-rich li {
      margin-block: 0.2rem;
    }
    .vaa-rich li::marker {
      color: var(--vaa-accent);
    }
    .vaa-rich strong {
      color: var(--vaa-accent);
      font-weight: 700;
    }
    .vaa-hint {
      display: block;
      margin-block-start: 0.6rem;
      padding-block-start: 0.5rem;
      border-block-start: 1px dashed var(--vaa-line);
      font-size: 0.85em;
      font-style: italic;
    }
    .vaa-hint::before {
      content: '💡 ';
      font-style: normal;
    }
    /* Values sit next to their labels, with even spacing between the rows. */
    .vaa-progress dl {
      grid-template-columns: max-content minmax(0, 1fr);
      column-gap: 1.5rem;
      row-gap: 0.5rem;
    }
    .vaa-progress dl dt,
    .vaa-progress dl dd {
      padding-block-end: 0;
    }
    .vaa-row--agent .vaa-bubble {
      border-start-start-radius: 0.3rem;
      border-inline-start: 3px solid var(--vaa-accent);
    }
    .vaa-row--user .vaa-bubble {
      border-start-end-radius: 0.3rem;
      background: var(--vaa-grad);
      color: #fff;
      box-shadow: 0 0.4rem 1rem var(--vaa-glow);
    }
    .vaa-row--user .vaa-bubble * {
      color: inherit;
    }
    .vaa-row.is-speaking .vaa-bubble {
      transform: scale(1.01);
      box-shadow:
        0 0 0 2px var(--vaa-glow),
        0 0.5rem 1.5rem var(--vaa-glow-2);
    }
    .vaa-row.is-interim .vaa-bubble {
      opacity: 0.7;
      font-style: italic;
    }
    .vaa-typing {
      display: inline-flex;
      gap: 0.35rem;
      padding: 0.9rem 1rem;
      border-radius: 1.1rem;
      background: ${$surface};
      box-shadow: 0 0.3rem 1rem color-mix(in srgb, ${$text} 7%, transparent);
    }
    .vaa-typing span {
      inline-size: 0.55rem;
      block-size: 0.55rem;
      border-radius: 50%;
      background: var(--vaa-accent);
      animation: ${bounce} 1.2s infinite ease-in-out;
    }
    .vaa-typing span:nth-child(2) {
      background: var(--vaa-pink);
      animation-delay: 0.15s;
    }
    .vaa-typing span:nth-child(3) {
      background: var(--vaa-amber);
      animation-delay: 0.3s;
    }
    .vaa-error {
      padding: 0 1.25rem 0.5rem;
    }
    .vaa-footer {
      border-block-start: 1px solid var(--vaa-line);
      background: linear-gradient(180deg, ${$surface} 0%, var(--vaa-tint) 100%);
    }
    .vaa-footer .vaa-send {
      border: none;
      background: var(--vaa-grad);
      color: #fff;
      box-shadow: 0 0.35rem 0.9rem var(--vaa-glow);
    }
    .vaa-footer .vaa-send:disabled {
      box-shadow: none;
      filter: grayscale(0.5);
      opacity: 0.45;
    }
    .vaa-orb {
      font-size: 1.3rem;
    }
    .vaa-mic-wrap {
      flex-shrink: 0;
      border-radius: 50%;
    }
    .vaa-mic-wrap--listening {
      animation: ${pulse} 1.6s ease-out infinite;
    }
    /* The microphone sits in the coloured header, so it is white with the accent colour for contrast. */
    .vaa-mic-wrap .vaa-mic {
      /* Sized like the switch and close buttons beside it. */
      inline-size: 2rem;
      block-size: 2rem;
      min-inline-size: 2rem;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: #fff;
      color: var(--vaa-accent);
      font-size: 1rem;
      box-shadow: 0 0.2rem 0.5rem var(--vaa-glow);
      transition:
        transform 0.2s ease,
        box-shadow 0.2s ease;
    }
    .vaa-mic-wrap .vaa-mic:not(:disabled):hover {
      transform: scale(1.06);
    }
    .vaa-mic-wrap--speaking .vaa-mic {
      background: var(--vaa-grad-cool);
      color: #fff;
      box-shadow: 0 0.2rem 0.5rem color-mix(in srgb, #6366f1 35%, transparent);
    }
    .vaa-mic-wrap--listening .vaa-mic {
      transform: scale(1.08);
    }
    .vaa-mic-wrap .vaa-mic:disabled {
      filter: grayscale(0.6);
      opacity: 0.6;
    }

    /* Confirmation shown on the start screen after a completed booking */
    .vaa-notice:focus {
      outline: none;
    }
    .vaa-notice:focus-visible {
      outline: 2px solid var(--vaa-accent);
      outline-offset: 2px;
    }

    .vaa-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .vaa-language {
      inline-size: 12rem;
      max-inline-size: 100%;
      margin-inline-start: auto;
    }

    @media (max-width: 40rem) {
      padding: 0.75rem;
      .vaa-step-label {
        display: none;
      }
      .vaa-hero {
        block-size: 12rem;
      }
      .vaa-column--chat {
        min-block-size: 30rem;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      *,
      *::before,
      *::after {
        animation: none !important;
        transition: none !important;
      }
    }
  `
);
