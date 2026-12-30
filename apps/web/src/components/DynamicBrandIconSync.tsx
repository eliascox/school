'use client';

import { useEffect, useRef } from 'react';
import { settingsService } from '@/services/settingsService';
import { teacherAuthService } from '@/services/teacherAuthService';
import { isAdminLikeRole } from '@/lib/routeAccess';
import {
  APP_BRANDING_UPDATED_EVENT,
  computeLogoFingerprint,
  getAppBrandingConfig,
  renderLogoToSquareIconDataUrls,
  saveAppBrandingConfig,
} from '@/lib/appBrandingIconUtils';

function upsertHeadLink(
  selector: string,
  rel: string,
  href: string,
  extra?: Record<string, string>
) {
  if (typeof document === 'undefined' || !document.head) return;
  const matches = Array.from(
    document.head.querySelectorAll<HTMLLinkElement>(selector)
  );
  let target = matches[0];
  if (!target) {
    target = document.createElement('link');
    target.rel = rel;
    document.head.appendChild(target);
  }
  // Remove duplicate conflicting static icon links if multiple exist
  for (let i = 1; i < matches.length; i++) {
    matches[i].parentNode?.removeChild(matches[i]);
  }
  target.rel = rel;
  target.href = href;
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      target.setAttribute(k, v);
    }
  }
}

/**
 * Synchronizes the uploaded School Logo into `<head>` (`rel="icon"`, `rel="shortcut icon"`,
 * `rel="apple-touch-icon"`) in real time across web, PWA, and offline desktop `.exe`.
 * Automatically generates crisp square PNG icons on first load if a `schoolLogo` exists.
 */
export default function DynamicBrandIconSync() {
  const generatingHashRef = useRef<string>('');

  useEffect(() => {
    const applyBrandIcons = async () => {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      const settings = settingsService.getSettings();
      const logo = (settings.schoolLogo || '').trim();
      const cfg = getAppBrandingConfig();

      if (!logo) return;

      const currentHash = computeLogoFingerprint(logo, cfg);

      // Auto-generate crisp square PNG icons if schoolLogo changed or hasn't been rendered yet
      if (
        (cfg.useLogoAsFavicon || cfg.useLogoAsAppIcon) &&
        (!cfg.favicon64Png || !cfg.icon192Png || cfg.sourceLogoHash !== currentHash) &&
        generatingHashRef.current !== currentHash
      ) {
        generatingHashRef.current = currentHash;
        try {
          const rendered = await renderLogoToSquareIconDataUrls(logo, cfg);
          const isAdmin = isAdminLikeRole(teacherAuthService.getSession()?.role);
          const saved = saveAppBrandingConfig(
            {
              ...rendered,
              sourceLogoHash: currentHash,
            },
            { syncCloud: isAdmin }
          );
          if (saved.useLogoAsFavicon && saved.favicon64Png) {
            upsertHeadLink('link[rel="icon"]', 'icon', saved.favicon64Png, {
              type: 'image/png',
            });
            upsertHeadLink(
              'link[rel="shortcut icon"]',
              'shortcut icon',
              saved.favicon64Png,
              { type: 'image/png' }
            );
          }
          if (saved.useLogoAsAppIcon && (saved.apple180Png || saved.icon192Png)) {
            upsertHeadLink(
              'link[rel="apple-touch-icon"]',
              'apple-touch-icon',
              saved.apple180Png || saved.icon192Png!
            );
          }
          return;
        } catch {
          // Fall back to direct logo data URL / path below
        } finally {
          generatingHashRef.current = '';
        }
      }

      if (cfg.useLogoAsFavicon) {
        const favHref = cfg.favicon64Png || logo;
        upsertHeadLink('link[rel="icon"]', 'icon', favHref);
        upsertHeadLink('link[rel="shortcut icon"]', 'shortcut icon', favHref);
      } else {
        upsertHeadLink('link[rel="icon"]', 'icon', '/logo.png', {
          type: 'image/png',
        });
      }

      if (cfg.useLogoAsAppIcon) {
        const appleHref = cfg.apple180Png || cfg.icon192Png || logo;
        upsertHeadLink('link[rel="apple-touch-icon"]', 'apple-touch-icon', appleHref);
      }
    };

    void applyBrandIcons();

    const unsubSettings = settingsService.subscribe(() => {
      void applyBrandIcons();
    });
    const onBrandingChanged = () => {
      void applyBrandIcons();
    };

    window.addEventListener(APP_BRANDING_UPDATED_EVENT, onBrandingChanged);
    window.addEventListener('storage', onBrandingChanged);
    window.addEventListener('sms_workspace_synced', onBrandingChanged);

    return () => {
      unsubSettings();
      window.removeEventListener(APP_BRANDING_UPDATED_EVENT, onBrandingChanged);
      window.removeEventListener('storage', onBrandingChanged);
      window.removeEventListener('sms_workspace_synced', onBrandingChanged);
    };
  }, []);

  return null;
}
