# PROGRESS.md — TrackPainter 開發進度

## 1. 目前檔案架構

- `AGENTS.md`：專案通用協作規範與 TrackPainter 專屬設定。
- `README.md`：專案功能介紹、快捷鍵對照與本機／GitHub Pages 部署說明。
- `.github/workflows/deploy.yml`：GitHub Pages 自動建置與部署工作流程。
- `index.html` / `vite.config.ts`：繁體中文入口頁與相容 GitHub Pages 子路徑的相對路徑建置設定。
- `src/types/track.ts`：1/4 格整數座標（`UNITS_PER_CELL = 4`）、8 方向軌道、道岔節點、月台、高程樓層、車站區域、站務設施與風格主題型別定義。
- `src/data/themes.ts`：4 套現代配線風格主題（經典配線圖、行控中心 CTC、極簡黑白印刷、工程藍圖）與預設樓層／路線色盤。
- `src/data/presets.ts`：4 套經典範例配線（中央車站複式交分與高架立交、新都會雙層立體共構站、港灣終點總站多複式交分咽喉、45° 斜向雙線車站）。
- `src/engine/geometry.ts`：8 方向整數幾何、1.0 / `Alt` 0.5 格吸附、135° 折線拆分與雙線斜向 1.5 格等距配位演算法。
- `src/engine/topology.ts`：同樓層線段自動切分、8 方向道岔合理性判定（單開／Y 型／三開／90° 無道岔交叉／45° 預設無道岔並可調適單式與複式交分）與進路狀態管理。
- `src/engine/crossings.ts`：跨樓層立體交會偵測與站內跨層斜坡銜接標示計算。
- `src/engine/stamps.ts`：9 種預製道岔與渡線印章（含精準 8 方向旋轉與鏡像對齊）。
- `src/engine/renderer.ts`：高 DPI Canvas 2D 渲染引擎（缺口開通法道岔、交分轉轍內弧線、高架橋翼牆立交標誌、月台雨棚與安全線、洋蔥皮淡化與互動預覽）。
- `src/engine/exporter.ts`：原生向量 SVG 產生器與高解析度 PNG 輸出器（支援全圖與單車站單層裁切輸出、標題列與圖例列）。
- `src/store/useEditorStore.ts`：集中式狀態管理、Undo/Redo 歷史堆疊與 `localStorage` 自動暫存。
- `src/styles/tokens.css` & `src/styles/app.css`：建築製圖工作室設計系統與三欄工作區樣式。
- `src/components/`：`TopBar.tsx`、`ToolPalette.tsx`、`CanvasViewport.tsx`、`InspectorPanel.tsx`、`StatusBar.tsx`、`StationSplitModal.tsx`、`ExportModal.tsx`。

## 2. 已完成功能

- **階段 1（核心軌道與道岔切換）**：1:1 正方形 8 方向格線、滾輪縮放與平移、`Alt` 0.5 格吸附、單線／雙線自動斜向等距配位、同層交會自動道岔判定與手動調適、缺口開通法道岔切換（含複式交分 4 進路與靜態全連通切換）、矩形與多邊形區域框繪月台（支援頂點拖曳）、Undo/Redo。
- **階段 2（道岔印章、高程立交與風格系統）**：9 種預製道岔與渡線組合印章（`R` 8 方向旋轉、`F` 鏡像翻轉）、多樓層高程管理、高架橋翼牆立交標誌與隧道下穿標誌、跨層斜坡引道、4 套現代配線風格與自訂配色／路線色盤。
- **階段 3（車站區域分層與站務標註）**：車站區域劃定、車站區域分層展開檢視視窗（自動標示站內跨層銜接牌與電梯／樓梯連通層）、8 種站務與號誌標註元件、4 套經典車站範例。
- **階段 4（存取、向量匯出、部署與視覺實測）**：`.json` 專案檔讀寫、全圖與單車站單層裁切（含批次各層下載）之原生 SVG 向量與 1x/2x/4x PNG 匯出、GitHub Pages 自動部署 workflow、完整瀏覽器實測並修復多邊形月台雨棚裁切與標籤排版細節。

## 3. 進行中與待辦事項（Next Steps）

- 目前 4 階段規劃功能均已完成並驗證通過；後續可依實際繪圖回饋擴充（如：框選多物件批次搬移／複製貼上、自訂印章收藏、更多特殊站場標誌等）。

## 4. 活躍文件導航

- 目前無進行中的臨時規劃檔。
