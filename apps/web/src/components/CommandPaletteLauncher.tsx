'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { OPEN_COMMAND_PALETTE_EVENT } from '@/lib/commandPaletteEvents';

const CommandPalette = dynamic(() => import('@/components/CommandPalette'), {
  ssr: false,
});

/**
 * Lightweight (~1 KB) shell launcher that defers downloading & parsing the 900+ line
 * CommandPalette bundle until the user actually presses Ctrl+K or clicks Quick Search.
 */
export default function CommandPaletteLauncher() {
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    if (activated) return;

    const activateAndOpen = () => {
      setActivated(true);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        activateAndOpen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, activateAndOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, activateAndOpen);
    };
  }, [activated]);

  if (!activated) return null;
  return <CommandPalette defaultOpen />;
}
