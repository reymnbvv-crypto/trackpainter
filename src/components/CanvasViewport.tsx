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

  // 互動拖曳暫存狀態（綁定建立時的工具，切換工具自動失效）
  const [dragDraft, setDragDraft] = useState<{ tool: ToolMode; start: GridPoint } | null>(null);
  const [polyDraft, setPolyDraft] = useState<{ tool: ToolMode; pts: GridPoint[] }>({
    tool: 'platform-poly',
    pts: [],
  });
  const [draggingVertex, setDraggingVertex] = useState<{
    platformId: string;
    vertexIndex: number;
  } | null>(null);
  const [draggingFacilityId, setDraggingFacilityId] = useState<string | null>(null);

  const dragStartGrid = dragDraft && dragDraft.tool === tool ? dragDraft.start : null;
  const polyPoints = useMemo(
    () => (polyDraft.tool === tool ? polyDraft.pts : []),
    [polyDraft, tool],
  );

  const setDragStartGrid = useCallback(
    (pt: GridPoint | null) => {
      setDragDraft(pt ? { tool, start: pt } : null);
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

  const panRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({ active: false, startX: 0, startY: 0, origOffsetX: 0, origOffsetY: 0 });

  // 監聽 Alt（0.5 格模式）、Space（畫布平移）與 Enter/Escape（多邊形月台完成／取消）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltPressed(true);
      }
      if (e.code === 'Space' && !isInputFocused(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
      }
      if (tool === 'platform-poly') {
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
        } else if (e.key === 'Backspace' && polyPoints.length > 0 && !isInputFocused(e.target)) {
          e.preventDefault();
          setPolyPoints((prev) => prev.slice(0, -1));
        } else if (e.key === 'Escape') {
          setPolyPoints([]);
        }
      } else if (e.key === 'Escape') {
        setDragStartGrid(null);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltPressed(false);
      if (e.code === 'Space') setSpacePressed(false);
    };

    const onBlur = () => {
      setAltPressed(false);
      setSpacePressed(false);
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
  }, [tool, polyPoints, activeLevelId, store, setDragStartGrid, setPolyPoints]);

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

  /** 計算即時預覽資料供 Canvas 渲染 */
  const previewState = useMemo<RenderPreviewState>(() => {
    const out: RenderPreviewState = {
      hoverGrid,
      altHalfGrid: altPressed,
      hoveredNodeKey,
    };

    if ((tool === 'track-single' || tool === 'track-double') && dragStartGrid && hoverGrid) {
      const basePath = buildOctilinearPath(dragStartGrid, hoverGrid, diagFirst);
      if (tool === 'track-single') {
        out.previewPaths = [basePath];
      } else {
        const pair = buildDoubleTrackPair(basePath, doubleTrackSpacing, doubleTrackSide);
        out.previewPaths = pair.secondary.length >= 2 ? [pair.primary, pair.secondary] : [pair.primary];
      }
    }

    if ((tool === 'platform-rect' || tool === 'station-zone') && dragStartGrid && hoverGrid) {
      out.previewRect = {
        p1: dragStartGrid,
        p2: hoverGrid,
        kind: tool === 'platform-rect' ? 'platform' : 'zone',
      };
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
    dragStartGrid,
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
    if (canvas) canvas.setPointerCapture(e.pointerId);

    // 中鍵、右鍵或按住 Space 左鍵 → 平移畫布
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spacePressed)) {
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
        setDraggingVertex({ platformId: hit.platformId, vertexIndex: hit.vertexIndex });
        return;
      }
      if (hit.type === 'facility') {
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

    if (
      tool === 'track-single' ||
      tool === 'track-double' ||
      tool === 'platform-rect' ||
      tool === 'station-zone'
    ) {
      setDragStartGrid(snapped);
      return;
    }

    if (tool === 'platform-poly') {
      // 若點擊回起點且已有 3 個以上頂點 → 直接閉合建立月台
      if (polyPoints.length >= 3 && pointsEqual(snapped, polyPoints[0])) {
        store.addPlatform({
          levelId: activeLevelId,
          name: `第 ${store.project.platforms.length + 1} 月台`,
          points: polyPoints,
          showSafetyLine: true,
          showCanopy: false,
        });
        setPolyPoints([]);
        return;
      }
      // 避免連續重複同一頂點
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

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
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
      return;
    }

    if (!dragStartGrid) return;

    const { wx, wy } = clientToWorld(e.clientX, e.clientY);
    const useAlt = e.altKey || altPressed;
    const endGrid = snapWorldPoint(wx, wy, useAlt);

    if (!pointsEqual(dragStartGrid, endGrid)) {
      if (tool === 'track-single') {
        const path = buildOctilinearPath(dragStartGrid, endGrid, diagFirst);
        store.addTrackPolylines([path], {
          levelId: activeLevelId,
          lineId: activeLineId,
          style: trackStyle,
          structure: trackStructure,
          rampToLevelId,
        });
      } else if (tool === 'track-double') {
        const basePath = buildOctilinearPath(dragStartGrid, endGrid, diagFirst);
        const pair = buildDoubleTrackPair(basePath, doubleTrackSpacing, doubleTrackSide);
        const paths = pair.secondary.length >= 2 ? [pair.primary, pair.secondary] : [pair.primary];
        store.addTrackPolylines(paths, {
          levelId: activeLevelId,
          lineId: activeLineId,
          style: trackStyle,
          structure: trackStructure,
          rampToLevelId,
        });
      } else if (tool === 'platform-rect') {
        const x1 = Math.min(dragStartGrid.x, endGrid.x);
        const x2 = Math.max(dragStartGrid.x, endGrid.x);
        const y1 = Math.min(dragStartGrid.y, endGrid.y);
        const y2 = Math.max(dragStartGrid.y, endGrid.y);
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
      } else if (tool === 'station-zone') {
        const x1 = Math.min(dragStartGrid.x, endGrid.x);
        const x2 = Math.max(dragStartGrid.x, endGrid.x);
        const y1 = Math.min(dragStartGrid.y, endGrid.y);
        const y2 = Math.max(dragStartGrid.y, endGrid.y);
        if (x2 - x1 >= 4 && y2 - y1 >= 4) {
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
      }
    }

    setDragStartGrid(null);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { wx, wy } = clientToWorld(e.clientX, e.clientY);
    if (tool === 'platform-poly' && polyPoints.length >= 3) {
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
    if (tool === 'select') {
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
  if (tool === 'platform-poly') {
    actionHint =
      polyPoints.length < 3
        ? `多邊形月台：已點選 ${polyPoints.length} 點，至少點選 3 點框出區域（按住 Alt 切 0.5 格）`
        : `已點選 ${polyPoints.length} 點 — 點擊起點、雙擊或按 Enter 完成月台，Backspace 退回，Esc 取消`;
  } else if (tool === 'track-double') {
    actionHint = `雙線模式（間距 ${doubleTrackSpacing} 格・斜向自動 0.5 格等距配位）：按 Q 切換先直/先斜・按 F 切換左右側・按住 Alt 切 0.5 格`;
  } else if (tool === 'track-single') {
    actionHint = `單線模式：拖曳畫軌（自動 135° 彎道與道岔判定）｜按 Q 切換先直/先斜｜按住 Alt 切 0.5 格`;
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
