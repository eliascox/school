'use client';

import { useEffect } from 'react';

const CERT_FONTS_LINK_ID = 'sms-certificate-display-fonts';
const CERT_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Cinzel:wght@700;800;900&family=Cormorant+Garamond:ital,wght@0,600;0,700;1,600;1,700&family=Great+Vibes&family=Playfair+Display:ital,wght@0,600;0,700;0,800;1,600;1,700&display=swap';

/**
 * Loads decorative calligraphy & serif certificate fonts on demand ONLY when
 * certificate or SSC testimonial studios open, keeping public routes fast and lightweight.
 */
export default function CertificateFontsLoader() {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.getElementById(CERT_FONTS_LINK_ID)) return;
    const link = document.createElement('link');
    link.id = CERT_FONTS_LINK_ID;
    link.rel = 'stylesheet';
    link.href = CERT_FONTS_HREF;
    document.head.appendChild(link);
  }, []);

  return null;
}
