import { startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { HydratedRouter } from 'react-router/dom';

function initClientGuardsAndTheme() {
  if (typeof window === 'undefined') {
    return;
  }

  const guardedWindow = window as Window & { __novabuilderResizeObserverGuard?: boolean };

  if (!guardedWindow.__novabuilderResizeObserverGuard) {
    guardedWindow.__novabuilderResizeObserverGuard = true;
    window.addEventListener(
      'error',
      (event) => {
        if (
          event &&
          typeof event.message === 'string' &&
          (event.message.includes('ResizeObserver loop completed with undelivered notifications') ||
            event.message.includes('ResizeObserver loop limit exceeded'))
        ) {
          event.stopImmediatePropagation();
          event.preventDefault();
        }
      },
      true,
    );
  }

  try {
    const options = JSON.parse(localStorage.getItem('bolt_interface_options') || '{}') as {
      accentIntensity?: unknown;
      cornerRadius?: string;
      compactMode?: unknown;
      animatedTransitions?: unknown;
    };

    const root = document.documentElement;
    const accent = typeof options.accentIntensity === 'number' ? options.accentIntensity : 50;
    root.dataset.accentIntensity = String(accent);
    root.style.setProperty('--interface-accent-strength', `${accent}%`);
    root.dataset.cornerRadius = ['sharp', 'soft', 'round'].includes(options.cornerRadius || '')
      ? (options.cornerRadius as string)
      : 'soft';
    root.dataset.compactMode = String(Boolean(options.compactMode));
    root.dataset.animatedTransitions = String(options.animatedTransitions !== false);
  } catch {
    // Ignore storage parse failures
  }

  try {
    let colorTheme = localStorage.getItem('bolt_theme');

    if (!colorTheme) {
      colorTheme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark-aurora';
    }

    const mode = colorTheme === 'dark' || colorTheme.startsWith('dark-') ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', mode);
    document.documentElement.setAttribute('data-color-theme', colorTheme === 'dark' ? 'dark-aurora' : colorTheme);
  } catch {
    // Ignore theme init failures
  }
}

initClientGuardsAndTheme();

startTransition(() => {
  hydrateRoot(document, <HydratedRouter />);
});

void import('~/utils/clearLocks').catch(() => {
  // Non-critical console helper
});
