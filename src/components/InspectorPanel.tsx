import React, { useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Plus,
  RotateCcw,
  SplitSquareVertical,
  Trash2,
} from 'lucide-react';
import { THEME_PRESETS } from '../data/themes';
import { getLevelsInStationZone } from '../engine/crossings';
import { JUNCTION_KIND_LABELS } from '../engine/topology';
import type { EditorStore } from '../store/useEditorStore';
import type {
  Dir8,
  EndCapType,
  JunctionKind,
  StationZone,
  TrackStructure,
  TrackStyle,
} from '../types/track';

export type InspectorTab = 'inspect' | 'levels' | 'zones' | 'style';

interface InspectorPanelProps {
  store: EditorStore;
  tab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  activeLevelId: string;
  onSelectLevel: (id: string) => void;
  onOpenStationSplit: (zone: StationZone) => void;
  onOpenExportForZone: (zoneId: string) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  store,
  tab,
  onChangeTab,
  activeLevelId,
  onSelectLevel,
  onOpenStationSplit,
  onOpenExportForZone,
}) => {
  const { project, nodes, selection } = store;

  // 新增樓層與新增路線表單狀態
  const [newLevelName, setNewLevelName] = useState('');
  const [newLevelShort, setNewLevelShort] = useState('');
  const [newLevelElev, setNewLevelElev] = useState(3);
  const [newLineName, setNewLineName] = useState('');
  const [newLineColor, setNewLineColor] = useState('#0D9488');

  const selectedNode = selection.type === 'node' && selection.id ? nodes.get(selection.id) : undefined;
  const selectedSegment =
    selection.type === 'segment' && selection.id
      ? project.segments.find((s) => s.id === selection.id)
      : undefined;
  const selectedPlatform =
    selection.type === 'platform' && selection.id
      ? project.platforms.find((p) => p.id === selection.id)
      : undefined;
  const selectedZone =
    selection.type === 'zone' && selection.id
      ? project.stationZones.find((z) => z.id === selection.id)
      : undefined;
  const selectedFacility =
    selection.type === 'facility' && selection.id
      ? project.facilities.find((f) => f.id === selection.id)
      : undefined;

  const levelsDesc = [...project.levels].sort((a, b) => b.elevation - a.elevation);

  const handleAddLevel = () => {
    const shortName = newLevelShort.trim() || (newLevelElev >= 0 ? `${newLevelElev + 1}F` : `B${Math.abs(newLevelElev)}`);
    const name = newLevelName.trim() || `${shortName} 層`;
    const id = store.addLevel({
      name,
      shortName,
      elevation: newLevelElev,
      visible: true,
      badgeColor: newLevelElev >= 0 ? '#EA580C' : '#4F46E5',
    });
    onSelectLevel(id);
    setNewLevelName('');
    setNewLevelShort('');
  };

  const handleAddLine = () => {
    const name = newLineName.trim();
    if (!name) return;
    store.addLine({ name, color: newLineColor, width: 4 });
    setNewLineName('');
  };

  return (
    <aside className="right-rail" aria-label="屬性與管理面板">
      <div className="right-tabs" role="tablist">
        {(
          [
            ['inspect', '屬性'],
            ['levels', '樓層'],
            ['zones', '站區'],
            ['style', '風格'],
          ] as [InspectorTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`right-tab-btn ${tab === id ? 'active' : ''}`}
            onClick={() => onChangeTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="inspector-body">
        {/* ================= 頁籤 1：物件屬性與道岔調適 ================= */}
        {tab === 'inspect' && (
          <>
            {selectedNode && (
              <div className="inspector-card">
                <h2 className="card-title">
                  <span>交會節點與道岔調適</span>
                  <span className="badge-pill badge-pill-accent">
                    {selectedNode.rays.length} 向交會
                  </span>
                </h2>

                <div className="field-group">
                  <span className="field-label">目前判定型態</span>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>
                    {JUNCTION_KIND_LABELS[selectedNode.effectiveKind]}
                  </div>
                  {selectedNode.effectiveKind !== selectedNode.naturalKind && (
                    <p className="helper-note">
                      系統預設：{JUNCTION_KIND_LABELS[selectedNode.naturalKind]}（已手動覆寫）
                    </p>
                  )}
                </div>

                {/* 道岔模式調適（例如：45° 交叉切為單式／複式交分，或將單開道岔設為無道岔） */}
                {selectedNode.allowedModes.length > 1 && (
                  <div className="field-group">
                    <span className="field-label">調適道岔形式</span>
                    <div className="option-grid-1">
                      {selectedNode.allowedModes.map((mode: JunctionKind) => (
                        <button
                          key={mode}
                          type="button"
                          className={`chip-btn ${selectedNode.effectiveKind === mode ? 'active' : ''}`}
                          style={{ justifyContent: 'flex-start' }}
                          onClick={() =>
                            store.updateNodeOverride(selectedNode.key, {
                              mode,
                              stateIndex: 0,
                            })
                          }
                        >
                          {JUNCTION_KIND_LABELS[mode]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 道岔開通進路切換（含單開、Y型、三開、單式交分、複式交分 4 種進路） */}
                {selectedNode.isSwitchable && (
                  <div className="field-group">
                    <div className="field-label">
                      <span>道岔開通進路（缺口開通法）</span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => store.cycleNodeSwitch(selectedNode.key)}
                      >
                        <GitBranch size={12} />
                        <span>下一進路</span>
                      </button>
                    </div>
                    <div className="option-grid-1">
                      {selectedNode.switchStates.map((st, idx) => (
                        <button
                          key={st.label}
                          type="button"
                          className={`chip-btn ${selectedNode.activeStateIndex === idx ? 'active' : ''}`}
                          style={{ justifyContent: 'flex-start' }}
                          onClick={() =>
                            store.updateNodeOverride(selectedNode.key, { stateIndex: idx })
                          }
                        >
                          <span>
                            {idx + 1}. {st.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="field-group">
                  <label className="field-label" htmlFor="node-label-input">
                    道岔編號標籤（選填）
                  </label>
                  <input
                    id="node-label-input"
                    className="input-text"
                    type="text"
                    placeholder="例如：11A、21D"
                    value={selectedNode.label ?? ''}
                    onChange={(e) =>
                      store.updateNodeOverride(selectedNode.key, {
                        label: e.target.value || undefined,
                      })
                    }
                  />
                </div>
              </div>
            )}

            {selectedSegment && (
              <div className="inspector-card">
                <h2 className="card-title">
                  <span>軌道線段屬性</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => store.deleteSegment(selectedSegment.id)}
                  >
                    <Trash2 size={12} />
                    <span>刪除</span>
                  </button>
                </h2>

                <div className="field-group">
                  <span className="field-label">所屬樓層</span>
                  <select
                    className="input-select"
                    value={selectedSegment.levelId}
                    onChange={(e) =>
                      store.updateSegment(selectedSegment.id, { levelId: e.target.value })
                    }
                  >
                    {levelsDesc.map((lv) => (
                      <option key={lv.id} value={lv.id}>
                        {lv.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <span className="field-label">所屬路線</span>
                  <select
                    className="input-select"
                    value={selectedSegment.lineId}
                    onChange={(e) =>
                      store.updateSegment(selectedSegment.id, { lineId: e.target.value })
                    }
                  >
                    {project.lines.map((ln) => (
                      <option key={ln.id} value={ln.id}>
                        {ln.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <span className="field-label">軌道樣式</span>
                  <div className="option-grid">
                    {(
                      [
                        ['solid', '實線'],
                        ['dashed', '虛線'],
                        ['dual-gauge', '雙軌距套軌'],
                        ['electrified', '電氣化'],
                      ] as [TrackStyle, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        className={`chip-btn ${selectedSegment.style === val ? 'active' : ''}`}
                        onClick={() => store.updateSegment(selectedSegment.id, { style: val })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-group">
                  <span className="field-label">立體結構</span>
                  <div className="option-grid">
                    {(
                      [
                        ['normal', '一般'],
                        ['bridge', '高架橋梁'],
                        ['tunnel', '隧道段'],
                        ['ramp', '跨層斜坡'],
                      ] as [TrackStructure, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        className={`chip-btn ${selectedSegment.structure === val ? 'active' : ''}`}
                        onClick={() =>
                          store.updateSegment(selectedSegment.id, {
                            structure: val,
                            rampToLevelId:
                              val === 'ramp'
                                ? selectedSegment.rampToLevelId ||
                                  project.levels.find((l) => l.id !== selectedSegment.levelId)?.id
                                : undefined,
                          })
                        }
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedSegment.structure === 'ramp' && (
                  <div className="field-group">
                    <span className="field-label">斜坡終點銜接目標層</span>
                    <select
                      className="input-select"
                      value={selectedSegment.rampToLevelId ?? ''}
                      onChange={(e) =>
                        store.updateSegment(selectedSegment.id, {
                          rampToLevelId: e.target.value || undefined,
                        })
                      }
                    >
                      {project.levels
                        .filter((l) => l.id !== selectedSegment.levelId)
                        .map((lv) => (
                          <option key={lv.id} value={lv.id}>
                            {lv.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="field-group">
                  <span className="field-label">軌道名稱標籤</span>
                  <input
                    className="input-text"
                    type="text"
                    placeholder="例如：上行本線、待避線"
                    value={selectedSegment.label ?? ''}
                    onChange={(e) =>
                      store.updateSegment(selectedSegment.id, {
                        label: e.target.value || undefined,
                      })
                    }
                  />
                </div>

                <div className="option-grid">
                  <div className="field-group">
                    <span className="field-label">起點端點</span>
                    <select
                      className="input-select"
                      value={selectedSegment.endCap1 ?? 'none'}
                      onChange={(e) =>
                        store.updateSegment(selectedSegment.id, {
                          endCap1: e.target.value as EndCapType,
                        })
                      }
                    >
                      <option value="none">無</option>
                      <option value="buffer">止衝擋</option>
                      <option value="arrow">延伸箭頭</option>
                    </select>
                  </div>
                  <div className="field-group">
                    <span className="field-label">終點端點</span>
                    <select
                      className="input-select"
                      value={selectedSegment.endCap2 ?? 'none'}
                      onChange={(e) =>
                        store.updateSegment(selectedSegment.id, {
                          endCap2: e.target.value as EndCapType,
                        })
                      }
                    >
                      <option value="none">無</option>
                      <option value="buffer">止衝擋</option>
                      <option value="arrow">延伸箭頭</option>
                    </select>
                  </div>
                </div>

                {selectedSegment.endCap1 === 'arrow' && (
                  <div className="field-group">
                    <span className="field-label">起點方向文字</span>
                    <input
                      className="input-text"
                      type="text"
                      placeholder="例如：往台北"
                      value={selectedSegment.arrowLabel1 ?? ''}
                      onChange={(e) =>
                        store.updateSegment(selectedSegment.id, {
                          arrowLabel1: e.target.value || undefined,
                        })
                      }
                    />
                  </div>
                )}

                {selectedSegment.endCap2 === 'arrow' && (
                  <div className="field-group">
                    <span className="field-label">終點方向文字</span>
                    <input
                      className="input-text"
                      type="text"
                      placeholder="例如：往高雄"
                      value={selectedSegment.arrowLabel2 ?? ''}
                      onChange={(e) =>
                        store.updateSegment(selectedSegment.id, {
                          arrowLabel2: e.target.value || undefined,
                        })
                      }
                    />
                  </div>
                )}
              </div>
            )}

            {selectedPlatform && (
              <div className="inspector-card">
                <h2 className="card-title">
                  <span>月台屬性</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => store.deletePlatform(selectedPlatform.id)}
                  >
                    <Trash2 size={12} />
                    <span>刪除</span>
                  </button>
                </h2>

                <div className="field-group">
                  <span className="field-label">月台名稱</span>
                  <input
                    className="input-text"
                    type="text"
                    value={selectedPlatform.name}
                    onChange={(e) =>
                      store.updatePlatform(selectedPlatform.id, { name: e.target.value })
                    }
                  />
                </div>

                <div className="field-group">
                  <span className="field-label">番線／月台編號</span>
                  <input
                    className="input-text"
                    type="text"
                    placeholder="例如：1A · 1B 或 1 / 2 番線"
                    value={selectedPlatform.trackNumbers ?? ''}
                    onChange={(e) =>
                      store.updatePlatform(selectedPlatform.id, {
                        trackNumbers: e.target.value || undefined,
                      })
                    }
                  />
                </div>

                <div className="field-group">
                  <span className="field-label">所屬樓層</span>
                  <select
                    className="input-select"
                    value={selectedPlatform.levelId}
                    onChange={(e) =>
                      store.updatePlatform(selectedPlatform.id, { levelId: e.target.value })
                    }
                  >
                    {levelsDesc.map((lv) => (
                      <option key={lv.id} value={lv.id}>
                        {lv.name}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="checkbox-row">
                  <span>顯示安全警戒黃線</span>
                  <input
                    type="checkbox"
                    checked={selectedPlatform.showSafetyLine}
                    onChange={(e) =>
                      store.updatePlatform(selectedPlatform.id, {
                        showSafetyLine: e.target.checked,
                      })
                    }
                  />
                </label>

                <label className="checkbox-row">
                  <span>顯示月台雨棚斜紋</span>
                  <input
                    type="checkbox"
                    checked={selectedPlatform.showCanopy}
                    onChange={(e) =>
                      store.updatePlatform(selectedPlatform.id, { showCanopy: e.target.checked })
                    }
                  />
                </label>

                <div className="field-group">
                  <span className="field-label">自訂月台底色</span>
                  <div className="color-swatch-row">
                    <input
                      type="color"
                      className="color-picker-input"
                      value={selectedPlatform.color || '#DCE7F3'}
                      onChange={(e) =>
                        store.updatePlatform(selectedPlatform.id, { color: e.target.value })
                      }
                    />
                    {selectedPlatform.color && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          store.updatePlatform(selectedPlatform.id, { color: undefined })
                        }
                      >
                        跟隨主題
                      </button>
                    )}
                  </div>
                </div>

                <p className="helper-note">
                  提示：目前共 {selectedPlatform.points.length} 個頂點，在畫布上直接拖曳白色圓點即可微調月台形狀（按住 Alt 吸附 0.5 格）。
                </p>
              </div>
            )}

            {selectedZone && (
              <div className="inspector-card">
                <h2 className="card-title">
                  <span>車站區域設定</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => store.deleteStationZone(selectedZone.id)}
                  >
                    <Trash2 size={12} />
                    <span>刪除</span>
                  </button>
                </h2>

                <div className="field-group">
                  <span className="field-label">車站名稱</span>
                  <input
                    className="input-text"
                    type="text"
                    value={selectedZone.name}
                    onChange={(e) =>
                      store.updateStationZone(selectedZone.id, { name: e.target.value })
                    }
                  />
                </div>

                <div className="field-group">
                  <span className="field-label">副標題（選填）</span>
                  <input
                    className="input-text"
                    type="text"
                    placeholder="例如：雙層立體共構站"
                    value={selectedZone.subtitle ?? ''}
                    onChange={(e) =>
                      store.updateStationZone(selectedZone.id, {
                        subtitle: e.target.value || undefined,
                      })
                    }
                  />
                </div>

                <div className="field-group">
                  <span className="field-label">站區標記顏色</span>
                  <input
                    type="color"
                    className="color-picker-input"
                    value={selectedZone.color}
                    onChange={(e) =>
                      store.updateStationZone(selectedZone.id, { color: e.target.value })
                    }
                  />
                </div>

                <div className="option-grid-1">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onOpenStationSplit(selectedZone)}
                  >
                    <SplitSquareVertical size={14} />
                    <span>分層展開檢視此車站</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onOpenExportForZone(selectedZone.id)}
                  >
                    <Download size={14} />
                    <span>單車站・單層圖片輸出</span>
                  </button>
                </div>
              </div>
            )}

            {selectedFacility && (
              <div className="inspector-card">
                <h2 className="card-title">
                  <span>站務／標註元件屬性</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => store.deleteFacility(selectedFacility.id)}
                  >
                    <Trash2 size={12} />
                    <span>刪除</span>
                  </button>
                </h2>

                <div className="field-group">
                  <span className="field-label">標註文字</span>
                  <input
                    className="input-text"
                    type="text"
                    value={selectedFacility.text ?? ''}
                    onChange={(e) =>
                      store.updateFacility(selectedFacility.id, { text: e.target.value })
                    }
                  />
                </div>

                <div className="field-group">
                  <span className="field-label">所屬樓層</span>
                  <select
                    className="input-select"
                    value={selectedFacility.levelId}
                    onChange={(e) =>
                      store.updateFacility(selectedFacility.id, { levelId: e.target.value })
                    }
                  >
                    {levelsDesc.map((lv) => (
                      <option key={lv.id} value={lv.id}>
                        {lv.name}
                      </option>
                    ))}
                  </select>
                </div>

                {(selectedFacility.kind === 'stairs' ||
                  selectedFacility.kind === 'escalator' ||
                  selectedFacility.kind === 'elevator') && (
                  <div className="field-group">
                    <span className="field-label">連通目標樓層</span>
                    <select
                      className="input-select"
                      value={selectedFacility.toLevelId ?? ''}
                      onChange={(e) =>
                        store.updateFacility(selectedFacility.id, {
                          toLevelId: e.target.value || undefined,
                        })
                      }
                    >
                      <option value="">（未指定）</option>
                      {levelsDesc
                        .filter((l) => l.id !== selectedFacility.levelId)
                        .map((lv) => (
                          <option key={lv.id} value={lv.id}>
                            連通至 {lv.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="field-group">
                  <span className="field-label">元件方向（{selectedFacility.rotation * 45}°）</span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      store.updateFacility(selectedFacility.id, {
                        rotation: ((selectedFacility.rotation + 1) % 8) as Dir8,
                      })
                    }
                  >
                    順時針旋轉 45°
                  </button>
                </div>
              </div>
            )}

            {/* 無選取物件時的快速引導與道岔總覽 */}
            {selection.type === 'none' && (
              <div className="inspector-card">
                <h2 className="card-title">操作指引與道岔檢視</h2>
                <p className="helper-note">
                  • 使用「單線 / 雙線」繪製 8 方向軌道，同層交會自動切分並判定道岔。
                  <br />• 點擊任一 45° 四叉節點，可自由切換「無道岔（菱形）」「單式交分」或「複式交分」。
                  <br />• 切換至「道岔進路切換 (S)」工具，直接點擊道岔切換開通方向。
                  <br />• 按住 <strong>Alt</strong> 鍵可即時切換 <strong>0.5 格</strong>精細吸附。
                </p>

                {/* 列出目前畫布上可切換的道岔快速切換清單 */}
                {(() => {
                  const switchNodes = [...nodes.values()].filter((n) => n.isSwitchable);
                  if (switchNodes.length === 0) return null;
                  return (
                    <div className="field-group" style={{ marginTop: 4 }}>
                      <span className="field-label">畫布道岔快速切換（{switchNodes.length}）</span>
                      <div className="option-grid-1">
                        {switchNodes.slice(0, 12).map((n) => (
                          <button
                            key={n.key}
                            type="button"
                            className="line-swatch-item"
                            style={{ justifyContent: 'space-between' }}
                            onClick={() => {
                              store.cycleNodeSwitch(n.key);
                              store.setSelection({ type: 'node', id: n.key });
                            }}
                          >
                            <span>
                              {n.label ? `[${n.label}] ` : ''}
                              {JUNCTION_KIND_LABELS[n.effectiveKind]}
                            </span>
                            <span className="badge-pill badge-pill-accent">
                              {n.activeStateIndex + 1}/{n.switchStates.length}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </>
        )}

        {/* ================= 頁籤 2：樓層高程管理 ================= */}
        {tab === 'levels' && (
          <>
            <div className="inspector-card">
              <h2 className="card-title">
                <span>高程樓層清單</span>
                <Layers size={14} />
              </h2>
              <p className="helper-note">
                不同樓層軌道相交時會自動繪製高架橋立交標誌與下層斷開留白；高程數值越大代表越上方。
              </p>

              <div className="option-grid-1">
                {levelsDesc.map((lv) => (
                  <div
                    key={lv.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 8px',
                      borderRadius: 6,
                      border: `1px solid ${lv.id === activeLevelId ? 'var(--ui-accent)' : 'var(--ui-border)'}`,
                      background: lv.id === activeLevelId ? 'var(--ui-accent-soft)' : 'var(--ui-surface)',
                    }}
                  >
                    <input
                      type="color"
                      className="color-picker-input"
                      style={{ width: 22, height: 22 }}
                      value={lv.badgeColor}
                      onChange={(e) => store.updateLevel(lv.id, { badgeColor: e.target.value })}
                    />
                    <button
                      type="button"
                      style={{
                        flex: 1,
                        border: 'none',
                        background: 'transparent',
                        textAlign: 'left',
                        fontWeight: lv.id === activeLevelId ? 700 : 500,
                      }}
                      onClick={() => onSelectLevel(lv.id)}
                    >
                      {lv.name}
                      <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--ui-text-muted)' }}>
                        (Z={lv.elevation})
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-icon btn-sm"
                      onClick={() => store.updateLevel(lv.id, { visible: !lv.visible })}
                      title={lv.visible ? '隱藏此層' : '顯示此層'}
                    >
                      {lv.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                    {project.levels.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-icon btn-sm"
                        onClick={() => {
                          if (window.confirm(`確定刪除樓層「${lv.name}」及其內容嗎？`)) {
                            const fallback = project.levels.find((x) => x.id !== lv.id);
                            store.deleteLevel(lv.id);
                            if (activeLevelId === lv.id && fallback) onSelectLevel(fallback.id);
                          }
                        }}
                        title="刪除此樓層"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="inspector-card">
              <h2 className="card-title">新增自訂樓層</h2>
              <div className="option-grid">
                <input
                  className="input-text"
                  placeholder="簡稱（如 4F）"
                  value={newLevelShort}
                  onChange={(e) => setNewLevelShort(e.target.value)}
                />
                <input
                  className="input-text"
                  type="number"
                  placeholder="高程值 Z"
                  value={newLevelElev}
                  onChange={(e) => setNewLevelElev(Number(e.target.value))}
                />
              </div>
              <input
                className="input-text"
                placeholder="完整名稱（如 4F 高架三層）"
                value={newLevelName}
                onChange={(e) => setNewLevelName(e.target.value)}
              />
              <button type="button" className="btn" onClick={handleAddLevel}>
                <Plus size={14} />
                <span>新增樓層</span>
              </button>
            </div>
          </>
        )}

        {/* ================= 頁籤 3：車站區域與分層展開 ================= */}
        {tab === 'zones' && (
          <div className="inspector-card">
            <h2 className="card-title">
              <span>已劃定車站區域（{project.stationZones.length}）</span>
            </h2>
            <p className="helper-note">
              使用左側「劃定車站區域 (6)」工具框選車站範圍後，可針對該車站分層展開檢視，或執行「單車站・單層圖片輸出」。
            </p>

            {project.stationZones.length === 0 ? (
              <p className="helper-note" style={{ textAlign: 'center', padding: '12px 0' }}>
                尚未劃定任何車站區域
              </p>
            ) : (
              <div className="option-grid-1">
                {project.stationZones.map((zone) => {
                  const zoneLevels = getLevelsInStationZone(
                    zone,
                    project.levels,
                    project.segments,
                    project.platforms,
                    project.facilities,
                  );
                  return (
                    <div
                      key={zone.id}
                      style={{
                        border: '1px solid var(--ui-border)',
                        borderRadius: 8,
                        padding: 10,
                        background: 'var(--ui-surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="level-dot" style={{ background: zone.color }} />
                          {zone.name}
                        </strong>
                        <span className="badge-pill">
                          {zoneLevels.length > 0
                            ? zoneLevels.map((l) => l.shortName).join(' · ')
                            : '無內容'}
                        </span>
                      </div>
                      <div className="option-grid">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => onOpenStationSplit(zone)}
                        >
                          <SplitSquareVertical size={12} />
                          <span>分層展開</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOpenExportForZone(zone.id)}
                        >
                          <Download size={12} />
                          <span>單層輸出</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= 頁籤 4：風格配色與路線管理 ================= */}
        {tab === 'style' && (
          <>
            <div className="inspector-card">
              <h2 className="card-title">配線圖配色風格</h2>
              <div className="option-grid-1">
                {THEME_PRESETS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`line-swatch-item ${project.style.themeId === t.id ? 'active' : ''}`}
                    style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3, padding: 8 }}
                    onClick={() =>
                      store.updateStyle({
                        themeId: t.id,
                        customCanvasBg: undefined,
                        customTrackColor: undefined,
                        customPlatformFill: undefined,
                      })
                    }
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                      <span
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: 3,
                          background: t.canvasBg,
                          border: '1px solid var(--ui-border-strong)',
                        }}
                      />
                      <span
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: 3,
                          background: t.defaultTrackColor,
                        }}
                      />
                      <span
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: 3,
                          background: t.platformFill,
                          border: `1px solid ${t.platformStroke}`,
                        }}
                      />
                      <span style={{ fontWeight: 600 }}>{t.name}</span>
                    </div>
                    <span style={{ fontSize: 11, color: 'var(--ui-text-muted)' }}>
                      {t.description}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="inspector-card">
              <h2 className="card-title">
                <span>自訂配色與線寬</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    store.updateStyle({
                      customCanvasBg: undefined,
                      customTrackColor: undefined,
                      customPlatformFill: undefined,
                      trackWidth: 4,
                    })
                  }
                >
                  <RotateCcw size={12} />
                  <span>重設</span>
                </button>
              </h2>

              <div className="option-grid">
                <label className="field-group">
                  <span className="field-label">畫布底色</span>
                  <input
                    type="color"
                    className="color-picker-input"
                    value={
                      project.style.customCanvasBg ||
                      THEME_PRESETS.find((t) => t.id === project.style.themeId)?.canvasBg ||
                      '#F8F9FB'
                    }
                    onChange={(e) => store.updateStyle({ customCanvasBg: e.target.value })}
                  />
                </label>
                <label className="field-group">
                  <span className="field-label">主線軌道色</span>
                  <input
                    type="color"
                    className="color-picker-input"
                    value={
                      project.style.customTrackColor ||
                      THEME_PRESETS.find((t) => t.id === project.style.themeId)?.defaultTrackColor ||
                      '#1E293B'
                    }
                    onChange={(e) => store.updateStyle({ customTrackColor: e.target.value })}
                  />
                </label>
              </div>

              <div className="field-group">
                <span className="field-label">
                  <span>主軌道線寬</span>
                  <span className="status-mono">{project.style.trackWidth} px</span>
                </span>
                <input
                  type="range"
                  min={2}
                  max={8}
                  step={0.5}
                  value={project.style.trackWidth}
                  onChange={(e) => store.updateStyle({ trackWidth: Number(e.target.value) })}
                />
              </div>

              <div className="field-group">
                <span className="field-label">
                  <span>洋蔥皮淡化不透明度</span>
                  <span className="status-mono">
                    {Math.round(project.style.onionSkinOpacity * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={0.7}
                  step={0.05}
                  value={project.style.onionSkinOpacity}
                  onChange={(e) => store.updateStyle({ onionSkinOpacity: Number(e.target.value) })}
                />
              </div>

              <label className="checkbox-row">
                <span>顯示車站區域虛線外框</span>
                <input
                  type="checkbox"
                  checked={project.style.showStationZones}
                  onChange={(e) => store.updateStyle({ showStationZones: e.target.checked })}
                />
              </label>

              <label className="checkbox-row">
                <span>編輯時顯示道岔節點圓點</span>
                <input
                  type="checkbox"
                  checked={project.style.showNodeHandles}
                  onChange={(e) => store.updateStyle({ showNodeHandles: e.target.checked })}
                />
              </label>
            </div>

            <div className="inspector-card">
              <h2 className="card-title">路線色盤管理</h2>
              <div className="option-grid-1">
                {project.lines.map((line) => (
                  <div
                    key={line.id}
                    style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <input
                      type="color"
                      className="color-picker-input"
                      value={line.color}
                      onChange={(e) => store.updateLine(line.id, { color: e.target.value })}
                    />
                    <input
                      className="input-text"
                      style={{ flex: 1, height: 26 }}
                      value={line.name}
                      onChange={(e) => store.updateLine(line.id, { name: e.target.value })}
                    />
                    {project.lines.length > 1 && line.id !== 'line-main' && (
                      <button
                        type="button"
                        className="btn btn-icon btn-sm"
                        onClick={() => store.deleteLine(line.id)}
                        title="刪除此路線"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                <input
                  type="color"
                  className="color-picker-input"
                  value={newLineColor}
                  onChange={(e) => setNewLineColor(e.target.value)}
                />
                <input
                  className="input-text"
                  style={{ flex: 1, height: 26 }}
                  placeholder="新路線名稱（如 捷運綠線）"
                  value={newLineName}
                  onChange={(e) => setNewLineName(e.target.value)}
                />
                <button type="button" className="btn btn-sm" onClick={handleAddLine}>
                  <Plus size={13} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
