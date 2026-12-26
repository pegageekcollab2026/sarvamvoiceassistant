// Renders the light formatting an agent may use (paragraphs, bullet and numbered lists, **bold**) as React
// elements. Nothing is injected as HTML, so model output can never run script or break the page.
import type { ReactNode } from 'react';
import { Text } from '@pega/cosmos-react-core';

type Block = { kind: 'p'; lines: string[] } | { kind: 'ul' | 'ol'; items: string[] };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/** Splits text into paragraphs and lists. */
export const toBlocks = (text: string): Block[] => {
  const blocks: Block[] = [];
  text.split(/\r?\n/).forEach(rawLine => {
    const line = rawLine.trimEnd();
    const last = blocks[blocks.length - 1];
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    if (!line.trim()) {
      blocks.push({ kind: 'p', lines: [] });
    } else if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol';
      const item = (bullet ?? numbered)![1];
      if (last?.kind === kind) last.items.push(item);
      else blocks.push({ kind, items: [item] });
    } else if (last?.kind === 'p') {
      last.lines.push(line.trim());
    } else {
      blocks.push({ kind: 'p', lines: [line.trim()] });
    }
  });
  return blocks.filter(block =>
    block.kind === 'p' ? block.lines.length > 0 : block.items.length > 0
  );
};

/** Turns **bold** runs into <strong>. */
const renderInline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*)/g).map((part, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    // Parts never reorder, so the index is a stable key.
    // eslint-disable-next-line react/no-array-index-key
    return bold ? <strong key={index}>{bold[1]}</strong> : part;
  });

const RichText = ({ text }: { text: string }) => (
  <div className='vaa-rich'>
    {toBlocks(text).map((block, index) => {
      // Blocks are derived from immutable message text, so their order is stable.
      const key = `${block.kind}-${index}`;
      if (block.kind === 'p') {
        return (
          <Text key={key} as='p'>
            {renderInline(block.lines.join(' '))}
          </Text>
        );
      }
      const List = block.kind;
      return (
        <List key={key}>
          {block.items.map((item, itemIndex) => (
            // Items can repeat and never reorder, so the position is the stable key.
            // eslint-disable-next-line react/no-array-index-key
            <li key={itemIndex}>
              <Text>{renderInline(item)}</Text>
            </li>
          ))}
        </List>
      );
    })}
  </div>
);

export default RichText;
