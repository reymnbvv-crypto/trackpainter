import React from 'react';
import { UNITS_PER_CELL, type ElevationLevel, type GridPoint } from '../types/track';

interface StatusBarProps {
  hoverGrid: GridPoint | null;
  altHalfGrid: boolean;
  activeLevel: ElevationLevel | undefined;
  zoom: number;
  segmentCount: number;
  switchableCount: number;
  platformCount: number;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  hoverGrid,
  altHalfGrid,
  activeLevel,
  zoom,
  segmentCount,
  switchableCount,
  platformCount,
}) => {
  const gx = hoverGrid ? (hoverGrid.x / UNITS_PER_CELL).toFixed(2).replace(/\.00$/, '.0') : '--';
  const gy = hoverGrid ? (hoverGrid.y / UNITS_PER_CELL).toFixed(2).replace(/\.00$/, '.0') : '--';

  return (
    <footer className="statusbar">
      <div className="status-group">
        <span className="status-mono">
          格點 ({gx}, {gy})
        </span>
        <span className={`snap-badge ${altHalfGrid ? 'half' : ''}`}>
          {altHalfGrid ? '吸附：0.5 格 (Alt)' : '吸附：1.0 格（按住 Alt 切 0.5 格）'}
        </span>
        {activeLevel && <span>繪製層：{activeLevel.name}</span>}
      </div>

      <div className="status-group">
        <span>
          軌道 {segmentCount} 段 · 道岔 {switchableCount} 處 · 月台 {platformCount} 座
        </span>
        <span className="status-mono">縮放 {Math.round(zoom * 100)}%</span>
        <span>右鍵／中鍵／空白鍵拖曳平移（拉線時右鍵取消）</span>
      </div>
    </footer>
  );
};
