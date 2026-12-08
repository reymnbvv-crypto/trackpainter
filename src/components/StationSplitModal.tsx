import React, { useEffect, useMemo, useRef } from 'react';
import { Download, Layers, Navigation, X } from 'lucide-react';
import { getCrossLevelBadgesForLevel, getLevelsInStationZone } from '../engine/crossings';
import { gridToWorld } from '../engine/geometry';
import { renderCanvas } from '../engine/renderer';
import {
  DEFAULT_CELL_PX,
  type ComputedNode,
  type ElevationLevel,
  type ProjectData,
  type StationZone,
} from '../types/track';

interface StationSplitModalProps {
  zone: StationZone;
  project: ProjectData;
  nodes: Map<string, ComputedNode>;
  onClose: () => void;
  onFocusFloor: (levelId: string, zone: StationZone) => void;
  onExportFloor: (zoneId: string, levelId: string) => void;
  onExportAllFloors: (zoneId: string) => void;
}

interface FloorCardCanvasProps {
  zone: StationZone;
  level: ElevationLevel;
  project: ProjectData;
  nodes: Map<string, ComputedNode>;
}

const FloorCardCanvas: React.FC<FloorCardCanvasProps> = ({ zone, level, project, nodes }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = canvas.clientWidth || 780;
    const height = canvas.clientHeight || 220;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 計算車站區域世界範圍並加上充足留白，確保斜向進站箭頭與跨層標籤完整顯示
    const p1 = gridToWorld({ x: zone.x1, y: zone.y1 }, DEFAULT_CELL_PX);
    const p2 = gridToWorld({ x: zone.x2, y: zone.y2 }, DEFAULT_CELL_PX);
    const padWorld = DEFAULT_CELL_PX * 2.1;
    const minX = Math.min(p1.wx, p2.wx) - padWorld;
    const maxX = Math.max(p1.wx, p2.wx) + padWorld;
    const minY = Math.min(p1.wy, p2.wy) - padWorld;
    const maxY = Math.max(p1.wy, p2.wy) + padWorld;
    const worldW = Math.max(DEFAULT_CELL_PX * 4, maxX - minX);
    const worldH = Math.max(DEFAULT_CELL_PX * 3, maxY - minY);

    const zoom = Math.min(width / worldW, height / worldH);
    const offsetX = (width - worldW * zoom) / 2 - minX * zoom;
    const offsetY = (height - worldH * zoom) / 2 - minY * zoom;

    ctx.save();
    ctx.scale(dpr, dpr);
    renderCanvas(ctx, {
      project,
      nodes,
      activeLevelId: level.id,
      levelViewMode: 'solo',
      selection: { type: 'none', id: null },
      viewport: { offsetX, offsetY, zoom },
      width,
      height,
      isExport: true,
      onlyLevelId: level.id,
      clipZone: zone,
    });
    ctx.restore();
  }, [zone, level, project, nodes]);

  return <canvas ref={canvasRef} className="split-floor-canvas" />;
};

export const StationSplitModal: React.FC<StationSplitModalProps> = ({
  zone,
  project,
  nodes,
  onClose,
  onFocusFloor,
  onExportFloor,
  onExportAllFloors,
}) => {
  const floors = useMemo(
    () =>
      getLevelsInStationZone(
        zone,
        project.levels,
        project.segments,
        project.platforms,
        project.facilities,
      ),
    [zone, project.levels, project.segments, project.platforms, project.facilities],
  );

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${zone.name} 分層展開檢視`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <div>
            <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Layers size={17} />
              <span>{zone.name} — 車站分層展開檢視</span>
              {zone.subtitle && (
                <span className="badge-pill" style={{ fontWeight: 500 }}>
                  {zone.subtitle}
                </span>
              )}
            </h2>
            <p className="helper-note" style={{ marginTop: 2 }}>
              依高程由上至下展開站內各樓層，跨層聯絡軌與垂直動線皆自動附帶樓層接續標示。
            </p>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} title="關閉視窗">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {floors.length === 0 ? (
            <p className="helper-note" style={{ textAlign: 'center', padding: '28px 0' }}>
              此車站區域內目前尚無軌道或月台內容，請先於站區內繪製軌道或月台。
            </p>
          ) : (
            <div className="split-floors-grid">
              {floors.map((lv) => {
                const badges = getCrossLevelBadgesForLevel(
                  project.segments,
                  project.levels,
                  lv.id,
                  zone,
                );
                return (
                  <div key={lv.id} className="split-floor-card">
                    <div className="split-floor-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="level-dot" style={{ background: lv.badgeColor }} />
                        <strong>{lv.name}</strong>
                        <span className="badge-pill">高程 Z={lv.elevation}</span>
                        {badges.length > 0 && (
                          <span className="badge-pill badge-pill-accent">
                            跨層銜接 {badges.length} 處
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onFocusFloor(lv.id, zone)}
                        >
                          <Navigation size={12} />
                          <span>切換至此層編輯</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => onExportFloor(zone.id, lv.id)}
                        >
                          <Download size={12} />
                          <span>匯出此層圖片</span>
                        </button>
                      </div>
                    </div>
                    <div className="split-floor-canvas-wrap">
                      <FloorCardCanvas
                        zone={zone}
                        level={lv}
                        project={project}
                        nodes={nodes}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            關閉
          </button>
          {floors.length > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onExportAllFloors(zone.id)}
            >
              <Download size={14} />
              <span>前往單車站・單層匯出設定</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
