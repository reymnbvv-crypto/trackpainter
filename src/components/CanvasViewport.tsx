import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import {
  DEFAULT_CELL_PX,
  type Dir8,
  type DoubleTrackSide,
  type FacilityKind,
  type GridPoint,
  type NodeOverride,
  type ToolMode,
  type TrackStructure,
  type TrackStyle,
} from '../types/track';
import {
  buildDoubleTrackPair,
  buildOctilinearPath,
  distPointToSegment,
  gridToWorld,
  isPointInPolygon,
  pointsEqual,
  simplifyOctilinearPolyline,
  worldToGridSnap,
} from '../engine/geometry';
import {
  renderCanvas,
  type LevelViewMode,
  type RenderPreviewState,
  type ViewportTransform,
} from '../engine/renderer';
import type { EditorStore } from '../store/useEditorStore';

export interface StampPreviewOutput {
  segments: { p1: GridPoint; p2: GridPoint; endCap2?: 'none' | 'buffer' | 'arrow' }[];
  overrides?: Record<string, NodeOverride>;
}

interface CanvasViewportProps {
  store: EditorStore;
  tool: ToolMode;
  activeLevelId: string;
  onSelectLevel: (levelId: string) => void;
  levelViewMode: LevelViewMode;
  onChangeLevelViewMode: (mode: LevelViewMode) => void;
  activeLineId: string;
  trackStyle: TrackStyle;
  trackStructure: TrackStructure;
  rampToLevelId?: string;
  doubleTrackSpacing: number;
  doubleTrackSide: DoubleTrackSide;
  diagFirst: boolean;
  facilityKind: FacilityKind;
  facilityRotation: Dir8;
  stampBuilder?: (origin: GridPoint, levelId: string) => StampPreviewOutput | null;
  viewport: ViewportTransform;
  onViewportChange: React.Dispatch<React.SetStateAction<ViewportTransform>>;
  onHoverCoordChange: (pt: GridPoint | null, altHalfGrid: boolean) => void;
  onInspectNode?: () => void;
}

