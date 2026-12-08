import {
  DEFAULT_CELL_PX,
  UNITS_PER_CELL,
  type ComputedNode,
  type Dir8,
  type ElevationLevel,
  type FacilityItem,
  type GridPoint,
  type LevelCrossingPoint,
  type Platform,
  type ProjectData,
  type RailLine,
  type RoutePair,
  type SelectionState,
  type StationZone,
  type ThemePalette,
  type TrackSegment,
} from '../types/track';
import { resolveLineColor, resolveTheme } from '../data/themes';
import {
  detectLevelCrossings,
  getCrossLevelBadgesForLevel,
  type CrossLevelTransferBadge,
} from './crossings';
import {
  dirAngleRad,
  dirBetween,
  dirDiff,
  dirUnitVec,
  gridToWorld,
  nodeKey,
  polygonCentroid,
} from './geometry';
import { isPairActiveAtNode, isRayActiveAtNode } from './topology';

export interface ViewportTransform {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export type LevelViewMode = 'all' | 'focus' | 'solo';

export interface RenderPreviewState {
  hoverGrid?: GridPoint | null;
  altHalfGrid?: boolean;
  /** 連續拉線過程中已點擊鎖定的基準折線段（以實線高亮呈現） */
  committedPaths?: GridPoint[][];
  /** 已點擊建立的基準起始點圓點標記 */
  anchorPoints?: GridPoint[];
  /** 跟隨游標即時調整方向的預覽延伸段（以虛線呈現） */
  previewPaths?: GridPoint[][];
  previewRect?: { p1: GridPoint; p2: GridPoint; kind: 'platform' | 'zone' } | null;
  previewPoly?: GridPoint[];
  previewStampSegments?: { p1: GridPoint; p2: GridPoint }[];
  hoveredNodeKey?: string | null;
}

export interface RenderOptions {
  project: ProjectData;
  nodes: Map<string, ComputedNode>;
  activeLevelId: string;
  levelViewMode: LevelViewMode;
  selection: SelectionState;
  viewport: ViewportTransform;
  width: number;
  height: number;
  preview?: RenderPreviewState;
  /** 匯出／單層檢視模式專用選項 */
  isExport?: boolean;
  onlyLevelId?: string;
  clipZone?: StationZone;
}

export function renderCanvas(ctx: CanvasRenderingContext2D, opts: RenderOptions): void {
  const {
    project,
    nodes,
    activeLevelId,
    levelViewMode,
    selection,
    viewport,
    width,
    height,
    preview,
    isExport = false,
    onlyLevelId,
    clipZone,
  } = opts;

  const theme = resolveTheme(project.style);
  const cellPx = DEFAULT_CELL_PX;
  const lineMap = new Map<string, RailLine>(project.lines.map((l) => [l.id, l]));
  const levelMap = new Map<string, ElevationLevel>(project.levels.map((l) => [l.id, l]));

  // 1. 背景填色
  ctx.save();
  ctx.fillStyle = theme.canvasBg;
  ctx.fillRect(0, 0, width, height);

  // 套用視口變換
  ctx.translate(viewport.offsetX, viewport.offsetY);
  ctx.scale(viewport.zoom, viewport.zoom);

  // 2. 格線繪製
  if (project.style.showGrid && !isExport) {
    drawGrid(ctx, theme, viewport, width, height, cellPx, Boolean(preview?.altHalfGrid));
  }

  // 3. 車站區域外框（僅於編輯或全圖顯示）
  if (project.style.showStationZones && !clipZone) {
    for (const zone of project.stationZones) {
      const isSelected = selection.type === 'zone' && selection.id === zone.id;
      drawStationZone(ctx, zone, theme, cellPx, isSelected);
    }
  }

  // 決定要繪製哪些樓層（依高程由低到高）
  const orderedLevels = [...project.levels]
    .filter((lv) => {
      if (onlyLevelId) return lv.id === onlyLevelId;
      if (levelViewMode === 'solo') return lv.id === activeLevelId;
      return lv.visible;
    })
    .sort((a, b) => a.elevation - b.elevation);

  const visibleLevelIds = new Set(orderedLevels.map((l) => l.id));

  // 偵測不同可見樓層間的立體交會（高架橋／地下穿越）
  const crossings =
    orderedLevels.length > 1
      ? detectLevelCrossings(project.segments, project.levels, visibleLevelIds)
      : [];

  // 依高程逐層繪製：月台 → 本層跨過下層之橋梁遮罩 → 本層軌道 → 本層節點／轉轍弧 → 本層設施 → 跨層標示
  for (const level of orderedLevels) {
    const isDimmed =
      !isExport &&
      !onlyLevelId &&
      levelViewMode === 'focus' &&
      level.id !== activeLevelId;
    const layerAlpha = isDimmed ? project.style.onionSkinOpacity : 1;

    ctx.save();
    ctx.globalAlpha = layerAlpha;

    // 3A. 該層月台
    const levelPlatforms = project.platforms.filter((p) => p.levelId === level.id);
    for (const pl of levelPlatforms) {
      const isSelected = !isExport && selection.type === 'platform' && selection.id === pl.id;
      drawPlatform(ctx, pl, theme, cellPx, isSelected);
    }

    // 3B. 立體交會遮罩與橋梁標誌（凡上層屬於本層的交會點，先遮斷下層並畫出橋梁翼牆）
    const upperCrossings = crossings.filter((c) => c.upperSeg.levelId === level.id);
    for (const cr of upperCrossings) {
      drawOverpassBridgeMarker(ctx, cr, theme, cellPx, project.style.trackWidth);
    }

    // 3C. 該層軌道線段與橋／隧道結構
    const isSingleFloorView = Boolean(onlyLevelId || levelViewMode === 'solo');
    const levelSegments = project.segments.filter((s) => s.levelId === level.id);
    for (const seg of levelSegments) {
      const isSelected = !isExport && selection.type === 'segment' && selection.id === seg.id;
      drawTrackSegment(
        ctx,
        seg,
        nodes,
        lineMap,
        levelMap,
        theme,
        cellPx,
        project.style.trackWidth,
        project.style.showSwitchGaps,
        project.style.cornerMode,
        isSelected,
        isSingleFloorView,
      );
    }

    // 3D. 該層節點圓弧轉折、交分道岔內弧線、道岔編號與可互動節點提示
    for (const node of nodes.values()) {
      if (node.levelId !== level.id) continue;
      const isSelected = !isExport && selection.type === 'node' && selection.id === node.key;
      const isHovered = !isExport && preview?.hoveredNodeKey === node.key;
      drawNodeGeometry(
        ctx,
        node,
        lineMap,
        theme,
        cellPx,
        project.style.trackWidth,
        project.style.showSwitchGaps,
        project.style.cornerMode,
        project.style.showNodeHandles && !isExport && !isDimmed,
        isSelected,
        isHovered,
      );
    }

    // 3E. 該層車站設施與鐵道標註
    const levelFacilities = project.facilities.filter((f) => f.levelId === level.id);
    for (const fac of levelFacilities) {
      const isSelected = !isExport && selection.type === 'facility' && selection.id === fac.id;
      drawFacility(ctx, fac, levelMap, theme, cellPx, isSelected);
    }

    // 3F. 跨層銜接標示（單層隔離／單車站單層檢視時，額外顯示自他層接入本層的標示牌）
    if (onlyLevelId || levelViewMode === 'solo') {
      const badges = getCrossLevelBadgesForLevel(
        project.segments,
        project.levels,
        level.id,
        clipZone,
      );
      for (const badge of badges) {
        drawCrossLevelBadge(ctx, badge, theme, cellPx);
      }
    }

    ctx.restore();
  }

  // 4. 繪製互動預覽（拖曳畫軌、雙線預覽、月台框選、印章預覽、游標吸附點）
  if (!isExport && preview) {
    drawInteractivePreviews(ctx, preview, theme, cellPx, project.style.trackWidth);
  }

  ctx.restore();
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  theme: ThemePalette,
  vp: ViewportTransform,
  width: number,
  height: number,
  cellPx: number,
  showHalfGrid: boolean,
): void {
  const worldLeft = -vp.offsetX / vp.zoom;
  const worldTop = -vp.offsetY / vp.zoom;
  const worldRight = (width - vp.offsetX) / vp.zoom;
  const worldBottom = (height - vp.offsetY) / vp.zoom;

  const startCol = Math.floor(worldLeft / cellPx) - 1;
  const endCol = Math.ceil(worldRight / cellPx) + 1;
  const startRow = Math.floor(worldTop / cellPx) - 1;
  const endRow = Math.ceil(worldBottom / cellPx) + 1;

  // 若縮放過小，跳過最細線避免畫面雜亂
  const screenCell = cellPx * vp.zoom;

  // 0.5 格輔助點陣（按住 Alt 時顯示）
  if (showHalfGrid && screenCell >= 18) {
    ctx.save();
    ctx.fillStyle = theme.gridHalf;
    const dotSize = Math.max(1.2, 1.8 / vp.zoom);
    for (let c = startCol; c <= endCol; c++) {
      for (let r = startRow; r <= endRow; r++) {
        const hx = (c + 0.5) * cellPx;
        const hy = (r + 0.5) * cellPx;
        ctx.fillRect(hx - dotSize / 2, hy - dotSize / 2, dotSize, dotSize);
        ctx.fillRect(c * cellPx - dotSize / 2, hy - dotSize / 2, dotSize, dotSize);
        ctx.fillRect(hx - dotSize / 2, r * cellPx - dotSize / 2, dotSize, dotSize);
      }
    }
    ctx.restore();
  }

  // 細格線（每 1 格）
  if (screenCell >= 10) {
    ctx.beginPath();
    ctx.strokeStyle = theme.gridMinor;
    ctx.lineWidth = 1 / vp.zoom;
    for (let c = startCol; c <= endCol; c++) {
      if (c % 4 === 0) continue;
      const x = c * cellPx;
      ctx.moveTo(x, startRow * cellPx);
      ctx.lineTo(x, endRow * cellPx);
    }
    for (let r = startRow; r <= endRow; r++) {
      if (r % 4 === 0) continue;
      const y = r * cellPx;
      ctx.moveTo(startCol * cellPx, y);
      ctx.lineTo(endCol * cellPx, y);
    }
    ctx.stroke();
  }

  // 主格線（每 4 格）
  ctx.beginPath();
  ctx.strokeStyle = theme.gridMajor;
  ctx.lineWidth = 1.15 / vp.zoom;
  for (let c = startCol; c <= endCol; c++) {
    if (c % 4 !== 0) continue;
    const x = c * cellPx;
    ctx.moveTo(x, startRow * cellPx);
    ctx.lineTo(x, endRow * cellPx);
  }
  for (let r = startRow; r <= endRow; r++) {
    if (r % 4 !== 0) continue;
    const y = r * cellPx;
    ctx.moveTo(startCol * cellPx, y);
    ctx.lineTo(endCol * cellPx, y);
  }
  ctx.stroke();
}

function drawStationZone(
  ctx: CanvasRenderingContext2D,
  zone: StationZone,
  theme: ThemePalette,
  cellPx: number,
  isSelected: boolean,
): void {
  const p1 = gridToWorld({ x: zone.x1, y: zone.y1 }, cellPx);
  const p2 = gridToWorld({ x: zone.x2, y: zone.y2 }, cellPx);
  const x = Math.min(p1.wx, p2.wx);
  const y = Math.min(p1.wy, p2.wy);
  const w = Math.abs(p2.wx - p1.wx);
  const h = Math.abs(p2.wy - p1.wy);
  const color = zone.color || theme.zoneBorder;

  ctx.save();
  ctx.fillStyle = hexToRgba(color, theme.isDark ? 0.08 : 0.05);
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = isSelected ? theme.selectionAccent : color;
  ctx.lineWidth = isSelected ? 2.5 : 1.6;
  ctx.setLineDash([8, 5]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);

  // 站區左上角標題牌
  const labelText = zone.subtitle ? `${zone.name} · ${zone.subtitle}` : zone.name;
  ctx.font = '600 12px "Noto Sans TC", system-ui, sans-serif';
  const tw = ctx.measureText(labelText).width;
  const padX = 8;
  const pillH = 22;
  ctx.fillStyle = isSelected ? theme.selectionAccent : color;
  roundRectPath(ctx, x, y - pillH - 2, tw + padX * 2, pillH, 4);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(labelText, x + padX, y - pillH / 2 - 2);
  ctx.restore();
}

function drawPlatform(
  ctx: CanvasRenderingContext2D,
  pl: Platform,
  theme: ThemePalette,
  cellPx: number,
  isSelected: boolean,
): void {
  if (pl.points.length < 3) return;
  const pts = pl.points.map((p) => gridToWorld(p, cellPx));

  const tracePoly = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0].wx, pts[0].wy);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].wx, pts[i].wy);
    }
    ctx.closePath();
  };

  ctx.save();
  tracePoly();

  // 填色
  ctx.fillStyle = pl.color || theme.platformFill;
  ctx.fill();

  // 若有雨棚標示，於月台內部繪製細緻斜紋
  if (pl.showCanopy) {
    ctx.save();
    tracePoly();
    ctx.clip();
    const minX = Math.min(...pts.map((p) => p.wx));
    const maxX = Math.max(...pts.map((p) => p.wx));
    const minY = Math.min(...pts.map((p) => p.wy));
    const maxY = Math.max(...pts.map((p) => p.wy));
    ctx.strokeStyle = theme.isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
    ctx.lineWidth = 1;
    const step = 10;
    ctx.beginPath();
    for (let d = minX - (maxY - minY); d <= maxX + (maxY - minY); d += step) {
      ctx.moveTo(d, minY);
      ctx.lineTo(d + (maxY - minY), maxY);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 安全黃線（沿多邊形內側細線，重新追蹤多邊形路徑避免被斜紋路徑污染）
  if (pl.showSafetyLine) {
    ctx.save();
    tracePoly();
    ctx.clip();
    tracePoly();
    ctx.strokeStyle = theme.platformSafetyLine;
    ctx.lineWidth = 4.5;
    ctx.setLineDash([7, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 外框線（獨立重新追蹤多邊形路徑）
  tracePoly();
  ctx.strokeStyle = isSelected ? theme.selectionAccent : theme.platformStroke;
  ctx.lineWidth = isSelected ? 2.6 : 1.6;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 月台文字與番線
  const centroid = polygonCentroid(pl.points);
  const cWorld = gridToWorld(centroid, cellPx);
  ctx.fillStyle = theme.platformText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (pl.name && pl.trackNumbers) {
    ctx.font = '600 12px "Noto Sans TC", system-ui, sans-serif';
    ctx.fillText(pl.name, cWorld.wx, cWorld.wy - 7);
    ctx.font = '700 11px "JetBrains Mono", "Noto Sans TC", monospace';
    ctx.fillStyle = theme.mutedText;
    ctx.fillText(pl.trackNumbers, cWorld.wx, cWorld.wy + 8);
  } else if (pl.name || pl.trackNumbers) {
    ctx.font = '600 12px "Noto Sans TC", system-ui, sans-serif';
    ctx.fillText(pl.name || pl.trackNumbers || '', cWorld.wx, cWorld.wy);
  }

  // 選取時繪製可編輯頂點控制點
  if (isSelected) {
    for (const pt of pts) {
      ctx.beginPath();
      ctx.arc(pt.wx, pt.wy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = theme.selectionAccent;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  ctx.restore();
}

/**
 * 計算線段某端點因「道岔缺口」或「圓弧轉彎／交分弧」需要內縮的像素距離。
 * 使用與 drawNodeGeometry 完全一致的 computeSafeCurveRadius，保證零縫隙銜接。
 */
function computeEndTrimPx(
  node: ComputedNode | undefined,
  rayDir: Dir8,
  segLenPx: number,
  cellPx: number,
  showSwitchGaps: boolean,
  cornerMode: 'rounded' | 'sharp',
): { trimPx: number; isGapped: boolean } {
  if (!node) return { trimPx: 0, isGapped: false };

  // A. 靜態完整配線模式（關閉道岔缺口顯示）
  if (!showSwitchGaps) {
    // 僅針對純 2 向 45° 彎道套用平滑圓弧；所有道岔與交分之直線分支皆完整連通至節點
    if (node.effectiveKind === 'bend' && cornerMode === 'rounded' && node.activePairs[0]) {
      return {
        trimPx: computeSafeCurveRadius(node, node.activePairs[0], cellPx * 0.36, cellPx),
        isGapped: false,
      };
    }
    return { trimPx: 0, isGapped: false };
  }

  // B. 缺口開通模式（開啟道岔切換顯示）
  if (node.isSwitchable && !isRayActiveAtNode(node, rayDir)) {
    return { trimPx: Math.min(cellPx * 0.34, segLenPx * 0.42), isGapped: true };
  }

  // 若目前開通進路為 135° 轉向（彎道、道岔側向開通或交分轉轍開通），使用完全一致的圓弧半徑內縮
  const activeTurnPair = node.activePairs.find(
    ([a, b]) => (a === rayDir || b === rayDir) && dirDiff(a, b) === 3,
  );
  if (activeTurnPair) {
    const isSlipActive = node.slipPairs.some(
      ([sa, sb]) =>
        (sa === activeTurnPair[0] && sb === activeTurnPair[1]) ||
        (sa === activeTurnPair[1] && sb === activeTurnPair[0]),
    );
    if (isSlipActive) {
      return {
        trimPx: computeSafeCurveRadius(node, activeTurnPair, cellPx * 0.56, cellPx),
        isGapped: false,
      };
    }
    if (cornerMode === 'rounded') {
      return {
        trimPx: computeSafeCurveRadius(node, activeTurnPair, cellPx * 0.36, cellPx),
        isGapped: false,
      };
    }
  }

  return { trimPx: 0, isGapped: false };
}

function drawTrackSegment(
  ctx: CanvasRenderingContext2D,
  seg: TrackSegment,
  nodes: Map<string, ComputedNode>,
  lineMap: Map<string, RailLine>,
  levelMap: Map<string, ElevationLevel>,
  theme: ThemePalette,
  cellPx: number,
  baseTrackWidth: number,
  showSwitchGaps: boolean,
  cornerMode: 'rounded' | 'sharp',
  isSelected: boolean,
  isSingleFloorView: boolean,
): void {
  const dir12 = dirBetween(seg.p1, seg.p2);
  if (dir12 === null) return;
  const dir21 = ((dir12 + 4) % 8) as Dir8;

  const w1 = gridToWorld(seg.p1, cellPx);
  const w2 = gridToWorld(seg.p2, cellPx);
  const dx = w2.wx - w1.wx;
  const dy = w2.wy - w1.wy;
  const segLenPx = Math.hypot(dx, dy);
  if (segLenPx < 1) return;

  const ux = dx / segLenPx;
  const uy = dy / segLenPx;

  const n1 = nodes.get(nodeKey(seg.levelId, seg.p1));
  const n2 = nodes.get(nodeKey(seg.levelId, seg.p2));

  const trim1 = computeEndTrimPx(n1, dir12, segLenPx, cellPx, showSwitchGaps, cornerMode);
  const trim2 = computeEndTrimPx(n2, dir21, segLenPx, cellPx, showSwitchGaps, cornerMode);

  const sx = w1.wx + ux * trim1.trimPx;
  const sy = w1.wy + uy * trim1.trimPx;
  const ex = w2.wx - ux * trim2.trimPx;
  const ey = w2.wy - uy * trim2.trimPx;

  const line = lineMap.get(seg.lineId);
  const strokeColor = resolveLineColor(line, theme);
  const widthScale = line ? line.width / 4 : 1;
  const strokeWidth = Math.max(2, baseTrackWidth * widthScale);

  ctx.save();

  // 選取高亮外框
  if (isSelected) {
    ctx.beginPath();
    ctx.moveTo(w1.wx, w1.wy);
    ctx.lineTo(w2.wx, w2.wy);
    ctx.strokeStyle = hexToRgba(theme.selectionAccent, 0.35);
    ctx.lineWidth = strokeWidth + 8;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // 高架橋梁段（平行護欄＋翼牆記號）
  if (seg.structure === 'bridge') {
    drawSegmentBridgeDecor(ctx, w1.wx, w1.wy, w2.wx, w2.wy, ux, uy, strokeWidth, theme);
  }

  // 隧道段（洞口括弧）
  if (seg.structure === 'tunnel') {
    drawSegmentTunnelPortals(ctx, w1.wx, w1.wy, w2.wx, w2.wy, ux, uy, strokeWidth, theme);
  }

  // 主軌道線段
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = trim1.isGapped || trim2.isGapped ? 'butt' : 'round';

  if (seg.style === 'dashed' || seg.structure === 'tunnel') {
    ctx.setLineDash([8, 6]);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // 套軌（雙軌距三線標示：沿單側加繪極細輔助線）
  if (seg.style === 'dual-gauge') {
    const nx = -uy;
    const ny = ux;
    const off = strokeWidth * 0.85 + 1.5;
    ctx.beginPath();
    ctx.moveTo(sx + nx * off, sy + ny * off);
    ctx.lineTo(ex + nx * off, ey + ny * off);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(1.2, strokeWidth * 0.38);
    ctx.setLineDash([5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 電氣化標示（中點極簡電氣化小斜閃記號）
  if (seg.style === 'electrified' && segLenPx >= cellPx * 0.9) {
    const mx = (sx + ex) / 2;
    const my = (sy + ey) / 2;
    const nx = -uy;
    const ny = ux;
    ctx.beginPath();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.4;
    ctx.moveTo(mx + nx * 6 - ux * 3, my + ny * 6 - uy * 3);
    ctx.lineTo(mx + nx * 10 + ux * 2, my + ny * 10 + uy * 2);
    ctx.stroke();
  }

  // 斜坡引道（Ramp）：繪製方向坡度箭頭記號；單層視圖已有終點跨層牌，故不重複顯示中段徽章
  if (seg.structure === 'ramp') {
    drawRampChevrons(
      ctx,
      sx,
      sy,
      ex,
      ey,
      ux,
      uy,
      strokeWidth,
      theme,
      seg,
      levelMap,
      !isSingleFloorView,
    );
  }

  // 軌道端點飾件（止衝擋 / 延伸方向箭頭）
  if (seg.endCap1 && seg.endCap1 !== 'none') {
    drawEndCap(ctx, w1.wx, w1.wy, -ux, -uy, seg.endCap1, strokeColor, strokeWidth, theme, seg.arrowLabel1);
  }
  if (seg.endCap2 && seg.endCap2 !== 'none') {
    drawEndCap(ctx, w2.wx, w2.wy, ux, uy, seg.endCap2, strokeColor, strokeWidth, theme, seg.arrowLabel2);
  }

  // 軌道文字標籤（例如：上行本線、待避線；加底色光暈確保任何底圖皆清晰可讀，斜坡時與徽章分置兩側）
  if (seg.label) {
    const mx = (w1.wx + w2.wx) / 2;
    const my = (w1.wy + w2.wy) / 2;
    const nx = -uy;
    const ny = ux;
    const side = seg.structure === 'ramp' ? -1 : 1;
    const tx = mx + nx * 14 * side;
    const ty = my + ny * 14 * side;
    ctx.font = '600 11px "Noto Sans TC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = theme.canvasBg;
    ctx.strokeText(seg.label, tx, ty);
    ctx.fillStyle = theme.textColor;
    ctx.fillText(seg.label, tx, ty);
  }

  ctx.restore();
}

function drawSegmentBridgeDecor(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ux: number,
  uy: number,
  strokeWidth: number,
  theme: ThemePalette,
): void {
  const nx = -uy;
  const ny = ux;
  const deckHalf = strokeWidth * 0.5 + 5.5;
  const flare = 5;

  ctx.save();
  ctx.strokeStyle = theme.bridgeMarker;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const side of [-1, 1]) {
    const ox = nx * deckHalf * side;
    const oy = ny * deckHalf * side;
    ctx.beginPath();
    // 翼牆外擴 + 橋側護欄 + 另一端翼牆
    ctx.moveTo(x1 + ox - ux * flare + nx * flare * 0.7 * side, y1 + oy - uy * flare + ny * flare * 0.7 * side);
    ctx.lineTo(x1 + ox, y1 + oy);
    ctx.lineTo(x2 + ox, y2 + oy);
    ctx.lineTo(x2 + ox + ux * flare + nx * flare * 0.7 * side, y2 + oy + uy * flare + ny * flare * 0.7 * side);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSegmentTunnelPortals(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ux: number,
  uy: number,
  strokeWidth: number,
  theme: ThemePalette,
): void {
  const r = strokeWidth * 0.5 + 6;
  const angle = Math.atan2(uy, ux);
  ctx.save();
  ctx.strokeStyle = theme.tunnelMarker;
  ctx.lineWidth = 1.8;
  // 起點洞口
  ctx.beginPath();
  ctx.arc(x1 + ux * 2, y1 + uy * 2, r, angle - Math.PI * 0.45, angle + Math.PI * 0.45);
  ctx.stroke();
  // 終點洞口
  ctx.beginPath();
  ctx.arc(x2 - ux * 2, y2 - uy * 2, r, angle + Math.PI * 0.55, angle + Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();
}

function drawRampChevrons(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  ux: number,
  uy: number,
  strokeWidth: number,
  theme: ThemePalette,
  seg: TrackSegment,
  levelMap: Map<string, ElevationLevel>,
  showMidPill: boolean,
): void {
  const len = Math.hypot(ex - sx, ey - sy);
  const nx = -uy;
  const ny = ux;
  const count = Math.max(1, Math.floor(len / 18));
  const halfW = strokeWidth * 0.5 + 4.5;

  ctx.save();
  ctx.strokeStyle = theme.bridgeMarker;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    const cx = sx + (ex - sx) * t;
    const cy = sy + (ey - sy) * t;
    ctx.beginPath();
    ctx.moveTo(cx - ux * 4 + nx * halfW, cy - uy * 4 + ny * halfW);
    ctx.lineTo(cx + ux * 2 + nx * (halfW - 2.5), cy + uy * 2 + ny * (halfW - 2.5));
    ctx.moveTo(cx - ux * 4 - nx * halfW, cy - uy * 4 - ny * halfW);
    ctx.lineTo(cx + ux * 2 - nx * (halfW - 2.5), cy + uy * 2 - ny * (halfW - 2.5));
    ctx.stroke();
  }

  // 若有設定目標樓層且非單層隔離模式，於中點旁顯示小型坡度目標標籤
  if (showMidPill && seg.rampToLevelId) {
    const fromLv = levelMap.get(seg.levelId);
    const toLv = levelMap.get(seg.rampToLevelId);
    if (fromLv && toLv && fromLv.id !== toLv.id) {
      const up = toLv.elevation > fromLv.elevation;
      const text = `${up ? '↗' : '↘'} ${toLv.shortName}`;
      const mx = (sx + ex) / 2 + nx * 16;
      const my = (sy + ey) / 2 + ny * 16;
      drawTinyPill(ctx, mx, my, text, toLv.badgeColor, '#FFFFFF');
    }
  }
  ctx.restore();
}

function drawEndCap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ux: number,
  uy: number,
  cap: 'buffer' | 'arrow',
  color: string,
  strokeWidth: number,
  theme: ThemePalette,
  arrowLabel?: string,
): void {
  const nx = -uy;
  const ny = ux;
  ctx.save();

  if (cap === 'buffer') {
    // 止衝擋（T 字緩衝擋塊）
    const barHalf = strokeWidth * 0.5 + 6;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2.6, strokeWidth * 0.85);
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(x + nx * barHalf, y + ny * barHalf);
    ctx.lineTo(x - nx * barHalf, y - ny * barHalf);
    ctx.stroke();

    // 內側斜撐小腿
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - ux * 5 + nx * (barHalf * 0.7), y - uy * 5 + ny * (barHalf * 0.7));
    ctx.lineTo(x + nx * (barHalf * 0.7), y + ny * (barHalf * 0.7));
    ctx.moveTo(x - ux * 5 - nx * (barHalf * 0.7), y - uy * 5 - ny * (barHalf * 0.7));
    ctx.lineTo(x - nx * (barHalf * 0.7), y - ny * (barHalf * 0.7));
    ctx.stroke();
  } else if (cap === 'arrow') {
    // 路線延伸方向箭頭
    const tipX = x + ux * 10;
    const tipY = y + uy * 10;
    const baseX = x - ux * 2;
    const baseY = y - uy * 2;
    const wing = strokeWidth * 0.7 + 4.5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + nx * wing, baseY + ny * wing);
    ctx.lineTo(baseX - nx * wing, baseY - ny * wing);
    ctx.closePath();
    ctx.fill();

    if (arrowLabel) {
      ctx.font = '600 11px "Noto Sans TC", system-ui, sans-serif';
      ctx.fillStyle = theme.textColor;
      ctx.textAlign = ux > 0.3 ? 'left' : ux < -0.3 ? 'right' : 'center';
      ctx.textBaseline = uy > 0.3 ? 'top' : uy < -0.3 ? 'bottom' : 'middle';
      ctx.fillText(arrowLabel, tipX + ux * 8, tipY + uy * 8);
    }
  }

  ctx.restore();
}

/**
 * 繪製高架／地下立體交會標誌：
 * 1. 先繪製背景色斷開留白（Halo），乾淨切斷下層軌道。
 * 2. 沿上層軌道兩側繪製經典鐵道配線「橋梁護欄＋外擴翼牆」立交記號。
 * 3. 若下層為隧道／地下穿行，於下層斷口處加繪隧道口弧線。
 */
function drawOverpassBridgeMarker(
  ctx: CanvasRenderingContext2D,
  cr: LevelCrossingPoint,
  theme: ThemePalette,
  cellPx: number,
  baseTrackWidth: number,
): void {
  const scale = cellPx / UNITS_PER_CELL;
  const cx = cr.x * scale;
  const cy = cr.y * scale;
  const spanHalf = cellPx * 0.34;
  const deckHalf = baseTrackWidth * 0.5 + 5.5;
  const flare = 4.8;

  ctx.save();
  ctx.translate(cx, cy);

  // 步驟 1：若為隧道下穿，先在下層軌道兩側繪製隧道口括弧
  if (cr.isTunnelUnderpass) {
    ctx.save();
    ctx.rotate(cr.lowerAngleRad);
    ctx.strokeStyle = theme.tunnelMarker;
    ctx.lineWidth = 1.6;
    const gap = spanHalf * 0.9;
    const r = baseTrackWidth * 0.5 + 4;
    ctx.beginPath();
    ctx.arc(-gap, 0, r, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gap, 0, r, Math.PI * 0.55, Math.PI * 1.45);
    ctx.stroke();
    ctx.restore();
  }

  // 步驟 2：旋轉至上層軌道方向，繪製斷開留白遮罩（Halo）
  ctx.rotate(cr.upperAngleRad);
  ctx.fillStyle = theme.canvasBg;
  ctx.fillRect(-spanHalf, -deckHalf - 1.5, spanHalf * 2, (deckHalf + 1.5) * 2);

  // 步驟 3：繪製高架橋立交標誌（平行橋側欄杆＋四端 45° 外擴翼牆）
  ctx.strokeStyle = theme.bridgeMarker;
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const side of [-1, 1]) {
    const y = deckHalf * side;
    ctx.beginPath();
    ctx.moveTo(-spanHalf - flare * 0.75, y + flare * 0.75 * side);
    ctx.lineTo(-spanHalf, y);
    ctx.lineTo(spanHalf, y);
    ctx.lineTo(spanHalf + flare * 0.75, y + flare * 0.75 * side);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * 繪製節點處的平滑 135° 圓弧、單／複式交分轉轍內弧線、道岔編號與編輯控制點
 */
function drawNodeGeometry(
  ctx: CanvasRenderingContext2D,
  node: ComputedNode,
  lineMap: Map<string, RailLine>,
  theme: ThemePalette,
  cellPx: number,
  baseTrackWidth: number,
  showSwitchGaps: boolean,
  cornerMode: 'rounded' | 'sharp',
  showHandles: boolean,
  isSelected: boolean,
  isHovered: boolean,
): void {
  const pos = gridToWorld(node.point, cellPx);
  const firstRay = node.rays[0];
  const line = firstRay ? lineMap.get(firstRay.lineId) : undefined;
  const primaryColor = resolveLineColor(line, theme);
  const strokeWidth = Math.max(2, baseTrackWidth * (line ? line.width / 4 : 1));

  ctx.save();

  // 1. 繪製「單式交分 / 複式交分」的轉轍內弧線（Slip Curves）
  for (const slipPair of node.slipPairs) {
    const isActive = isPairActiveAtNode(node, slipPair);
    const radius = computeSafeCurveRadius(node, slipPair, cellPx * 0.56, cellPx);
    const uA = dirUnitVec(slipPair[0]);
    const uB = dirUnitVec(slipPair[1]);
    const ax = pos.wx + uA.ux * radius;
    const ay = pos.wy + uA.uy * radius;
    const bx = pos.wx + uB.ux * radius;
    const by = pos.wy + uB.uy * radius;

    if (!showSwitchGaps || isActive) {
      // 開通狀態或靜態全顯模式：繪製完整流暢的轉轍弧線
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(pos.wx, pos.wy, bx, by);
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = isActive ? strokeWidth : Math.max(2, strokeWidth * 0.75);
      ctx.lineCap = 'round';
      ctx.stroke();
    } else {
      // 缺口開通模式下未開通的交分弧：在弧線中段繪製淡色短弧作為結構提示，兩端留出缺口
      const pStart = evalQuadBezier(ax, ay, pos.wx, pos.wy, bx, by, 0.22);
      const pMid = evalQuadBezier(ax, ay, pos.wx, pos.wy, bx, by, 0.5);
      const pEnd = evalQuadBezier(ax, ay, pos.wx, pos.wy, bx, by, 0.78);
      // 反推中段近似控制點
      const ctrlX = 2 * pMid.x - 0.5 * (pStart.x + pEnd.x);
      const ctrlY = 2 * pMid.y - 0.5 * (pStart.y + pEnd.y);

      ctx.beginPath();
      ctx.moveTo(pStart.x, pStart.y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, pEnd.x, pEnd.y);
      ctx.strokeStyle = hexToRgba(primaryColor, theme.isDark ? 0.42 : 0.35);
      ctx.lineWidth = Math.max(1.6, strokeWidth * 0.58);
      ctx.lineCap = 'butt';
      ctx.stroke();
    }
  }

  // 2. 繪製一般 135° 平滑圓弧（靜態模式僅繪製純彎道；缺口開通模式另包含側向開通道岔）
  if (cornerMode === 'rounded' && (showSwitchGaps || node.effectiveKind === 'bend')) {
    for (const pair of node.activePairs) {
      if (dirDiff(pair[0], pair[1]) !== 3) continue;
      // 交分弧線已在上方繪製，避免重複
      const isSlip = node.slipPairs.some(
        ([a, b]) => (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0]),
      );
      if (isSlip) continue;

      const radius = computeSafeCurveRadius(node, pair, cellPx * 0.36, cellPx);
      const uA = dirUnitVec(pair[0]);
      const uB = dirUnitVec(pair[1]);
      ctx.beginPath();
      ctx.moveTo(pos.wx + uA.ux * radius, pos.wy + uA.uy * radius);
      ctx.quadraticCurveTo(pos.wx, pos.wy, pos.wx + uB.ux * radius, pos.wy + uB.uy * radius);
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = strokeWidth;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  // 3. 複式／單式交分中心藍點（受道岔標點開關統一控制；關閉時僅於選取或游標懸停顯示）
  if (
    (showHandles || isSelected || isHovered) &&
    (node.effectiveKind === 'double-slip' ||
      node.effectiveKind === 'single-slip-1' ||
      node.effectiveKind === 'single-slip-2')
  ) {
    ctx.beginPath();
    ctx.arc(pos.wx, pos.wy, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = theme.switchIndicator;
    ctx.fill();
  }

  // 4. 道岔編號標籤（例如 11A）
  if (node.label) {
    ctx.font = '700 10px "JetBrains Mono", "Noto Sans TC", monospace';
    ctx.fillStyle = theme.textColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(node.label, pos.wx + 8, pos.wy - 8);
  }

  // 5. 編輯模式／道岔切換模式下的節點互動控制點
  const isInterestingJunction = node.allowedModes.length > 1 || node.isSwitchable;
  if (isSelected || isHovered || (showHandles && isInterestingJunction)) {
    const radius = isSelected || isHovered ? 7.5 : 4.2;
    ctx.beginPath();
    ctx.arc(pos.wx, pos.wy, radius, 0, Math.PI * 2);
    if (isSelected) {
      ctx.fillStyle = hexToRgba(theme.selectionAccent, 0.22);
      ctx.fill();
      ctx.strokeStyle = theme.selectionAccent;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    } else if (isHovered) {
      ctx.fillStyle = hexToRgba(theme.switchIndicator, 0.25);
      ctx.fill();
      ctx.strokeStyle = theme.switchIndicator;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = theme.canvasBg;
      ctx.fill();
      ctx.strokeStyle = node.isSwitchable ? theme.switchIndicator : theme.mutedText;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  ctx.restore();
}

function computeSafeCurveRadius(
  node: ComputedNode,
  pair: RoutePair,
  desiredPx: number,
  cellPx: number,
): number {
  const rayA = node.rays.find((r) => r.dir === pair[0]);
  const rayB = node.rays.find((r) => r.dir === pair[1]);
  const scale = cellPx / UNITS_PER_CELL;
  let minLen = desiredPx / 0.45;
  if (rayA) {
    minLen = Math.min(
      minLen,
      Math.hypot(rayA.otherPoint.x - node.point.x, rayA.otherPoint.y - node.point.y) * scale,
    );
  }
  if (rayB) {
    minLen = Math.min(
      minLen,
      Math.hypot(rayB.otherPoint.x - node.point.x, rayB.otherPoint.y - node.point.y) * scale,
    );
  }
  return Math.min(desiredPx, minLen * 0.45);
}

function evalQuadBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number,
): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
    y: mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
  };
}

function drawFacility(
  ctx: CanvasRenderingContext2D,
  fac: FacilityItem,
  levelMap: Map<string, ElevationLevel>,
  theme: ThemePalette,
  cellPx: number,
  isSelected: boolean,
): void {
  const { wx, wy } = gridToWorld(fac.pos, cellPx);
  const color = fac.color || theme.textColor;

  ctx.save();
  ctx.translate(wx, wy);

  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(theme.selectionAccent, 0.2);
    ctx.fill();
    ctx.strokeStyle = theme.selectionAccent;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  switch (fac.kind) {
    case 'stairs':
    case 'escalator': {
      ctx.save();
      ctx.rotate(dirAngleRad(fac.rotation));
      const w = 20;
      const h = 12;
      ctx.fillStyle = theme.canvasBg;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, -w / 2, -h / 2 - 3, w, h, 2);
      ctx.fill();
      ctx.stroke();

      // 階梯條紋
      for (let x = -w / 2 + 4; x < w / 2 - 2; x += 4) {
        ctx.beginPath();
        ctx.moveTo(x, -h / 2 - 1);
        ctx.lineTo(x, h / 2 - 5);
        ctx.stroke();
      }
      if (fac.kind === 'escalator') {
        ctx.strokeStyle = theme.selectionAccent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-5, 0);
        ctx.lineTo(5, -6);
        ctx.stroke();
      }
      ctx.restore();
      const targetLv = fac.toLevelId ? levelMap.get(fac.toLevelId) : undefined;
      const caption = fac.text || (targetLv ? `↕${targetLv.shortName}` : fac.kind === 'stairs' ? '樓梯' : '電扶梯');
      ctx.font = '700 9.5px "Noto Sans TC", system-ui, sans-serif';
      ctx.fillStyle = theme.textColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(caption, 0, 5.5);
      break;
    }

    case 'elevator': {
      const s = 15;
      ctx.fillStyle = theme.canvasBg;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      roundRectPath(ctx, -s / 2, -s / 2 - 3.5, s, s, 3);
      ctx.fill();
      ctx.stroke();
      ctx.font = '700 9px "JetBrains Mono", sans-serif';
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('EV', 0, -3);

      const targetLv = fac.toLevelId ? levelMap.get(fac.toLevelId) : undefined;
      const caption = fac.text || (targetLv ? `↕${targetLv.shortName}` : '');
      if (caption) {
        ctx.font = '700 9.5px "Noto Sans TC", system-ui, sans-serif';
        ctx.fillStyle = theme.textColor;
        ctx.textBaseline = 'top';
        ctx.fillText(caption, 0, 5.5);
      }
      break;
    }

    case 'signal': {
      ctx.save();
      ctx.rotate(dirAngleRad(fac.rotation));
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      // 號誌桿與底座
      ctx.beginPath();
      ctx.moveTo(-8, 7);
      ctx.lineTo(-8, -7);
      ctx.moveTo(-8, 0);
      ctx.lineTo(1, 0);
      ctx.stroke();
      // 號誌燈圓頭
      ctx.beginPath();
      ctx.arc(6, 0, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#22C55E';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      if (fac.text) {
        ctx.font = '600 10px "JetBrains Mono", "Noto Sans TC", sans-serif';
        ctx.fillStyle = theme.textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(fac.text, 0, 10);
      }
      break;
    }

    case 'stop-marker': {
      // 停車位置目標（菱形 X 牌）
      ctx.fillStyle = theme.canvasBg;
      ctx.strokeStyle = '#EA580C';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(8, 0);
      ctx.lineTo(0, 8);
      ctx.lineTo(-8, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-3.5, -3.5);
      ctx.lineTo(3.5, 3.5);
      ctx.moveTo(3.5, -3.5);
      ctx.lineTo(-3.5, 3.5);
      ctx.stroke();

      if (fac.text) {
        ctx.font = '700 10px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#EA580C';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(fac.text, 0, 10);
      }
      break;
    }

    case 'level-crossing': {
      // 平交道交叉警標（X 型平交道標誌）
      ctx.save();
      ctx.rotate(dirAngleRad(fac.rotation));
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(8, 8);
      ctx.moveTo(8, -8);
      ctx.lineTo(-8, 8);
      ctx.stroke();
      ctx.restore();
      if (fac.text) {
        ctx.font = '600 10px "Noto Sans TC", sans-serif';
        ctx.fillStyle = theme.textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(fac.text, 0, 11);
      }
      break;
    }

    case 'station-building': {
      const label = fac.text || '站房 / 剪票口';
      ctx.font = '700 12px "Noto Sans TC", system-ui, sans-serif';
      const tw = Math.max(54, ctx.measureText(label).width + 18);
      const th = 26;
      ctx.fillStyle = theme.canvasBg;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      roundRectPath(ctx, -tw / 2, -th / 2, tw, th, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 0.5);
      break;
    }

    case 'label': {
      const text = fac.text || '標註文字';
      ctx.font = '600 13px "Noto Sans TC", system-ui, sans-serif';
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 0);
      break;
    }
  }

  ctx.restore();
}

function drawCrossLevelBadge(
  ctx: CanvasRenderingContext2D,
  badge: CrossLevelTransferBadge,
  theme: ThemePalette,
  cellPx: number,
): void {
  const { wx, wy } = gridToWorld(badge.point, cellPx);
  const bg = badge.direction === 'departing' ? badge.toLevel.badgeColor : badge.fromLevel.badgeColor;
  drawTinyPill(ctx, wx, wy - 16, badge.label, bg || theme.rampBadgeBg, '#FFFFFF');
}

function drawTinyPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  bg: string,
  fg: string,
): void {
  ctx.save();
  ctx.font = '700 10px "Noto Sans TC", system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const w = tw + 10;
  const h = 17;
  ctx.fillStyle = bg;
  roundRectPath(ctx, cx - w / 2, cy - h / 2, w, h, 8);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawInteractivePreviews(
  ctx: CanvasRenderingContext2D,
  preview: RenderPreviewState,
  theme: ThemePalette,
  cellPx: number,
  trackWidth: number,
): void {
  ctx.save();

  // 1A. 跟隨游標延伸的軌道預覽段（虛線）
  if (preview.previewPaths && preview.previewPaths.length > 0) {
    ctx.strokeStyle = theme.selectionAccent;
    ctx.lineWidth = trackWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([8, 6]);
    for (const path of preview.previewPaths) {
      if (path.length < 2) continue;
      ctx.beginPath();
      const first = gridToWorld(path[0], cellPx);
      ctx.moveTo(first.wx, first.wy);
      for (let i = 1; i < path.length; i++) {
        const pt = gridToWorld(path[i], cellPx);
        ctx.lineTo(pt.wx, pt.wy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // 1B. 連續拉線已點擊鎖定的基準折線段（實線高亮疊於上方）
  if (preview.committedPaths && preview.committedPaths.length > 0) {
    ctx.strokeStyle = theme.selectionAccent;
    ctx.lineWidth = trackWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const path of preview.committedPaths) {
      if (path.length < 2) continue;
      ctx.beginPath();
      const first = gridToWorld(path[0], cellPx);
      ctx.moveTo(first.wx, first.wy);
      for (let i = 1; i < path.length; i++) {
        const pt = gridToWorld(path[i], cellPx);
        ctx.lineTo(pt.wx, pt.wy);
      }
      ctx.stroke();
    }
  }

  // 1C. 連續拉線基準起點與轉折基準點標記（最新基準點加大實心凸顯，再次點擊即可確定完成）
  if (preview.anchorPoints && preview.anchorPoints.length > 0) {
    const lastIdx = preview.anchorPoints.length - 1;
    for (let i = 0; i < preview.anchorPoints.length; i++) {
      const { wx, wy } = gridToWorld(preview.anchorPoints[i], cellPx);
      const isLatest = i === lastIdx;
      ctx.beginPath();
      ctx.arc(wx, wy, isLatest ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isLatest ? theme.selectionAccent : '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = isLatest ? '#FFFFFF' : theme.selectionAccent;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // 2. 印章組件預覽
  if (preview.previewStampSegments && preview.previewStampSegments.length > 0) {
    ctx.strokeStyle = theme.selectionAccent;
    ctx.lineWidth = trackWidth;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    for (const seg of preview.previewStampSegments) {
      const a = gridToWorld(seg.p1, cellPx);
      const b = gridToWorld(seg.p2, cellPx);
      ctx.moveTo(a.wx, a.wy);
      ctx.lineTo(b.wx, b.wy);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 3. 矩形預覽（月台或車站區域）
  if (preview.previewRect) {
    const a = gridToWorld(preview.previewRect.p1, cellPx);
    const b = gridToWorld(preview.previewRect.p2, cellPx);
    const x = Math.min(a.wx, b.wx);
    const y = Math.min(a.wy, b.wy);
    const w = Math.abs(b.wx - a.wx);
    const h = Math.abs(b.wy - a.wy);
    ctx.fillStyle =
      preview.previewRect.kind === 'platform'
        ? hexToRgba(theme.platformStroke, 0.25)
        : hexToRgba(theme.zoneBorder, 0.12);
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = theme.selectionAccent;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
  }

  // 4. 多邊形月台繪製中預覽
  if (preview.previewPoly && preview.previewPoly.length > 0) {
    const pts = preview.previewPoly.map((p) => gridToWorld(p, cellPx));
    ctx.beginPath();
    ctx.moveTo(pts[0].wx, pts[0].wy);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].wx, pts[i].wy);
    }
    if (preview.hoverGrid) {
      const hPt = gridToWorld(preview.hoverGrid, cellPx);
      ctx.lineTo(hPt.wx, hPt.wy);
    }
    if (pts.length >= 2) {
      ctx.fillStyle = hexToRgba(theme.platformStroke, 0.2);
      ctx.fill();
    }
    ctx.strokeStyle = theme.selectionAccent;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let i = 0; i < pts.length; i++) {
      ctx.beginPath();
      ctx.arc(pts[i].wx, pts[i].wy, i === 0 ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? theme.selectionAccent : '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = theme.selectionAccent;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
  }

  // 5. 吸附游標十字準星（按住 Alt 0.5 格時變為琥珀色提醒）
  if (preview.hoverGrid) {
    const { wx, wy } = gridToWorld(preview.hoverGrid, cellPx);
    const snapColor = preview.altHalfGrid ? '#F59E0B' : theme.selectionAccent;
    ctx.beginPath();
    ctx.arc(wx, wy, preview.altHalfGrid ? 4.8 : 4, 0, Math.PI * 2);
    ctx.fillStyle = snapColor;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(wx, wy, 9, 0, Math.PI * 2);
    ctx.strokeStyle = hexToRgba(snapColor, 0.45);
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  ctx.restore();
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return `rgba(59,130,246,${alpha})`;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
