"use client";

import React, { useState } from "react";
import {
  Check,
  Copy,
  FileText,
  ShieldCheck,
  AlertTriangle,
  Ban,
  ArrowUpRight,
} from "lucide-react";
import { ComplianceStatus, MoleculeSummary, SubstituteMatch } from "@/lib/api";

interface SubstituteCardProps {
  substitute: SubstituteMatch;
  queryMolecule: MoleculeSummary;
  isHovered?: boolean;
  onHover?: (id: number | null) => void;
  onInspect: (id: number) => void;
}

const STATUS_STYLE: Record<
  ComplianceStatus,
  { badge: string; icon: React.ReactNode; bar: string }
> = {
  Safe: {
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-400/35",
    icon: <ShieldCheck className="w-3.5 h-3.5" />,
    bar: "from-emerald-400 to-cyan-400",
  },
  Restricted: {
    badge: "bg-amber-500/15 text-amber-300 border-amber-400/35",
    icon: <AlertTriangle className="w-3.5 h-3.5" />,
    bar: "from-amber-400 to-orange-400",
  },
  Banned: {
    badge: "bg-rose-500/15 text-rose-300 border-rose-400/35",
    icon: <Ban className="w-3.5 h-3.5" />,
    bar: "from-rose-400 to-pink-500",
  },
};

export function SubstituteCard({
  substitute,
  queryMolecule,
  isHovered,
  onHover,
  onInspect,
}: SubstituteCardProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const st = STATUS_STYLE[substitute.compliance_status];
  const sharedSet = new Set(substitute.shared_descriptors);

  const copyText = async (value: string, field: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // Clipboard API fallback ignored
    }
  };

  const handleCopyBrief = () => {
    const brief = [
      `SCENTSWAP FORMULATION BRIEF (OpenPOM-MPNN Perceptual Match)`,
      `------------------------------------------------------------`,
      `Target / Replace: ${queryMolecule.common_name}${queryMolecule.cas_number ? ` (CAS ${queryMolecule.cas_number})` : ""}`,
      `Target Status:    ${queryMolecule.compliance_status}${queryMolecule.amendment_note ? ` — ${queryMolecule.amendment_note}` : ""}`,
      `Target SMILES:    ${queryMolecule.smiles}`,
      ``,
      `Recommended #${substitute.rank} Substitute: ${substitute.common_name}`,
      `Cosine Match:     ${substitute.similarity_score.toFixed(1)}% (OpenPOM penultimate embedding)`,
      `IFRA Status:      ${substitute.compliance_status}`,
      `Cat 4 Max Limit:  ${substitute.max_usage_limit_pct !== null ? `${substitute.max_usage_limit_pct}%` : "No quantitative Cat 4 limit (verify supplier CoC)"}`,
      substitute.cas_number ? `CAS Number:       ${substitute.cas_number}` : `CAS Number:       Lookup via SMILES`,
      `SMILES:           ${substitute.smiles}`,
      `Shared Odor Notes: ${substitute.shared_descriptors.length ? substitute.shared_descriptors.join(", ") : "Learned GNN structural/perceptual overlap"}`,
      `Full Odor Profile: ${substitute.descriptors.join(", ") || "N/A"}`,
      substitute.amendment_note ? `Regulatory Note:  ${substitute.amendment_note}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    copyText(brief, "brief");
  };

  return (
    <div
      onMouseEnter={() => onHover?.(substitute.molecule_id)}
      onMouseLeave={() => onHover?.(null)}
      className={`glass-panel rounded-2xl p-4 transition-all duration-200 ${
        isHovered
          ? "border-cyan-400/60 bg-slate-800/70 shadow-[0_0_24px_-6px_rgba(34,211,238,0.3)]"
          : "hover:border-slate-600/70"
      }`}
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-cyan-500/15 border border-cyan-400/30 font-mono text-xs font-bold text-cyan-300 shrink-0">
              #{substitute.rank}
            </span>
            <h3 className="font-semibold text-slate-100 text-sm sm:text-base leading-snug truncate">
              {substitute.common_name}
            </h3>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${st.badge}`}
            >
              {st.icon}
              {substitute.compliance_status}
            </span>
            {substitute.max_usage_limit_pct !== null && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800/80 text-slate-300 border border-slate-700/60">
                Cat 4 Max: {substitute.max_usage_limit_pct}%
              </span>
            )}
          </div>
        </div>

        {/* Similarity Score */}
        <div className="text-right shrink-0">
          <div className="font-mono text-xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 to-emerald-300">
            {substitute.similarity_score.toFixed(1)}%
          </div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">
            POM Match
          </div>
        </div>
      </div>

      {/* Match progress bar */}
      <div className="mt-3 h-1.5 w-full bg-slate-800/90 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full bg-gradient-to-r ${st.bar} transition-all duration-500`}
          style={{ width: `${Math.min(100, Math.max(2, substitute.similarity_score))}%` }}
        />
      </div>

      {/* Odor Descriptors */}
      <div className="mt-3">
        <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
          Odor Profile{" "}
          {substitute.shared_descriptors.length > 0 && (
            <span className="text-cyan-300">
              ({substitute.shared_descriptors.length} shared with target)
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {substitute.descriptors.length > 0 ? (
            substitute.descriptors.map((desc) => {
              const isShared = sharedSet.has(desc);
              return (
                <span
                  key={desc}
                  className={`text-[11px] px-2 py-0.5 rounded-md border ${
                    isShared
                      ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/40 font-medium"
                      : "bg-slate-800/70 text-slate-300 border-slate-700/50"
                  }`}
                >
                  {desc}
                </span>
              );
            })
          ) : (
            <span className="text-xs italic text-slate-500">
              No explicit text tags — matched via OpenPOM GNN latent odor space
            </span>
          )}
        </div>
      </div>

      {/* Amendment Note */}
      {substitute.amendment_note && (
        <p className="mt-2.5 text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-400/20 rounded-lg px-2.5 py-1.5">
          {substitute.amendment_note}
        </p>
      )}

      {/* CAS / SMILES & Copy row */}
      <div className="mt-3 pt-3 border-t border-slate-800/80 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-slate-500 shrink-0">SMILES:</span>
            <span className="text-slate-300 truncate" title={substitute.smiles}>
              {substitute.smiles}
            </span>
          </div>
          <button
            type="button"
            onClick={() => copyText(substitute.smiles, "smiles")}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 shrink-0 transition-colors"
            title="Copy SMILES"
          >
            {copiedField === "smiles" ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            {copiedField === "smiles" ? "Copied" : "SMILES"}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {substitute.cas_number && (
              <button
                type="button"
                onClick={() => copyText(substitute.cas_number, "cas")}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700/80 text-[11px] font-mono text-slate-300 transition-colors"
              >
                {copiedField === "cas" ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                CAS {substitute.cas_number}
              </button>
            )}
            <button
              type="button"
              onClick={() => onInspect(substitute.molecule_id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700/80 text-[11px] font-medium text-cyan-300 border border-cyan-400/20 transition-colors"
            >
              Pivot
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyBrief}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-500/20 to-emerald-500/20 hover:from-cyan-500/30 hover:to-emerald-500/30 border border-cyan-400/35 text-xs font-medium text-cyan-100 transition-all"
          >
            {copiedField === "brief" ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                Brief Copied
              </>
            ) : (
              <>
                <FileText className="w-3.5 h-3.5 text-cyan-300" />
                Copy Formulation Brief
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
