"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, ZoomIn, ZoomOut, Compass } from "lucide-react";
import { ComplianceStatus, MoleculeSummary, OdorMapPoint, SubstituteMatch } from "@/lib/api";

interface OdorMap2DProps {
  points: OdorMapPoint[];
  queryMolecule: MoleculeSummary | null;
  substitutes: SubstituteMatch[];
  hoveredSubstituteId: number | null;
  onSelectPoint: (id: number) => void;
}

const COLOR_MAP: Record<ComplianceStatus, string> = {
  Safe: "rgba(52, 211, 153, 0.55)",
  Restricted: "rgba(251, 191, 36, 0.85)",
  Banned: "rgba(251, 113, 133, 0.95)",
};

const SOLID_COLOR: Record<ComplianceStatus, string> = {
  Safe: "#34d399",
  Restricted: "#fbbf24",
  Banned: "#fb7185",
};

interface ViewTransform {
  cx: number;
  cy: number;
  scale: number;
}

export function OdorMap2D({
  points,
  queryMolecule,
  substitutes,
  hoveredSubstituteId,
  onSelectPoint,
}: OdorMap2DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 640, height: 540 });
  const [hovered, setHovered] = useState<{
    point: OdorMapPoint;
    screenX: number;
    screenY: number;
  } | null>(null);
  const [dragState, setDragState] = useState<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startCx: number;
    startCy: number;
  }>({ dragging: false, moved: false, startX: 0, startY: 0, startCx: 0, startCy: 0 });

  // Compute data bounding box once
  const bounds = useMemo(() => {
    if (points.length === 0) {
      return { minX: -10, maxX: 10, minY: -10, maxY: 10, cx: 0, cy: 0, span: 20 };
    }
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const padX = (maxX - minX) * 0.08 || 1;
    const padY = (maxY - minY) * 0.08 || 1;
    minX -= padX;
    maxX += padX;
    minY -= padY;
    maxY += padY;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const span = Math.max(maxX - minX, maxY - minY);
    return { minX, maxX, minY, maxY, cx, cy, span };
  }, [points]);

  const [view, setView] = useState<ViewTransform>({ cx: 0, cy: 0, scale: 1 });

  const resetView = useCallback(() => {
    setView({ cx: bounds.cx, cy: bounds.cy, scale: 1 });
  }, [bounds]);

  useEffect(() => {
    resetView();
  }, [resetView]);

  // Responsive ResizeObserver
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(280, Math.floor(entry.contentRect.width));
        const h = Math.max(360, Math.floor(entry.contentRect.height));
        setSize({ width: w, height: h });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const toScreen = useCallback(
    (wx: number, wy: number) => {
      const pxPerUnit = (Math.min(size.width, size.height) * 0.92 * view.scale) / bounds.span;
      const sx = size.width / 2 + (wx - view.cx) * pxPerUnit;
      const sy = size.height / 2 - (wy - view.cy) * pxPerUnit;
      return { sx, sy, pxPerUnit };
    },
    [size, view, bounds.span]
  );

  const subById = useMemo(() => {
    const m = new Map<number, SubstituteMatch>();
    for (const s of substitutes) m.set(s.molecule_id, s);
    return m;
  }, [substitutes]);

  // Draw scatter plot + dashed vectors
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Subtle dark lab backdrop grid
    ctx.fillStyle = "rgba(7, 11, 20, 0.92)";
    ctx.fillRect(0, 0, size.width, size.height);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
    ctx.lineWidth = 1;
    const step = 48;
    for (let x = step; x < size.width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size.height);
      ctx.stroke();
    }
    for (let y = step; y < size.height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size.width, y);
      ctx.stroke();
    }

    // 1. Safe background points first
    const baseR = Math.max(1.8, Math.min(3.4, 2.1 * Math.sqrt(view.scale)));
    for (const p of points) {
      if (p.st !== "Safe") continue;
      if (queryMolecule && p.id === queryMolecule.molecule_id) continue;
      if (subById.has(p.id)) continue;
      const { sx, sy } = toScreen(p.x, p.y);
      if (sx < -6 || sx > size.width + 6 || sy < -6 || sy > size.height + 6) continue;
      ctx.fillStyle = COLOR_MAP.Safe;
      ctx.beginPath();
      ctx.arc(sx, sy, baseR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Restricted points
    for (const p of points) {
      if (p.st !== "Restricted") continue;
      if (queryMolecule && p.id === queryMolecule.molecule_id) continue;
      if (subById.has(p.id)) continue;
      const { sx, sy } = toScreen(p.x, p.y);
      if (sx < -8 || sx > size.width + 8 || sy < -8 || sy > size.height + 8) continue;
      ctx.fillStyle = COLOR_MAP.Restricted;
      ctx.beginPath();
      ctx.arc(sx, sy, baseR + 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Banned points
    for (const p of points) {
      if (p.st !== "Banned") continue;
      if (queryMolecule && p.id === queryMolecule.molecule_id) continue;
      if (subById.has(p.id)) continue;
      const { sx, sy } = toScreen(p.x, p.y);
      if (sx < -10 || sx > size.width + 10 || sy < -10 || sy > size.height + 10) continue;
      ctx.fillStyle = COLOR_MAP.Banned;
      ctx.beginPath();
      ctx.arc(sx, sy, baseR + 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // 4. Dashed vector lines connecting query -> top-K substitutes
    if (queryMolecule) {
      const qPos = toScreen(queryMolecule.x, queryMolecule.y);

      for (const s of substitutes) {
        const sPos = toScreen(s.x, s.y);
        const isHi = hoveredSubstituteId === s.molecule_id;
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([6, 5]);
        ctx.moveTo(qPos.sx, qPos.sy);
        ctx.lineTo(sPos.sx, sPos.sy);
        ctx.strokeStyle = isHi ? "rgba(34, 211, 238, 0.98)" : "rgba(56, 189, 248, 0.65)";
        ctx.lineWidth = isHi ? 2.6 : 1.6;
        ctx.stroke();
        ctx.restore();

        // Subtle rank badge near target neighbor
        ctx.fillStyle = isHi ? "#22d3ee" : SOLID_COLOR[s.compliance_status];
        ctx.beginPath();
        ctx.arc(sPos.sx, sPos.sy, isHi ? 8 : 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#070b14";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "#070b14";
        ctx.font = "bold 9px var(--font-jetbrains), monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(s.rank), sPos.sx, sPos.sy + 0.5);

        // Label on hover or top-3
        if (isHi || s.rank <= 3) {
          const shortName =
            s.common_name.length > 20 ? `${s.common_name.slice(0, 18)}…` : s.common_name;
          const label = `#${s.rank} ${shortName} (${s.similarity_score.toFixed(0)}%)`;
          ctx.font = "600 10px var(--font-inter), sans-serif";
          const tw = ctx.measureText(label).width;
          const lx = sPos.sx + 10;
          const ly = sPos.sy - 10;
          ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
          ctx.strokeStyle = isHi ? "rgba(34,211,238,0.8)" : "rgba(148,163,184,0.35)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(lx - 4, ly - 9, tw + 8, 17, 5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isHi ? "#a5f3fc" : "#e2e8f0";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(label, lx, ly - 0.5);
        }
      }

      // 5. Query molecule glowing beacon
      const grad = ctx.createRadialGradient(qPos.sx, qPos.sy, 2, qPos.sx, qPos.sy, 24);
      grad.addColorStop(0, "rgba(255, 255, 255, 0.85)");
      grad.addColorStop(0.4, "rgba(56, 189, 248, 0.45)");
      grad.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(qPos.sx, qPos.sy, 24, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = SOLID_COLOR[queryMolecule.compliance_status];
      ctx.beginPath();
      ctx.arc(qPos.sx, qPos.sy, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.4;
      ctx.stroke();

      const qLabel = queryMolecule.common_name.length > 22
        ? `${queryMolecule.common_name.slice(0, 20)}…`
        : queryMolecule.common_name;
      ctx.font = "700 11px var(--font-inter), sans-serif";
      const qtw = ctx.measureText(qLabel).width;
      ctx.fillStyle = "rgba(15, 23, 42, 0.95)";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.roundRect(qPos.sx - qtw / 2 - 6, qPos.sy + 12, qtw + 12, 19, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f8fafc";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(qLabel, qPos.sx, qPos.sy + 21.5);
    }

    // 6. Hovered point highlight ring
    if (hovered) {
      const hp = toScreen(hovered.point.x, hovered.point.y);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(hp.sx, hp.sy, 8.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [points, size, view, toScreen, queryMolecule, substitutes, subById, hoveredSubstituteId, hovered]);

  const findNearestPoint = (mouseX: number, mouseY: number): OdorMapPoint | null => {
    let best: OdorMapPoint | null = null;
    let bestDistSq = 12 * 12;
    for (const p of points) {
      const { sx, sy } = toScreen(p.x, p.y);
      const dx = sx - mouseX;
      const dy = sy - mouseY;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = p;
      }
    }
    return best;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (dragState.dragging) {
      const dx = mx - dragState.startX;
      const dy = my - dragState.startY;
      const pxPerUnit = (Math.min(size.width, size.height) * 0.92 * view.scale) / bounds.span;
      setDragState((prev) => ({
        ...prev,
        moved: prev.moved || Math.abs(dx) + Math.abs(dy) > 4,
      }));
      setView((prev) => ({
        ...prev,
        cx: dragState.startCx - dx / pxPerUnit,
        cy: dragState.startCy + dy / pxPerUnit,
      }));
      setHovered(null);
      return;
    }

    const nearest = findNearestPoint(mx, my);
    setHovered(nearest ? { point: nearest, screenX: mx, screenY: my } : null);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setDragState({
      dragging: true,
      moved: false,
      startX: e.clientX - rect.left,
      startY: e.clientY - rect.top,
      startCx: view.cx,
      startCy: view.cy,
    });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wasClick = dragState.dragging && !dragState.moved;
    setDragState((prev) => ({ ...prev, dragging: false }));
    if (wasClick) {
      const rect = e.currentTarget.getBoundingClientRect();
      const nearest = findNearestPoint(e.clientX - rect.left, e.clientY - rect.top);
      if (nearest) onSelectPoint(nearest.id);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
    setView((prev) => ({
      ...prev,
      scale: Math.max(0.6, Math.min(24, prev.scale * factor)),
    }));
  };

  return (
    <div className="glass-panel rounded-2xl overflow-hidden flex flex-col h-full min-h-[480px]">
      {/* Header bar */}
      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Principal Odor Map (UMAP 2D)
          </h2>
          <span className="text-[11px] font-mono text-slate-400">
            {points.length.toLocaleString()} molecules
          </span>
        </div>

        <div className="flex items-center gap-3">
          {/* Legend */}
          <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              Safe
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              Restricted
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-400 ring-1 ring-white/70" />
              Banned
            </span>
          </div>

          <div className="flex items-center gap-1 border-l border-slate-700/60 pl-2">
            <button
              type="button"
              onClick={() => setView((v) => ({ ...v, scale: Math.min(24, v.scale * 1.4) }))}
              className="p-1.5 rounded-lg bg-slate-800/70 hover:bg-slate-700/70 text-slate-300"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setView((v) => ({ ...v, scale: Math.max(0.6, v.scale / 1.4) }))}
              className="p-1.5 rounded-lg bg-slate-800/70 hover:bg-slate-700/70 text-slate-300"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="p-1.5 rounded-lg bg-slate-800/70 hover:bg-slate-700/70 text-slate-300"
              title="Reset view"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Canvas wrapper */}
      <div ref={wrapperRef} className="relative flex-1 w-full min-h-[420px] select-none">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height }}
          className={`block ${dragState.dragging ? "cursor-grabbing" : hovered ? "cursor-pointer" : "cursor-grab"}`}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            setDragState((prev) => ({ ...prev, dragging: false }));
            setHovered(null);
          }}
          onWheel={handleWheel}
        />

        {/* Hint pill */}
        <div className="pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-slate-950/80 border border-slate-700/60 text-[10px] text-slate-400">
          Scroll to zoom &bull; Drag to pan &bull; Click any point to pivot query
        </div>

        {/* Tooltip */}
        {hovered && (
          <div
            className="pointer-events-none absolute z-20 max-w-xs glass-panel bg-slate-950/95 border-slate-600/70 rounded-xl p-2.5 shadow-xl text-xs"
            style={{
              left: Math.min(size.width - 230, hovered.screenX + 14),
              top: Math.max(8, hovered.screenY - 12),
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-100 truncate">
                {hovered.point.n}
              </span>
              <span
                className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                style={{
                  color: SOLID_COLOR[hovered.point.st],
                  backgroundColor: "rgba(15,23,42,0.9)",
                  border: `1px solid ${SOLID_COLOR[hovered.point.st]}55`,
                }}
              >
                {hovered.point.st}
              </span>
            </div>
            {hovered.point.c && (
              <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                CAS {hovered.point.c}
                {hovered.point.lim !== null ? ` · Max ${hovered.point.lim}%` : ""}
              </div>
            )}
            {hovered.point.d && (
              <div className="mt-1.5 text-[10px] text-cyan-200/90 leading-snug">
                {hovered.point.d.split("|").slice(0, 6).join(" · ")}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
