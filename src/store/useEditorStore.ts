import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_LEVELS,
  DEFAULT_LINES,
  DEFAULT_STYLE_CONFIG,
} from '../data/themes';
import { createId, dirBetween, pointsEqual } from '../engine/geometry';
import { addSegmentsWithPlanarization, computeAllNodes } from '../engine/topology';
import type {
  ElevationLevel,
  FacilityItem,
  GridPoint,
  NodeOverride,
  Platform,
  ProjectData,
  RailLine,
  SelectionState,
  StationZone,
  StyleConfig,
  TrackSegment,
  TrackStructure,
  TrackStyle,
} from '../types/track';

const AUTOSAVE_KEY = 'trackpainter:v1:autosave';
const MAX_HISTORY = 60;

export function createEmptyProject(title = '未命名鐵道配線圖'): ProjectData {
  return {
    version: 1,
    title,
    levels: DEFAULT_LEVELS.map((l) => ({ ...l })),
    lines: DEFAULT_LINES.map((l) => ({ ...l })),
    segments: [],
    nodeOverrides: {},
    platforms: [],
    stationZones: [],
    facilities: [],
    style: { ...DEFAULT_STYLE_CONFIG },
  };
}

/** 預設歡迎範例：展示單開道岔、複式交分咽喉、月台與 2F 高架立體交會 */
export function createStarterProject(): ProjectData {
  const base = createEmptyProject('中央車站配線範例');

  const rawSegments: TrackSegment[] = [
    // 1F 上行／下行本線
    {
      id: 'seg-main-u',
      p1: { x: 4, y: 20 },
      p2: { x: 96, y: 20 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      endCap1: 'arrow',
      arrowLabel1: '往西',
      endCap2: 'arrow',
      arrowLabel2: '往東',
    },
    {
      id: 'seg-main-d',
      p1: { x: 4, y: 28 },
      p2: { x: 96, y: 28 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      endCap1: 'arrow',
      endCap2: 'arrow',
    },
    // 1F 待避副線（上側 1 番線）
    {
      id: 'seg-loop-u1',
      p1: { x: 24, y: 20 },
      p2: { x: 28, y: 16 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'seg-loop-u2',
      p1: { x: 28, y: 16 },
      p2: { x: 68, y: 16 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      label: '1 番待避線',
    },
    {
      id: 'seg-loop-u3',
      p1: { x: 68, y: 16 },
      p2: { x: 72, y: 20 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    // 1F 待避副線（下側 4 番線）
    {
      id: 'seg-loop-d1',
      p1: { x: 24, y: 28 },
      p2: { x: 28, y: 32 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'seg-loop-d2',
      p1: { x: 28, y: 32 },
      p2: { x: 68, y: 32 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      label: '4 番待避線',
    },
    {
      id: 'seg-loop-d3',
      p1: { x: 68, y: 32 },
      p2: { x: 72, y: 28 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    // 左側咽喉斜向交會（於 16,20 構成 45° 四叉 → 設定為複式交分道岔！）
    {
      id: 'seg-slip-diag',
      p1: { x: 8, y: 28 },
      p2: { x: 20, y: 16 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'seg-slip-siding',
      p1: { x: 20, y: 16 },
      p2: { x: 28, y: 16 },
      levelId: 'L-1F',
      lineId: 'line-siding',
      style: 'solid',
      structure: 'normal',
    },
    // 右側折返留置側線（含止衝擋）
    {
      id: 'seg-turnback-1',
      p1: { x: 72, y: 28 },
      p2: { x: 76, y: 32 },
      levelId: 'L-1F',
      lineId: 'line-siding',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'seg-turnback-2',
      p1: { x: 76, y: 32 },
      p2: { x: 92, y: 32 },
      levelId: 'L-1F',
      lineId: 'line-siding',
      style: 'solid',
      structure: 'normal',
      label: '留置線',
      endCap2: 'buffer',
    },
    // 2F 高架直行路線（跨過 1F 雙本線，自動產生高架橋立交標誌！）
    {
      id: 'seg-elevated-1',
      p1: { x: 84, y: 6 },
      p2: { x: 84, y: 42 },
      levelId: 'L-2F',
      lineId: 'line-orange',
      style: 'solid',
      structure: 'normal',
      label: '高架高速線',
      endCap1: 'arrow',
      arrowLabel1: '往北',
      endCap2: 'arrow',
      arrowLabel2: '往南',
    },
  ];

  base.segments = addSegmentsWithPlanarization([], rawSegments);
  base.nodeOverrides = {
    'L-1F:16,20': { mode: 'double-slip', stateIndex: 2, label: '11D' },
    'L-1F:24,20': { stateIndex: 0, label: '12' },
    'L-1F:24,28': { stateIndex: 1, label: '13' },
  };
  base.platforms = [
    {
      id: 'pl-1',
      levelId: 'L-1F',
      name: '第 1 月台',
      trackNumbers: '1 · 2 番線',
      points: [
        { x: 32, y: 18 },
        { x: 64, y: 18 },
        { x: 64, y: 18 },
        { x: 32, y: 18 },
      ],
      showSafetyLine: true,
      showCanopy: true,
    },
  ];
  // 調整月台為乾淨的島式月台區域（夾在 y=20 與 y=28 之間，使用 0.5 格留白）
  base.platforms = [
    {
      id: 'pl-island-main',
      levelId: 'L-1F',
      name: '中央島式月台',
      trackNumbers: '2 番線 ／ 3 番線',
      points: [
        { x: 32, y: 22 },
        { x: 64, y: 22 },
        { x: 64, y: 26 },
        { x: 32, y: 26 },
      ],
      showSafetyLine: true,
      showCanopy: true,
    },
    {
      id: 'pl-side-north',
      levelId: 'L-1F',
      name: '北側岸式月台',
      trackNumbers: '1 番線',
      points: [
        { x: 34, y: 11 },
        { x: 62, y: 11 },
        { x: 62, y: 14 },
        { x: 34, y: 14 },
      ],
      showSafetyLine: true,
      showCanopy: false,
    },
  ];

  base.stationZones = [
    {
      id: 'zone-central',
      name: '中央車站',
      subtitle: '平面站場示範',
      x1: 24,
      y1: 8,
      x2: 72,
      y2: 36,
      color: '#3B82F6',
    },
  ];

  return base;
}

function loadInitialProject(): ProjectData {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProjectData;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.levels) && Array.isArray(parsed.segments)) {
        return {
          ...createEmptyProject(),
          ...parsed,
          style: { ...DEFAULT_STYLE_CONFIG, ...(parsed.style ?? {}) },
        };
      }
    }
  } catch {
    // 略過損毀的暫存資料
  }
  return createStarterProject();
}

export interface AddTrackOptions {
  levelId: string;
  lineId: string;
  style: TrackStyle;
  structure: TrackStructure;
  rampToLevelId?: string;
}

export function useEditorStore() {
  const [project, setProject] = useState<ProjectData>(loadInitialProject);
  const [past, setPast] = useState<ProjectData[]>([]);
  const [future, setFuture] = useState<ProjectData[]>([]);
  const [selection, setSelection] = useState<SelectionState>({ type: 'none', id: null });

  // 自動暫存至 localStorage（防呆不遺失進度）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(project));
      } catch {
        // 忽略瀏覽器儲存配額限制
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [project]);

  const nodes = useMemo(
    () => computeAllNodes(project.segments, project.nodeOverrides),
    [project.segments, project.nodeOverrides],
  );

  /** 提交可復原的專案變更 */
  const commit = useCallback((updater: (prev: ProjectData) => ProjectData) => {
    setProject((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  const undo = useCallback(() => {
    setPast((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setProject((curr) => {
        setFuture((f) => [curr, ...f.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      return h.slice(0, -1);
    });
    setSelection({ type: 'none', id: null });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setProject((curr) => {
        setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), curr]);
        return next;
      });
      return f.slice(1);
    });
    setSelection({ type: 'none', id: null });
  }, []);

  /** 新增一條或多條 8 方向折線軌道（同一次 Undo 步驟） */
  const addTrackPolylines = useCallback(
    (polylines: GridPoint[][], opts: AddTrackOptions) => {
      const incoming: TrackSegment[] = [];
      for (const path of polylines) {
        for (let i = 0; i < path.length - 1; i++) {
          const p1 = path[i];
          const p2 = path[i + 1];
          if (pointsEqual(p1, p2) || dirBetween(p1, p2) === null) continue;
          incoming.push({
            id: createId('seg'),
            p1,
            p2,
            levelId: opts.levelId,
            lineId: opts.lineId,
            style: opts.style,
            structure: opts.structure,
            rampToLevelId: opts.structure === 'ramp' ? opts.rampToLevelId : undefined,
          });
        }
      }
      if (incoming.length === 0) return;

      commit((prev) => ({
        ...prev,
        segments: addSegmentsWithPlanarization(prev.segments, incoming),
      }));
    },
    [commit],
  );

  /** 放置預製道岔印章（同時加入線段與預設交分／道岔覆寫） */
  const addStampSegments = useCallback(
    (
      rawSegs: { p1: GridPoint; p2: GridPoint; endCap2?: 'none' | 'buffer' | 'arrow' }[],
      opts: AddTrackOptions,
      overrides?: Record<string, NodeOverride>,
    ) => {
      const incoming: TrackSegment[] = rawSegs
        .filter((s) => !pointsEqual(s.p1, s.p2) && dirBetween(s.p1, s.p2) !== null)
        .map((s) => ({
          id: createId('seg'),
          p1: s.p1,
          p2: s.p2,
          levelId: opts.levelId,
          lineId: opts.lineId,
          style: opts.style,
          structure: opts.structure,
          rampToLevelId: opts.structure === 'ramp' ? opts.rampToLevelId : undefined,
          endCap2: s.endCap2,
        }));
      if (incoming.length === 0) return;

      commit((prev) => ({
        ...prev,
        segments: addSegmentsWithPlanarization(prev.segments, incoming),
        nodeOverrides: overrides
          ? { ...prev.nodeOverrides, ...overrides }
          : prev.nodeOverrides,
      }));
    },
    [commit],
  );

  /** 點擊循環切換道岔開通方向（支援單開、Y型、三開、單式交分、複式交分 4 種進路） */
  const cycleNodeSwitch = useCallback(
    (key: string) => {
      const node = nodes.get(key);
      if (!node || !node.isSwitchable) return;
      const nextIdx = (node.activeStateIndex + 1) % node.switchStates.length;
      commit((prev) => ({
        ...prev,
        nodeOverrides: {
          ...prev.nodeOverrides,
          [key]: {
            ...(prev.nodeOverrides[key] ?? { stateIndex: 0 }),
            stateIndex: nextIdx,
          },
        },
      }));
    },
    [commit, nodes],
  );

  /** 更新節點調適模式（例如改為無道岔、單式交分、複式交分）或編號 */
  const updateNodeOverride = useCallback(
    (key: string, patch: Partial<NodeOverride>) => {
      commit((prev) => {
        const current = prev.nodeOverrides[key] ?? { stateIndex: 0 };
        return {
          ...prev,
          nodeOverrides: {
            ...prev.nodeOverrides,
            [key]: {
              ...current,
              ...patch,
            },
          },
        };
      });
    },
    [commit],
  );

  const updateSegment = useCallback(
    (id: string, patch: Partial<TrackSegment>) => {
      commit((prev) => ({
        ...prev,
        segments: prev.segments.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      }));
    },
    [commit],
  );

  const deleteSegment = useCallback(
    (id: string) => {
      commit((prev) => ({
        ...prev,
        segments: prev.segments.filter((s) => s.id !== id),
      }));
      setSelection((sel) => (sel.type === 'segment' && sel.id === id ? { type: 'none', id: null } : sel));
    },
    [commit],
  );

  const addPlatform = useCallback(
    (platform: Omit<Platform, 'id'>) => {
      const id = createId('pl');
      commit((prev) => ({
        ...prev,
        platforms: [...prev.platforms, { ...platform, id }],
      }));
      setSelection({ type: 'platform', id });
    },
    [commit],
  );

  const updatePlatform = useCallback(
    (id: string, patch: Partial<Platform>) => {
      commit((prev) => ({
        ...prev,
        platforms: prev.platforms.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
    },
    [commit],
  );

  const movePlatformVertex = useCallback(
    (id: string, vertexIndex: number, pt: GridPoint) => {
      commit((prev) => ({
        ...prev,
        platforms: prev.platforms.map((p) => {
          if (p.id !== id) return p;
          const nextPts = p.points.map((v, idx) => (idx === vertexIndex ? pt : v));
          return { ...p, points: nextPts };
        }),
      }));
    },
    [commit],
  );

  const deletePlatform = useCallback(
    (id: string) => {
      commit((prev) => ({
        ...prev,
        platforms: prev.platforms.filter((p) => p.id !== id),
      }));
      setSelection((sel) => (sel.type === 'platform' && sel.id === id ? { type: 'none', id: null } : sel));
    },
    [commit],
  );

  const addStationZone = useCallback(
    (zone: Omit<StationZone, 'id'>) => {
      const id = createId('zone');
      commit((prev) => ({
        ...prev,
        stationZones: [...prev.stationZones, { ...zone, id }],
      }));
      setSelection({ type: 'zone', id });
    },
    [commit],
  );

  const updateStationZone = useCallback(
    (id: string, patch: Partial<StationZone>) => {
      commit((prev) => ({
        ...prev,
        stationZones: prev.stationZones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
      }));
    },
    [commit],
  );

  const deleteStationZone = useCallback(
    (id: string) => {
      commit((prev) => ({
        ...prev,
        stationZones: prev.stationZones.filter((z) => z.id !== id),
      }));
      setSelection((sel) => (sel.type === 'zone' && sel.id === id ? { type: 'none', id: null } : sel));
    },
    [commit],
  );

  const addFacility = useCallback(
    (fac: Omit<FacilityItem, 'id'>) => {
      const id = createId('fac');
      commit((prev) => ({
        ...prev,
        facilities: [...prev.facilities, { ...fac, id }],
      }));
      setSelection({ type: 'facility', id });
    },
    [commit],
  );

  const updateFacility = useCallback(
    (id: string, patch: Partial<FacilityItem>) => {
      commit((prev) => ({
        ...prev,
        facilities: prev.facilities.map((f) => (f.id === id ? { ...f, ...patch } : f)),
      }));
    },
    [commit],
  );

  const deleteFacility = useCallback(
    (id: string) => {
      commit((prev) => ({
        ...prev,
        facilities: prev.facilities.filter((f) => f.id !== id),
      }));
      setSelection((sel) => (sel.type === 'facility' && sel.id === id ? { type: 'none', id: null } : sel));
    },
    [commit],
  );

  const addLevel = useCallback(
    (level: Omit<ElevationLevel, 'id'>) => {
      const id = createId('lv');
      commit((prev) => ({
        ...prev,
        levels: [...prev.levels, { ...level, id }].sort((a, b) => a.elevation - b.elevation),
      }));
      return id;
    },
    [commit],
  );

  const updateLevel = useCallback(
    (id: string, patch: Partial<ElevationLevel>) => {
      commit((prev) => ({
        ...prev,
        levels: prev.levels
          .map((l) => (l.id === id ? { ...l, ...patch } : l))
          .sort((a, b) => a.elevation - b.elevation),
      }));
    },
    [commit],
  );

  const deleteLevel = useCallback(
    (id: string) => {
      commit((prev) => {
        if (prev.levels.length <= 1) return prev;
        return {
          ...prev,
          levels: prev.levels.filter((l) => l.id !== id),
          segments: prev.segments.filter((s) => s.levelId !== id),
          platforms: prev.platforms.filter((p) => p.levelId !== id),
          facilities: prev.facilities.filter((f) => f.levelId !== id),
        };
      });
    },
    [commit],
  );

  const addLine = useCallback(
    (line: Omit<RailLine, 'id'>) => {
      const id = createId('line');
      commit((prev) => ({
        ...prev,
        lines: [...prev.lines, { ...line, id }],
      }));
      return id;
    },
    [commit],
  );

  const updateLine = useCallback(
    (id: string, patch: Partial<RailLine>) => {
      commit((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      }));
    },
    [commit],
  );

  const deleteLine = useCallback(
    (id: string) => {
      commit((prev) => {
        if (prev.lines.length <= 1) return prev;
        const fallbackId = prev.lines.find((l) => l.id !== id)!.id;
        return {
          ...prev,
          lines: prev.lines.filter((l) => l.id !== id),
          segments: prev.segments.map((s) => (s.lineId === id ? { ...s, lineId: fallbackId } : s)),
        };
      });
    },
    [commit],
  );

  const updateStyle = useCallback(
    (patch: Partial<StyleConfig>) => {
      commit((prev) => ({
        ...prev,
        style: { ...prev.style, ...patch },
      }));
    },
    [commit],
  );

  const setProjectTitle = useCallback(
    (title: string) => {
      commit((prev) => ({ ...prev, title }));
    },
    [commit],
  );

  const loadProject = useCallback(
    (data: ProjectData) => {
      commit(() => ({
        ...createEmptyProject(),
        ...data,
        style: { ...DEFAULT_STYLE_CONFIG, ...(data.style ?? {}) },
      }));
      setSelection({ type: 'none', id: null });
    },
    [commit],
  );

  const clearCanvas = useCallback(() => {
    commit((prev) => ({
      ...createEmptyProject(prev.title),
      levels: prev.levels,
      lines: prev.lines,
      style: prev.style,
    }));
    setSelection({ type: 'none', id: null });
  }, [commit]);

  return {
    project,
    nodes,
    selection,
    setSelection,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undo,
    redo,
    addTrackPolylines,
    addStampSegments,
    cycleNodeSwitch,
    updateNodeOverride,
    updateSegment,
    deleteSegment,
    addPlatform,
    updatePlatform,
    movePlatformVertex,
    deletePlatform,
    addStationZone,
    updateStationZone,
    deleteStationZone,
    addFacility,
    updateFacility,
    deleteFacility,
    addLevel,
    updateLevel,
    deleteLevel,
    addLine,
    updateLine,
    deleteLine,
    updateStyle,
    setProjectTitle,
    loadProject,
    clearCanvas,
  };
}

export type EditorStore = ReturnType<typeof useEditorStore>;
