// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseChat } from './BaseChat';
import UserHomeApp from './UserHomeApp';

const mockUseReducedMotion = vi.fn(() => false);

vi.mock('framer-motion', async () => {
  const actual = await vi.importActual<typeof import('framer-motion')>('framer-motion');
  return {
    ...actual,
    useReducedMotion: () => mockUseReducedMotion(),
  };
});

describe('UserHomeApp hero banner entrance animations', () => {
  beforeEach(() => {
    localStorage.clear();
    mockUseReducedMotion.mockReturnValue(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders animated hero brand badge, headline, subtitle, 3D laptop preview, and code hologram', () => {
    render(
      <MemoryRouter>
        <UserHomeApp model="Qwen3.5 4B" />
      </MemoryRouter>,
    );

    const badge = screen.getByTestId('hero-brand-badge');
    const title = screen.getByTestId('hero-title');
    const subtitle = screen.getByTestId('hero-subtitle');
    const laptop = screen.getByTestId('hero-laptop-preview');
    const hologram = screen.getByTestId('hero-code-hologram');

    expect(badge).toBeTruthy();
    expect(title.textContent).toContain('Build web apps');
    expect(title.textContent).toContain('AI');
    expect(subtitle.textContent).toContain('Create, edit and run your projects');
    expect(laptop.textContent).toContain('NovaAgent.tsx');
    expect(laptop.textContent).toContain('Qwen3.5 4B');
    expect(hologram).toBeTruthy();
  });

  it('respects prefers-reduced-motion without hydration mismatch when server renders default motion state', async () => {
    mockUseReducedMotion.mockReturnValue(false);

    const ssrHtml = renderToString(
      <MemoryRouter>
        <BaseChat />
      </MemoryRouter>,
    );

    const container = document.createElement('div');
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    // Simulate a browser where OS prefers-reduced-motion is enabled on client hydration
    mockUseReducedMotion.mockReturnValue(true);

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const recoverableErrors: string[] = [];

    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(
        container,
        <MemoryRouter>
          <BaseChat />
        </MemoryRouter>,
        {
          onRecoverableError: (err) => {
            recoverableErrors.push(err instanceof Error ? err.message : String(err));
          },
        },
      );
    });

    const hydrationMessages = [
      ...errorSpy.mock.calls.map((args) => args.map(String).join(' ')),
      ...recoverableErrors,
    ].filter((msg) => /hydrat|didn't match|mismatch/i.test(msg));

    expect(hydrationMessages).toEqual([]);

    await waitFor(() => {
      const title = container.querySelector('[data-testid="hero-title"]') as HTMLElement;
      const laptop = container.querySelector('[data-testid="hero-laptop-preview"]') as HTMLElement;
      expect(title.style.opacity).toBe('1');
      expect(laptop.style.opacity).toBe('1');
    });

    await act(async () => {
      root?.unmount();
    });
    container.remove();
  });
});
