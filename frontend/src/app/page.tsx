"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  FlaskConical,
  ShieldCheck,
  AlertTriangle,
  Ban,
  Sparkles,
  Copy,
  Check,
  Loader2,
  Database,
} from "lucide-react";
import {
  ComplianceStatus,
  getHealth,
  getOdorMap,
  getSubstitutes,
  HealthResponse,
  MoleculeSummary,
  OdorMapPoint,
  searchMolecules,
  SubstituteResponse,
} from "@/lib/api";
import { SearchBar } from "@/components/SearchBar";
import { FilterPanel } from "@/components/FilterPanel";
import { SubstituteCard } from "@/components/SubstituteCard";
import { OdorMap2D } from "@/components/OdorMap2D";

const DEMO_CHIPS: { label: string; query: string; status: ComplianceStatus }[] = [
  { label: "Lilial", query: "80-54-6", status: "Banned" },
  { label: "Lyral", query: "31906-04-4", status: "Banned" },
  { label: "Isoeugenol", query: "97-54-1", status: "Restricted" },
  { label: "Citral", query: "5392-40-5", status: "Restricted" },
  { label: "Cinnamal", query: "104-55-2", status: "Restricted" },
  { label: "Coumarin", query: "91-64-5", status: "Restricted" },
];

const STATUS_META: Record<
  ComplianceStatus,
  { badge: string; icon: React.ReactNode }
