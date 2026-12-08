# PROGRESS.md — TrackPainter 開發進度

## 1. 目前檔案架構

- `AGENTS.md`：專案通用協作規範與 TrackPainter 專屬設定。
- `PLAN_TRACKPAINTER.md`：完整系統架構設計與 4 階段開發規劃（臨時檔）。
- `index.html` / `vite.config.ts`：繁體中文入口頁與支援 GitHub Pages 的 Vite 相對路徑建置設定。
- `src/types/track.ts`：8 方向整數座標（1/4 格單位）、軌道、道岔節點、月台、樓層、站區、設施與主題完整型別定義。
- `src/data/themes.ts`：4 套內建現代配線圖風格主題（經典配線圖、行控中心 CTC、極簡黑白印刷、工程藍圖）與預設樓層／路線色盤。
- `src/data/presets.ts`：4 套經典車站配線範例（中央複式交分站、新都會雙層立體共構站、港灣終點總站咽喉、45° 斜向雙線站）。
- `src/engine/geometry.ts`：8 方向整數幾何、1.0 / `Alt` 0.5 格吸附、135° 折線拆分與**雙線斜向 1.5 格等距配位演算法**。
- `src/engine/topology.ts`：同樓層線段自動切分、8 方向道岔合理性判定（單開／Y型／三開／90° 無道岔交叉／45° 預設無道岔並可調適單式與複式交分）與進路狀態管理。
- `src/engine/crossings.ts`：跨樓層立體交會偵測與站內跨層斜坡銜接標示計算。
- `src/engine/stamps.ts`：9 種預製道岔與渡線組合印章庫（含精準 8 方向旋轉與鏡像對齊）。
- `src/engine/renderer.ts`：高 DPI Canvas 2D 主渲染引擎（缺口開通法道岔、交分轉轍內弧線、高架橋立交翼牆標誌、月台、洋蔥皮淡化與互動預覽）。
- `src/store/useEditorStore.ts`：集中式狀態、Undo/Redo 歷史、localStorage 自動暫存與預設中央車站示範。
- `src/styles/tokens.css` & `src/styles/app.css`：建築製圖工作室設計系統與三欄工作區樣式。
- `src/components/`：`TopBar.tsx`、`ToolPalette.tsx`、`CanvasViewport.tsx`、`InspectorPanel.tsx`、`StatusBar.tsx`、`StationSplitModal.tsx`。

## 2. 已完成功能

- **階段 1**：核心 8 方向格線與 `Alt` 0.5 格吸附、單線／雙線自動等距定型、同層交會自動道岔判定與手動調適、缺口開通法道岔切換（含複式交分 4 進路）、矩形／多邊形月台、多樓層高架橋立交標誌、4 套配色主題與 Undo/Redo。
- **階段 2**：9 種預製道岔與渡線印章（單開、對稱 Y 型、對稱三開、單渡線、剪式渡線、單式交分、複式交分、雙線複式交分梯線、中央袋狀折返線），支援 8 方向旋轉（`R`）、鏡像翻轉（`F`）與即時幽靈預覽，落地自動設定交分覆寫。
- **階段 3**：車站區域「分層展開檢視視窗」（依高程展開站內各樓層、自動顯示跨層斜坡接續牌與垂直動線、一鍵切換單層編輯），以及 4 套內建經典配線範例庫。

## 3. 進行中與待辦事項（Next Steps）

- [ ] **階段 4**：實作原生向量 SVG 與高解析 PNG 匯出（`exporter.ts`、`ExportModal.tsx`，支援全圖、單車站單層裁切與批次各層輸出）、GitHub Pages workflow 與瀏覽器完整實測，完成後刪除 `PLAN_TRACKPAINTER.md`。

## 4. 活躍文件導航

- [PLAN_TRACKPAINTER.md](./PLAN_TRACKPAINTER.md) — TrackPainter 系統架構與 4 階段開發計畫
