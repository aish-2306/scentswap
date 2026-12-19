"use client";

import React from "react";
import { ShieldCheck, AlertTriangle, SlidersHorizontal } from "lucide-react";

interface FilterPanelProps {
  safeOnly: boolean;
  includeRestricted: boolean;
  topK: number;
  minSimilarity: number;
  totalCandidates?: number;
  onChangeSafeOnly: (val: boolean) => void;
  onChangeIncludeRestricted: (val: boolean) => void;
  onChangeTopK: (val: number) => void;
  onChangeMinSimilarity: (val: number) => void;
}

export function FilterPanel({
  safeOnly,
  includeRestricted,
  topK,
  minSimilarity,
  totalCandidates,
  onChangeSafeOnly,
  onChangeIncludeRestricted,
  onChangeTopK,
  onChangeMinSimilarity,
}: FilterPanelProps) {
  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
          Compliance &amp; Search Filters
        </div>
        {typeof totalCandidates === "number" && (
          <span className="text-[11px] font-mono text-slate-400">
            {totalCandidates.toLocaleString()} candidates
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
        {/* Safe Only toggle */}
        <button
          type="button"
          onClick={() => onChangeSafeOnly(!safeOnly)}
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-left transition-all ${
            safeOnly
              ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
              : "bg-slate-900/60 border-slate-700/50 text-slate-400 hover:border-slate-600"
          }`}
        >
          <span className="flex items-center gap-2 text-xs font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Safe Only
          </span>
          <span
            className={`w-8 h-4 rounded-full relative transition-colors ${
              safeOnly ? "bg-emerald-500" : "bg-slate-700"
            }`}
          >
            <span
              className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${
                safeOnly ? "translate-x-4" : "translate-x-0.5"
              }`}
            />
          </span>
        </button>

        {/* Include Restricted toggle */}
        <button
          type="button"
          onClick={() => onChangeIncludeRestricted(!includeRestricted)}
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-left transition-all ${
            includeRestricted
              ? "bg-amber-500/15 border-amber-400/40 text-amber-200"
              : "bg-slate-900/60 border-slate-700/50 text-slate-400 hover:border-slate-600"
          }`}
        >
          <span className="flex items-center gap-2 text-xs font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Include Restricted
          </span>
          <span
            className={`w-8 h-4 rounded-full relative transition-colors ${
              includeRestricted ? "bg-amber-500" : "bg-slate-700"
            }`}
          >
            <span
              className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${
                includeRestricted ? "translate-x-4" : "translate-x-0.5"
              }`}
            />
          </span>
        </button>

        {/* Top-K slider */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Top-K Matches</span>
            <span className="font-mono font-semibold text-cyan-300">{topK}</span>
          </div>
          <input
            type="range"
            min={3}
            max={10}
            step={1}
            value={topK}
            onChange={(e) => onChangeTopK(Number(e.target.value))}
            className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
          />
        </div>

        {/* Min Similarity slider */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Min Similarity</span>
            <span className="font-mono font-semibold text-cyan-300">
              {minSimilarity}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={95}
            step={5}
            value={minSimilarity}
            onChange={(e) => onChangeMinSimilarity(Number(e.target.value))}
            className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
          />
        </div>
      </div>
    </div>
  );
}
