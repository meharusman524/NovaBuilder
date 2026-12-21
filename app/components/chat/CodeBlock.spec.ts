// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { inferTargetFilePath, normalizeProjectTargetPath } from './CodeBlock';
import { OLLAMA_LOCAL_SYSTEM_PROMPT } from '~/lib/common/prompts/local-ollama-prompt';
import { WORK_DIR } from '~/utils/constants';

describe('CodeBlock apply-to-file helpers', () => {
  it('infers target path from leading file comment, matching selected file, or language default', () => {
    expect(inferTargetFilePath('// src/components/Hero.tsx\nexport const Hero = () => null;', 'tsx')).toBe(
      'src/components/Hero.tsx',
    );
    expect(inferTargetFilePath('body { color: white; }', 'css', `${WORK_DIR}/src/theme.css`)).toBe('src/theme.css');
    expect(inferTargetFilePath('export const x = 1;', 'tsx', `${WORK_DIR}/src/theme.css`)).toBe('src/App.tsx');
    expect(inferTargetFilePath('print("hi")', 'python')).toBe('main.py');
  });

  it('normalizes valid relative paths and rejects traversal or empty paths', () => {
    expect(normalizeProjectTargetPath('src/App.tsx')).toEqual({
      relativePath: 'src/App.tsx',
      fullPath: `${WORK_DIR}/src/App.tsx`,
    });
    expect(normalizeProjectTargetPath('./src/index.css')).toEqual({
      relativePath: 'src/index.css',
      fullPath: `${WORK_DIR}/src/index.css`,
    });
    expect(normalizeProjectTargetPath(`${WORK_DIR}/src/main.tsx`)).toEqual({
      relativePath: 'src/main.tsx',
      fullPath: `${WORK_DIR}/src/main.tsx`,
    });
    expect(normalizeProjectTargetPath('').error).toBeTruthy();
    expect(normalizeProjectTargetPath('../secrets.env').error).toBeTruthy();
    expect(normalizeProjectTargetPath('src/').error).toBeTruthy();
  });

  it('instructs Ollama local models to use boltArtifact tags instead of chat code blocks', () => {
    expect(OLLAMA_LOCAL_SYSTEM_PROMPT).toContain('<boltArtifact');
    expect(OLLAMA_LOCAL_SYSTEM_PROMPT).toContain('<boltAction type="file"');
    expect(OLLAMA_LOCAL_SYSTEM_PROMPT).toMatch(/NEVER paste source code/i);
  });
});
