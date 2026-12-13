// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseChat } from './BaseChat';
import { workbenchStore } from '~/lib/stores/workbench';

vi.mock('~/components/workbench/Workbench.client', () => ({
  Workbench: ({ chatStarted }: { chatStarted?: boolean }) => (
    <div data-testid="mock-workbench" data-chat-started={String(Boolean(chatStarted))}>
      Workbench Ready
    </div>
  ),
}));

vi.mock('~/components/sidebar/Menu.client', () => ({
  Menu: () => null,
}));

vi.mock('./ChatBox', () => ({
  ChatBox: () => <div data-testid="mock-chatbox" />,
}));

vi.mock('./UserHomeApp', () => ({
  default: () => <div data-testid="mock-home" />,
}));

vi.mock('./load-transcript', async () => {
  const { atom } = await import('nanostores');
  return {
    transcriptModule: atom({}),
    loadTranscript: vi.fn(() => Promise.resolve(() => null)),
  };
});

describe('BaseChat Open workbench', () => {
  beforeEach(() => {
    workbenchStore.showWorkbench.set(false);
    vi.stubGlobal(
      'ResizeObserver',
      class ResizeObserver {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the chat container below z-workbench and mounts the workbench when Open workbench is clicked', async () => {
    const { container } = render(
      <MemoryRouter>
        <BaseChat chatStarted isSavedChat showSidebar={false} />
      </MemoryRouter>,
    );

    const reopenButton = screen.getByRole('button', { name: 'Open workbench' });
    expect(reopenButton.className).toContain('z-workbench');

    // Sibling chat wrapper must stay below .z-workbench (z-index: 3) so clicks reach the button.
    const chatWrapper = container.querySelector('.modern-scrollbar');
    expect(chatWrapper?.className).toContain('z-[1]');
    expect(chatWrapper?.className).not.toContain('z-10');

    expect(screen.queryByTestId('mock-workbench')).toBeNull();

    fireEvent.click(reopenButton);

    expect(workbenchStore.showWorkbench.get()).toBe(true);

    await waitFor(() => {
      expect(screen.getByTestId('mock-workbench')).toBeTruthy();
    });

    expect(screen.queryByRole('button', { name: 'Open workbench' })).toBeNull();
  });
});
