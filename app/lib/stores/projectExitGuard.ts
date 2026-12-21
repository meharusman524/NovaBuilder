import { atom } from 'nanostores';
import { chatStore } from '~/lib/stores/chat';

export interface ProjectExitGuardState {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
}

export interface RequestCloseProjectOptions {
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

const DEFAULT_STATE: ProjectExitGuardState = {
  isOpen: false,
  title: 'Close Current Project?',
  description:
    'Are you sure you want to close this project and go back? Your saved files remain available in Projects.',
  confirmLabel: 'Yes, Close',
  cancelLabel: 'No, Stay',
};

export const projectExitGuardStore = atom<ProjectExitGuardState>(DEFAULT_STATE);

let pendingExitAction: (() => void) | null = null;
let bypassingGuard = false;
let bypassTimer: ReturnType<typeof setTimeout> | null = null;

export function isProjectExitDialogOpen(): boolean {
  return projectExitGuardStore.get().isOpen;
}

export function isBypassingProjectExitGuard(): boolean {
  return bypassingGuard;
}

export function runWithProjectExitBypass(action: () => void): void {
  bypassingGuard = true;

  if (bypassTimer) {
    clearTimeout(bypassTimer);
    bypassTimer = null;
  }

  try {
    action();
  } finally {
    // Allow synchronous and immediate microtask navigation/popstate events to pass without re-prompting.
    bypassTimer = setTimeout(() => {
      bypassingGuard = false;
      bypassTimer = null;
    }, 150);
  }
}

/**
 * Intercepts navigating away from an active project with a Yes/No confirmation popup.
 * When no project is active, executes `onConfirm` immediately with no dialog.
 */
export function requestCloseProject(onConfirm: () => void, options?: RequestCloseProjectOptions): boolean {
  if (bypassingGuard || !chatStore.get().started) {
    onConfirm();

    return false;
  }

  pendingExitAction = onConfirm;
  projectExitGuardStore.set({
    isOpen: true,
    title: options?.title ?? DEFAULT_STATE.title,
    description: options?.description ?? DEFAULT_STATE.description,
    confirmLabel: options?.confirmLabel ?? DEFAULT_STATE.confirmLabel,
    cancelLabel: options?.cancelLabel ?? DEFAULT_STATE.cancelLabel,
  });

  return true;
}

export function cancelCloseProject(): void {
  pendingExitAction = null;
  projectExitGuardStore.set(DEFAULT_STATE);
}

export function confirmCloseProject(): void {
  const action = pendingExitAction;
  pendingExitAction = null;
  projectExitGuardStore.set(DEFAULT_STATE);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('novabuilder:flush-recovery'));
  }

  if (action) {
    runWithProjectExitBypass(action);
  }
}

/**
 * Test helper to reset internal module state cleanly between unit tests.
 */
export function resetProjectExitGuardForTests(): void {
  pendingExitAction = null;
  bypassingGuard = false;

  if (bypassTimer) {
    clearTimeout(bypassTimer);
    bypassTimer = null;
  }

  projectExitGuardStore.set(DEFAULT_STATE);
}
