
import React from 'react';
import { AgentName } from '../../types';

import { useEcho } from '../../context/EchoContext';
interface PeptideSimulationPanelProps {
    width: number;
  height: number;
}

const PeptideSimulationPanel: React.FC<PeptideSimulationPanelProps> = ({  width, height }) => {
  const { addEchoMessage } = useEcho();
  return (
    <div 
      className="peptide-simulation-panel-placeholder bg-slate-900/80 backdrop-blur-md border border-green-500/50 rounded-xl shadow-2xl p-4 text-slate-100 my-4 flex flex-col"
      style={{ width: `${width}px`, height: `${height}px` }}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-['Cinzel'] font-bold text-green-300 mb-3 text-center">
          Peptide Synthesis Simulation (Placeholder)
        </h3>
        {/* #37 (Dec 8, 2026): this panel is a placeholder div — no
            simulation runs here. Badged PROCEDURAL DEMO so it is never
            mistaken for a live simulation. */}
        <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-500/40 text-amber-400 font-mono">PROCEDURAL DEMO</span>
      </div>
       <div className="flex-grow flex items-center justify-center text-center text-slate-400 italic">
        <p>This panel will visualize the folding and bio-active properties of peptide sequences designed in the Glyph Composer's Buga Mode. No simulation runs here yet — this is a placeholder, not a live result.</p>
      </div>
    </div>
  );
};

export default PeptideSimulationPanel;
