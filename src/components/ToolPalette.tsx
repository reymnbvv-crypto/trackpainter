import React from 'react';
import {
  Building2,
  Eraser,
  FlipHorizontal2,
  GitFork,
  Hexagon,
  MapPin,
  Minus,
  MousePointer2,
  Equal,
  RotateCw,
  Square,
  SquareDashed,
  Stamp,
} from 'lucide-react';
import { resolveLineColor, resolveTheme } from '../data/themes';
import type {
  Dir8,
  DoubleTrackSide,
  ElevationLevel,
  FacilityKind,
  RailLine,
  StyleConfig,
  ToolMode,
  TrackStructure,
  TrackStyle,
} from '../types/track';

export interface StampCatalogItem {
  id: string;
  name: string;
  hint: string;
}

interface ToolPaletteProps {
  tool: ToolMode;
  onSelectTool: (tool: ToolMode) => void;
  lines: RailLine[];
  activeLineId: string;
  onSelectLine: (id: string) => void;
  levels: ElevationLevel[];
  activeLevelId: string;
  styleConfig: StyleConfig;
  trackStyle: TrackStyle;
  onChangeTrackStyle: (s: TrackStyle) => void;
  trackStructure: TrackStructure;
  onChangeTrackStructure: (s: TrackStructure) => void;
  rampToLevelId: string;
  onChangeRampToLevelId: (id: string) => void;
  doubleTrackSpacing: number;
  onChangeDoubleTrackSpacing: (v: number) => void;
  doubleTrackSide: DoubleTrackSide;
  onToggleDoubleTrackSide: () => void;
  diagFirst: boolean;
  onToggleDiagFirst: () => void;
  stampCatalog: StampCatalogItem[];
  activeStampId: string;
  onSelectStampId: (id: string) => void;
  stampRotation: number;
  onRotateStamp: () => void;
  stampFlipped: boolean;
  onFlipStamp: () => void;
  facilityKind: FacilityKind;
  onSelectFacilityKind: (kind: FacilityKind) => void;
  facilityRotation: Dir8;
  onRotateFacility: () => void;
}

const FACILITY_ITEMS: { kind: FacilityKind; label: string }[] = [
  { kind: 'stairs', label: '樓梯（跨層）' },
  { kind: 'escalator', label: '電扶梯（跨層）' },
  { kind: 'elevator', label: '電梯 EV' },
  { kind: 'signal', label: '號誌機' },
  { kind: 'stop-marker', label: '停車位置目標' },
  { kind: 'level-crossing', label: '平交道' },
  { kind: 'station-building', label: '站房 / 剪票口' },
  { kind: 'label', label: '自由文字標註' },
];

