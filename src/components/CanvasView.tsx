import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  GitFork,
  Layers,
  Link2,
  Maximize2,
  Minus,
  Pin,
  Plus,
  ShieldAlert,
  Sparkles,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import { useResearchStore } from '../store/useResearchStore';
import { computeTopicHulls } from '../core/organizer';
import type { EdgeType, ResearchEdge, ResearchNode } from '../types/graph';
import { FIDELITY_META, HonestyPill, NODE_TYPE_META, VERDICT_META } from './nodeVisuals';

const NODE_W = 228;
const NODE_H_NEAR = 114;
const NODE_H_MID = 66;

const EDGE_COLORS: Record<EdgeType, string> = {
  cites: '#64748B',
  supports: '#15803D',
  contradicts: '#BE123C',
  answers: '#15803D',
  derived_from: '#6366F1',
  runs: '#7C3AED',
  fixes: '#0D9488',
  forked_from: '#D97706',
  related: '#94A3B8',
};

const MESSY_TAB_TITLES = [
  'arxiv.org/2205.14135', 'arxiv.org/2307.08691', 'github.com/Dao-AILab', 'Untitled.ipynb', 'SO: torch.cuda error',
  'arxiv.org/2310.01889', 'StreamingLLM pdf', 'Longformer Notes', 'WikiText-103 HF', 'PG-19 download 404',
  'X thread on sinks', 'PyTorch 2.3 docs', 'OOM killer linux', 'AdamW warmup blog', 'triton-cpu issue #84',
  'FlashAttn3 tweet', 'GQA arxiv pdf', 'vLLM PagedAttn', 'YaRN RoPE scaling', 'Mamba-2 SSM paper',
  'RULER benchmark', 'LongBench github', 'Needle haystack', 'uv pip lock docs', 'CUDA driver mismatch',
  'copy_of_exp_final2.py', 'exp_final_v3_NEW.py', 'loss_plot_old.png', 'Slack DM: lr=3e-4?', 'BibTeX formatter',
  'Google Docs draft', 'Notion reading list', 'Zotero export (2)', 'Reddit LocalLLaMA', 'OpenAlex API rate',
  'numpy 2.0 float_', 'einops rearrange', 'seed variance paper', 'Reviewer 2 reply', 'What was tab #12??',
];

