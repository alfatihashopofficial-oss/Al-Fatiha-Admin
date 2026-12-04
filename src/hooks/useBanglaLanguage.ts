import { useEffect, useState } from 'react';

const LANG_STORAGE_KEY = 'alfatiha_lang_bn_enabled';
const LANG_CHANGE_EVENT = 'alfatiha-language-change';

function readInitialBanglaPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(LANG_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

/**
 * Subscribes to the platform's global Bangla/English toggle (`alfatiha_lang_bn_enabled` +
 * `alfatiha-language-change`) so components cleanly render ONLY the active language.
 */
export function useBanglaLanguage(): boolean {
  const [isBangla, setIsBangla] = useState<boolean>(readInitialBanglaPref);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') {
        setIsBangla(detail);
      } else {
        setIsBangla(readInitialBanglaPref());
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === LANG_STORAGE_KEY) {
        setIsBangla(ev.newValue !== 'false');
      }
    };
    window.addEventListener(LANG_CHANGE_EVENT, handleEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LANG_CHANGE_EVENT, handleEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return isBangla;
}
