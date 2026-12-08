# PROGRESS.md — TrackPainter 開發進度

## 1. 目前檔案架構

- `AGENTS.md`：專案通用協作規範與 TrackPainter 專屬設定。
- `PLAN_TRACKPAINTER.md`：完整系統架構設計與 4 階段開發規劃（臨時檔）。
- `index.html` / `vite.config.ts`：繁體中文入口頁與支援 GitHub Pages 的 Vite 相對路徑建置設定。
- `src/types/track.ts`：8 方向整數座標（1/4 格單位）、軌道、道岔節點、月台、樓層、站區、設施與主題完整型別定義。
- `src/data/themes.ts`：4 套內建現代配線圖風格主題（經典配線圖、行控中心 CTC、極簡黑白印刷、工程藍圖）與預設樓層／路線色盤。
- `src/engine/geometry.ts`：8 方向整數幾何、1.0 / `Alt` 0.5 格吸附、135° 折線拆分與**雙線斜向 1.5 格等距配位演算法**。
- `src/engine/topology.ts`：同樓層線段自動切分、8 方向道岔合理性判定（單開／Y型／三開／90° 無道岔交叉／45° 預設無道岔並可調適單式與複式交分）與進路狀態管理。
- `src/engine/crossings.ts`：跨樓層立體交會偵測與站內跨層斜坡銜接標示計算。
- `src/engine/renderer.ts`：高 DPI Canvas 2D 主渲染引擎（缺口開通法道岔、交分轉轍內弧線、高架橋立交翼牆標誌、月台、洋蔥皮淡化與互動預覽）。
- `src/store/useEditorStore.ts`：集中式狀態、Undo/Redo 歷史、localStorage 自動暫存與預設中央車站示範。
- `src/styles/tokens.css` & `src/styles/app.css`：建築製圖工作室設計系統與三欄工作區樣式。
- `src/components/`：`TopBar.tsx`、`ToolPalette.tsx`、`CanvasViewport.tsx`、`InspectorPanel.tsx`、`StatusBar.tsx`。

## 2. 已完成功能

- **階段 1 完成**：
  - Vite + TypeScript + React 專案骨架與三欄專業製圖介面。
  - 1:1 正方形 8 方向格線、滾輪縮放、平移、`Alt` 0.5 格吸附與既有節點磁吸。
  - 單線軌道繪製與雙線軌道自動等距定型（斜向自動 0.5 格補償消除 $\sqrt{2}$ 間距落差）。
  - 同層交會自動切分、道岔自動判定與手動調適（強制無道岔、單式交分 A/B、複式交分）。
  - 缺口開通法道岔切換（含複式交分 4 種進路）與靜態全連通模式開關。
  - 矩形與多邊形區域月台繪製（含頂點拖曳微調、安全黃線、雨棚、番線編號）。
  - 多樓層高程管理、高架／地面立體交會橋梁標誌、洋蔥皮與 4 套配色風格主題。
  - 完整 Undo/Redo、`.json` 專案存取與自動暫存。

## 3. 進行中與待辦事項（Next Steps）

- [ ] **階段 2**：實作預製道岔與渡線組合印章庫（`src/engine/stamps.ts`：單開、Y型、三開、單渡線、剪式渡線、單／複式交分、袋狀軌，支援 `R` 旋轉與 `F` 鏡像預覽）。
- [ ] **階段 3**：實作車站區域「分層展開檢視視窗」（`StationSplitModal.tsx`）與多套經典車站配線範例（`src/data/presets.ts`，含雙層立體車站與複式交分咽喉）。
- [ ] **階段 4**：實作原生向量 SVG 與高解析 PNG 匯出（`exporter.ts`、`ExportModal.tsx`，支援全圖、單車站單層裁切與批次各層輸出）、GitHub Pages workflow 與瀏覽器完整實測，完成後刪除 `PLAN_TRACKPAINTER.md`。

## 4. 活躍文件導航

- [PLAN_TRACKPAINTER.md](./PLAN_TRACKPAINTER.md) — TrackPainter 系統架構與 4 階段開發計畫
