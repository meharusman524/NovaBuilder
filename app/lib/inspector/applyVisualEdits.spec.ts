import { describe, expect, it } from 'vitest';
import { findAndApplyVisualEdits } from './applyVisualEdits';
import type { ElementInfo } from '~/components/workbench/Inspector';
import type { FileMap } from '~/lib/stores/files';

function makeElementInfo(overrides: Partial<ElementInfo> = {}): ElementInfo {
  return {
    displayText: '<button class="hero-cta">Get Started</button>',
    tagName: 'BUTTON',
    className: 'hero-cta',
    id: '',
    textContent: 'Get Started',
    styles: { color: '#ffffff', 'border-radius': '8px' },
    hasChildElements: false,
    rect: { x: 0, y: 0, width: 120, height: 40, top: 0, left: 0 },
    ...overrides,
  };
}

describe('findAndApplyVisualEdits', () => {
  it('applies JSX inline styles and text edits cleanly to matched elements', () => {
    const files: FileMap = {
      '/home/project/src/App.tsx': {
        type: 'file',
        isBinary: false,
        content: `export function App() {
  return (
    <section>
      <button className="hero-cta">Get Started</button>
    </section>
  );
}`,
      },
    };

    const result = findAndApplyVisualEdits(
      files,
      makeElementInfo({
        visualEdits: [
          { property: 'border-radius', value: '16px' },
          { property: 'box-shadow', value: '0 4px 16px rgba(15, 23, 42, 0.14)' },
          { property: 'textContent', value: 'Launch Now' },
        ],
      }),
    );

    expect(result.matched).toBe(true);
    expect(result.filePath).toBe('/home/project/src/App.tsx');
    expect(result.updatedContent).toContain('borderRadius: "16px"');
    expect(result.updatedContent).toContain('boxShadow: "0 4px 16px rgba(15, 23, 42, 0.14)"');
    expect(result.updatedContent).toContain('>Launch Now</button>');
  });

  it('merges HTML inline styles and escapes angle brackets in updated text', () => {
    const files: FileMap = {
      '/home/project/index.html': {
        type: 'file',
        isBinary: false,
        content: `<h1 id="hero-title" style="color: #111">Welcome</h1>`,
      },
    };

    const result = findAndApplyVisualEdits(
      files,
      makeElementInfo({
        tagName: 'H1',
        id: 'hero-title',
        className: '',
        textContent: 'Welcome',
        visualEdits: [
          { property: 'color', value: '#7c5cff' },
          { property: 'textContent', value: 'A < B' },
        ],
      }),
    );

    expect(result.matched).toBe(true);
    expect(result.updatedContent).toContain('style="color: #7c5cff"');
    expect(result.updatedContent).toContain('>A &lt; B</h1>');
  });

  it('rejects ambiguous multi-match candidates safely so AI fallback can handle them', () => {
    const files: FileMap = {
      '/home/project/src/List.tsx': {
        type: 'file',
        isBinary: false,
        content: `export function List() {
  return (
    <div>
      <button className="pill-btn">Select</button>
      <button className="pill-btn">Select</button>
    </div>
  );
}`,
      },
    };

    const result = findAndApplyVisualEdits(
      files,
      makeElementInfo({
        className: 'pill-btn',
        textContent: 'Select',
        visualEdits: [{ property: 'opacity', value: '0.8' }],
      }),
    );

    expect(result.matched).toBe(false);
    expect(result.summary).toContain('Multiple source matches');
  });
});