> = {
  Safe: {
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-400/35",
    icon: <ShieldCheck className="w-3.5 h-3.5" />,
  },
  Restricted: {
    badge: "bg-amber-500/15 text-amber-300 border-amber-400/35",
    icon: <AlertTriangle className="w-3.5 h-3.5" />,
  },
  Banned: {
    badge: "bg-rose-500/15 text-rose-300 border-rose-400/35",
    icon: <Ban className="w-3.5 h-3.5" />,
  },
};

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [mapPoints, setMapPoints] = useState<OdorMapPoint[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [apiError, setApiError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [subResponse, setSubResponse] = useState<SubstituteResponse | null>(null);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [hoveredSubId, setHoveredSubId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Filters
  const [safeOnly, setSafeOnly] = useState(true);
  const [includeRestricted, setIncludeRestricted] = useState(false);
  const [topK, setTopK] = useState(5);
  const [minSimilarity, setMinSimilarity] = useState(0);

  // Load API health + full 5,308-point odor map once on mount
  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([getHealth(ctrl.signal), getOdorMap(ctrl.signal)])
      .then(([h, m]) => {
        setHealth(h);
        setMapPoints(m.points);
        setStatusCounts(m.status_counts);
        setApiError(null);
      })
      .catch((err: unknown) => {
        if ((err as Error)?.name !== "AbortError") {
          setApiError(
            `Cannot connect to ScentSwap FastAPI backend (${(err as Error).message}). Ensure uvicorn is running on port 8000.`
          );
        }
      });
    return () => ctrl.abort();
  }, []);

  // Run substitute lookup whenever selectedId or filters change
  useEffect(() => {
    if (selectedId === null) return;
    const ctrl = new AbortController();
    setLoadingSubs(true);
    getSubstitutes(
      selectedId,
      {
        topK,
        compliantOnly: safeOnly,
        includeRestricted,
        minSimilarity,
      },
      ctrl.signal
    )
      .then((res) => {
        setSubResponse(res);
        setApiError(null);
      })
      .catch((err: unknown) => {
        if ((err as Error)?.name !== "AbortError") {
          setApiError((err as Error).message);
        }
      })
      .finally(() => setLoadingSubs(false));

    return () => ctrl.abort();
  }, [selectedId, safeOnly, includeRestricted, topK, minSimilarity]);

  const handleSelectMolecule = useCallback((mol: MoleculeSummary) => {
    setSelectedId(mol.molecule_id);
  }, []);

  const handleQuickPick = useCallback(async (chipQuery: string) => {
    try {
      const matches = await searchMolecules(chipQuery, "All", 5);
      if (matches.length > 0) {
        setSelectedId(matches[0].molecule_id);
      } else {
        setApiError(`No molecule found in catalog for "${chipQuery}".`);
      }
    } catch (err: unknown) {
      setApiError((err as Error).message);
    }
  }, []);

  // Auto-select Lilial on initial load once backend is connected
  useEffect(() => {
    if (health && selectedId === null) {
      handleQuickPick("80-54-6");
    }
  }, [health, selectedId, handleQuickPick]);

  const copyField = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore
    }
  };

  const queryMol = subResponse?.query ?? null;

  return (
    <main className="min-h-screen px-4 sm:px-6 lg:px-8 py-6 max-w-[1600px] mx-auto flex flex-col gap-5">
      {/* Top Navbar / Brand Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500/25 via-sky-500/20 to-emerald-500/25 border border-cyan-400/35 flex items-center justify-center shadow-glow">
            <FlaskConical className="w-6 h-6 text-cyan-300" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-50">
                Scent<span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 to-emerald-300">Swap</span>
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                <Sparkles className="w-3 h-3" />
                OpenPOM-MPNN
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Real-time perceptual substitute discovery &middot; GoodScents + Leffingwell + IFRA/EU Standards
            </p>
          </div>
        </div>

        {/* Live telemetry pills */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="glass-panel rounded-xl px-3 py-1.5 flex items-center gap-2 text-xs">
            <Database className="w-3.5 h-3.5 text-cyan-400" />
            <span className="font-mono font-semibold text-slate-100">
              {health ? health.molecules_loaded.toLocaleString() : "—"}
            </span>
            <span className="text-slate-400">molecules</span>
          </div>
          {health && (
            <div className="glass-panel rounded-xl px-3 py-1.5 text-xs font-mono text-slate-300">
              <span className="text-cyan-300 font-semibold">{health.embedding_dim}D</span> GNN
            </div>
          )}
          {statusCounts.Banned !== undefined && (
            <div className="glass-panel rounded-xl px-3 py-1.5 flex items-center gap-2.5 text-[11px] font-mono">
              <span className="text-emerald-300">{statusCounts.Safe?.toLocaleString() ?? 0} Safe</span>
              <span className="text-amber-300">{statusCounts.Restricted ?? 0} Restr</span>
              <span className="text-rose-300">{statusCounts.Banned ?? 0} Banned</span>
            </div>
          )}
        </div>
      </header>

      {/* Search Bar + Quick-Pick Chips */}
      <section className="flex flex-col gap-3">
        <SearchBar
          onSelect={handleSelectMolecule}
          selectedName={queryMol?.common_name}
        />

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mr-1">
            Quick-Pick Regulated:
          </span>
          {DEMO_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => handleQuickPick(chip.query)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-all hover:scale-[1.03] active:scale-[0.98] ${
                chip.status === "Banned"
                  ? "bg-rose-500/10 text-rose-200 border-rose-400/30 hover:bg-rose-500/20"
                  : "bg-amber-500/10 text-amber-200 border-amber-400/30 hover:bg-amber-500/20"
              } ${
                queryMol?.cas_number === chip.query
                  ? "ring-2 ring-cyan-400/60"
                  : ""
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  chip.status === "Banned" ? "bg-rose-400" : "bg-amber-400"
                }`}
              />
              {chip.label}
            </button>
          ))}
        </div>
      </section>

      {/* Filter Panel */}
      <FilterPanel
        safeOnly={safeOnly}
        includeRestricted={includeRestricted}
        topK={topK}
        minSimilarity={minSimilarity}
        totalCandidates={subResponse?.total_candidates_checked}
        onChangeSafeOnly={setSafeOnly}
        onChangeIncludeRestricted={setIncludeRestricted}
        onChangeTopK={setTopK}
        onChangeMinSimilarity={setMinSimilarity}
      />

      {apiError && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 px-4 py-3 text-sm text-rose-200">
          {apiError}
        </div>
      )}

      {/* Split-Screen Main Workspace */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Query Molecule Card + Ranked Substitutes */}
        <div className="xl:col-span-5 flex flex-col gap-4">
          {/* Query Molecule Card */}
          {queryMol ? (
            <div className="glass-panel rounded-2xl p-5 border-cyan-500/30 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-40 h-40 bg-cyan-500/10 blur-3xl rounded-full pointer-events-none" />
              <div className="flex items-start justify-between gap-3 relative">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-semibold mb-1">
                    Query Target Molecule
                  </div>
                  <h2 className="text-xl font-bold text-slate-50 leading-tight">
                    {queryMol.common_name}
                  </h2>
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                        STATUS_META[queryMol.compliance_status].badge
                      }`}
                    >
                      {STATUS_META[queryMol.compliance_status].icon}
                      {queryMol.compliance_status}
                    </span>
                    {queryMol.max_usage_limit_pct !== null && (
                      <span className="font-mono text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700">
                        Cat 4 Max: {queryMol.max_usage_limit_pct}%
                      </span>
                    )}
                    {queryMol.cas_number && (
                      <button
                        type="button"
                        onClick={() => copyField(queryMol.cas_number, "q-cas")}
                        className="inline-flex items-center gap-1 font-mono text-xs px-2 py-0.5 rounded-md bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 border border-slate-700/60"
                      >
                        {copiedKey === "q-cas" ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        CAS {queryMol.cas_number}
                      </button>
                    )}
                  </div>
                </div>
                {loadingSubs && (
                  <Loader2 className="w-5 h-5 animate-spin text-cyan-400 shrink-0" />
                )}
              </div>

              {queryMol.amendment_note && (
                <div
                  className={`mt-3 text-xs rounded-xl px-3 py-2 border ${
                    queryMol.compliance_status === "Banned"
                      ? "bg-rose-500/10 border-rose-400/25 text-rose-200"
                      : queryMol.compliance_status === "Restricted"
                      ? "bg-amber-500/10 border-amber-400/25 text-amber-200"
                      : "bg-emerald-500/10 border-emerald-400/25 text-emerald-200"
                  }`}
                >
                  {queryMol.amendment_note}
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {queryMol.descriptors.map((d) => (
                  <span
                    key={d}
                    className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800/90 text-slate-200 border border-slate-700/60"
                  >
                    {d}
                  </span>
                ))}
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-mono">
                <span className="text-slate-400 truncate" title={queryMol.smiles}>
                  SMILES: <span className="text-slate-200">{queryMol.smiles}</span>
                </span>
                <button
                  type="button"
                  onClick={() => copyField(queryMol.smiles, "q-smi")}
                  className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  {copiedKey === "q-smi" ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  Copy
                </button>
              </div>
            </div>
          ) : (
            <div className="glass-panel rounded-2xl p-8 flex items-center justify-center gap-3 text-slate-400 text-sm">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              Loading OpenPOM catalog...
            </div>
          )}

          {/* Ranked Substitute Cards */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Top {topK} OpenPOM Substitutes
              </h3>
              <span className="text-[11px] text-slate-500">
                Exact cosine similarity on penultimate GNN layer
              </span>
            </div>

            {subResponse && subResponse.substitutes.length === 0 ? (
              <div className="glass-panel rounded-2xl p-6 text-center text-sm text-slate-400">
                No substitutes met your current filters. Try lowering Min Similarity or enabling &ldquo;Include Restricted&rdquo;.
              </div>
            ) : (
              subResponse?.substitutes.map((sub) => (
                <SubstituteCard
                  key={sub.molecule_id}
                  substitute={sub}
                  queryMolecule={subResponse.query}
                  isHovered={hoveredSubId === sub.molecule_id}
                  onHover={setHoveredSubId}
                  onInspect={(id) => setSelectedId(id)}
                />
              ))
            )}
          </div>
        </div>

        {/* Right: Sticky Interactive 2D Odor Map */}
        <div className="xl:col-span-7 xl:sticky xl:top-6 xl:h-[calc(100vh-4rem)] min-h-[520px]">
          <OdorMap2D
            points={mapPoints}
            queryMolecule={queryMol}
            substitutes={subResponse?.substitutes ?? []}
            hoveredSubstituteId={hoveredSubId}
            onSelectPoint={(id) => setSelectedId(id)}
          />
        </div>
      </section>
    </main>
  );
}
