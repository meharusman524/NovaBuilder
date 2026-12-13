import { atom } from 'nanostores';

const SIDEBAR_STORAGE_KEY = 'novabuilder_sidebar_open';

export const sidebarOpenStore = atom<boolean>(true);

export function initSidebarPreference() {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY);

    if (saved === 'false') {
      sidebarOpenStore.set(false);
    } else if (saved === 'true') {
      sidebarOpenStore.set(true);
    } else if (window.innerWidth < 1024) {
      sidebarOpenStore.set(false);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function setSidebarOpen(open: boolean) {
  sidebarOpenStore.set(open);

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(open));
    } catch {
      // Ignore storage access errors
    }
  }
}

export function toggleSidebar() {
  setSidebarOpen(!sidebarOpenStore.get());
}