export const ToolPalette: React.FC<ToolPaletteProps> = ({
  tool,
  onSelectTool,
  lines,
  activeLineId,
  onSelectLine,
  levels,
  activeLevelId,
  styleConfig,
  trackStyle,
  onChangeTrackStyle,
  trackStructure,
  onChangeTrackStructure,
  rampToLevelId,
  onChangeRampToLevelId,
  doubleTrackSpacing,
  onChangeDoubleTrackSpacing,
  doubleTrackSide,
  onToggleDoubleTrackSide,
  diagFirst,
  onToggleDiagFirst,
  stampCatalog,
  activeStampId,
  onSelectStampId,
  stampRotation,
  onRotateStamp,
  stampFlipped,
  onFlipStamp,
  facilityKind,
  onSelectFacilityKind,
  facilityRotation,
  onRotateFacility,
}) => {
  const theme = resolveTheme(styleConfig);

  const tools: { id: ToolMode; label: string; kbd: string; icon: React.ReactNode }[] = [
    { id: 'select', label: '選取與調適', kbd: 'V', icon: <MousePointer2 size={15} /> },
    { id: 'switch', label: '道岔進路切換', kbd: 'S', icon: <GitFork size={15} /> },
    { id: 'track-single', label: '單線軌道', kbd: '1', icon: <Minus size={15} /> },
    { id: 'track-double', label: '雙線軌道（等距）', kbd: '2', icon: <Equal size={15} /> },
    { id: 'stamp', label: '道岔與渡線印章', kbd: '3', icon: <Stamp size={15} /> },
    { id: 'platform-rect', label: '矩形框繪月台', kbd: '4', icon: <Square size={15} /> },
    { id: 'platform-poly', label: '多邊形區域月台', kbd: '5', icon: <Hexagon size={15} /> },
    { id: 'station-zone', label: '劃定車站區域', kbd: '6', icon: <SquareDashed size={15} /> },
    { id: 'facility', label: '站務與號誌標註', kbd: '7', icon: <MapPin size={15} /> },
    { id: 'eraser', label: '橡皮擦', kbd: 'E', icon: <Eraser size={15} /> },
  ];

  const isTrackTool = tool === 'track-single' || tool === 'track-double' || tool === 'stamp';
  const otherLevels = levels.filter((l) => l.id !== activeLevelId);

  return (
    <aside className="left-rail" aria-label="繪圖工具列">
      <div className="rail-section">
        <div className="rail-heading">繪製與操作工具</div>
        <div className="tool-grid">
          {tools.map((item) => (
            <button
              key={item.id}
              id={`tool-${item.id}`}
              type="button"
              className={`tool-btn ${tool === item.id ? 'active' : ''}`}
              onClick={() => onSelectTool(item.id)}
            >
              <span className="tool-btn-left">
                {item.icon}
                <span>{item.label}</span>
              </span>
              <span className="kbd-hint">{item.kbd}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 雙線軌道專屬控制 */}
      {tool === 'track-double' && (
        <div className="rail-section">
          <div className="rail-heading">
            <span>雙線等距設定</span>
            <span className="badge-pill badge-pill-accent">斜向自動定型</span>
          </div>
          <div className="field-group" style={{ marginBottom: 8 }}>
            <span className="field-label">雙線間距（格）</span>
            <div className="option-grid">
              {[0.5, 1, 1.5, 2].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={`chip-btn ${doubleTrackSpacing === sp ? 'active' : ''}`}
                  onClick={() => onChangeDoubleTrackSpacing(sp)}
                >
                  {sp} 格
                </button>
              ))}
            </div>
          </div>
          <div className="option-grid">
            <button type="button" className="chip-btn" onClick={onToggleDoubleTrackSide}>
              偏移：{doubleTrackSide === 'right' ? '右側' : '左側'} (F)
            </button>
            <button type="button" className="chip-btn" onClick={onToggleDiagFirst}>
              折彎：{diagFirst ? '先斜' : '先直'} (Q)
            </button>
          </div>
        </div>
      )}

      {/* 單線軌道專屬控制 */}
      {tool === 'track-single' && (
        <div className="rail-section">
          <div className="rail-heading">單線折彎順序</div>
          <button
            type="button"
            className="chip-btn"
            style={{ width: '100%' }}
            onClick={onToggleDiagFirst}
          >
            折彎模式：{diagFirst ? '先 45° 斜線後直向' : '先直向後 45° 斜線'} (Q)
          </button>
        </div>
      )}

      {/* 道岔印章選項 */}
      {tool === 'stamp' && (
        <div className="rail-section">
          <div className="rail-heading">
            <span>預製道岔與渡線</span>
            <span className="kbd-hint">{stampRotation * 45}°</span>
          </div>
          <div className="option-grid-1" style={{ marginBottom: 8 }}>
            {stampCatalog.map((st) => (
              <button
                key={st.id}
                type="button"
                className={`chip-btn ${activeStampId === st.id ? 'active' : ''}`}
                style={{ justifyContent: 'space-between' }}
                onClick={() => onSelectStampId(st.id)}
              >
                <span>{st.name}</span>
                <span style={{ fontSize: 10.5, color: 'var(--ui-text-muted)' }}>{st.hint}</span>
              </button>
            ))}
          </div>
          <div className="option-grid">
            <button type="button" className="chip-btn" onClick={onRotateStamp}>
              <RotateCw size={13} />
              <span>旋轉 (R)</span>
            </button>
            <button
              type="button"
              className={`chip-btn ${stampFlipped ? 'active' : ''}`}
              onClick={onFlipStamp}
            >
              <FlipHorizontal2 size={13} />
              <span>鏡像 (F)</span>
            </button>
          </div>
        </div>
      )}

      {/* 軌道繪製共用選項：路線色、線型、立體結構 */}
      {isTrackTool && (
        <div className="rail-section">
          <div className="rail-heading">軌道路線與結構</div>

          <div className="field-group" style={{ marginBottom: 10 }}>
            <span className="field-label">使用路線</span>
            <div className="option-grid-1">
              {lines.map((line) => (
                <button
                  key={line.id}
                  type="button"
                  className={`line-swatch-item ${activeLineId === line.id ? 'active' : ''}`}
                  onClick={() => onSelectLine(line.id)}
                >
                  <span
                    className="swatch-bar"
                    style={{ background: resolveLineColor(line, theme) }}
                  />
                  <span>{line.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field-group" style={{ marginBottom: 10 }}>
            <span className="field-label">軌道樣式</span>
            <div className="option-grid">
              {(
                [
                  ['solid', '實線'],
                  ['dashed', '虛線 / 計畫'],
                  ['dual-gauge', '雙軌距套軌'],
                  ['electrified', '電氣化'],
                ] as [TrackStyle, string][]
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  className={`chip-btn ${trackStyle === val ? 'active' : ''}`}
                  onClick={() => onChangeTrackStyle(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">結構／高程型態</span>
            <div className="option-grid">
              {(
                [
                  ['normal', '一般軌道'],
                  ['bridge', '高架橋梁'],
                  ['tunnel', '隧道段'],
                  ['ramp', '跨層斜坡'],
                ] as [TrackStructure, string][]
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  className={`chip-btn ${trackStructure === val ? 'active' : ''}`}
                  onClick={() => onChangeTrackStructure(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {trackStructure === 'ramp' && otherLevels.length > 0 && (
            <div className="field-group" style={{ marginTop: 8 }}>
              <span className="field-label">斜坡終點銜接樓層</span>
              <select
                className="input-select"
                value={rampToLevelId}
                onChange={(e) => onChangeRampToLevelId(e.target.value)}
              >
                {otherLevels.map((lv) => (
                  <option key={lv.id} value={lv.id}>
                    銜接至 {lv.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* 站務與號誌標註工具選項 */}
      {tool === 'facility' && (
        <div className="rail-section">
          <div className="rail-heading">
            <span>選擇標註元件</span>
            <span className="kbd-hint">{facilityRotation * 45}°</span>
          </div>
          <div className="option-grid-1" style={{ marginBottom: 8 }}>
            {FACILITY_ITEMS.map((item) => (
              <button
                key={item.kind}
                type="button"
                className={`chip-btn ${facilityKind === item.kind ? 'active' : ''}`}
                style={{ justifyContent: 'flex-start' }}
                onClick={() => onSelectFacilityKind(item.kind)}
              >
                <Building2 size={13} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <button type="button" className="chip-btn" style={{ width: '100%' }} onClick={onRotateFacility}>
            <RotateCw size={13} />
            <span>旋轉元件方向 (R)</span>
          </button>
        </div>
      )}
    </aside>
  );
};
