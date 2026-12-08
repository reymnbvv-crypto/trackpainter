import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CanvasViewport } from './components/CanvasViewport';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import { StationSplitModal } from './components/StationSplitModal';
import { StatusBar } from './components/StatusBar';
import { ToolPalette } from './components/ToolPalette';
import { TopBar } from './components/TopBar';
import { PRESET_CATALOG } from './data/presets';
import { gridToWorld } from './engine/geometry';
import type { LevelViewMode, ViewportTransform } from './engine/renderer';
import { STAMP_CATALOG, buildStampAtOrigin } from './engine/stamps';
import { useEditorStore } from './store/useEditorStore';
import {
  DEFAULT_CELL_PX,
  type Dir8,
  type DoubleTrackSide,
  type FacilityKind,
  type GridPoint,
  type StationZone,
  type ToolMode,
  type TrackStructure,
  type TrackStyle,
} from './types/track';

export const App: React.FC = () => {
  const store = useEditorStore();
  const { project, nodes } = store;

  const [tool, setTool] = useState<ToolMode>('track-single');
  const [activeLevelId, setActiveLevelId] = useState<string>('L-1F');
  const [levelViewMode, setLevelViewMode] = useState<LevelViewMode>('all');
  const [activeLineId, setActiveLineId] = useState<string>('line-main');
  const [trackStyle, setTrackStyle] = useState<TrackStyle>('solid');
  const [trackStructure, setTrackStructure] = useState<TrackStructure>('normal');
  const [rampToLevelId, setRampToLevelId] = useState<string>('L-2F');

  // 雙線模式設定
  const [doubleTrackSpacing, setDoubleTrackSpacing] = useState<number>(1);
  const [doubleTrackSide, setDoubleTrackSide] = useState<DoubleTrackSide>('right');
  const [diagFirst, setDiagFirst] = useState<boolean>(false);

  // 印章與設施設定（階段 2 / 3 擴充資料源）
  const [activeStampId, setActiveStampId] = useState<string>('double-slip');
  const [stampRotation, setStampRotation] = useState<number>(0);
  const [stampFlipped, setStampFlipped] = useState<boolean>(false);
  const [facilityKind, setFacilityKind] = useState<FacilityKind>('stairs');
  const [facilityRotation, setFacilityRotation] = useState<Dir8>(0);

  // 右側面板分頁與視口狀態
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('inspect');
  const [viewport, setViewport] = useState<ViewportTransform>({
    offsetX: 60,
    offsetY: 50,
    zoom: 0.95,
  });
  const [hoverInfo, setHoverInfo] = useState<{ pt: GridPoint | null; alt: boolean }>({
    pt: null,
    alt: false,
  });

  // 確保 activeLevelId 與 rampToLevelId 始終指向有效樓層
  useEffect(() => {
    if (!project.levels.some((l) => l.id === activeLevelId) && project.levels.length > 0) {
      const ground = project.levels.find((l) => l.elevation === 0) ?? project.levels[0];
      setActiveLevelId(ground.id);
    }
  }, [project.levels, activeLevelId]);

  useEffect(() => {
    if (rampToLevelId === activeLevelId || !project.levels.some((l) => l.id === rampToLevelId)) {
      const other = project.levels.find((l) => l.id !== activeLevelId);
      if (other) setRampToLevelId(other.id);
    }
  }, [project.levels, activeLevelId, rampToLevelId]);

  // 全域快捷鍵
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (inInput) return;
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (inInput) return;
        e.preventDefault();
        store.redo();
        return;
      }

      if (inInput || e.ctrlKey || e.metaKey) return;

      const k = e.key.toLowerCase();
      if (k === 'v') setTool('select');
      else if (k === 's') setTool('switch');
      else if (k === '1') setTool('track-single');
      else if (k === '2') setTool('track-double');
      else if (k === '3') setTool('stamp');
      else if (k === '4') setTool('platform-rect');
      else if (k === '5') setTool('platform-poly');
      else if (k === '6') setTool('station-zone');
      else if (k === '7') setTool('facility');
      else if (k === 'e') setTool('eraser');
      else if (k === 'q') setDiagFirst((v) => !v);
      else if (k === 'f') {
        if (tool === 'track-double') {
          setDoubleTrackSide((s) => (s === 'right' ? 'left' : 'right'));
        } else if (tool === 'stamp') {
          setStampFlipped((v) => !v);
        }
      } else if (k === 'r') {
        if (tool === 'stamp') setStampRotation((r) => (r + 1) % 8);
        else if (tool === 'facility') setFacilityRotation((r) => ((r + 1) % 8) as Dir8);
      } else if (k === 'g') {
        store.updateStyle({ showGrid: !project.style.showGrid });
      } else if (k === 'delete' || k === 'backspace') {
        if (tool === 'platform-poly') return;
        if (store.selection.type === 'segment' && store.selection.id) {
          store.deleteSegment(store.selection.id);
        } else if (store.selection.type === 'platform' && store.selection.id) {
          store.deletePlatform(store.selection.id);
        } else if (store.selection.type === 'zone' && store.selection.id) {
          store.deleteStationZone(store.selection.id);
        } else if (store.selection.type === 'facility' && store.selection.id) {
          store.deleteFacility(store.selection.id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store, tool, project.style.showGrid]);

  const [splitZoneId, setSplitZoneId] = useState<string | null>(null);

  const handleHoverCoordChange = useCallback((pt: GridPoint | null, alt: boolean) => {
    setHoverInfo({ pt, alt });
  }, []);

  const handleOpenStationSplit = useCallback((zone: StationZone) => {
    setSplitZoneId(zone.id);
  }, []);

  const handleFocusFloorFromSplit = useCallback((levelId: string, zone: StationZone) => {
    setActiveLevelId(levelId);
    setLevelViewMode('solo');
    const center = gridToWorld(
      { x: (zone.x1 + zone.x2) / 2, y: (zone.y1 + zone.y2) / 2 },
      DEFAULT_CELL_PX,
    );
    setViewport((vp) => ({
      ...vp,
      offsetX: 460 - center.wx * vp.zoom,
      offsetY: 320 - center.wy * vp.zoom,
    }));
    setSplitZoneId(null);
  }, []);

  const handleOpenExport = useCallback(() => {
    window.alert('圖片匯出視窗將於階段 4 啟用（目前可先使用「存檔」下載 .json 專案）。');
  }, []);

  const stampBuilder = useCallback(
    (origin: GridPoint, levelId: string) =>
      buildStampAtOrigin(activeStampId, origin, levelId, stampRotation, stampFlipped),
    [activeStampId, stampRotation, stampFlipped],
  );

  const activeLevel = useMemo(
    () => project.levels.find((l) => l.id === activeLevelId),
    [project.levels, activeLevelId],
  );

  const splitZone = useMemo(
    () => (splitZoneId ? project.stationZones.find((z) => z.id === splitZoneId) ?? null : null),
    [project.stationZones, splitZoneId],
  );

  const switchableCount = useMemo(
    () => [...nodes.values()].filter((n) => n.isSwitchable).length,
    [nodes],
  );

  return (
    <div className="app-shell">
      <TopBar store={store} presets={PRESET_CATALOG} onOpenExport={handleOpenExport} />

      <main className="workspace">
        <ToolPalette
          tool={tool}
          onSelectTool={setTool}
          lines={project.lines}
          activeLineId={activeLineId}
          onSelectLine={setActiveLineId}
          levels={project.levels}
          activeLevelId={activeLevelId}
          styleConfig={project.style}
          trackStyle={trackStyle}
          onChangeTrackStyle={setTrackStyle}
          trackStructure={trackStructure}
          onChangeTrackStructure={setTrackStructure}
          rampToLevelId={rampToLevelId}
          onChangeRampToLevelId={setRampToLevelId}
          doubleTrackSpacing={doubleTrackSpacing}
          onChangeDoubleTrackSpacing={setDoubleTrackSpacing}
          doubleTrackSide={doubleTrackSide}
          onToggleDoubleTrackSide={() =>
            setDoubleTrackSide((s) => (s === 'right' ? 'left' : 'right'))
          }
          diagFirst={diagFirst}
          onToggleDiagFirst={() => setDiagFirst((v) => !v)}
          stampCatalog={STAMP_CATALOG}
          activeStampId={activeStampId}
          onSelectStampId={setActiveStampId}
          stampRotation={stampRotation}
          onRotateStamp={() => setStampRotation((r) => (r + 1) % 8)}
          stampFlipped={stampFlipped}
          onFlipStamp={() => setStampFlipped((v) => !v)}
          facilityKind={facilityKind}
          onSelectFacilityKind={setFacilityKind}
          facilityRotation={facilityRotation}
          onRotateFacility={() => setFacilityRotation((r) => ((r + 1) % 8) as Dir8)}
        />

        <CanvasViewport
          store={store}
          tool={tool}
          activeLevelId={activeLevelId}
          onSelectLevel={setActiveLevelId}
          levelViewMode={levelViewMode}
          onChangeLevelViewMode={setLevelViewMode}
          activeLineId={activeLineId}
          trackStyle={trackStyle}
          trackStructure={trackStructure}
          rampToLevelId={rampToLevelId}
          doubleTrackSpacing={doubleTrackSpacing}
          doubleTrackSide={doubleTrackSide}
          diagFirst={diagFirst}
          facilityKind={facilityKind}
          facilityRotation={facilityRotation}
          stampBuilder={stampBuilder}
          viewport={viewport}
          onViewportChange={setViewport}
          onHoverCoordChange={handleHoverCoordChange}
          onInspectNode={() => setInspectorTab('inspect')}
        />

        <InspectorPanel
          store={store}
          tab={inspectorTab}
          onChangeTab={setInspectorTab}
          activeLevelId={activeLevelId}
          onSelectLevel={setActiveLevelId}
          onOpenStationSplit={handleOpenStationSplit}
          onOpenExportForZone={() => handleOpenExport()}
        />
      </main>

      <StatusBar
        hoverGrid={hoverInfo.pt}
        altHalfGrid={hoverInfo.alt}
        activeLevel={activeLevel}
        zoom={viewport.zoom}
        segmentCount={project.segments.length}
        switchableCount={switchableCount}
        platformCount={project.platforms.length}
      />

      {splitZone && (
        <StationSplitModal
          zone={splitZone}
          project={project}
          nodes={nodes}
          onClose={() => setSplitZoneId(null)}
          onFocusFloor={handleFocusFloorFromSplit}
          onExportFloor={() => handleOpenExport()}
          onExportAllFloors={() => handleOpenExport()}
        />
      )}
    </div>
  );
};

export default App;
