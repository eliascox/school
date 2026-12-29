export function isNativeBhsApp(userAgent?: string): boolean {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';
  return /BHSApp\//i.test(ua);
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    Boolean(nav.standalone)
  );
}

export function isIosSafari(userAgent?: string): boolean {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';
  const isIos = /iPad|iPhone|iPod/i.test(ua);
  const isWebkit = /WebKit/i.test(ua);
  const isOtherBrowser = /CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua);
  return isIos && isWebkit && !isOtherBrowser;
}

export function shouldShowPwaInstallPrompt(params: {
  isStandalone: boolean;
  userAgent?: string;
}): boolean {
  if (params.isStandalone) return false;
  if (isNativeBhsApp(params.userAgent)) return false;
  return true;
}

export const BHS_APP_VERSION_LABEL = 'v3.5.0';
export const BHS_APP_APK_URL = '/downloads/bhs-app.apk?v=3.5.0';
