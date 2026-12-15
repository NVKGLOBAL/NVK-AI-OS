import React, { useEffect, useState } from 'react';

/**
 * Always-visible clock — centered at the top inside the round-screen
 * safe area so it stays readable on the NVK watch. Device local time.
 * pointer-events: none so it never blocks taps underneath.
 */
export const NvkClock: React.FC = () => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const pad = (n: number) => String(n).padStart(2, '0');
  const h24 = now.getHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const ampm = h24 < 12 ? 'AM' : 'PM';
  const time = `${h12}:${pad(now.getMinutes())}`;
  const seconds = pad(now.getSeconds());
  const date = now.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div
      data-nvk-clock=""
      role="timer"
      aria-label={`Current time ${time}:${seconds} ${ampm}, ${date}`}
      style={{
        position: 'fixed',
        top: 'max(env(safe-area-inset-top, 0px), 10px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 2147483000,
        pointerEvents: 'none',
        display: 'flex',
        alignItems: 'baseline',
        gap: '6px',
        maxWidth: '72vw',
        padding: '4px 14px 5px',
        borderRadius: '999px',
        background: 'rgba(2, 10, 8, 0.82)',
        border: '1px solid rgba(52, 255, 170, 0.55)',
        boxShadow: '0 2px 14px rgba(0,0,0,0.65)',
        color: '#ffffff',
        fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        textAlign: 'center',
        lineHeight: 1.15,
      }}
    >
      <span style={{ fontSize: 'clamp(18px, 6vw, 26px)', fontWeight: 800, letterSpacing: '0.02em' }}>
        {time}
      </span>
      <span style={{ fontSize: 'clamp(11px, 3.4vw, 14px)', fontWeight: 600, color: '#7dffc4' }}>
        :{seconds} {ampm}
      </span>
      <span style={{ fontSize: 'clamp(10px, 3vw, 12px)', fontWeight: 500, color: 'rgba(255,255,255,0.85)' }}>
        {date}
      </span>
    </div>
  );
};

export default NvkClock;
