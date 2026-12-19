"use client";

import React, { useEffect, useRef, useState } from "react";
import { Search, Loader2, X } from "lucide-react";
import { ComplianceStatus, MoleculeSummary, searchMolecules } from "@/lib/api";

interface SearchBarProps {
  onSelect: (mol: MoleculeSummary) => void;
  selectedName?: string;
}

const STATUS_BADGE: Record<ComplianceStatus, string> = {
  Safe: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
  Restricted: "bg-amber-500/15 text-amber-300 border-amber-400/30",
  Banned: "bg-rose-500/15 text-rose-300 border-rose-400/30",
};

export function SearchBar({ onSelect, selectedName }: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"All" | ComplianceStatus>("All");
  const [results, setResults] = useState<MoleculeSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    if (!open && !query.trim()) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await searchMolecules(query, statusFilter, 20, ctrl.signal);
        setResults(data);
        setActiveIndex(0);
      } catch (err: unknown) {
        if ((err as Error)?.name !== "AbortError") {
          setResults([]);
        }
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, statusFilter, open]);

  const handleChoose = (mol: MoleculeSummary) => {
    setQuery(mol.common_name);
    setOpen(false);
    onSelect(mol);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      handleChoose(results[activeIndex]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full z-40">
      <div className="glass-panel rounded-2xl p-1.5 flex items-center gap-2 focus-within:border-cyan-400/50 focus-within:shadow-[0_0_28px_-8px_rgba(34,211,238,0.35)] transition-all">
        <div className="pl-3 text-slate-400">
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
          ) : (
            <Search className="w-5 h-5" />
          )}
        </div>
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            selectedName
              ? `Search another molecule (current: ${selectedName})...`
              : "Search by molecule name, CAS (80-54-6), SMILES, or odor note (floral, lily, woody)..."
          }
          className="w-full bg-transparent text-sm sm:text-base text-slate-100 placeholder:text-slate-500 py-2.5 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setOpen(true);
            }}
            className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800/70"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <div className="hidden sm:flex items-center gap-1 pr-1.5 border-l border-slate-700/60 pl-2">
          {(["All", "Banned", "Restricted", "Safe"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setOpen(true);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
                statusFilter === st
                  ? st === "Banned"
                    ? "bg-rose-500/20 text-rose-200 border border-rose-400/40"
                    : st === "Restricted"
                    ? "bg-amber-500/20 text-amber-200 border border-amber-400/40"
                    : st === "Safe"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/40"
                    : "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-2 glass-panel bg-slate-950/95 rounded-2xl overflow-hidden border border-slate-700/60 shadow-2xl max-h-96 overflow-y-auto">
          {results.length === 0 && !loading ? (
            <div className="px-4 py-6 text-center text-sm text-slate-400">
              No molecules matched &ldquo;{query}&rdquo; under status filter {statusFilter}.
            </div>
          ) : (
            <ul className="divide-y divide-slate-800/60">
              {results.map((mol, idx) => (
                <li key={mol.molecule_id}>
                  <button
                    type="button"
                    onClick={() => handleChoose(mol)}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between gap-4 transition-colors ${
                      idx === activeIndex ? "bg-cyan-500/10" : "hover:bg-slate-800/50"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-slate-100 truncate">
                          {mol.common_name}
                        </span>
                        {mol.cas_number && (
                          <span className="font-mono text-[11px] text-slate-400">
                            CAS {mol.cas_number}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        {mol.descriptors.slice(0, 5).map((d) => (
                          <span
                            key={d}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/50"
                          >
                            {d}
                          </span>
                        ))}
                        {mol.descriptors.length > 5 && (
                          <span className="text-[10px] text-slate-500">
                            +{mol.descriptors.length - 5}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                        STATUS_BADGE[mol.compliance_status]
                      }`}
                    >
                      {mol.compliance_status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
