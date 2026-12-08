import React from 'react';

// HONEST PRICING — 2026-12-07 catch-up rewrite.
// NVK OS is free to use today. There is no paid tier to buy yet:
// no Stripe product exists for the OS, and nothing in the app checks a
// license, so any payment link here would take money for the same free
// app. Architect is therefore "coming soon" with a request-access mail
// link, not a checkout. Nexus is a contact route, not a product.
// The $20/mo Architect price is the live candidate (see the pricing
// decision doc); the $199 one-time price NvK confirmed Nov 23 has no
// product, no gating design, and no code — it is parked, not listed.
const CONTACT_MAILTO = 'mailto:nvkglobal@gmail.com?subject=NVK%20OS%20Architect%20access';
const NEXUS_MAILTO = 'mailto:nvkglobal@gmail.com?subject=NVK%20OS%20Nexus';

const PricingPage: React.FC = () => {
  return (
    <div className="w-full h-full bg-black/80 text-white p-8 overflow-y-auto flex flex-col items-center justify-center border border-indigo-500/30 rounded-xl relative">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(99,102,241,0.1)_0,transparent_70%)] pointer-events-none" />

      <h1 className="text-4xl font-serif text-indigo-300 mb-4 tracking-wider text-center">NVK Tiers</h1>
      <p className="text-slate-400 mb-3 text-center max-w-2xl">
        NVK OS is free to use today. Paid tiers open after license gating is built — this page takes no payment.
      </p>
      <p className="text-slate-500 mb-12 text-center max-w-2xl text-sm">
        What you see below is what the app actually does. Anything marked “planned” is not built yet.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8 w-full max-w-6xl z-10">
        {/* Tier 1: Initiate — free, live today */}
        <div className="bg-slate-900/50 border border-slate-700 rounded-xl p-6 flex flex-col hover:border-indigo-500/50 transition-colors duration-300">
          <h2 className="text-2xl font-mono text-slate-300 mb-2">Initiate</h2>
          <div className="text-3xl font-bold text-white mb-6">Free</div>
          <ul className="space-y-3 mb-8 flex-grow text-sm text-slate-400">
            <li className="flex items-center"><i className="ri-check-line text-emerald-500 mr-2"></i> Chat via the free cloud gateway — no account, no download</li>
            <li className="flex items-center"><i className="ri-check-line text-emerald-500 mr-2"></i> Optional local models in your browser (WebLLM download)</li>
            <li className="flex items-center"><i className="ri-check-line text-emerald-500 mr-2"></i> Media Studio: image generation + procedural video, no keys</li>
            <li className="flex items-center"><i className="ri-check-line text-emerald-500 mr-2"></i> Files stay on your device; actions show their approval tier</li>
          </ul>
          <button className="w-full py-2 px-4 rounded bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors font-mono text-sm border border-slate-600">
            Current Resonance
          </button>
        </div>

        {/* Tier 2: Architect — coming soon, no checkout yet */}
        <div className="bg-indigo-950/30 border border-indigo-500/50 rounded-xl p-6 flex flex-col relative transform md:-translate-y-4 shadow-[0_0_30px_rgba(99,102,241,0.15)]">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-indigo-500 text-white px-3 py-1 rounded-full text-xs font-bold tracking-widest uppercase">
            Coming soon
          </div>
          <h2 className="text-2xl font-mono text-indigo-300 mb-2">Architect</h2>
          <div className="text-3xl font-bold text-white mb-1 tabular-nums">$20<span className="text-lg text-slate-400 font-normal">/mo</span></div>
          <p className="text-xs text-slate-500 mb-6">Paid tier opens when license gating is live — no payment is taken today.</p>
          <ul className="space-y-3 mb-8 flex-grow text-sm text-slate-300">
            <li className="flex items-center"><i className="ri-check-line text-indigo-400 mr-2"></i> Everything in Initiate</li>
            <li className="flex items-center"><i className="ri-time-line text-amber-400 mr-2"></i> Expanded cloud memory (planned)</li>
            <li className="flex items-center"><i className="ri-time-line text-amber-400 mr-2"></i> Priority model routing (planned)</li>
            <li className="flex items-center"><i className="ri-time-line text-amber-400 mr-2"></i> Custom plugins (planned)</li>
          </ul>
          <a
            href={CONTACT_MAILTO}
            className="w-full py-2 px-4 rounded bg-indigo-600 text-white hover:bg-indigo-500 transition-colors font-mono text-sm shadow-[0_0_15px_rgba(99,102,241,0.4)] text-center block"
          >
            Request Architect access
          </a>
        </div>

        {/* Tier 3: Nexus — contact route, not a product */}
        <div className="bg-slate-900/50 border border-slate-700 rounded-xl p-6 flex flex-col hover:border-purple-500/50 transition-colors duration-300">
          <h2 className="text-2xl font-mono text-purple-300 mb-2">Nexus</h2>
          <div className="text-3xl font-bold text-white mb-6">Custom</div>
          <ul className="space-y-3 mb-8 flex-grow text-sm text-slate-400">
            <li className="flex items-center"><i className="ri-check-line text-purple-500 mr-2"></i> Talk to NVK directly about your use</li>
            <li className="flex items-center"><i className="ri-check-line text-purple-500 mr-2"></i> Custom visualizers and workflows built for you</li>
            <li className="flex items-center"><i className="ri-check-line text-purple-500 mr-2"></i> Team and business deployments</li>
          </ul>
          <a
            href={NEXUS_MAILTO}
            className="w-full py-2 px-4 rounded bg-slate-800 text-purple-300 hover:bg-slate-700 hover:text-purple-200 transition-colors font-mono text-sm border border-purple-900/50 text-center block"
          >
            Contact NVK
          </a>
        </div>
      </div>
    </div>
  );
};

export default PricingPage;
