import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ElementInfo } from './Inspector';
import { InspectorPanel } from './InspectorPanel';

function makeSelectedElement(overrides: Partial<ElementInfo> = {}): ElementInfo {
  return {
    displayText: '<button class="cta">Save</button>',
    tagName: 'BUTTON',
    className: 'cta',
    id: 'cta-btn',
    textContent: 'Save',
    styles: {
      color: '#ffffff',
      'background-color': '#7c5cff',
      'border-radius': '8px',
    },
    hasChildElements: false,
    rect: { x: 0, y: 0, width: 100, height: 36, top: 0, left: 0 },
    visualEdits: [{ property: 'border-radius', value: '16px' }],
    ...overrides,
  };
}

describe('InspectorPanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('applies quick radius and shadow presets and confirms source code diffs', async () => {
    const onStyleChange = vi.fn();
    const onConfirmApplyToCode = vi.fn(async () => undefined);

    const onPreviewSourceEdits = vi.fn(() => ({
      matched: true,
      filePath: '/home/project/src/App.tsx',
      summary: 'Updated <button> in /home/project/src/App.tsx',
      diffChanges: [
        { count: 1, removed: true, added: false, value: '<button id="cta-btn">Save</button>' },
        {
          count: 1,
          added: true,
          removed: false,
          value: '<button id="cta-btn" style={{ borderRadius: "16px" }}>Save</button>',
        },
      ],
    }));

    render(
      <InspectorPanel
        selectedElement={makeSelectedElement()}
        onStyleChange={onStyleChange}
        onTextChange={vi.fn()}
        onUndo={vi.fn()}
        onReset={vi.fn()}
        canUndo
        onClose={vi.fn()}
        onPreviewSourceEdits={onPreviewSourceEdits}
        onConfirmApplyToCode={onConfirmApplyToCode}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '16px' }));
    expect(onStyleChange).toHaveBeenCalledWith('border-radius', '16px');

    fireEvent.click(screen.getByRole('button', { name: 'Soft' }));
    expect(onStyleChange).toHaveBeenCalledWith('box-shadow', '0 4px 16px rgba(15, 23, 42, 0.14)');

    fireEvent.click(screen.getByRole('button', { name: 'Apply to Code' }));
    expect(screen.getByText('Updated <button> in /home/project/src/App.tsx')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Save' }));
    await waitFor(() => expect(onConfirmApplyToCode).toHaveBeenCalledTimes(1));
  });

  it('offers Ask AI to Apply when static source matching is unavailable', () => {
    const onAskAiToApply = vi.fn();
    const element = makeSelectedElement();

    render(
      <InspectorPanel
        selectedElement={element}
        onStyleChange={vi.fn()}
        onTextChange={vi.fn()}
        onUndo={vi.fn()}
        onReset={vi.fn()}
        canUndo={false}
        onClose={vi.fn()}
        onPreviewSourceEdits={() => ({
          matched: false,
          summary: 'Could not uniquely locate <button> in project source files.',
          diffChanges: [],
          reason: 'Dynamic JSX element.',
        })}
        onAskAiToApply={onAskAiToApply}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Apply to Code' }));
    expect(screen.getByText('Dynamic JSX element.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ask AI to Apply' }));
    expect(onAskAiToApply).toHaveBeenCalledWith(element);
  });
});
