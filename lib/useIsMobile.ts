import { useState, useEffect } from 'react';

/**
 * Single mobile-breakpoint source (nav/UX fix spec S5, 2026-11-22).
 * One hook, <768px, shared by App, Workspace2D, PinnedPanel and the
 * CommandLayer — no more per-component breakpoint islands.
 *
 * Round 4 (Dec 8, 2026): width ONLY. The old version also OR-ed in a
 * /Mobi|Android/i user-agent test, which could never turn false again
 * — on a phone-UA browser the app was stuck in the mobile layout even
 * after the viewport went back to desktop width (and a reload could
 * not restore the desktop layout). The viewport is the breakpoint;
 * the UA string is not. A resize back past 768px now restores the
 * desktop layout, and no scroll or reload can flip it on its own.
 */
/**
 * Pure width predicate — the single breakpoint rule, testable without
 * React. Width ONLY: no user-agent sniffing. The old hook OR-ed in a
 * /Mobi|Android/i UA test that could never turn false, so a phone-UA
 * browser stayed in the mobile layout after the viewport went back to
 * desktop width, and a reload could not restore the desktop layout.
 * Scrolling never changes the width, so it can never flip this.
 */
export function isMobileWidth(width: number, breakpoint = 768): boolean {
  return width < breakpoint;
}

export function useIsMobile(breakpoint = 768): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return isMobileWidth(window.innerWidth, breakpoint);
    }
    return false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(isMobileWidth(window.innerWidth, breakpoint));
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [breakpoint]);

  return isMobile;
}
