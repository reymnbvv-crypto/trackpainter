import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileCode2, FileImage, Layers, X } from 'lucide-react';
import { getLevelsInStationZone } from '../engine/crossings';
import {
  buildExportSvgString,
  renderExportToCanvas,
  triggerFileDownload,
  type ExportConfig,
} from '../engine/exporter';
import type { ComputedNode, ProjectData } from '../types/track';

interface ExportModalProps {
  project: ProjectData;
  nodes: Map<string, ComputedNode>;
  initialZoneId?: string;
  initialLevelId?: string;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  project,
  nodes,
  initialZoneId,
  initialLevelId,
  onClose,
}) => {
  const hasZones = project.stationZones.length > 0;
  const defaultZoneId = initialZoneId || project.stationZones[0]?.id;

  const [mode, setMode] = useState<'full' | 'station-floor'>(
    initialZoneId && hasZones ? 'station-floor' : 'full',
  );
  const [zoneId, setZoneId] = useState<string>(defaultZoneId ?? '');
  const [format, setFormat] = useState<'svg' | 'png'>('png');
  const [scale, setScale] = useState<1 | 2 | 4>(2);
  const [includeHeader, setIncludeHeader] = useState(true);
  const [includeLegend, setIncludeLegend] = useState(true);
  const [transparentBg, setTransparentBg] = useState(false);
  const [showSwitchGaps, setShowSwitchGaps] = useState(project.style.showSwitchGaps);

  const selectedZone = useMemo(
    () => project.stationZones.find((z) => z.id === zoneId),
    [project.stationZones, zoneId],
  );

  const zoneFloors = useMemo(() => {
    if (!selectedZone) return [];
    return getLevelsInStationZone(
      selectedZone,
      project.levels,
      project.segments,
      project.platforms,
      project.facilities,
    );
  }, [selectedZone, project]);

  const [levelIdRaw, setLevelId] = useState<string>(
    initialLevelId || zoneFloors[0]?.id || project.levels[0]?.id || 'L-1F',
  );

  const levelId = useMemo(() => {
    if (mode === 'station-floor' && zoneFloors.length > 0) {
      if (zoneFloors.some((l) => l.id === levelIdRaw)) return levelIdRaw;
      return zoneFloors[0].id;
    }
    return levelIdRaw;
  }, [mode, zoneFloors, levelIdRaw]);

  const exportConfig: ExportConfig = useMemo(
    () => ({
      mode,
      format,
      scale,
      zoneId: mode === 'station-floor' ? zoneId : undefined,
      levelId: mode === 'station-floor' ? levelId : undefined,
      includeHeader,
      includeLegend,
      transparentBg,
      showSwitchGaps,
    }),
    [mode, format, scale, zoneId, levelId, includeHeader, includeLegend, transparentBg, showSwitchGaps],
  );

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    renderExportToCanvas(canvas, project, nodes, { ...exportConfig, scale: 1 });
  }, [project, nodes, exportConfig]);

  const downloadSingle = (cfg: ExportConfig, filenameBase: string) => {
    if (cfg.format === 'svg') {
      const svg = buildExportSvgString(project, nodes, cfg);
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      triggerFileDownload(blob, `${filenameBase}.svg`);
    } else {
      const offscreen = document.createElement('canvas');
      renderExportToCanvas(offscreen, project, nodes, cfg);
      offscreen.toBlob((blob) => {
        if (blob) triggerFileDownload(blob, `${filenameBase}.png`);
      }, 'image/png');
    }
  };

  const handleDownloadCurrent = () => {
    if (mode === 'station-floor' && selectedZone) {
      const lv = project.levels.find((l) => l.id === levelId);
      const base = `${selectedZone.name}_${lv?.shortName ?? 'layer'}`;
      downloadSingle(exportConfig, base);
    } else {
      downloadSingle(exportConfig, project.title || 'trackpainter');
    }
  };

  const handleBatchDownloadStationFloors = () => {
    if (!selectedZone || zoneFloors.length === 0) return;
    zoneFloors.forEach((lv, index) => {
      window.setTimeout(() => {
        downloadSingle(
          {
            ...exportConfig,
            mode: 'station-floor',
            zoneId: selectedZone.id,
            levelId: lv.id,
          },
          `${selectedZone.name}_${lv.shortName}`,
        );
      }, index * 220);
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="匯出鐵道配線圖"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <div>
            <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Download size={16} />
              <span>匯出配線圖（SVG 向量 / 高解析 PNG）</span>
            </h2>
            <p className="helper-note" style={{ marginTop: 2 }}>
              支援全路線輸出，以及針對指定車站區域進行「單車站・單層」裁切或一鍵批次匯出各樓層。
            </p>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} title="關閉">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 16 }}>
            {/* 左側匯出選項 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field-group">
                <span className="field-label">匯出範圍</span>
                <div className="option-grid">
                  <button
                    type="button"
                    className={`chip-btn ${mode === 'full' ? 'active' : ''}`}
                    onClick={() => setMode('full')}
                  >
                    全圖輸出
                  </button>
                  <button
                    type="button"
                    className={`chip-btn ${mode === 'station-floor' ? 'active' : ''}`}
                    disabled={!hasZones}
                    title={hasZones ? '選擇指定車站與單一樓層裁切輸出' : '請先使用「劃定車站區域」框選車站'}
                    onClick={() => setMode('station-floor')}
                  >
                    單車站・單層
                  </button>
                </div>
              </div>

              {mode === 'station-floor' && hasZones && (
                <>
                  <div className="field-group">
                    <span className="field-label">選擇車站區域</span>
                    <select
                      className="input-select"
                      value={zoneId}
                      onChange={(e) => setZoneId(e.target.value)}
                    >
                      {project.stationZones.map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field-group">
                    <span className="field-label">選擇輸出樓層（站內含 {zoneFloors.length} 層）</span>
                    <div className="option-grid-1">
                      {zoneFloors.map((lv) => (
                        <button
                          key={lv.id}
                          type="button"
                          className={`chip-btn ${levelId === lv.id ? 'active' : ''}`}
                          style={{ justifyContent: 'flex-start' }}
                          onClick={() => setLevelId(lv.id)}
                        >
                          <span className="level-dot" style={{ background: lv.badgeColor }} />
                          <span>{lv.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="field-group">
                <span className="field-label">檔案格式</span>
                <div className="option-grid">
                  <button
                    type="button"
                    className={`chip-btn ${format === 'png' ? 'active' : ''}`}
                    onClick={() => setFormat('png')}
                  >
                    <FileImage size={13} />
                    <span>PNG 圖片</span>
                  </button>
                  <button
                    type="button"
                    className={`chip-btn ${format === 'svg' ? 'active' : ''}`}
                    onClick={() => setFormat('svg')}
                  >
                    <FileCode2 size={13} />
                    <span>SVG 向量</span>
                  </button>
                </div>
              </div>

              {format === 'png' && (
                <div className="field-group">
                  <span className="field-label">PNG 解析度倍率</span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                    {([1, 2, 4] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        className={`chip-btn ${scale === sc ? 'active' : ''}`}
                        onClick={() => setScale(sc)}
                      >
                        {sc}x
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="inspector-card" style={{ gap: 8 }}>
                <label className="checkbox-row">
                  <span>包含標題與樓層標頭</span>
                  <input
                    type="checkbox"
                    checked={includeHeader}
                    onChange={(e) => setIncludeHeader(e.target.checked)}
                  />
                </label>
                <label className="checkbox-row">
                  <span>包含底部路線圖例</span>
                  <input
                    type="checkbox"
                    checked={includeLegend}
                    onChange={(e) => setIncludeLegend(e.target.checked)}
                  />
                </label>
                <label className="checkbox-row">
                  <span>保留道岔缺口開通狀態</span>
                  <input
                    type="checkbox"
                    checked={showSwitchGaps}
                    onChange={(e) => setShowSwitchGaps(e.target.checked)}
                  />
                </label>
                <label className="checkbox-row">
                  <span>透明背景</span>
                  <input
                    type="checkbox"
                    checked={transparentBg}
                    onChange={(e) => setTransparentBg(e.target.checked)}
                  />
                </label>
              </div>
            </div>

            {/* 右側即時輸出預覽 */}
            <div
              style={{
                border: '1px solid var(--ui-border)',
                borderRadius: 8,
                background: 'repeating-conic-gradient(#e5e7eb 0% 25%, #f8fafc 0% 50%) 50% / 16px 16px',
                padding: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'auto',
                minHeight: 340,
              }}
            >
              <canvas
                ref={previewCanvasRef}
                style={{
                  maxWidth: '100%',
                  maxHeight: 420,
                  boxShadow: 'var(--shadow-md)',
                  borderRadius: 4,
                }}
              />
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          {mode === 'station-floor' && selectedZone && zoneFloors.length > 1 && (
            <button
              type="button"
              className="btn"
              onClick={handleBatchDownloadStationFloors}
            >
              <Layers size={14} />
              <span>批次匯出此站全部 {zoneFloors.length} 層</span>
            </button>
          )}
          <button
            id="btn-confirm-export"
            type="button"
            className="btn btn-primary"
            onClick={handleDownloadCurrent}
          >
            <Download size={14} />
            <span>下載 {format.toUpperCase()}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
