import React, { useRef, useState } from 'react';
import {
  CircleDot,
  Download,
  FolderOpen,
  GitBranch,
  Grid3X3,
  Redo2,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  Waypoints,
} from 'lucide-react';
import { THEME_PRESETS } from '../data/themes';
import type { EditorStore } from '../store/useEditorStore';
import type { ProjectData } from '../types/track';

export interface PresetEntry {
  id: string;
  name: string;
  description: string;
  build: () => ProjectData;
}

interface TopBarProps {
  store: EditorStore;
  presets: PresetEntry[];
  onOpenExport: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ store, presets, onOpenExport }) => {
  const { project } = store;
  const [presetsOpen, setPresetsOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSaveJson = () => {
    const json = JSON.stringify(project, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title || 'trackpainter'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as ProjectData;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.segments)) {
          store.loadProject(parsed);
        } else {
          window.alert('檔案格式不正確，請選擇 TrackPainter 匯出的 .json 專案檔。');
        }
      } catch {
        window.alert('無法解析 JSON 檔案，請確認檔案未損毀。');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <header className="topbar">
      <div className="topbar-group">
        <div className="brand-block">
          <span className="brand-mark" aria-hidden="true">
            <Waypoints size={16} />
          </span>
          <h1 className="brand-title">TrackPainter</h1>
        </div>

        <input
          id="project-title-input"
          className="project-title-input"
          type="text"
          value={project.title}
          onChange={(e) => store.setProjectTitle(e.target.value)}
          aria-label="專案名稱"
          title="點擊編輯配線圖名稱"
        />

        <div className="topbar-divider" />

        <button
          id="btn-undo"
          type="button"
          className="btn btn-icon"
          onClick={store.undo}
          disabled={!store.canUndo}
          title="復原 (Ctrl+Z)"
        >
          <Undo2 size={15} />
        </button>
        <button
          id="btn-redo"
          type="button"
          className="btn btn-icon"
          onClick={store.redo}
          disabled={!store.canRedo}
          title="重做 (Ctrl+Y / Ctrl+Shift+Z)"
        >
          <Redo2 size={15} />
        </button>

        <div className="topbar-divider" />

        {/* 道岔缺口開通模式開關 */}
        <button
          id="btn-toggle-switch-gaps"
          type="button"
          className={`btn ${project.style.showSwitchGaps ? 'btn-active' : ''}`}
          onClick={() => store.updateStyle({ showSwitchGaps: !project.style.showSwitchGaps })}
          title="開啟時以缺口開通法顯示道岔進路；關閉時輸出完整靜態配線圖"
        >
          <GitBranch size={14} />
          <span>{project.style.showSwitchGaps ? '缺口開通' : '靜態連通'}</span>
        </button>

        {/* 道岔藍點標誌開關（預設關閉） */}
        <button
          id="btn-toggle-node-handles"
          type="button"
          className={`btn ${project.style.showNodeHandles ? 'btn-active' : ''}`}
          onClick={() => store.updateStyle({ showNodeHandles: !project.style.showNodeHandles })}
          title="顯示／隱藏道岔與交分節點上的藍色提示標點 (H)"
        >
          <CircleDot size={14} />
          <span>道岔標點</span>
        </button>

        {/* 圓角／俐落折線切換 */}
        <button
          id="btn-toggle-corner-mode"
          type="button"
          className="btn"
          onClick={() =>
            store.updateStyle({
              cornerMode: project.style.cornerMode === 'rounded' ? 'sharp' : 'rounded',
            })
          }
          title="切換 45° 轉折為平滑圓弧或俐落折線"
        >
          <span>{project.style.cornerMode === 'rounded' ? '圓弧' : '折線'}</span>
        </button>

        <button
          id="btn-toggle-grid"
          type="button"
          className={`btn btn-icon ${project.style.showGrid ? 'btn-active' : ''}`}
          onClick={() => store.updateStyle({ showGrid: !project.style.showGrid })}
          title="顯示／隱藏格線 (G)"
        >
          <Grid3X3 size={15} />
        </button>
      </div>

      <div className="topbar-group">
        {/* 快速風格主題切換 */}
        <select
          id="topbar-theme-select"
          className="input-select"
          style={{ width: 132, height: 30 }}
          value={project.style.themeId}
          onChange={(e) =>
            store.updateStyle({
              themeId: e.target.value,
              customCanvasBg: undefined,
              customTrackColor: undefined,
              customPlatformFill: undefined,
            })
          }
          aria-label="配色風格主題"
          title="快速切換配線圖配色風格"
        >
          {THEME_PRESETS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        {/* 經典範例範本 */}
        <div className="dropdown-wrap">
          <button
            id="btn-presets-menu"
            type="button"
            className="btn"
            onClick={() => setPresetsOpen((v) => !v)}
            title="載入經典車站配線範例"
          >
            <Sparkles size={14} />
            <span>範例配線</span>
          </button>
          {presetsOpen && (
            <div className="dropdown-menu">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    store.loadProject(p.build());
                    setPresetsOpen(false);
                  }}
                >
                  <span className="dropdown-item-title">{p.name}</span>
                  <span className="dropdown-item-desc">{p.description}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          id="btn-clear-canvas"
          type="button"
          className="btn btn-icon"
          onClick={() => {
            if (store.project.segments.length === 0 && store.project.platforms.length === 0) return;
            if (window.confirm('確定要清空目前畫布上的所有軌道與月台嗎？（仍可按 Ctrl+Z 復原）')) {
              store.clearCanvas();
            }
          }}
          title="清空畫布"
        >
          <Trash2 size={14} />
        </button>

        <div className="topbar-divider" />

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={handleImportJson}
        />
        <button
          id="btn-import-json"
          type="button"
          className="btn"
          onClick={() => fileInputRef.current?.click()}
          title="開啟 .json 專案檔"
        >
          <FolderOpen size={14} />
          <span>開啟</span>
        </button>
        <button
          id="btn-save-json"
          type="button"
          className="btn"
          onClick={handleSaveJson}
          title="下載 .json 專案存檔"
        >
          <Save size={14} />
          <span>存檔</span>
        </button>

        <button
          id="btn-open-export"
          type="button"
          className="btn btn-primary"
          onClick={onOpenExport}
          title="匯出全圖或單車站單層 SVG / PNG 圖片"
        >
          <Download size={14} />
          <span>匯出圖片</span>
        </button>
      </div>
    </header>
  );
};
