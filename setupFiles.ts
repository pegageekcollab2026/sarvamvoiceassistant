// Modified from the Pega DX Component Builder template; see NOTICE.md.
// jsdom has no CSS Custom Highlight API, which @pega/cosmos-react-core uses as soon as it is imported.
class HighlightStub extends Set<unknown> {
  priority = 0;

  type = 'highlight';
}

const target = globalThis as unknown as Record<string, unknown>;
target.Highlight ??= HighlightStub;
target.CSS ??= {};
(target.CSS as Record<string, unknown>).highlights ??= new Map();

export {};
