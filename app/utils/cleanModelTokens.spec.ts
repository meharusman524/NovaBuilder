import { describe, expect, it } from 'vitest';
import { cleanModelTokens, createStreamingTokenCleaner } from './cleanModelTokens';

describe('cleanModelTokens', () => {
  it('strips <|channel>thought blocks and raw LLM control tokens while preserving JSX and artifact tags', () => {
    const input =
      '<|channel>thought\nLet us build it.<channel|><boltArtifact id="app" title="App"><boltAction type="file" filePath="src/App.tsx">export function App() { return <div className="text-white">Hi</div>; }</boltAction></boltArtifact><|im_end|><|endoftext|>';

    expect(cleanModelTokens(input)).toBe(
      '<boltArtifact id="app" title="App"><boltAction type="file" filePath="src/App.tsx">export function App() { return <div className="text-white">Hi</div>; }</boltAction></boltArtifact>',
    );
  });

  it('strips complete and unclosed <think> blocks anywhere in the string', () => {
    expect(cleanModelTokens('<think>Drafting outline silently...</think>## Heading Text')).toBe('## Heading Text');
    expect(cleanModelTokens('Visible conclusion.<think>Trailing unclosed reasoning...')).toBe('Visible conclusion.');
  });

  it('preserves a single word-boundary space when stripped tokens separate adjacent words', () => {
    expect(cleanModelTokens('Hello<channel|>world')).toBe('Hello world');
    expect(cleanModelTokens('Quick<think>reasoning note</think>Summary')).toBe('Quick Summary');
    expect(cleanModelTokens('Done.<|endoftext|>Next')).toBe('Done. Next');
    expect(cleanModelTokens('Hello<|endoftext|>!')).toBe('Hello!');
  });

  it('strips control tokens and reasoning blocks split across streaming chunk boundaries', () => {
    const cleaner = createStreamingTokenCleaner();
    const chunks = ['Hello <cha', 'nnel|>world <', '|endofte', 'xt|>!<|im_', 'end|>'];

    const output = chunks.map((chunk) => cleaner.push(chunk)).join('') + cleaner.flush();

    expect(output).toBe('Hello world !');
  });

  it('preserves boundary spaces across separate streaming chunks when tokens strip between words', () => {
    const cleaner = createStreamingTokenCleaner();
    const chunks = ['First', '<think>inner', ' thought</think>', 'Second', '<channel|>', 'Third'];

    const output = chunks.map((chunk) => cleaner.push(chunk)).join('') + cleaner.flush();

    expect(output).toBe('First Second Third');
  });

  it('strips unclosed <think> tail on streaming flush', () => {
    const cleaner = createStreamingTokenCleaner();

    const output = cleaner.push('Final paragraph.<th') + cleaner.push('ink>unclosed reasoning tail') + cleaner.flush();

    expect(output).toBe('Final paragraph.');
  });

  it('flushes incomplete non-token angle bracket tails cleanly at stream end', () => {
    const cleaner = createStreamingTokenCleaner();
    const output = cleaner.push('x < y and <div>ok</div>') + cleaner.flush();

    expect(output).toBe('x < y and <div>ok</div>');
  });
});
