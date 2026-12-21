// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectCloseGuard } from '~/components/chat/ProjectCloseGuard.client';
import { chatStore } from '~/lib/stores/chat';
import {
  cancelCloseProject,
  confirmCloseProject,
  projectExitGuardStore,
  requestCloseProject,
  resetProjectExitGuardForTests,
} from '~/lib/stores/projectExitGuard';

function LocationProbe() {
  const location = useLocation();

  return <div data-testid="location">{location.pathname}</div>;
}

describe('projectExitGuard', () => {
  beforeEach(() => {
    resetProjectExitGuardForTests();
    chatStore.setKey('started', false);
    window.history.replaceState({}, '', '/chat/project-1');
  });

  afterEach(() => {
    resetProjectExitGuardForTests();
    chatStore.setKey('started', false);
    cleanup();
  });

  it('runs exit action immediately when no project is active', () => {
    const onConfirm = vi.fn();

    const prompted = requestCloseProject(onConfirm);

    expect(prompted).toBe(false);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(projectExitGuardStore.get().isOpen).toBe(false);
  });

  it('queues exit confirmation when a project is active', () => {
    chatStore.setKey('started', true);

    const onConfirm = vi.fn();

    const prompted = requestCloseProject(onConfirm);

    expect(prompted).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(projectExitGuardStore.get().isOpen).toBe(true);
    expect(chatStore.get().started).toBe(true);
  });

  it('keeps the project open when the user chooses No, Stay', () => {
    chatStore.setKey('started', true);

    const onConfirm = vi.fn();

    requestCloseProject(onConfirm);
    cancelCloseProject();

    expect(onConfirm).not.toHaveBeenCalled();
    expect(projectExitGuardStore.get().isOpen).toBe(false);
    expect(chatStore.get().started).toBe(true);
  });

  it('flushes recovery and executes exit action when the user chooses Yes, Close', () => {
    chatStore.setKey('started', true);

    const onConfirm = vi.fn();
    const flushListener = vi.fn();
    window.addEventListener('novabuilder:flush-recovery', flushListener);

    requestCloseProject(onConfirm);
    confirmCloseProject();

    expect(flushListener).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(projectExitGuardStore.get().isOpen).toBe(false);

    window.removeEventListener('novabuilder:flush-recovery', flushListener);
  });

  it('intercepts Alt+Left while a project is active and handles No, Stay and Yes, Close', () => {
    chatStore.setKey('started', true);

    render(
      <MemoryRouter initialEntries={['/chat/project-1']}>
        <LocationProbe />
        <ProjectCloseGuard />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });

    expect(screen.getByText('Close Current Project?')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/chat/project-1');
    expect(chatStore.get().started).toBe(true);

    // Choose "No, Stay"
    fireEvent.click(screen.getByRole('button', { name: 'No, Stay' }));
    expect(screen.queryByText('Close Current Project?')).toBeNull();
    expect(chatStore.get().started).toBe(true);
    expect(screen.getByTestId('location').textContent).toBe('/chat/project-1');

    // Trigger Alt+Left again and choose "Yes, Close"
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(screen.getByText('Close Current Project?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Close' }));

    expect(chatStore.get().started).toBe(false);
    expect(screen.getByTestId('location').textContent).toBe('/');
  });

  it('intercepts browser back (popstate) while a project is active', () => {
    chatStore.setKey('started', true);

    render(
      <MemoryRouter initialEntries={['/chat/project-1']}>
        <LocationProbe />
        <ProjectCloseGuard />
      </MemoryRouter>,
    );

    // Simulate popping back to an unguarded previous history entry
    const backEvent = new PopStateEvent('popstate', { state: {} });
    act(() => {
      window.dispatchEvent(backEvent);
    });

    expect(screen.getByText('Close Current Project?')).toBeTruthy();
    expect(chatStore.get().started).toBe(true);
  });
});
