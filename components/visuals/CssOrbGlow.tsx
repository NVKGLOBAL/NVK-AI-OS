import React from 'react';

/**
 * CssOrbGlow — a deterministic 2D glowing green orb (round 7, Dec 8,
 * 2026, live failure #1 — third straight live fail).
 *
 * WHY: the WebGL orb has failed to read as a glowing green orb in
 * THREE straight live tests (flat pale disc in Split, blown-out white
 * sphere in immersive), and no local browser can verify the shader
 * chain — the VM has no working browser path to the live site. A
 * shader nobody can see glow is not a glow. This layer does not
 * depend on WebGL, three.js, bloom, tone mapping, or the performance
 * guard: pure CSS gradients + a slow conic spin. A green glowing orb
 * the user can see beats a correct shader nobody sees.
 *
 * WHERE: an underlay behind the WebGL canvas in BOTH modes (Split
 * JarvisDesktop3D, immersive CodexOrbSystem) and the body of the
 * black-fallback overlay when WebGL is dead. When the WebGL orb
 * renders, it covers the centre — the CSS halo still shows through
 * the orb's translucent edges and deepens the green. When the canvas
 * is black or transparent, the CSS orb IS the orb. The face (NVK
 * avatar) sits above it in both cases.
 *
 * The centre is transparent in the halo layer and the core disc is
 * saturated green (#00ff88 → #059669), never white — the pale/white
 * washout came from values above 1.0 hitting bloom; CSS gradients
 * cannot exceed 1.0, so they cannot blow out.
 */
export function CssOrbGlow({ label = 'NVK orb glow' }: { label?: string }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden" aria-hidden="true" title={label}>
      <style>{`
        @keyframes nvk-orb-spin { to { transform: rotate(360deg); } }
        @keyframes nvk-orb-breathe { 0%, 100% { opacity: 0.75; } 50% { opacity: 1; } }
        @media (prefers-reduced-motion: reduce) {
          .nvk-orb-spin, .nvk-orb-breathe { animation: none !important; }
        }
      `}</style>
      {/* Outer halo — soft green wash, larger than the core. */}
      <div
        className="nvk-orb-breathe absolute rounded-full"
        style={{
          width: 'min(72vmin, 560px)',
          height: 'min(72vmin, 560px)',
          background: 'radial-gradient(circle, rgba(0,255,136,0.28) 0%, rgba(5,150,105,0.16) 42%, rgba(5,150,105,0.05) 62%, transparent 72%)',
          animation: 'nvk-orb-breathe 5s ease-in-out infinite',
        }}
      />
      {/* Rotating stream arcs — conic green arcs masked to a ring. */}
      <div
        className="nvk-orb-spin absolute rounded-full"
        style={{
          width: 'min(52vmin, 420px)',
          height: 'min(52vmin, 420px)',
          background: 'conic-gradient(from 0deg, transparent 0deg, rgba(0,255,150,0.85) 42deg, transparent 92deg, transparent 178deg, rgba(0,255,150,0.55) 222deg, transparent 272deg, transparent 360deg)',
          mask: 'radial-gradient(circle, transparent 56%, black 60%, black 74%, transparent 78%)',
          WebkitMask: 'radial-gradient(circle, transparent 56%, black 60%, black 74%, transparent 78%)',
          animation: 'nvk-orb-spin 26s linear infinite',
        }}
      />
      <div
        className="nvk-orb-spin absolute rounded-full"
        style={{
          width: 'min(46vmin, 380px)',
          height: 'min(46vmin, 380px)',
          background: 'conic-gradient(from 180deg, transparent 0deg, rgba(52,255,170,0.7) 30deg, transparent 80deg, transparent 200deg, rgba(0,255,136,0.4) 240deg, transparent 290deg, transparent 360deg)',
          mask: 'radial-gradient(circle, transparent 58%, black 62%, black 72%, transparent 76%)',
          WebkitMask: 'radial-gradient(circle, transparent 58%, black 62%, black 72%, transparent 76%)',
          animation: 'nvk-orb-spin 18s linear infinite reverse',
        }}
      />
      {/* Core disc — saturated green, transparent centre hole left to
          the face; the rim ring carries the glow edge. */}
      <div
        className="absolute rounded-full"
        style={{
          width: 'min(38vmin, 300px)',
          height: 'min(38vmin, 300px)',
          background: 'radial-gradient(circle, rgba(0,255,136,0.92) 0%, rgba(16,185,129,0.85) 34%, rgba(5,150,105,0.55) 58%, rgba(5,150,105,0.12) 78%, transparent 88%)',
          boxShadow: '0 0 60px 18px rgba(0,255,136,0.35), 0 0 120px 42px rgba(5,150,105,0.22), inset 0 0 44px rgba(0,255,136,0.45)',
        }}
      />
      {/* Bright rim ring. */}
      <div
        className="absolute rounded-full"
        style={{
          width: 'min(38vmin, 300px)',
          height: 'min(38vmin, 300px)',
          border: '2px solid rgba(110,255,190,0.75)',
          boxShadow: '0 0 24px rgba(0,255,136,0.55), inset 0 0 24px rgba(0,255,136,0.35)',
        }}
      />
    </div>
  );
}

export default CssOrbGlow;
