// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { atom } from 'nanostores';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Header } from '~/components/header/Header';
import { Menu } from '~/components/sidebar/Menu.client';
import { chatStore } from '~/lib/stores/chat';
import { setSidebarOpen } from '~/lib/stores/sidebar';

vi.mock('~/components/@settings/tabs/providers/local/LocalProvidersTab', () => ({
  default: () => <div data-testid="local-providers-view">Local Providers View</div>,
}));

vi.mock('~/components/@settings/tabs/providers/cloud/CloudProvidersTab', () => ({
  default: () => <div data-testid="cloud-providers-view">Cloud Providers View</div>,
}));

vi.mock('~/components/@settings/core/ControlPanel', () => ({
  ControlPanel: ({ open }: { open: boolean }) => (open ? <div data-testid="control-panel-modal">Settings</div> : null),
}));

vi.mock('~/lib/persistence', () => ({
  db: undefined,
  deleteById: vi.fn(),
  getAllChatRecords: vi.fn().mockResolvedValue([]),
  chatId: atom<string | undefined>(undefined),
  description: atom<string | undefined>(undefined),
  getChatHistoryTitle: vi.fn(() => 'Chat'),
  invalidateChatCache: vi.fn(),
  migrateChatMessages: vi.fn(),
  useChatHistory: () => ({ duplicateCurrentChat: vi.fn(), exportChat: vi.fn() }),
}));

describe('NovaBuilder sidebar, templates, and models navigation', () => {
  beforeEach(() => {
    localStorage.clear();
    chatStore.setKey('started', true);
    setSidebarOpen(true);
  });

  afterEach(() => {
    chatStore.setKey('started', false);
    cleanup();
  });

  it('manually hides and re-opens the sidebar rail from sidebar and header buttons', () => {
    render(
      <MemoryRouter>
        <Header />
        <Menu />
      </MemoryRouter>,
    );

    expect(screen.getByRole('complementary', { name: 'Primary navigation' })).toBeTruthy();

    // Hide using the button inside the sidebar rail
    const hideButtons = screen.getAllByRole('button', { name: 'Hide sidebar' });
    fireEvent.click(hideButtons[hideButtons.length - 1]);

    expect(screen.queryByRole('complementary', { name: 'Primary navigation' })).toBeNull();

    // Re-open using the header button
    fireEvent.click(screen.getByRole('button', { name: 'Open sidebar' }));
    expect(screen.getByRole('complementary', { name: 'Primary navigation' })).toBeTruthy();
  });

  it('opens the Templates modal from the sidebar with starter templates', () => {
    render(
      <MemoryRouter>
        <Menu />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Templates' }));

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Start a blank/i }).length).toBeGreaterThan(0);
  });

  it('opens the dedicated Models modal without nesting the Settings sidebar', () => {
    render(
      <MemoryRouter>
        <Menu />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Models' }));

    expect(screen.getByTestId('local-providers-view')).toBeTruthy();
    expect(screen.queryByTestId('control-panel-modal')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cloud Providers' }));
    expect(screen.getByTestId('cloud-providers-view')).toBeTruthy();
  });
});
