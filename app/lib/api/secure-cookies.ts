import Cookies from 'js-cookie';

type CookieAttributes = Cookies.CookieAttributes;

const isSecureContext = () => typeof window !== 'undefined' && window.location.protocol === 'https:';

/** Set browser-readable cookies with transport and cross-site protections, with localStorage backup. */
export function setSecureCookie(name: string, value: string, options: CookieAttributes = {}) {
  try {
    Cookies.set(name, value, {
      ...options,
      path: options.path ?? '/',
      secure: isSecureContext(),
      sameSite: isSecureContext() ? 'none' : 'lax',
    });
  } catch (err) {
    console.warn('Failed to set cookie:', err);
  }

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`novabuilder_${name}`, value);
    } catch (err) {
      console.warn('Failed to set localStorage backup:', err);
    }
  }
}

export function removeSecureCookie(name: string, options: CookieAttributes = {}) {
  try {
    Cookies.remove(name, {
      ...options,
      path: options.path ?? '/',
      secure: isSecureContext(),
      sameSite: isSecureContext() ? 'none' : 'lax',
    });
  } catch (err) {
    console.warn('Failed to remove cookie:', err);
  }

  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(`novabuilder_${name}`);
    } catch (err) {
      console.warn('Failed to remove localStorage backup:', err);
    }
  }
}