function computeCurvePath(
  sx: number,
  sy: number,
  tx: number,
  ty: number
): { d: string; mx: number; my: number } {
  const dx = tx - sx;
  const dy = ty - sy;
  const dist = Math.hypot(dx, dy) || 1;
  const bend = Math.min(68, dist * 0.16);
  // Gentle perpendicular offset so bidirectional or close edges breathe
  const nx = -dy / dist;
  const ny = dx / dist;
  const cx = (sx + tx) / 2 + nx * bend * 0.45;
  const cy = (sy + ty) / 2 + ny * bend * 0.45;
  // Quadratic Bézier midpoint at t=0.5
  const mx = 0.25 * sx + 0.5 * cx + 0.25 * tx;
  const my = 0.25 * sy + 0.5 * cy + 0.25 * ty;
  return {
    d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`,
    mx,
    my,
  };
}

export const CanvasView: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);

  const {
    projected,
    colorBy,
    typeFilter,
    showGhostEdges,
    setShowGhostEdges,
    selectedNodeId,
    selectedEdgeId,
    selectNode,
    selectEdge,
    moveNode,
    acceptGhostEdge,
    rejectGhostEdge,
    editEdgeType,
    connectFromNodeId,
    setConnectFromNodeId,
    connectNodesManual,
    reclusterTopics,
    undoLast,
    flyToRequest,
    fitViewNonce,
    ingestJobs,
    activeRun,
    showMessyTabs,
    setShowMessyTabs,
    replaySeq,
    setReplaySeq,
  } = useResearchStore();

  // Camera transform in screen coordinates: screen = world * scale + offset
  const [cam, setCam] = useState({ x: 36, y: 28, scale: 0.72 });
  const camRef = useRef(cam);
  camRef.current = cam;

  // Smooth fly animation highlight
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(null);

  // Dragging canvas pan state
  const panState = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const [isPanning, setIsPanning] = useState(false);

  // Dragging individual node state (60fps local override before ledger commit)
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);
  const nodeDragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // Mouse position in world coordinates for manual connect preview line
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);

  // Semantic Zoom level of detail (§11)
  const lod: 'far' | 'mid' | 'near' =
    cam.scale < 0.4 ? 'far' : cam.scale < 0.56 ? 'mid' : 'near';

  const nodeHeight = lod === 'mid' ? NODE_H_MID : NODE_H_NEAR;

  const activeNodes = useMemo(() => {
    return Object.values(projected.nodes)
      .filter((n) => !n.deleted)
      .map((n) => (dragPos && dragPos.id === n.id ? { ...n, x: dragPos.x, y: dragPos.y } : n));
  }, [projected.nodes, dragPos]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, ResearchNode>();
    for (const n of activeNodes) m.set(n.id, n);
    return m;
  }, [activeNodes]);

  const visibleEdges = useMemo(() => {
    return Object.values(projected.edges).filter((e) => {
      if (e.state === 'rejected') return false;
      if (e.state === 'ghost' && !showGhostEdges) return false;
      return nodeMap.has(e.src) && nodeMap.has(e.dst);
    });
  }, [projected.edges, showGhostEdges, nodeMap]);

  const hulls = useMemo(() => {
    return computeTopicHulls(activeNodes, NODE_W, nodeHeight, lod === 'far' ? 76 : 44);
  }, [activeNodes, nodeHeight, lod]);

  // Smooth camera transition helper
  const animateCameraTo = useCallback(
    (target: { x: number; y: number; scale: number }, durationMs = 360) => {
      const start = { ...camRef.current };
      const t0 = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - t0) / durationMs);
        const ease = 1 - Math.pow(1 - p, 3);
        setCam({
          x: start.x + (target.x - start.x) * ease,
          y: start.y + (target.y - start.y) * ease,
          scale: start.scale + (target.scale - start.scale) * ease,
        });
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    []
  );

  // Fit all nodes nicely in the viewport
  const fitAllNodes = useCallback(
    (instant = false) => {
      const el = containerRef.current;
      if (!el || activeNodes.length === 0) return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 100) return;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const n of activeNodes) {
        minX = Math.min(minX, n.x - 56);
        minY = Math.min(minY, n.y - 60);
        maxX = Math.max(maxX, n.x + NODE_W + 56);
        maxY = Math.max(maxY, n.y + NODE_H_NEAR + 56);
      }
      const w = Math.max(400, maxX - minX);
      const h = Math.max(300, maxY - minY);
      const scale = Math.max(
        0.38,
        Math.min(0.95, Math.min((rect.width - 48) / w, (rect.height - 64) / h))
      );
      const x = (rect.width - w * scale) / 2 - minX * scale;
      const y = (rect.height - h * scale) / 2 - minY * scale;

      if (instant) {
        setCam({ x, y, scale });
      } else {
        animateCameraTo({ x, y, scale }, 340);
      }
    },
    [activeNodes, animateCameraTo]
  );

  // Fit on initial mount & explicit fit requests
  const hasFittedOnce = useRef(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      fitAllNodes(!hasFittedOnce.current);
      hasFittedOnce.current = true;
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitViewNonce]);

  // Animated fly-to node when triggered by search, ingest, or demo
  useEffect(() => {
    if (!flyToRequest) return;
    const el = containerRef.current;
    const node = projected.nodes[flyToRequest.nodeId];
    if (!el || !node || node.deleted) return;
    const rect = el.getBoundingClientRect();
    const targetScale = Math.max(0.92, Math.min(1.08, camRef.current.scale < 0.85 ? 0.96 : camRef.current.scale));
    const tx = rect.width / 2 - (node.x + NODE_W / 2) * targetScale;
    const ty = rect.height / 2 - (node.y + NODE_H_NEAR / 2) * targetScale;
    animateCameraTo({ x: tx, y: ty, scale: targetScale }, 420);
    setHighlightedNodeId(node.id);
    const timer = window.setTimeout(() => setHighlightedNodeId(null), 2200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyToRequest]);

  // Wheel zoom centered on pointer
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    setCam((prev) => {
      const nextScale = Math.max(0.28, Math.min(1.85, prev.scale * factor));
      const worldX = (mx - prev.x) / prev.scale;
      const worldY = (my - prev.y) / prev.scale;
      return {
        scale: nextScale,
        x: mx - worldX * nextScale,
        y: my - worldY * nextScale,
      };
    });
  }, []);

  const handleBgPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if ((e.target as HTMLElement).closest('[data-canvas-interactive="true"]')) return;
    if (connectFromNodeId) {
      setConnectFromNodeId(null);
      return;
    }
    selectNode(null);
    selectEdge(null);
    panState.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: camRef.current.x,
      origY: camRef.current.y,
    };
    setIsPanning(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleBgPointerMove = (e: React.PointerEvent) => {
    if (connectFromNodeId && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setCursorWorld({
        x: (e.clientX - rect.left - camRef.current.x) / camRef.current.scale,
        y: (e.clientY - rect.top - camRef.current.y) / camRef.current.scale,
      });
    }

    if (nodeDragRef.current) {
      const d = nodeDragRef.current;
      const dx = (e.clientX - d.startClientX) / camRef.current.scale;
      const dy = (e.clientY - d.startClientY) / camRef.current.scale;
      if (Math.hypot(dx, dy) > 3) d.moved = true;
      if (d.moved) {
        setDragPos({ id: d.id, x: d.origX + dx, y: d.origY + dy });
      }
      return;
    }

    if (panState.current.active) {
      const dx = e.clientX - panState.current.startX;
      const dy = e.clientY - panState.current.startY;
      setCam((prev) => ({
        ...prev,
        x: panState.current.origX + dx,
        y: panState.current.origY + dy,
      }));
    }
  };

  const justDraggedRef = useRef(false);

  const handleBgPointerUp = (e: React.PointerEvent) => {
    if (containerRef.current?.hasPointerCapture(e.pointerId)) {
      containerRef.current.releasePointerCapture(e.pointerId);
    }
    if (nodeDragRef.current) {
      const d = nodeDragRef.current;
      if (d.moved && dragPos && dragPos.id === d.id) {
        moveNode(d.id, dragPos.x, dragPos.y);
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);
      }
      nodeDragRef.current = null;
      setDragPos(null);
    }
    if (panState.current.active) {
      panState.current.active = false;
      setIsPanning(false);
    }
  };

  const handleNodePointerDown = (e: React.PointerEvent, node: ResearchNode) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();

    if (connectFromNodeId) {
      if (connectFromNodeId !== node.id) {
        connectNodesManual(connectFromNodeId, node.id, 'related');
      } else {
        setConnectFromNodeId(null);
      }
      return;
    }

    nodeDragRef.current = {
      id: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.x,
      origY: node.y,
      moved: false,
    };
    containerRef.current?.setPointerCapture(e.pointerId);
  };

  const handleNodeClick = (e: React.MouseEvent, node: ResearchNode) => {
    e.stopPropagation();
    if (connectFromNodeId || justDraggedRef.current) return;
    selectNode(node.id, true);
  };

  const zoomBy = (mult: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const prev = camRef.current;
    const nextScale = Math.max(0.28, Math.min(1.85, prev.scale * mult));
    const wx = (cx - prev.x) / prev.scale;
    const wy = (cy - prev.y) / prev.scale;
    animateCameraTo({ scale: nextScale, x: cx - wx * nextScale, y: cy - wy * nextScale }, 180);
  };

  const getNodeAccentColor = (node: ResearchNode): string => {
    if (colorBy === 'type') return NODE_TYPE_META[node.type].color;
    if (colorBy === 'verdict') {
      if (node.type === 'claim') return VERDICT_META[node.meta.verdict ?? 'untested'].border;
      if (node.type === 'run') {
        return node.meta.runStatus === 'failed'
          ? '#BE123C'
          : node.meta.runStatus === 'healed' || node.meta.runStatus === 'succeeded'
            ? '#15803D'
            : '#D97706';
      }
      if (node.type === 'fix') return '#0D9488';
      return '#D6D3C9';
    }
    if (colorBy === 'category') {
      const cat = projected.customCategories.find((c) => c.id === node.category);
      return cat ? cat.color : '#D6D3C9';
    }
    // default: topic
    return projected.topics[node.topicId]?.color ?? '#3B4EE8';
  };

  const selectedEdge: ResearchEdge | null = selectedEdgeId
    ? projected.edges[selectedEdgeId] ?? null
    : null;

  // Screen position of selected edge popover
  const selectedEdgePopoverPos = useMemo(() => {
    if (!selectedEdge || !containerRef.current) return null;
    const src = nodeMap.get(selectedEdge.src);
    const dst = nodeMap.get(selectedEdge.dst);
    if (!src || !dst) return null;
    const { mx, my } = computeCurvePath(
      src.x + NODE_W / 2,
      src.y + nodeHeight / 2,
      dst.x + NODE_W / 2,
      dst.y + nodeHeight / 2
    );
    const rect = containerRef.current.getBoundingClientRect();
    const sx = mx * cam.scale + cam.x;
    const sy = my * cam.scale + cam.y;
    const cardW = 308;
    const cardH = 220;
    return {
      left: Math.max(14, Math.min(rect.width - cardW - 14, sx - cardW / 2)),
      top: Math.max(14, Math.min(rect.height - cardH - 64, sy + 16)),
    };
  }, [selectedEdge, nodeMap, nodeHeight, cam]);

  const ghostEdgesCount = Object.values(projected.edges).filter((e) => e.state === 'ghost').length;
  const dotStep = Math.max(12, 24 * cam.scale);

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handleBgPointerDown}
      onPointerMove={handleBgPointerMove}
      onPointerUp={handleBgPointerUp}
      onPointerCancel={handleBgPointerUp}
      className={`relative flex-1 h-full overflow-hidden select-none ${
        connectFromNodeId
          ? 'cursor-crosshair'
          : isPanning
            ? 'cursor-grabbing'
            : 'cursor-grab'
      }`}
      style={{
        backgroundColor: '#F6F5F1',
        backgroundImage: 'radial-gradient(#D5D2C8 1px, transparent 1px)',
        backgroundSize: `${dotStep}px ${dotStep}px`,
        backgroundPosition: `${cam.x % dotStep}px ${cam.y % dotStep}px`,
      }}
    >
      {/* Top-center subtle live status pills (only shown when active) */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 pointer-events-none">
        {replaySeq !== null && (
          <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/95 backdrop-blur border border-indigo-200 shadow-card text-[11.5px] text-zinc-700">
            <span className="w-2 h-2 rounded-full bg-[#3B4EE8]" />
            <span>
              Time-travel projection @ <strong className="font-mono-num">seq #{replaySeq}</strong> / #{projected.maxSeq}
            </span>
            <button
              onClick={() => setReplaySeq(null)}
              className="ml-1 px-1.5 py-0.5 rounded bg-[#3B4EE8] text-white text-[10.5px] font-medium hover:bg-indigo-700"
            >
              Return to Live
            </button>
          </div>
        )}

        {connectFromNodeId && (
          <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#18181B] text-white shadow-card text-[11.5px]">
            <Link2 className="w-3.5 h-3.5 text-indigo-300" />
            <span>
              Click target node to connect from{' '}
              <strong className="font-medium">
                {projected.nodes[connectFromNodeId]?.title.slice(0, 26)}…
              </strong>
            </span>
            <button
              onClick={() => setConnectFromNodeId(null)}
              className="text-zinc-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {activeRun && (
          <div className="pointer-events-auto flex flex-col gap-1 px-3.5 py-2 rounded-xl bg-white/95 backdrop-blur border border-amber-300 shadow-card text-[11.5px] text-zinc-800 max-w-[460px]">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full shrink-0 ${activeRun.fixLibraryHit ? 'bg-emerald-600' : 'bg-amber-500 animate-pulse'}`} />
              <span className="font-semibold">{activeRun.label}:</span>
              <span className="text-zinc-600 truncate">{activeRun.step}</span>
            </div>
            {activeRun.steps && activeRun.steps.length > 0 && (
              <div className="flex items-center gap-1 pt-0.5">
                {activeRun.steps.map((st) => (
                  <span
                    key={st.id}
                    title={`${st.label}${st.detail ? ` — ${st.detail}` : ''}`}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${
                      st.status === 'done'
                        ? 'bg-emerald-500'
                        : st.status === 'failed'
                          ? 'bg-[#BE123C]'
                          : st.status === 'waiting'
                            ? 'bg-amber-500'
                            : st.status === 'running'
                              ? 'bg-[#3B4EE8] animate-pulse'
                              : 'bg-zinc-200'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {ingestJobs.map((job) => (
          <div
            key={job.nodeId}
            className="pointer-events-auto inline-flex items-center gap-2.5 px-3 py-1 rounded-full bg-white/95 backdrop-blur border border-[#E5E3DC] shadow-card text-[11.5px]"
          >
            <span className={`w-2 h-2 rounded-full ${job.done ? 'bg-emerald-600' : 'bg-[#3B4EE8] animate-pulse'}`} />
            <span className="font-medium text-zinc-800 max-w-[160px] truncate">{job.title}</span>
            <span className="font-mono text-[10.5px] text-[#3B4EE8]">{job.stageLabel}</span>
          </div>
        ))}
      </div>

      {/* World-space transform layer */}
      <div
        className="absolute top-0 left-0 origin-top-left will-change-transform"
        style={{
          transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})`,
        }}
      >
        {/* SVG layer for Topic Hulls & Edges */}
        <svg
          className="overflow-visible pointer-events-none"
          width="1"
          height="1"
          style={{ position: 'absolute', left: 0, top: 0 }}
        >
          <defs>
            {Object.entries(EDGE_COLORS).map(([type, color]) => (
              <marker
                key={type}
                id={`arrow-${type}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill={color} opacity="0.72" />
              </marker>
            ))}
            <marker
              id="arrow-ghost"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#4F46E5" opacity="0.7" />
            </marker>
          </defs>

          {/* Soft Leiden Topic Hulls */}
          {hulls.map((hull) => {
            const topic = projected.topics[hull.topicId];
            if (!topic) return null;
            return (
              <g key={hull.topicId}>
                {hull.path ? (
                  <path
                    d={hull.path}
                    fill={topic.tint}
                    stroke={topic.border}
                    strokeWidth={lod === 'far' ? 2.5 : 1.4}
                    strokeDasharray={lod === 'far' ? undefined : '4 4'}
                  />
                ) : (
                  <rect
                    x={hull.x}
                    y={hull.y}
                    width={hull.width}
                    height={hull.height}
                    rx={28}
                    fill={topic.tint}
                    stroke={topic.border}
                    strokeWidth={1.4}
                  />
                )}
                {lod !== 'far' && (
                  <g transform={`translate(${hull.x + 18}, ${hull.y - 10})`}>
                    <text
                      fontSize="11.5"
                      fontWeight="600"
                      letterSpacing="0.06em"
                      fill={topic.color}
                      style={{ textTransform: 'uppercase', fontFamily: 'Inter, sans-serif' }}
                    >
                      {topic.label} · {hull.count}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Inter-node Edges (hidden inside pure far bubble mode except soft topic connections) */}
          {lod !== 'far' &&
            visibleEdges.map((edge) => {
              const src = nodeMap.get(edge.src);
              const dst = nodeMap.get(edge.dst);
              if (!src || !dst) return null;
              const isGhost = edge.state === 'ghost';
              const isSelected = selectedEdgeId === edge.id;
              const touchesSelected =
                selectedNodeId && (edge.src === selectedNodeId || edge.dst === selectedNodeId);
              const dimmed =
                typeFilter !== 'all' &&
                src.type !== typeFilter &&
                dst.type !== typeFilter &&
                !isSelected;

              const sx = src.x + NODE_W / 2;
              const sy = src.y + nodeHeight / 2;
              const tx = dst.x + NODE_W / 2;
              const ty = dst.y + nodeHeight / 2;
              const { d } = computeCurvePath(sx, sy, tx, ty);
              const stroke = isGhost ? '#4F46E5' : EDGE_COLORS[edge.type] ?? '#94A3B8';

              return (
                <g key={edge.id} style={{ opacity: dimmed ? 0.14 : isGhost ? 0.85 : touchesSelected || isSelected ? 0.95 : 0.48 }}>
                  {/* Invisible thick hit target */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    className="pointer-events-auto cursor-pointer"
                    data-canvas-interactive="true"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      selectEdge(isSelected ? null : edge.id);
                    }}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSelected ? 2.6 : touchesSelected ? 2.1 : isGhost ? 1.7 : 1.45}
                    strokeDasharray={isGhost ? '6 4.5' : undefined}
                    className={isGhost ? 'ghost-edge-path' : undefined}
                    markerEnd={isGhost ? 'url(#arrow-ghost)' : `url(#arrow-${edge.type})`}
                  />
                </g>
              );
            })}

          {/* Manual connect preview Bézier */}
          {connectFromNodeId && cursorWorld && nodeMap.has(connectFromNodeId) && (
            (() => {
              const src = nodeMap.get(connectFromNodeId)!;
              const { d } = computeCurvePath(
                src.x + NODE_W / 2,
                src.y + nodeHeight / 2,
                cursorWorld.x,
                cursorWorld.y
              );
              return (
                <path
                  d={d}
                  fill="none"
                  stroke="#3B4EE8"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              );
            })()
          )}
        </svg>

        {/* Ghost Edge Midpoint Interactive Chips (so users can accept/reject effortlessly!) */}
        {lod !== 'far' &&
          visibleEdges.map((edge) => {
            const isGhost = edge.state === 'ghost';
            const isSelected = selectedEdgeId === edge.id;
            const touchesSelected =
              selectedNodeId && (edge.src === selectedNodeId || edge.dst === selectedNodeId);
            if (!isGhost && !isSelected && !touchesSelected) return null;

            const src = nodeMap.get(edge.src);
            const dst = nodeMap.get(edge.dst);
            if (!src || !dst) return null;
            const { mx, my } = computeCurvePath(
              src.x + NODE_W / 2,
              src.y + nodeHeight / 2,
              dst.x + NODE_W / 2,
              dst.y + nodeHeight / 2
            );

            if (isGhost) {
              return (
                <div
                  key={`chip-${edge.id}`}
                  data-canvas-interactive="true"
                  style={{
                    position: 'absolute',
                    left: mx,
                    top: my,
                    transform: 'translate(-50%, -50%)',
                    zIndex: isSelected ? 25 : 8,
                  }}
                  className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full border border-dashed text-[10px] font-mono shadow-xs transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#3B4EE8] text-white border-[#3B4EE8] scale-105'
                      : 'bg-white/95 text-[#3B4EE8] border-indigo-400 hover:bg-indigo-50'
                  }`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    selectEdge(isSelected ? null : edge.id);
                  }}
                  title="Ghost link suggestion — click for rationale or accept/reject"
                >
                  <span>{edge.type}</span>
                  <span className="opacity-75">{edge.confidence.toFixed(2)}</span>
                  <button
                    onClick={(ev) => {
                      ev.stopPropagation();
                      acceptGhostEdge(edge.id);
                    }}
                    className={`w-4 h-4 rounded-full inline-flex items-center justify-center transition-colors ${
                      isSelected
                        ? 'bg-white/20 hover:bg-emerald-500 text-white'
                        : 'bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white'
                    }`}
                    title="Accept ghost edge (turns solid & trains link scorer)"
                  >
                    <Check className="w-2.5 h-2.5" />
                  </button>
                  <button
                    onClick={(ev) => {
                      ev.stopPropagation();
                      rejectGhostEdge(edge.id);
                    }}
                    className={`w-4 h-4 rounded-full inline-flex items-center justify-center transition-colors ${
                      isSelected
                        ? 'bg-white/20 hover:bg-rose-500 text-white'
                        : 'bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white'
                    }`}
                    title="Reject ghost edge (permanently suppressed)"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              );
            }

            // Solid edge label on selection / connected node hover
            return (
              <button
                key={`lbl-${edge.id}`}
                data-canvas-interactive="true"
                onClick={(ev) => {
                  ev.stopPropagation();
                  selectEdge(isSelected ? null : edge.id);
                }}
                style={{
                  position: 'absolute',
                  left: mx,
                  top: my,
                  transform: 'translate(-50%, -50%)',
                  zIndex: 7,
                }}
                className="px-1.5 py-[1px] rounded bg-white/95 border border-[#E5E3DC] text-[9.5px] font-mono text-zinc-600 shadow-2xs hover:border-zinc-400"
              >
                {edge.type}
              </button>
            );
          })}

        {/* FAR Semantic Zoom: Clickable Topic Bubbles */}
        {lod === 'far' &&
          hulls.map((hull) => {
            const topic = projected.topics[hull.topicId];
            if (!topic) return null;
            const clusterClaims = activeNodes.filter(
              (n) => n.topicId === hull.topicId && n.type === 'claim'
            );
            return (
              <button
                key={`bubble-${hull.topicId}`}
                data-canvas-interactive="true"
                onClick={(ev) => {
                  ev.stopPropagation();
                  const el = containerRef.current;
                  if (!el) return;
                  const rect = el.getBoundingClientRect();
                  const targetScale = 0.88;
                  animateCameraTo({
                    scale: targetScale,
                    x: rect.width / 2 - hull.cx * targetScale,
                    y: rect.height / 2 - hull.cy * targetScale,
                  });
                }}
                style={{
                  position: 'absolute',
                  left: hull.cx,
                  top: hull.cy,
                  transform: 'translate(-50%, -50%)',
                  borderColor: topic.border,
                }}
                className="px-8 py-6 rounded-3xl bg-white/95 border-2 shadow-popover text-center hover:scale-[1.03] transition-transform min-w-[320px]"
              >
                <div
                  className="text-[13px] font-mono font-semibold uppercase tracking-widest mb-1"
                  style={{ color: topic.color }}
                >
                  Leiden Cluster · {hull.count} nodes
                </div>
                <div className="font-serif-editorial text-[34px] leading-tight text-[#18181B]">
                  {topic.label}
                </div>
                <div className="mt-2 text-[14px] text-zinc-500 max-w-[320px] mx-auto">
                  {topic.description}
                </div>
                <div className="mt-3 flex items-center justify-center gap-3 text-[12px] font-mono text-zinc-500">
                  {topic.purityEstimate && <span>purity ~{Math.round(topic.purityEstimate * 100)}%</span>}
                  {clusterClaims.length > 0 && <span>· {clusterClaims.length} claims</span>}
                  <span style={{ color: topic.color }}>Click to zoom →</span>
                </div>
              </button>
            );
          })}

        {/* MID & NEAR Semantic Zoom: Typed Research Nodes */}
        {lod !== 'far' &&
          activeNodes.map((node) => {
            const meta = NODE_TYPE_META[node.type];
            const Icon = meta.Icon;
            const accent = getNodeAccentColor(node);
            const isSelected = selectedNodeId === node.id;
            const isConnectSrc = connectFromNodeId === node.id;
            const isFlashing = highlightedNodeId === node.id;
            const dimmed = typeFilter !== 'all' && node.type !== typeFilter && !isSelected;

            const isClaim = node.type === 'claim';
            const verdict = isClaim ? VERDICT_META[node.meta.verdict ?? 'untested'] : null;
            const isRun = node.type === 'run';
            const runStatus = node.meta.runStatus;
            const fidelity = node.meta.fidelity ? FIDELITY_META[node.meta.fidelity] : null;
            const isStub = node.status === 'stub';

            return (
              <div
                key={node.id}
                data-canvas-interactive="true"
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onClick={(e) => handleNodeClick(e, node)}
                style={{
                  position: 'absolute',
                  left: node.x,
                  top: node.y,
                  width: NODE_W,
                  borderLeftWidth: 3.5,
                  borderLeftColor:
                    isClaim && verdict
                      ? verdict.border
                      : isRun && runStatus === 'failed'
                        ? '#BE123C'
                        : isRun && (runStatus === 'healed' || runStatus === 'succeeded')
                          ? '#15803D'
                          : accent,
                  opacity: dimmed ? 0.25 : 1,
                  zIndex: isSelected ? 20 : dragPos?.id === node.id ? 30 : 10,
                }}
                className={`group bg-white border ${meta.radius} transition-shadow cursor-pointer ${
                  isSelected
                    ? 'border-[#3B4EE8] ring-2 ring-[#3B4EE8]/20 shadow-card-hover'
                    : isConnectSrc
                      ? 'border-[#3B4EE8] border-dashed ring-2 ring-[#3B4EE8]/25'
                      : isStub
                        ? 'border-dashed border-indigo-300 shadow-card'
                        : 'border-[#E5E3DC] hover:border-[#CFCBC0] shadow-card hover:shadow-card-hover'
                }`}
              >
                {isFlashing && (
                  <span className="node-fly-ring pointer-events-none absolute -inset-2 rounded-xl border-2 border-[#3B4EE8]" />
                )}

                {lod === 'mid' ? (
                  /* MID Semantic Zoom: Compact Title Card */
                  <div className="px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 text-[9.5px] font-mono uppercase tracking-wider text-zinc-500">
                        <Icon className="w-3 h-3 shrink-0" />
                        {meta.label}
                      </span>
                      <div className="flex items-center gap-1">
                        {verdict && (
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: verdict.dot }}
                            title={`Claim verdict: ${verdict.label}`}
                          />
                        )}
                        {fidelity && (
                          <span className="text-[9px] font-mono px-1 rounded bg-zinc-100 text-zinc-600">
                            {node.meta.fidelity}
                          </span>
                        )}
                        {node.pinned && <Pin className="w-2.5 h-2.5 text-zinc-400" />}
                      </div>
                    </div>
                    <div className="text-[11.5px] font-semibold leading-snug text-[#18181B] line-clamp-2">
                      {node.title}
                    </div>
                  </div>
                ) : (
                  /* NEAR Semantic Zoom: Full Archival Research Card */
                  <div className="px-3 py-2.5 flex flex-col gap-1.5">
                    {/* Header row */}
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[9.5px] font-mono font-medium uppercase tracking-wide"
                        style={{ backgroundColor: meta.bg, color: meta.color }}
                      >
                        <Icon className="w-2.5 h-2.5" />
                        {meta.label}
                      </span>

                      <div className="flex items-center gap-1">
                        <HonestyPill tag={node.honesty} compact />
                        {node.pinned && (
                          <span title="Pinned (excluded from Leiden reclustering)">
                            <Pin className="w-3 h-3 text-zinc-400" />
                          </span>
                        )}
                        {node.untrusted && (
                          <span title="External fetched content tagged UNTRUSTED (prompt-injection guard)">
                            <ShieldAlert className="w-3 h-3 text-zinc-300 group-hover:text-amber-500 transition-colors" />
                          </span>
                        )}
                        {/* Quick connect button on hover */}
                        <button
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setConnectFromNodeId(node.id);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-zinc-400 hover:text-[#3B4EE8] hover:bg-indigo-50 transition-all"
                          title="Connect to another node"
                        >
                          <Link2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Title */}
                    <div className="text-[12px] font-semibold leading-[1.32] text-[#18181B] line-clamp-2">
                      {node.title}
                    </div>

                    {/* Summary preview */}
                    <p className="text-[10.5px] leading-[1.38] text-zinc-500 line-clamp-2">
                      {node.summary}
                    </p>

                    {/* Semantic bottom footer strip */}
                    <div className="flex items-center flex-wrap gap-1 pt-0.5">
                      {verdict && (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full border text-[9.5px] font-medium ${verdict.pill}`}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: verdict.dot }}
                          />
                          {verdict.label}
                        </span>
                      )}

                      {isRun && fidelity && (
                        <span
                          className={`inline-flex items-center px-1.5 py-[1px] rounded border text-[9px] font-mono font-medium ${fidelity.pill}`}
                          title={fidelity.honestyNote}
                        >
                          {fidelity.short}
                        </span>
                      )}

                      {isRun && (node.meta.healedCount ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded border border-teal-200 bg-teal-50 text-teal-800 text-[9px] font-mono font-medium">
                          <Wrench className="w-2.5 h-2.5" />
                          healed ×{node.meta.healedCount}
                        </span>
                      )}

                      {isRun && runStatus === 'failed' && (
                        <span className="inline-flex items-center px-1.5 py-[1px] rounded border border-rose-200 bg-rose-50 text-rose-800 text-[9px] font-mono font-medium">
                          exit 1
                        </span>
                      )}

                      {node.type === 'run' && node.meta.configDiff && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded border border-amber-200 bg-amber-50 text-amber-800 text-[9px] font-mono">
                          <GitFork className="w-2.5 h-2.5" />
                          what-if
                        </span>
                      )}

                      {!isClaim && !isRun && node.meta.year && (
                        <span className="text-[9.5px] font-mono text-zinc-400">
                          {node.meta.venue ? `${node.meta.venue}` : node.meta.year}
                        </span>
                      )}

                      {!isClaim && !isRun && node.tags.slice(0, 2).map((t) => (
                        <span
                          key={t}
                          className="text-[9px] font-mono px-1.5 py-[1px] rounded bg-[#F6F5F1] text-zinc-500 border border-[#E5E3DC]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {/* Floating Ghost / Solid Edge Inspector Popover (Screen-space, never clipped) */}
      {selectedEdge && selectedEdgePopoverPos && (
        <div
          data-canvas-interactive="true"
          style={{ left: selectedEdgePopoverPos.left, top: selectedEdgePopoverPos.top, width: 308 }}
          className="absolute z-30 bg-white border border-[#E5E3DC] rounded-xl shadow-popover p-3.5 space-y-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                {selectedEdge.state === 'ghost' ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 border border-dashed border-indigo-300 text-[#3B4EE8] text-[9.5px] font-mono font-semibold uppercase">
                    <Sparkles className="w-2.5 h-2.5" />
                    Ghost Suggestion
                  </span>
                ) : (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9.5px] font-mono font-semibold uppercase">
                    Accepted · {selectedEdge.provenance}
                  </span>
                )}
                <span className="text-[11px] font-mono-num text-zinc-500">
                  conf {selectedEdge.confidence.toFixed(2)}
                </span>
              </div>
              <div className="mt-1 text-[11.5px] text-zinc-700 leading-snug">
                <strong className="font-medium text-[#18181B]">
                  {projected.nodes[selectedEdge.src]?.title.slice(0, 28)}…
                </strong>{' '}
                <span className="font-mono text-[#3B4EE8]">—{selectedEdge.type}→</span>{' '}
                <strong className="font-medium text-[#18181B]">
                  {projected.nodes[selectedEdge.dst]?.title.slice(0, 28)}…
                </strong>
              </div>
            </div>
            <button
              onClick={() => selectEdge(null)}
              className="p-0.5 text-zinc-400 hover:text-zinc-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-[11.5px] text-zinc-600 leading-relaxed bg-[#F6F5F1] rounded-lg px-2.5 py-2 border border-[#E5E3DC]">
            {selectedEdge.rationale}
          </p>

          {selectedEdge.features && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[9.5px] font-mono uppercase text-zinc-500">
                <span>Link Score Formula (§6)</span>
                <span>{projected.linkWeights.updates} fit updates</span>
              </div>
              <div className="grid grid-cols-4 gap-1 font-mono-num text-center text-[10px]">
                {[
                  { k: 'sem', w: projected.linkWeights.semantic, v: selectedEdge.features.semantic },
                  { k: 'cite', w: projected.linkWeights.citation, v: selectedEdge.features.citation },
                  { k: 'llm', w: projected.linkWeights.llm, v: selectedEdge.features.llm },
                  { k: 'cooc', w: projected.linkWeights.cooccurrence, v: selectedEdge.features.cooccurrence },
                ].map((item) => (
                  <div
                    key={item.k}
                    className="rounded border border-[#E5E3DC] bg-[#FBFBF9] py-1 px-1"
                  >
                    <div className="text-[9px] text-zinc-400">
                      {item.w.toFixed(2)}×{item.k}
                    </div>
                    <div className="font-semibold text-[#18181B]">{item.v.toFixed(2)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedEdge.state === 'ghost' ? (
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => acceptGhostEdge(selectedEdge.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-[12px] font-medium transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                Accept & Train
              </button>
              <button
                onClick={() => rejectGhostEdge(selectedEdge.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-[#BE123C] text-[12px] font-medium transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                Reject Forever
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 pt-1">
              <label className="text-[11px] text-zinc-500">Relation type:</label>
              <select
                value={selectedEdge.type}
                onChange={(e) => editEdgeType(selectedEdge.id, e.target.value as EdgeType)}
                className="px-2 py-1 rounded border border-[#E5E3DC] text-[11.5px] font-mono bg-white focus:outline-none focus:border-[#3B4EE8]"
              >
                {Object.keys(EDGE_COLORS).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Floating Bottom-Left Minimal Canvas Controls */}
      <div
        data-canvas-interactive="true"
        className="absolute bottom-3 left-3 z-20 flex items-center gap-1.5 flex-wrap"
      >
        <div className="inline-flex items-center bg-white/95 backdrop-blur border border-[#E5E3DC] rounded-lg shadow-card p-0.5 text-zinc-600">
          <button
            onClick={() => zoomBy(0.8)}
            className="p-1.5 hover:bg-zinc-100 rounded-md"
            title="Zoom out"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="px-1.5 text-[11px] font-mono-num text-zinc-700 min-w-[42px] text-center">
            {Math.round(cam.scale * 100)}%
          </span>
          <button
            onClick={() => zoomBy(1.25)}
            className="p-1.5 hover:bg-zinc-100 rounded-md"
            title="Zoom in"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-[#E5E3DC] mx-0.5" />
          <button
            onClick={() => fitAllNodes(false)}
            className="p-1.5 hover:bg-zinc-100 rounded-md"
            title="Fit all nodes (F)"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          onClick={() => {
            const el = containerRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const cx = rect.width / 2;
            const cy = rect.height / 2;
            const prev = camRef.current;
            const targetScale = lod === 'near' ? 0.48 : lod === 'mid' ? 0.34 : 0.88;
            const wx = (cx - prev.x) / prev.scale;
            const wy = (cy - prev.y) / prev.scale;
            animateCameraTo(
              { scale: targetScale, x: cx - wx * targetScale, y: cy - wy * targetScale },
              280
            );
          }}
          className="hidden sm:inline-flex items-center px-2 py-1.5 rounded-lg bg-white/95 border border-[#E5E3DC] hover:border-zinc-300 text-[10px] font-mono uppercase tracking-wider text-zinc-500 shadow-card transition-colors"
          title="Click to cycle semantic zoom: Cards → Titles → Topic bubbles"
        >
          Zoom: <strong className="ml-1 text-[#18181B]">{lod === 'near' ? 'Cards' : lod === 'mid' ? 'Titles' : 'Topics'}</strong>
        </button>

        <div className="inline-flex items-center bg-white/95 backdrop-blur border border-[#E5E3DC] rounded-lg shadow-card p-0.5 gap-0.5 text-[11.5px]">
          <button
            onClick={() => setShowGhostEdges(!showGhostEdges)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
              showGhostEdges
                ? 'bg-indigo-50 text-[#3B4EE8]'
                : 'text-zinc-500 hover:bg-zinc-100'
            }`}
            title="Toggle dashed ghost edge suggestions"
          >
            <Sparkles className="w-3 h-3" />
            <span>Ghosts ({ghostEdgesCount})</span>
          </button>

          <button
            onClick={reclusterTopics}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-zinc-600 hover:bg-zinc-100 transition-colors"
            title="Recompute Leiden topic communities (pinned nodes protected)"
          >
            <Layers className="w-3 h-3" />
            <span className="hidden md:inline">Cluster</span>
          </button>

          <button
            onClick={undoLast}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-zinc-600 hover:bg-zinc-100 transition-colors"
            title="Undo via compensating ledger event (⌘Z)"
          >
            <Undo2 className="w-3 h-3" />
            <span className="hidden md:inline">Undo</span>
          </button>
        </div>
      </div>

      {/* Subtle empty hint on bottom-right */}
      <div className="hidden xl:flex absolute bottom-3 right-3 z-10 pointer-events-none items-center gap-2 px-2.5 py-1 rounded-full bg-white/80 border border-[#E5E3DC] text-[10.5px] text-zinc-500">
        <span>Drag cards · Scroll to zoom</span>
        <span>·</span>
        <span className="font-mono text-[#3B4EE8]">Dashed = AI suggestion (click ✓/✕)</span>
      </div>

      {/* Demo Step 0:00 "40 Messy Browser Tabs" Problem Overlay */}
      {showMessyTabs && (
        <div
          data-canvas-interactive="true"
          className="absolute inset-0 z-40 bg-[#18181B]/72 backdrop-blur-[3px] flex flex-col items-center justify-center p-6"
        >
          <div className="w-full max-w-4xl bg-white rounded-2xl border border-[#E5E3DC] shadow-popover overflow-hidden">
            {/* Simulated browser bar jammed with 40 unreadable tabs */}
            <div className="bg-zinc-200 px-3 pt-2.5 pb-1.5 border-b border-zinc-300">
              <div className="flex items-center gap-1.5 mb-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                <span className="ml-2 text-[10.5px] font-mono text-zinc-600">
                  40 tabs open · 6.9 GB RAM · 0 memory of why you opened tab #27
                </span>
              </div>
              <div className="grid grid-cols-8 sm:grid-cols-10 gap-0.5">
                {MESSY_TAB_TITLES.map((t, idx) => (
                  <div
                    key={idx}
                    className="bg-zinc-100 border border-zinc-300 rounded-t px-1 py-1 text-[8.5px] text-zinc-600 truncate font-mono"
                    title={t}
                  >
                    {t}
                  </div>
                ))}
              </div>
            </div>
            <div className="p-8 text-center space-y-4">
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-mono">
                BEFORE STEMMA
              </div>
              <h2 className="font-serif-editorial text-4xl text-[#18181B]">
                40 open tabs. 3 broken notebooks. Zero provenance.
              </h2>
              <p className="text-[14px] text-zinc-600 max-w-xl mx-auto leading-relaxed">
                Git tracks code, not ideas. When a reproduction crashes with{' '}
                <code className="font-mono text-[12px] bg-zinc-100 px-1 rounded">torch.cuda</code>{' '}
                or you forget why a paper mattered three weeks ago, context vanishes.
              </p>
              <div className="pt-2">
                <button
                  onClick={() => setShowMessyTabs(false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#3B4EE8] hover:bg-indigo-700 text-white text-[13.5px] font-medium shadow-md transition-all"
                >
                  <Sparkles className="w-4 h-4" />
                  Collapse into Event-Sourced Stemma →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
