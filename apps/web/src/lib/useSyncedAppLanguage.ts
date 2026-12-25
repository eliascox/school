'use client';

import { useEffect, useState } from 'react';
import { type AppLanguage, languageService } from '@/services/languageService';

/**
 * Keeps any client page, print studio, or official pad component instantaneously
 * synchronized with the global Header language switcher (`বাংলা | EN`).
 * Also returns a setter so per-document overrides still work smoothly.
 */
export function useSyncedAppLanguage(
  initialOverride?: AppLanguage,
): [AppLanguage, React.Dispatch<React.SetStateAction<AppLanguage>>] {
  const [lang, setLang] = useState<AppLanguage>(() => initialOverride || languageService.getLanguage());

  useEffect(() => {
    setLang(initialOverride || languageService.getLanguage());
    const unsub = languageService.subscribe((nextLang) => {
      setLang(nextLang);
    });
    const onLangEvent = () => {
      setLang(languageService.getLanguage());
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('languageChange', onLangEvent);
    }
    return () => {
      unsub();
      if (typeof window !== 'undefined') {
        window.removeEventListener('languageChange', onLangEvent);
      }
    };
  }, [initialOverride]);

  return [lang, setLang];
}
