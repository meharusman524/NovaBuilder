import { describe, expect, it } from 'vitest';
import { cleanModelTokens, createStreamingTokenCleaner } from './cleanModelTokens';

describe('cleanModelTokens', () => {
  it('strips raw LLM control tokens while preserving JSX and artifact tags', () => {
    const input =
      '<|channel>thought\nLet us build it.<channel|><boltArtifact id="app" title="App"><boltAction type="file" filePath="src/App.tsx">export function App() { return <div className="text-white">Hi</div>; }</boltAction></boltArtifact><|im_end|><|endoftext|>';

    expect(cleanModelTokens(input)).toBe(
      'thought\nLet us build it.<boltArtifact id="app" title="App"><boltAction type="file" filePath="src/App.tsx">export function App() { return <div className="text-white">Hi</div>; }</boltAction></boltArtifact>',
    );
  });

  it('strips control tokens split across streaming chunk boundaries', () => {
    const cleaner = createStreamingTokenCleaner();
    const chunks = ['Hello <cha', 'nnel|>world <', '|endofte', 'xt|>!<|im_', 'end|>'];

    const output = chunks.map((chunk) => cleaner.push(chunk)).join('') + cleaner.flush();

    expect(output).toBe('Hello world !');
  });

  it('flushes incomplete non-token angle bracket tails cleanly at stream end', () => {
    const cleaner = createStreamingTokenCleaner();
    const output = cleaner.push('x < y and <div>ok</div>') + cleaner.flush();

    expect(output).toBe('x < y and <div>ok</div>');
  });
});