export const CanvasViewport: React.FC<CanvasViewportProps> = ({
  store,
  tool,
  activeLevelId,
  onSelectLevel,
  levelViewMode,
  onChangeLevelViewMode,
  activeLineId,
  trackStyle,
  trackStructure,
  rampToLevelId,
  doubleTrackSpacing,
  doubleTrackSide,
  diagFirst,
  facilityKind,
  facilityRotation,
  stampBuilder,
  viewport,
  onViewportChange,
  onHoverCoordChange,
  onInspectNode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 960, height: 640 });

  const [altPressed, setAltPressed] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [hoverGrid, setHoverGrid] = useState<GridPoint | null>(null);
  const [hoveredNodeKey, setHoveredNodeKey] = useState<string | null>(null);

  // 互動繪製草稿狀態（綁定建立時的工具，切換工具自動失效）
  const [trackDraft, setTrackDraft] = useState<{
    tool: ToolMode;
    steps: GridPoint[][];
  }>({ tool: 'track-single', steps: [] });
  const [rectDraft, setRectDraft] = useState<{
    tool: ToolMode;
    start: GridPoint;
  } | null>(null);
  const [polyDraft, setPolyDraft] = useState<{ tool: ToolMode; pts: GridPoint[] }>({
    tool: 'platform-poly',
    pts: [],
  });
  const [draggingVertex, setDraggingVertex] = useState<{
    platformId: string;
    vertexIndex: number;
  } | null>(null);
  const [draggingFacilityId, setDraggingFacilityId] = useState<string | null>(null);

  const trackSteps = useMemo(
    () => (trackDraft.tool === tool ? trackDraft.steps : []),
    [trackDraft, tool],
  );
  const rectStart = rectDraft && rectDraft.tool === tool ? rectDraft.start : null;
  const polyPoints = useMemo(
    () => (polyDraft.tool === tool ? polyDraft.pts : []),
    [polyDraft, tool],
  );

  const hasActiveDraft = trackSteps.length > 0 || rectStart !== null || polyPoints.length > 0;

  const setTrackSteps = useCallback(
    (updater: GridPoint[][] | ((prev: GridPoint[][]) => GridPoint[][])) => {
      setTrackDraft((prev) => {
        const current = prev.tool === tool ? prev.steps : [];
        const next = typeof updater === 'function' ? updater(current) : updater;
        return { tool, steps: next };
      });
    },
    [tool],
  );

  const setRectStart = useCallback(
    (pt: GridPoint | null) => {
      setRectDraft(pt ? { tool, start: pt } : null);
    },
    [tool],
  );

  const setPolyPoints = useCallback(
    (updater: GridPoint[] | ((prev: GridPoint[]) => GridPoint[])) => {
      setPolyDraft((prev) => {
        const currentPts = prev.tool === tool ? prev.pts : [];
        const nextPts = typeof updater === 'function' ? updater(currentPts) : updater;
        return { tool, pts: nextPts };
      });
    },
    [tool],
  );

  const clearActiveDraft = useCallback(() => {
    setTrackSteps([]);
    setRectStart(null);
    setPolyPoints([]);
  }, [setTrackSteps, setRectStart, setPolyPoints]);

  /** 將已建立基準點的多段折線正式寫入軌道網路 */
  const commitTrackSteps = useCallback(
    (steps: GridPoint[][], activeTool: ToolMode) => {
      const committed = simplifyOctilinearPolyline(steps.flat());
      if (committed.length < 2) return;
      const trackOpts = {
        levelId: activeLevelId,
        lineId: activeLineId,
        style: trackStyle,
        structure: trackStructure,
        rampToLevelId,
      };
      if (activeTool === 'track-double') {
        const pair = buildDoubleTrackPair(committed, doubleTrackSpacing, doubleTrackSide);
        const paths = pair.secondary.length >= 2 ? [pair.primary, pair.secondary] : [pair.primary];
        store.addTrackPolylines(paths, trackOpts);
      } else {
        store.addTrackPolylines([committed], trackOpts);
      }
    },
    [
      activeLevelId,
      activeLineId,
      trackStyle,
      trackStructure,
      rampToLevelId,
      doubleTrackSpacing,
      doubleTrackSide,
      store,
    ],
  );

  const panRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({ active: false, startX: 0, startY: 0, origOffsetX: 0, origOffsetY: 0 });

  // 追蹤游標相對於畫布的位置，供拉線／框選靠近邊界時自動平滑移動視角使用
  const pointerTrackRef = useRef<{
    inside: boolean;
    sx: number;
    sy: number;
    altKey: boolean;
  }>({ inside: false, sx: 0, sy: 0, altKey: false });
  const viewportRef = useRef(viewport);
  const sizeRef = useRef(size);

  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  useEffect(() => {
    sizeRef.current = size;
  }, [size]);

  // 監聽 Alt（0.5 格）、Space（平移）、Enter（確認）、Backspace（退回上個基準點）、Escape（取消）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltPressed(true);
        pointerTrackRef.current.altKey = true;
      }
      if (e.code === 'Space' && !isInputFocused(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
      }
      if (e.key === 'Escape') {
        clearActiveDraft();
        return;
      }
      if (isInputFocused(e.target)) return;

      if (tool === 'track-single' || tool === 'track-double') {
        if (e.key === 'Enter' && trackSteps.length >= 2) {
          e.preventDefault();
          commitTrackSteps(trackSteps, tool);
          setTrackSteps([]);
        } else if (e.key === 'Backspace' && trackSteps.length > 0) {
          e.preventDefault();
          setTrackSteps((prev) => prev.slice(0, -1));
        }
      } else if (tool === 'platform-poly') {
        if (e.key === 'Enter' && polyPoints.length >= 3) {
          e.preventDefault();
          store.addPlatform({
            levelId: activeLevelId,
            name: `第 ${store.project.platforms.length + 1} 月台`,
            points: polyPoints,
            showSafetyLine: true,
            showCanopy: false,
          });
          setPolyPoints([]);
          onInspectNode?.();
        } else if (e.key === 'Backspace' && polyPoints.length > 0) {
          e.preventDefault();
          setPolyPoints((prev) => prev.slice(0, -1));
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltPressed(false);
        pointerTrackRef.current.altKey = false;
      }
      if (e.code === 'Space') setSpacePressed(false);
    };

    const onBlur = () => {
      setAltPressed(false);
      setSpacePressed(false);
      pointerTrackRef.current.inside = false;
      pointerTrackRef.current.altKey = false;
      panRef.current.active = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    tool,
    trackSteps,
    polyPoints,
    activeLevelId,
    store,
    commitTrackSteps,
    setTrackSteps,
    setPolyPoints,
    clearActiveDraft,
    onInspectNode,
  ]);

  // 偵測容器尺寸變化（支援高 DPI 清晰渲染）
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** 螢幕事件座標 → 世界座標 */
  const clientToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return { wx: 0, wy: 0 };
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        wx: (sx - viewport.offsetX) / viewport.zoom,
        wy: (sy - viewport.offsetY) / viewport.zoom,
      };
    },
    [viewport],
  );

  /** 吸附格點（優先磁吸至目前樓層既有的近距離節點，否則依 1.0 / Alt 0.5 格吸附） */
  const snapWorldPoint = useCallback(
    (wx: number, wy: number, useAlt: boolean): GridPoint => {
      const magnetPx = 11 / viewport.zoom;
      let bestNode: GridPoint | null = null;
      let bestDist = magnetPx;
      for (const node of store.nodes.values()) {
        if (node.levelId !== activeLevelId) continue;
        const nPos = gridToWorld(node.point, DEFAULT_CELL_PX);
        const d = Math.hypot(wx - nPos.wx, wy - nPos.wy);
        if (d < bestDist) {
          bestDist = d;
          bestNode = node.point;
        }
      }
      if (bestNode) return bestNode;
      return worldToGridSnap(wx, wy, DEFAULT_CELL_PX, useAlt);
    },
    [store.nodes, activeLevelId, viewport.zoom],
  );

  /** 尋找游標附近最接近的拓撲節點（可限定只找可切換道岔） */
  const findNearestNodeKey = useCallback(
    (wx: number, wy: number, switchableOnly: boolean): string | null => {
      const maxDist = 15 / viewport.zoom;
      let bestKey: string | null = null;
      let bestDist = maxDist;
      for (const node of store.nodes.values()) {
        if (levelViewMode === 'solo' && node.levelId !== activeLevelId) continue;
        if (switchableOnly && !node.isSwitchable) continue;
        // 優先目前樓層，次選其他可見樓層
        const level = store.project.levels.find((l) => l.id === node.levelId);
        if (!level?.visible && levelViewMode !== 'solo') continue;

        const pos = gridToWorld(node.point, DEFAULT_CELL_PX);
        const d = Math.hypot(wx - pos.wx, wy - pos.wy);
        const bias = node.levelId === activeLevelId ? 0 : 2;
        if (d + bias < bestDist) {
          bestDist = d + bias;
          bestKey = node.key;
        }
      }
      return bestKey;
    },
    [store.nodes, store.project.levels, activeLevelId, levelViewMode, viewport.zoom],
  );

  /** 命中測試（選取與橡皮擦共用） */
  const hitTest = useCallback(
    (wx: number, wy: number) => {
      const tol = 11 / viewport.zoom;

      // 1. 若目前選取了月台，先檢查其頂點拖曳控制點
      if (store.selection.type === 'platform' && store.selection.id) {
        const pl = store.project.platforms.find((p) => p.id === store.selection.id);
        if (pl) {
          for (let i = 0; i < pl.points.length; i++) {
            const vp = gridToWorld(pl.points[i], DEFAULT_CELL_PX);
            if (Math.hypot(wx - vp.wx, wy - vp.wy) <= 10 / viewport.zoom) {
              return { type: 'platform-vertex' as const, platformId: pl.id, vertexIndex: i };
            }
          }
        }
      }

      // 2. 拓撲交會節點（優先於線段，方便點擊調適道岔／複式交分！）
      const hitNodeKey = findNearestNodeKey(wx, wy, false);
      if (hitNodeKey) {
        const n = store.nodes.get(hitNodeKey);
        if (n && (n.allowedModes.length > 1 || n.isSwitchable || n.rays.length >= 3)) {
          return { type: 'node' as const, id: hitNodeKey };
        }
      }

      // 3. 站務設施與標註
      for (let i = store.project.facilities.length - 1; i >= 0; i--) {
        const fac = store.project.facilities[i];
        if (levelViewMode === 'solo' && fac.levelId !== activeLevelId) continue;
        const fp = gridToWorld(fac.pos, DEFAULT_CELL_PX);
        if (Math.hypot(wx - fp.wx, wy - fp.wy) <= 16 / viewport.zoom) {
          return { type: 'facility' as const, id: fac.id };
        }
      }

      // 4. 軌道線段（優先目前樓層）
      let bestSegId: string | null = null;
      let bestSegDist = tol;
      for (const seg of store.project.segments) {
        const lv = store.project.levels.find((l) => l.id === seg.levelId);
        if (levelViewMode === 'solo' ? seg.levelId !== activeLevelId : !lv?.visible) continue;
        const a = gridToWorld(seg.p1, DEFAULT_CELL_PX);
        const b = gridToWorld(seg.p2, DEFAULT_CELL_PX);
        const d = distPointToSegment(wx, wy, a.wx, a.wy, b.wx, b.wy);
        const bias = seg.levelId === activeLevelId ? 0 : 2;
        if (d + bias < bestSegDist) {
          bestSegDist = d + bias;
          bestSegId = seg.id;
        }
      }
      if (bestSegId) return { type: 'segment' as const, id: bestSegId };

      // 5. 月台多邊形（優先目前樓層）
      const sortedPlatforms = [...store.project.platforms].sort((a, b) => {
        if (a.levelId === activeLevelId && b.levelId !== activeLevelId) return -1;
        if (b.levelId === activeLevelId && a.levelId !== activeLevelId) return 1;
        return 0;
      });
      for (const pl of sortedPlatforms) {
        const lv = store.project.levels.find((l) => l.id === pl.levelId);
        if (levelViewMode === 'solo' ? pl.levelId !== activeLevelId : !lv?.visible) continue;
        const poly = pl.points.map((p) => {
          const w = gridToWorld(p, DEFAULT_CELL_PX);
          return { x: w.wx, y: w.wy };
        });
        if (isPointInPolygon(wx, wy, poly)) {
          return { type: 'platform' as const, id: pl.id };
        }
      }

      // 6. 車站區域外框或標題牌
      if (store.project.style.showStationZones) {
        for (let i = store.project.stationZones.length - 1; i >= 0; i--) {
          const z = store.project.stationZones[i];
          const a = gridToWorld({ x: z.x1, y: z.y1 }, DEFAULT_CELL_PX);
          const b = gridToWorld({ x: z.x2, y: z.y2 }, DEFAULT_CELL_PX);
          const minX = Math.min(a.wx, b.wx);
          const maxX = Math.max(a.wx, b.wx);
          const minY = Math.min(a.wy, b.wy);
          const maxY = Math.max(a.wy, b.wy);
          const inHeader = wx >= minX && wx <= minX + 180 && wy >= minY - 26 && wy <= minY;
          const nearBorder =
            wx >= minX - tol &&
            wx <= maxX + tol &&
            wy >= minY - tol &&
            wy <= maxY + tol &&
            (Math.abs(wx - minX) <= tol ||
              Math.abs(wx - maxX) <= tol ||
              Math.abs(wy - minY) <= tol ||
              Math.abs(wy - maxY) <= tol);
          if (inHeader || nearBorder) {
            return { type: 'zone' as const, id: z.id };
          }
        }
      }

      return null;
    },
    [store, activeLevelId, levelViewMode, viewport.zoom, findNearestNodeKey],
  );

  // 拉線／框選進行中時，滑鼠靠近畫布四邊自動平滑移動視角（Edge Auto-Pan）
  useEffect(() => {
    if (!hasActiveDraft) return;
    let rafId = 0;
    const EDGE_MARGIN = 48;

    const tick = () => {
      const ptr = pointerTrackRef.current;
      if (ptr.inside && !panRef.current.active) {
        const { width: w, height: h } = sizeRef.current;
        let vx = 0;
        let vy = 0;

        if (ptr.sx >= 0 && ptr.sx < EDGE_MARGIN) {
          const r = (EDGE_MARGIN - ptr.sx) / EDGE_MARGIN;
          vx = 3 + r * r * 11;
        } else if (ptr.sx <= w && ptr.sx > w - EDGE_MARGIN) {
          const r = (ptr.sx - (w - EDGE_MARGIN)) / EDGE_MARGIN;
          vx = -(3 + r * r * 11);
        }

        if (ptr.sy >= 0 && ptr.sy < EDGE_MARGIN) {
          const r = (EDGE_MARGIN - ptr.sy) / EDGE_MARGIN;
          vy = 3 + r * r * 11;
        } else if (ptr.sy <= h && ptr.sy > h - EDGE_MARGIN) {
          const r = (ptr.sy - (h - EDGE_MARGIN)) / EDGE_MARGIN;
          vy = -(3 + r * r * 11);
        }

        if (vx !== 0 || vy !== 0) {
          const curVp = viewportRef.current;
          const nextOffsetX = curVp.offsetX + vx;
          const nextOffsetY = curVp.offsetY + vy;
          viewportRef.current = { ...curVp, offsetX: nextOffsetX, offsetY: nextOffsetY };
          onViewportChange((vp) => ({
            ...vp,
            offsetX: vp.offsetX + vx,
            offsetY: vp.offsetY + vy,
          }));
          const wx = (ptr.sx - nextOffsetX) / curVp.zoom;
          const wy = (ptr.sy - nextOffsetY) / curVp.zoom;
          const snapped = snapWorldPoint(wx, wy, ptr.altKey);
          setHoverGrid(snapped);
          onHoverCoordChange(snapped, ptr.altKey);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [hasActiveDraft, onViewportChange, snapWorldPoint, onHoverCoordChange]);

  /** 計算即時預覽資料供 Canvas 渲染 */
  const previewState = useMemo<RenderPreviewState>(() => {
    const out: RenderPreviewState = {
      hoverGrid,
      altHalfGrid: altPressed,
      hoveredNodeKey,
    };

    if ((tool === 'track-single' || tool === 'track-double') && trackSteps.length > 0) {
      const committed = simplifyOctilinearPolyline(trackSteps.flat());
      const lastAnchor = trackSteps[trackSteps.length - 1][trackSteps[trackSteps.length - 1].length - 1];
      out.anchorPoints = trackSteps.map((s) => s[s.length - 1]);

      const hasLiveTail = Boolean(hoverGrid && !pointsEqual(hoverGrid, lastAnchor));
      const liveTail =
        hasLiveTail && hoverGrid ? buildOctilinearPath(lastAnchor, hoverGrid, diagFirst) : [];

      if (tool === 'track-single') {
        if (committed.length >= 2) out.committedPaths = [committed];
        if (liveTail.length >= 2) out.previewPaths = [liveTail];
      } else {
        // 雙線模式：整段折線連同延伸尾段一併計算斜向等距配位，轉角即時預覽零誤差
        if (committed.length >= 2) {
          const cPair = buildDoubleTrackPair(committed, doubleTrackSpacing, doubleTrackSide);
          out.committedPaths =
            cPair.secondary.length >= 2 ? [cPair.primary, cPair.secondary] : [cPair.primary];
        }
        if (liveTail.length >= 2) {
          const fullPrimary = simplifyOctilinearPolyline([...committed, ...liveTail.slice(1)]);
          const fPair = buildDoubleTrackPair(fullPrimary, doubleTrackSpacing, doubleTrackSide);
          out.previewPaths =
            fPair.secondary.length >= 2 ? [fPair.primary, fPair.secondary] : [fPair.primary];
        }
      }
    }

    if ((tool === 'platform-rect' || tool === 'station-zone') && rectStart && hoverGrid) {
      out.previewRect = {
        p1: rectStart,
        p2: hoverGrid,
        kind: tool === 'platform-rect' ? 'platform' : 'zone',
      };
      out.anchorPoints = [rectStart];
    }

    if (tool === 'platform-poly' && polyPoints.length > 0) {
      out.previewPoly = polyPoints;
    }

    if (tool === 'stamp' && hoverGrid && stampBuilder) {
      const built = stampBuilder(hoverGrid, activeLevelId);
      if (built) {
        out.previewStampSegments = built.segments;
      }
    }

    return out;
  }, [
    hoverGrid,
    altPressed,
    hoveredNodeKey,
    tool,
    trackSteps,
    rectStart,
    diagFirst,
    doubleTrackSpacing,
    doubleTrackSide,
    polyPoints,
    stampBuilder,
    activeLevelId,
  ]);

  // 主 Canvas 繪製 Effect
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    renderCanvas(ctx, {
      project: store.project,
      nodes: store.nodes,
      activeLevelId,
      levelViewMode,
      selection: store.selection,
      viewport,
      width: size.width,
      height: size.height,
      preview: previewState,
    });
    ctx.restore();
  }, [size, store.project, store.nodes, store.selection, activeLevelId, levelViewMode, viewport, previewState]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;

    // 右鍵處理：繪製進行中專職立即取消（同 Esc）；非繪製進行中維持右鍵拖曳移動視角
    if (e.button === 2) {
      if (hasActiveDraft) {
        clearActiveDraft();
        return;
      }
      if (canvas) canvas.setPointerCapture(e.pointerId);
      panRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origOffsetX: viewport.offsetX,
        origOffsetY: viewport.offsetY,
      };
      return;
    }

    // 中鍵或按住 Space 左鍵 → 隨時可平移畫布
    if (e.button === 1 || (e.button === 0 && spacePressed)) {
      if (canvas) canvas.setPointerCapture(e.pointerId);
      panRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origOffsetX: viewport.offsetX,
        origOffsetY: viewport.offsetY,
      };
      return;
    }

    if (e.button !== 0) return;

    const { wx, wy } = clientToWorld(e.clientX, e.clientY);
    const useAlt = e.altKey || altPressed;
    const snapped = snapWorldPoint(wx, wy, useAlt);

    if (tool === 'switch') {
      const nKey = findNearestNodeKey(wx, wy, true);
      if (nKey) {
        store.cycleNodeSwitch(nKey);
        store.setSelection({ type: 'node', id: nKey });
        onInspectNode?.();
      } else {
        // 若點擊的是 45° 菱形交叉（尚未開啟交分），自動選取讓使用者一鍵改為單／複式交分
        const anyKey = findNearestNodeKey(wx, wy, false);
        if (anyKey) {
          store.setSelection({ type: 'node', id: anyKey });
          onInspectNode?.();
        }
      }
      return;
    }

    if (tool === 'select') {
      const hit = hitTest(wx, wy);
      if (!hit) {
        store.setSelection({ type: 'none', id: null });
        return;
      }
      if (hit.type === 'platform-vertex') {
        if (canvas) canvas.setPointerCapture(e.pointerId);
        setDraggingVertex({ platformId: hit.platformId, vertexIndex: hit.vertexIndex });
        return;
      }
      if (hit.type === 'facility') {
        if (canvas) canvas.setPointerCapture(e.pointerId);
        store.setSelection({ type: 'facility', id: hit.id });
        setDraggingFacilityId(hit.id);
        onInspectNode?.();
        return;
      }
      store.setSelection({ type: hit.type, id: hit.id });
      onInspectNode?.();
      return;
    }

    if (tool === 'eraser') {
      const hit = hitTest(wx, wy);
      if (!hit) return;
      if (hit.type === 'segment') store.deleteSegment(hit.id);
      else if (hit.type === 'platform') store.deletePlatform(hit.id);
      else if (hit.type === 'zone') store.deleteStationZone(hit.id);
      else if (hit.type === 'facility') store.deleteFacility(hit.id);
      return;
    }

    // 單線／雙線：純點擊放開連續拉線（點新格點建立新基準起始點，在同一點再按一次確定畫線）
    if (tool === 'track-single' || tool === 'track-double') {
      if (trackSteps.length === 0) {
        setTrackSteps([[snapped]]);
        return;
      }
      const lastStep = trackSteps[trackSteps.length - 1];
      const lastAnchor = lastStep[lastStep.length - 1];
      if (pointsEqual(snapped, lastAnchor)) {
        // 同點按第二次 → 確定畫出整條折線（若僅有起點無長度則取消）
        if (trackSteps.length >= 2) {
          commitTrackSteps(trackSteps, tool);
        }
        setTrackSteps([]);
        return;
      }
      const segPts = buildOctilinearPath(lastAnchor, snapped, diagFirst).slice(1);
      if (segPts.length > 0) {
        setTrackSteps((prev) => [...prev, segPts]);
      }
      return;
    }

    // 矩形月台／車站區域：純點擊放開兩點定型（點第 1 下定起角，移動預覽，點第 2 下直接確定）
    if (tool === 'platform-rect' || tool === 'station-zone') {
      if (!rectStart) {
        setRectStart(snapped);
        return;
      }
      const x1 = Math.min(rectStart.x, snapped.x);
      const x2 = Math.max(rectStart.x, snapped.x);
      const y1 = Math.min(rectStart.y, snapped.y);
      const y2 = Math.max(rectStart.y, snapped.y);
      if (tool === 'platform-rect') {
        if (x2 - x1 >= 2 && y2 - y1 >= 2) {
          store.addPlatform({
            levelId: activeLevelId,
            name: `第 ${store.project.platforms.length + 1} 月台`,
            points: [
              { x: x1, y: y1 },
              { x: x2, y: y1 },
              { x: x2, y: y2 },
              { x: x1, y: y2 },
            ],
            showSafetyLine: true,
            showCanopy: false,
          });
          onInspectNode?.();
        }
      } else if (x2 - x1 >= 4 && y2 - y1 >= 4) {
        store.addStationZone({
          name: `車站區域 ${store.project.stationZones.length + 1}`,
          x1,
          y1,
          x2,
          y2,
          color: '#0284C7',
        });
        onInspectNode?.();
      }
      setRectStart(null);
      return;
    }

    if (tool === 'platform-poly') {
      // 點擊回起點、或在最後一點再點一次（同點按兩次）且已有 3 個以上頂點 → 閉合建立月台
      if (
        polyPoints.length >= 3 &&
        (pointsEqual(snapped, polyPoints[0]) ||
          pointsEqual(snapped, polyPoints[polyPoints.length - 1]))
      ) {
        store.addPlatform({
          levelId: activeLevelId,
          name: `第 ${store.project.platforms.length + 1} 月台`,
          points: polyPoints,
          showSafetyLine: true,
          showCanopy: false,
        });
        setPolyPoints([]);
        onInspectNode?.();
        return;
      }
      // 避免連續重複同一頂點（若未滿 3 點且同點再按則略過）
      if (polyPoints.length === 0 || !pointsEqual(snapped, polyPoints[polyPoints.length - 1])) {
        setPolyPoints((prev) => [...prev, snapped]);
      }
      return;
    }

    if (tool === 'stamp' && stampBuilder) {
      const built = stampBuilder(snapped, activeLevelId);
      if (built) {
        store.addStampSegments(
          built.segments,
          {
            levelId: activeLevelId,
            lineId: activeLineId,
            style: trackStyle,
            structure: trackStructure,
            rampToLevelId,
          },
          built.overrides,
        );
      }
      return;
    }

    if (tool === 'facility') {
      const defaultTextMap: Record<FacilityKind, string> = {
        stairs: '',
        escalator: '',
        elevator: '',
        signal: '',
        'stop-marker': '8輛',
        'level-crossing': '平交道',
        'station-building': '跨站式站房',
        label: '新標註',
      };
      store.addFacility({
        kind: facilityKind,
        pos: snapped,
        levelId: activeLevelId,
        rotation: facilityRotation,
        text: defaultTextMap[facilityKind],
      });
      onInspectNode?.();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      pointerTrackRef.current = {
        inside: true,
        sx: e.clientX - rect.left,
        sy: e.clientY - rect.top,
        altKey: e.altKey || altPressed,
      };
    }

    if (panRef.current.active) {
      const dx = e.clientX - panRef.current.startX;
      const dy = e.clientY - panRef.current.startY;
      onViewportChange((vp) => ({
        ...vp,
        offsetX: panRef.current.origOffsetX + dx,
        offsetY: panRef.current.origOffsetY + dy,
      }));
      return;
    }

    const { wx, wy } = clientToWorld(e.clientX, e.clientY);
    const useAlt = e.altKey || altPressed;
    const snapped = snapWorldPoint(wx, wy, useAlt);
    setHoverGrid(snapped);
    onHoverCoordChange(snapped, useAlt);

    if (draggingVertex) {
      store.movePlatformVertex(draggingVertex.platformId, draggingVertex.vertexIndex, snapped);
      return;
    }

    if (draggingFacilityId) {
      store.updateFacility(draggingFacilityId, { pos: snapped });
      return;
    }

    if (tool === 'switch') {
      setHoveredNodeKey(findNearestNodeKey(wx, wy, true));
    } else if (tool === 'select') {
      setHoveredNodeKey(findNearestNodeKey(wx, wy, false));
    } else {
      setHoveredNodeKey(null);
    }
  };

  const handlePointerUp = () => {
    if (panRef.current.active) {
      panRef.current.active = false;
      return;
    }
    if (draggingVertex) {
      setDraggingVertex(null);
      return;
    }
    if (draggingFacilityId) {
      setDraggingFacilityId(null);
    }
  };

  const handlePointerLeave = () => {
    pointerTrackRef.current.inside = false;
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (tool === 'select') {
      const { wx, wy } = clientToWorld(e.clientX, e.clientY);
      const nKey = findNearestNodeKey(wx, wy, true);
      if (nKey) {
        store.cycleNodeSwitch(nKey);
        store.setSelection({ type: 'node', id: nKey });
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;

    onViewportChange((vp) => {
      const nextZoom = Math.max(0.35, Math.min(2.8, vp.zoom * factor));
      const ratio = nextZoom / vp.zoom;
      return {
        zoom: nextZoom,
        offsetX: mx - (mx - vp.offsetX) * ratio,
        offsetY: my - (my - vp.offsetY) * ratio,
      };
    });
  };

  const adjustZoom = (delta: number) => {
    onViewportChange((vp) => {
      const nextZoom = Math.max(0.35, Math.min(2.8, vp.zoom * delta));
      const cx = size.width / 2;
      const cy = size.height / 2;
      const ratio = nextZoom / vp.zoom;
      return {
        zoom: nextZoom,
        offsetX: cx - (cx - vp.offsetX) * ratio,
        offsetY: cy - (cy - vp.offsetY) * ratio,
      };
    });
  };

  const fitContentToView = useCallback(
    (targetW: number, targetH: number) => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      const addPt = (pt: GridPoint) => {
        const w = gridToWorld(pt, DEFAULT_CELL_PX);
        if (w.wx < minX) minX = w.wx;
        if (w.wy < minY) minY = w.wy;
        if (w.wx > maxX) maxX = w.wx;
        if (w.wy > maxY) maxY = w.wy;
      };

      for (const s of store.project.segments) {
        addPt(s.p1);
        addPt(s.p2);
      }
      for (const p of store.project.platforms) {
        for (const pt of p.points) addPt(pt);
      }
      if (!Number.isFinite(minX)) {
        onViewportChange({ offsetX: 80, offsetY: 60, zoom: 1 });
        return;
      }

      const pad = DEFAULT_CELL_PX * 2.2;
      const worldW = Math.max(DEFAULT_CELL_PX * 8, maxX - minX + pad * 2);
      const worldH = Math.max(DEFAULT_CELL_PX * 6, maxY - minY + pad * 2);
      const zoom = Math.max(0.45, Math.min(1.05, Math.min(targetW / worldW, (targetH - 72) / worldH)));
      const offsetX = (targetW - worldW * zoom) / 2 - (minX - pad) * zoom;
      const offsetY = (targetH - worldH * zoom) / 2 - (minY - pad) * zoom + 14;
      onViewportChange({ offsetX, offsetY, zoom });
    },
    [store.project.segments, store.project.platforms, onViewportChange],
  );

  const initialFittedRef = useRef(false);
  useEffect(() => {
    if (!initialFittedRef.current && size.width > 200 && size.height > 200) {
      initialFittedRef.current = true;
      fitContentToView(size.width, size.height);
    }
  }, [size.width, size.height, fitContentToView]);

  const resetView = () => {
    fitContentToView(size.width, size.height);
  };

  const cursorStyle = spacePressed
    ? 'grab'
    : tool === 'switch'
      ? hoveredNodeKey
        ? 'pointer'
        : 'default'
      : tool === 'select'
        ? 'default'
        : 'crosshair';

  const levelsDesc = useMemo(
    () => [...store.project.levels].sort((a, b) => b.elevation - a.elevation),
    [store.project.levels],
  );

  // 底部浮動即時操作提示
  let actionHint: string | null = null;
  if (tool === 'track-single') {
    actionHint =
      trackSteps.length === 0
        ? `單線模式：左鍵點起點放開即可拉線｜按 Q 切換先直/先斜｜按住 Alt 切 0.5 格`
        : `拉線中（已設 ${trackSteps.length} 基準點）：點新點繼續轉向・同點按兩次確定・右鍵／Esc 取消・Backspace 退點`;
  } else if (tool === 'track-double') {
    actionHint =
      trackSteps.length === 0
        ? `雙線模式（間距 ${doubleTrackSpacing} 格）：左鍵點起點放開拉線｜Q 切折彎・F 切左右側・Alt 0.5 格`
        : `雙線拉線中（已設 ${trackSteps.length} 基準點）：點新點轉向（斜線自動等距）・同點按兩次確定・右鍵／Esc 取消`;
  } else if (tool === 'platform-rect') {
    actionHint = rectStart
      ? `矩形月台：移動調整大小，左鍵點對角確定・右鍵／Esc 取消・按住 Alt 切 0.5 格`
      : `矩形月台：左鍵點第 1 角放開移動，再點對角完成（按住 Alt 切 0.5 格）`;
  } else if (tool === 'station-zone') {
    actionHint = rectStart
      ? `車站區域：移動調整範圍，左鍵點對角確定・右鍵／Esc 取消`
      : `劃定車站區域：左鍵點第 1 角放開移動，再點對角框定站區範圍`;
  } else if (tool === 'platform-poly') {
    actionHint =
      polyPoints.length < 3
        ? `多邊形月台：已點選 ${polyPoints.length} 點，至少點 3 點框出區域・右鍵／Esc 取消・Alt 0.5 格`
        : `已點選 ${polyPoints.length} 點 — 點起點或同點按兩次閉合・Backspace 退回・右鍵／Esc 取消`;
  } else if (tool === 'switch') {
    actionHint = `道岔切換模式：點擊任一道岔或複式交分即可切換開通進路（缺口開通法）`;
  } else if (tool === 'stamp') {
    actionHint = `道岔印章模式：按 R 旋轉・按 F 鏡像翻轉・按住 Alt 切 0.5 格，點擊畫布放置`;
  }

  return (
    <div className="canvas-stage" ref={containerRef}>
      <canvas
        ref={canvasRef}
        id="trackpainter-main-canvas"
        className="canvas-element"
        style={{ cursor: cursorStyle }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* 左上角浮動樓層快速切換列 */}
      <div className="floating-level-bar" role="toolbar" aria-label="樓層切換">
        {levelsDesc.map((lv) => (
          <button
            key={lv.id}
            type="button"
            className={`level-pill ${lv.id === activeLevelId ? 'active' : ''}`}
            onClick={() => onSelectLevel(lv.id)}
            title={`切換目前繪製樓層：${lv.name}`}
          >
            <span className="level-dot" style={{ background: lv.badgeColor }} />
            <span>{lv.shortName}</span>
          </button>
        ))}

        <div className="topbar-divider" />

        <div className="segmented-control" title="選擇多樓層顯示模式">
          <button
            type="button"
            className={`segmented-btn ${levelViewMode === 'all' ? 'active' : ''}`}
            onClick={() => onChangeLevelViewMode('all')}
          >
            全層
          </button>
          <button
            type="button"
            className={`segmented-btn ${levelViewMode === 'focus' ? 'active' : ''}`}
            onClick={() => onChangeLevelViewMode('focus')}
          >
            洋蔥皮
          </button>
          <button
            type="button"
            className={`segmented-btn ${levelViewMode === 'solo' ? 'active' : ''}`}
            onClick={() => onChangeLevelViewMode('solo')}
          >
            單層
          </button>
        </div>
      </div>

      {/* 底部浮動快捷提示 */}
      {actionHint && <div className="floating-action-hint">{actionHint}</div>}

      {/* 右下角縮放控制列 */}
      <div className="floating-zoom-bar" role="toolbar" aria-label="縮放控制">
        <button
          type="button"
          className="btn btn-icon btn-sm"
          onClick={() => adjustZoom(1 / 1.2)}
          title="縮小"
        >
          <Minus size={14} />
        </button>
        <span className="zoom-readout">{Math.round(viewport.zoom * 100)}%</span>
        <button
          type="button"
          className="btn btn-icon btn-sm"
          onClick={() => adjustZoom(1.2)}
          title="放大"
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className="btn btn-icon btn-sm"
          onClick={resetView}
          title="重置視角與縮放"
        >
          <Maximize2 size={13} />
        </button>
      </div>
    </div>
  );
};

function isInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}
