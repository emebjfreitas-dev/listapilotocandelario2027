import { useState, useEffect, useCallback } from 'react';

const HIGH_CONTRAST_KEY = 'emeb_high_contrast_v2';

function readInitialHighContrast(): boolean {
  try {
    return localStorage.getItem(HIGH_CONTRAST_KEY) === '1';
  } catch {
    return false;
  }
}

export function useThemePreference() {
  const [highContrast, setHighContrast] = useState<boolean>(readInitialHighContrast);

  useEffect(() => {
    try {
      localStorage.setItem(HIGH_CONTRAST_KEY, highContrast ? '1' : '0');
    } catch {
      // ignore storage errors
    }

    if (typeof document === 'undefined') return;
    const root = document.documentElement;

    root.classList.remove('dark', 'theme-midnight');

    if (highContrast) {
      root.classList.add('high-contrast');
    } else {
      root.classList.remove('high-contrast');
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', highContrast ? '#FFFFFF' : '#F5F6F4');
    }
  }, [highContrast]);

  const toggleHighContrast = useCallback(() => {
    setHighContrast((prev) => !prev);
  }, []);

  return {
    highContrast,
    setHighContrast,
    toggleHighContrast,
  };
}
