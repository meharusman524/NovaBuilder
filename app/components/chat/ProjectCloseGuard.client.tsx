import { useStore } from '@nanostores/react';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ConfirmationDialog } from '~/components/ui/Dialog';
import { chatStore } from '~/lib/stores/chat';
import {
  cancelCloseProject,
  confirmCloseProject,
  isBypassingProjectExitGuard,
  isProjectExitDialogOpen,
  projectExitGuardStore,
  requestCloseProject,
} from '~/lib/stores/projectExitGuard';

const GUARD_STATE_KEY = 'nbProjectGuard';

function pushGuardEntry(url: string): void {
  if (typeof window === 'undefined') {
    return;
  }

  const currentState =
    window.history.state && typeof window.history.state === 'object'
      ? (window.history.state as Record<string, unknown>)
      : {};

  window.history.pushState({ ...currentState, [GUARD_STATE_KEY]: true }, '', url);
}

function hasGuardEntry(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  return Boolean(
    window.history.state &&
    typeof window.history.state === 'object' &&
    (window.history.state as Record<string, unknown>)[GUARD_STATE_KEY] === true,
  );
}

/**
 * Global client-side guard that intercepts browser/mouse Back, Alt+Left,
 * and explicit Home/New Project actions while a project workspace is active,
 * displaying a Yes/No ConfirmationDialog before closing the project.
 */
export function ProjectCloseGuard() {
  const guardState = useStore(projectExitGuardStore);
  const chat = useStore(chatStore);
  const location = useLocation();
  const navigate = useNavigate();
  const lastGuardedUrlRef = useRef<string>('');

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    if (!chat.started) {
      lastGuardedUrlRef.current = '';

      if (isProjectExitDialogOpen()) {
        cancelCloseProject();
      }

      return;
    }

    const currentUrl = window.location.href;
    lastGuardedUrlRef.current = currentUrl;

    if (!hasGuardEntry()) {
      pushGuardEntry(currentUrl);
    }
  }, [chat.started, location.pathname, location.search]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const exitToHome = () => {
      chatStore.setKey('started', false);
      navigate('/', { replace: true });
    };

    const handlePopState = (event: PopStateEvent) => {
      if (isBypassingProjectExitGuard() || !chatStore.get().started) {
        return;
      }

      const eventState = event.state && typeof event.state === 'object' ? (event.state as Record<string, unknown>) : {};

      if (eventState[GUARD_STATE_KEY] === true) {
        return;
      }

      // Stop React Router from unmounting the active workspace while the user decides.
      event.stopImmediatePropagation();

      const restoreUrl = lastGuardedUrlRef.current || window.location.href;
      pushGuardEntry(restoreUrl);

      if (!isProjectExitDialogOpen()) {
        requestCloseProject(exitToHome);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isBypassingProjectExitGuard() || !chatStore.get().started) {
        return;
      }

      if (event.altKey && event.key === 'ArrowLeft' && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();

        if (!isProjectExitDialogOpen()) {
          requestCloseProject(exitToHome);
        }
      }
    };

    window.addEventListener('popstate', handlePopState, true);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('popstate', handlePopState, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [navigate]);

  return (
    <ConfirmationDialog
      isOpen={guardState.isOpen}
      onClose={cancelCloseProject}
      onConfirm={confirmCloseProject}
      title={guardState.title}
      description={guardState.description}
      confirmLabel={guardState.confirmLabel}
      cancelLabel={guardState.cancelLabel}
      variant="destructive"
    />
  );
}
