import { resolveLineColor, resolveTheme } from '../data/themes';
import {
  DEFAULT_CELL_PX,
  UNITS_PER_CELL,
  type ComputedNode,
  type Dir8,
  type ElevationLevel,
  type FacilityItem,
  type LevelCrossingPoint,
  type Platform,
  type ProjectData,
  type RailLine,
  type RoutePair,
  type StationZone,
  type ThemePalette,
  type TrackSegment,
} from '../types/track';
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
import { renderCanvas } from './renderer';
import { isPairActiveAtNode, isRayActiveAtNode } from './topology';

export interface ExportConfig {
  mode: 'full' | 'station-floor';
  format: 'svg' | 'png';
  scale: 1 | 2 | 4;
  zoneId?: string;
  levelId?: string;
  includeHeader: boolean;
  includeLegend: boolean;
  transparentBg: boolean;
  showSwitchGaps: boolean;
}

interface ExportBounds {
  minX: number;
  minY: number;
  width: number;
  height: number;
  headerHeight: number;
  footerHeight: number;
  titleText: string;
  subtitleText: string;
  zone?: StationZone;
  onlyLevel?: ElevationLevel;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

export function computeExportBounds(project: ProjectData, config: ExportConfig): ExportBounds {
  const cellPx = DEFAULT_CELL_PX;
  const headerHeight = config.includeHeader ? 54 : 0;
  const footerHeight = config.includeLegend ? 40 : 0;

  if (config.mode === 'station-floor' && config.zoneId) {
    const zone = project.stationZones.find((z) => z.id === config.zoneId);
    const lv = project.levels.find((l) => l.id === config.levelId);
    if (zone) {
      const p1 = gridToWorld({ x: zone.x1, y: zone.y1 }, cellPx);
      const p2 = gridToWorld({ x: zone.x2, y: zone.y2 }, cellPx);
      const pad = cellPx * 1.4;
      const minX = Math.min(p1.wx, p2.wx) - pad;
      const minY = Math.min(p1.wy, p2.wy) - pad;
      const maxX = Math.max(p1.wx, p2.wx) + pad;
      const maxY = Math.max(p1.wy, p2.wy) + pad;
      return {
        minX,
        minY,
        width: Math.max(cellPx * 6, maxX - minX),
        height: Math.max(cellPx * 4, maxY - minY),
        headerHeight,
        footerHeight,
        titleText: lv ? `${zone.name} — ${lv.name}` : zone.name,
        subtitleText: zone.subtitle || project.title,
        zone,
        onlyLevel: lv,
      };
    }
  }

  // 全圖模式：計算所有可見軌道、月台、設施與站區的最小包圍盒
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const visibleIds = new Set(project.levels.filter((l) => l.visible).map((l) => l.id));
  const includePt = (wx: number, wy: number) => {
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
  };

  for (const seg of project.segments) {
    if (!visibleIds.has(seg.levelId)) continue;
    const a = gridToWorld(seg.p1, cellPx);
    const b = gridToWorld(seg.p2, cellPx);
    includePt(a.wx, a.wy);
    includePt(b.wx, b.wy);
  }
  for (const pl of project.platforms) {
    if (!visibleIds.has(pl.levelId)) continue;
    for (const pt of pl.points) {
      const w = gridToWorld(pt, cellPx);
      includePt(w.wx, w.wy);
    }
  }
  for (const fac of project.facilities) {
    if (!visibleIds.has(fac.levelId)) continue;
    const w = gridToWorld(fac.pos, cellPx);
    includePt(w.wx, w.wy);
  }
  if (project.style.showStationZones) {
    for (const z of project.stationZones) {
      const a = gridToWorld({ x: z.x1, y: z.y1 }, cellPx);
      const b = gridToWorld({ x: z.x2, y: z.y2 }, cellPx);
      includePt(a.wx, a.wy);
      includePt(b.wx, b.wy);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = cellPx * 16;
    maxY = cellPx * 10;
  }

  const pad = cellPx * 1.8;
  return {
    minX: minX - pad,
    minY: minY - pad,
    width: Math.max(cellPx * 8, maxX - minX + pad * 2),
    height: Math.max(cellPx * 5, maxY - minY + pad * 2),
    headerHeight,
    footerHeight,
    titleText: project.title || '鐵道配線圖',
    subtitleText: 'TrackPainter 全路線配線圖',
  };
}

/** 渲染高解析度 PNG（直接使用主 Canvas 引擎並加上專業標題列與圖例列） */
export function renderExportToCanvas(
  canvas: HTMLCanvasElement,
  project: ProjectData,
  nodes: Map<string, ComputedNode>,
  config: ExportConfig,
): void {
  const bounds = computeExportBounds(project, config);
  const totalW = Math.ceil(bounds.width);
  const totalH = Math.ceil(bounds.height + bounds.headerHeight + bounds.footerHeight);
  const scale = config.scale;

  canvas.width = totalW * scale;
  canvas.height = totalH * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const exportProject: ProjectData = {
    ...project,
    style: {
      ...project.style,
      showGrid: false,
      showNodeHandles: false,
      showSwitchGaps: config.showSwitchGaps,
    },
  };
  const theme = resolveTheme(exportProject.style);

  ctx.save();
  ctx.scale(scale, scale);

  if (!config.transparentBg) {
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, totalW, totalH);
  } else {
    ctx.clearRect(0, 0, totalW, totalH);
  }

  // 繪製主配線區域（於 headerHeight 下方裁切繪製）
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, bounds.headerHeight, totalW, bounds.height);
  ctx.clip();
  ctx.translate(0, bounds.headerHeight);

  if (config.transparentBg) {
    // 暫以離屏畫布轉印避免 renderCanvas 填背景
    const temp = document.createElement('canvas');
    temp.width = totalW * scale;
    temp.height = Math.ceil(bounds.height) * scale;
    const tCtx = temp.getContext('2d')!;
    tCtx.scale(scale, scale);
    renderCanvas(tCtx, {
      project: {
        ...exportProject,
        style: { ...exportProject.style, customCanvasBg: 'rgba(0,0,0,0)' },
      },
      nodes,
      activeLevelId: bounds.onlyLevel?.id ?? project.levels[0]?.id ?? 'L-1F',
      levelViewMode: bounds.onlyLevel ? 'solo' : 'all',
      selection: { type: 'none', id: null },
      viewport: { offsetX: -bounds.minX, offsetY: -bounds.minY, zoom: 1 },
      width: totalW,
      height: Math.ceil(bounds.height),
      isExport: true,
      onlyLevelId: bounds.onlyLevel?.id,
      clipZone: bounds.zone,
    });
    ctx.drawImage(temp, 0, 0, totalW, Math.ceil(bounds.height));
  } else {
    renderCanvas(ctx, {
      project: exportProject,
      nodes,
      activeLevelId: bounds.onlyLevel?.id ?? project.levels[0]?.id ?? 'L-1F',
      levelViewMode: bounds.onlyLevel ? 'solo' : 'all',
      selection: { type: 'none', id: null },
      viewport: { offsetX: -bounds.minX, offsetY: -bounds.minY, zoom: 1 },
      width: totalW,
      height: Math.ceil(bounds.height),
      isExport: true,
      onlyLevelId: bounds.onlyLevel?.id,
      clipZone: bounds.zone,
    });
  }
  ctx.restore();

  // 標題列
  if (config.includeHeader) {
    ctx.fillStyle = theme.isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)';
    ctx.fillRect(0, 0, totalW, bounds.headerHeight);
    ctx.strokeStyle = theme.gridMajor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, bounds.headerHeight - 0.5);
    ctx.lineTo(totalW, bounds.headerHeight - 0.5);
    ctx.stroke();

    ctx.fillStyle = theme.textColor;
    ctx.font = '700 18px "Noto Sans TC", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(bounds.titleText, 20, 22);

    ctx.fillStyle = theme.mutedText;
    ctx.font = '500 11.5px "Noto Sans TC", system-ui, sans-serif';
    ctx.fillText(bounds.subtitleText, 20, 41);

    if (bounds.onlyLevel) {
      const badgeText = `單層輸出 · ${bounds.onlyLevel.shortName}`;
      ctx.font = '700 11px "Noto Sans TC", system-ui, sans-serif';
      const bw = ctx.measureText(badgeText).width + 18;
      ctx.fillStyle = bounds.onlyLevel.badgeColor;
      ctx.fillRect(totalW - bw - 20, 15, bw, 24);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.fillText(badgeText, totalW - bw / 2 - 20, 27.5);
    }
  }

  // 圖例列
  if (config.includeLegend) {
    const fy = bounds.headerHeight + bounds.height;
    ctx.fillStyle = theme.isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)';
    ctx.fillRect(0, fy, totalW, bounds.footerHeight);
    ctx.strokeStyle = theme.gridMajor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, fy + 0.5);
    ctx.lineTo(totalW, fy + 0.5);
    ctx.stroke();

    const usedLineIds = new Set(
      project.segments
        .filter((s) => (!bounds.onlyLevel ? true : s.levelId === bounds.onlyLevel.id))
        .map((s) => s.lineId),
    );
    const usedLines = project.lines.filter((l) => usedLineIds.has(l.id));
    let lx = 20;
    const ly = fy + bounds.footerHeight / 2;
    ctx.font = '600 11.5px "Noto Sans TC", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const line of usedLines) {
      const col = resolveLineColor(line, theme);
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 20, ly);
      ctx.stroke();
      lx += 26;
      ctx.fillStyle = theme.textColor;
      ctx.fillText(line.name, lx, ly);
      lx += ctx.measureText(line.name).width + 18;
    }
  }

  ctx.restore();
}

/** 產生可無限縮放的原生向量 SVG 字串 */
export function buildExportSvgString(
  project: ProjectData,
  nodes: Map<string, ComputedNode>,
  config: ExportConfig,
): string {
  const bounds = computeExportBounds(project, config);
  const totalW = Math.ceil(bounds.width);
  const totalH = Math.ceil(bounds.height + bounds.headerHeight + bounds.footerHeight);
  const cellPx = DEFAULT_CELL_PX;

  const exportStyle = { ...project.style, showSwitchGaps: config.showSwitchGaps };
  const theme = resolveTheme(exportStyle);
  const lineMap = new Map<string, RailLine>(project.lines.map((l) => [l.id, l]));
  const levelMap = new Map<string, ElevationLevel>(project.levels.map((l) => [l.id, l]));

  const orderedLevels = [...project.levels]
    .filter((lv) => (bounds.onlyLevel ? lv.id === bounds.onlyLevel.id : lv.visible))
    .sort((a, b) => a.elevation - b.elevation);
  const visibleLevelIds = new Set(orderedLevels.map((l) => l.id));
  const crossings =
    orderedLevels.length > 1
      ? detectLevelCrossings(project.segments, project.levels, visibleLevelIds)
      : [];

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" font-family="'Noto Sans TC', 'Microsoft JhengHei', sans-serif">`,
  );

  // 定義雨棚斜紋 pattern 與主畫布裁切區
  const hatchColor = theme.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)';
  parts.push(`<defs>
  <pattern id="canopy-hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <line x1="0" y1="0" x2="0" y2="10" stroke="${hatchColor}" stroke-width="1.2" />
  </pattern>
  <clipPath id="map-clip">
    <rect x="0" y="${bounds.headerHeight}" width="${totalW}" height="${Math.ceil(bounds.height)}" />
  </clipPath>
</defs>`);

  if (!config.transparentBg) {
    parts.push(`<rect x="0" y="0" width="${totalW}" height="${totalH}" fill="${theme.canvasBg}" />`);
  }

  // 主配線圖層
  parts.push(`<g clip-path="url(#map-clip)">`);
  parts.push(
    `<g transform="translate(${fmt(-bounds.minX)}, ${fmt(bounds.headerHeight - bounds.minY)})">`,
  );

  // 全圖站區虛線框
  if (project.style.showStationZones && !bounds.zone) {
    for (const z of project.stationZones) {
      const a = gridToWorld({ x: z.x1, y: z.y1 }, cellPx);
      const b = gridToWorld({ x: z.x2, y: z.y2 }, cellPx);
      const x = Math.min(a.wx, b.wx);
      const y = Math.min(a.wy, b.wy);
      const w = Math.abs(b.wx - a.wx);
      const h = Math.abs(b.wy - a.wy);
      parts.push(
        `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" fill="${z.color}" fill-opacity="0.05" stroke="${z.color}" stroke-width="1.6" stroke-dasharray="8 5" />`,
      );
      parts.push(
        `<text x="${fmt(x + 6)}" y="${fmt(y - 6)}" font-size="12" font-weight="700" fill="${z.color}">${escapeXml(z.name)}</text>`,
      );
    }
  }

  for (const level of orderedLevels) {
    parts.push(`<g data-level="${escapeXml(level.shortName)}">`);

    // 1. 月台
    for (const pl of project.platforms.filter((p) => p.levelId === level.id)) {
      parts.push(svgPlatform(pl, theme, cellPx));
    }

    // 2. 立體交會橋梁標誌
    for (const cr of crossings.filter((c) => c.upperSeg.levelId === level.id)) {
      parts.push(svgOverpassBridge(cr, theme, cellPx, project.style.trackWidth));
    }

    // 3. 軌道線段
    for (const seg of project.segments.filter((s) => s.levelId === level.id)) {
      parts.push(
        svgTrackSegment(
          seg,
          nodes,
          lineMap,
          levelMap,
          theme,
          cellPx,
          project.style.trackWidth,
          config.showSwitchGaps,
          project.style.cornerMode,
          Boolean(bounds.onlyLevel),
        ),
      );
    }

    // 4. 節點圓弧與交分轉轍內弧線
    for (const node of nodes.values()) {
      if (node.levelId !== level.id) continue;
      parts.push(
        svgNodeGeometry(
          node,
          lineMap,
          theme,
          cellPx,
          project.style.trackWidth,
          config.showSwitchGaps,
          project.style.cornerMode,
        ),
      );
    }

    // 5. 站務與號誌設施
    for (const fac of project.facilities.filter((f) => f.levelId === level.id)) {
      parts.push(svgFacility(fac, levelMap, theme, cellPx));
    }

    // 6. 單層跨層銜接標示牌
    if (bounds.onlyLevel) {
      const badges = getCrossLevelBadgesForLevel(
        project.segments,
        project.levels,
        level.id,
        bounds.zone,
      );
      for (const b of badges) {
        parts.push(svgCrossLevelBadge(b, theme, cellPx));
      }
    }

    parts.push(`</g>`);
  }

  parts.push(`</g></g>`);

  // 標題列
  if (config.includeHeader) {
    const hdrBg = theme.isDark ? '#0F172A' : '#FFFFFF';
    parts.push(`<rect x="0" y="0" width="${totalW}" height="${bounds.headerHeight}" fill="${hdrBg}" />`);
    parts.push(
      `<line x1="0" y1="${bounds.headerHeight}" x2="${totalW}" y2="${bounds.headerHeight}" stroke="${theme.gridMajor}" stroke-width="1" />`,
    );
    parts.push(
      `<text x="20" y="25" font-size="18" font-weight="700" fill="${theme.textColor}">${escapeXml(bounds.titleText)}</text>`,
    );
    parts.push(
      `<text x="20" y="43" font-size="11.5" fill="${theme.mutedText}">${escapeXml(bounds.subtitleText)}</text>`,
    );
  }

  // 圖例列
  if (config.includeLegend) {
    const fy = bounds.headerHeight + Math.ceil(bounds.height);
    const ftrBg = theme.isDark ? '#0F172A' : '#FFFFFF';
    parts.push(`<rect x="0" y="${fy}" width="${totalW}" height="${bounds.footerHeight}" fill="${ftrBg}" />`);
    parts.push(
      `<line x1="0" y1="${fy}" x2="${totalW}" y2="${fy}" stroke="${theme.gridMajor}" stroke-width="1" />`,
    );
    const usedLineIds = new Set(
      project.segments
        .filter((s) => (!bounds.onlyLevel ? true : s.levelId === bounds.onlyLevel.id))
        .map((s) => s.lineId),
    );
    const usedLines = project.lines.filter((l) => usedLineIds.has(l.id));
    let lx = 20;
    const ly = fy + bounds.footerHeight / 2;
    for (const line of usedLines) {
      const col = resolveLineColor(line, theme);
      parts.push(
        `<line x1="${lx}" y1="${ly}" x2="${lx + 20}" y2="${ly}" stroke="${col}" stroke-width="4" stroke-linecap="round" />`,
      );
      lx += 26;
      parts.push(
        `<text x="${lx}" y="${ly + 4}" font-size="11.5" font-weight="600" fill="${theme.textColor}">${escapeXml(line.name)}</text>`,
      );
      lx += line.name.length * 12 + 24;
    }
  }

  parts.push(`</svg>`);
  return parts.join('\n');
}

function svgPlatform(pl: Platform, theme: ThemePalette, cellPx: number): string {
  if (pl.points.length < 3) return '';
  const ptsStr = pl.points
    .map((p) => {
      const w = gridToWorld(p, cellPx);
      return `${fmt(w.wx)},${fmt(w.wy)}`;
    })
    .join(' ');
  const out: string[] = [];
  out.push(
    `<polygon points="${ptsStr}" fill="${pl.color || theme.platformFill}" stroke="${theme.platformStroke}" stroke-width="1.6" stroke-linejoin="round" />`,
  );
  if (pl.showCanopy) {
    out.push(`<polygon points="${ptsStr}" fill="url(#canopy-hatch)" />`);
  }
  if (pl.showSafetyLine) {
    out.push(
      `<polygon points="${ptsStr}" fill="none" stroke="${theme.platformSafetyLine}" stroke-width="2.2" stroke-dasharray="7 4" />`,
    );
  }
  const c = gridToWorld(polygonCentroid(pl.points), cellPx);
  if (pl.name && pl.trackNumbers) {
    out.push(
      `<text x="${fmt(c.wx)}" y="${fmt(c.wy - 4)}" text-anchor="middle" font-size="12" font-weight="600" fill="${theme.platformText}">${escapeXml(pl.name)}</text>`,
    );
    out.push(
      `<text x="${fmt(c.wx)}" y="${fmt(c.wy + 11)}" text-anchor="middle" font-size="11" font-weight="700" fill="${theme.mutedText}">${escapeXml(pl.trackNumbers)}</text>`,
    );
  } else if (pl.name || pl.trackNumbers) {
    out.push(
      `<text x="${fmt(c.wx)}" y="${fmt(c.wy + 4)}" text-anchor="middle" font-size="12" font-weight="600" fill="${theme.platformText}">${escapeXml(pl.name || pl.trackNumbers || '')}</text>`,
    );
  }
  return out.join('\n');
}

function svgOverpassBridge(
  cr: LevelCrossingPoint,
  theme: ThemePalette,
  cellPx: number,
  baseTrackWidth: number,
): string {
  const scale = cellPx / UNITS_PER_CELL;
  const cx = cr.x * scale;
  const cy = cr.y * scale;
  const spanHalf = cellPx * 0.34;
  const deckHalf = baseTrackWidth * 0.5 + 5.5;
  const flare = 4.8;
  const upperDeg = (cr.upperAngleRad * 180) / Math.PI;

  const lines: string[] = [];
  lines.push(`<g transform="translate(${fmt(cx)}, ${fmt(cy)}) rotate(${fmt(upperDeg)})">`);
  lines.push(
    `<rect x="${fmt(-spanHalf)}" y="${fmt(-deckHalf - 1.5)}" width="${fmt(spanHalf * 2)}" height="${fmt((deckHalf + 1.5) * 2)}" fill="${theme.canvasBg}" />`,
  );
  for (const side of [-1, 1]) {
    const y = deckHalf * side;
    const d = `M ${fmt(-spanHalf - flare * 0.75)} ${fmt(y + flare * 0.75 * side)} L ${fmt(-spanHalf)} ${fmt(y)} L ${fmt(spanHalf)} ${fmt(y)} L ${fmt(spanHalf + flare * 0.75)} ${fmt(y + flare * 0.75 * side)}`;
    lines.push(
      `<path d="${d}" fill="none" stroke="${theme.bridgeMarker}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }
  lines.push(`</g>`);
  return lines.join('\n');
}

function computeSafeRadiusSvg(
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

function computeTrimSvg(
  node: ComputedNode | undefined,
  rayDir: Dir8,
  segLenPx: number,
  cellPx: number,
  showSwitchGaps: boolean,
  cornerMode: 'rounded' | 'sharp',
): { trimPx: number; isGapped: boolean } {
  if (!node) return { trimPx: 0, isGapped: false };
  if (!showSwitchGaps) {
    if (node.effectiveKind === 'bend' && cornerMode === 'rounded' && node.activePairs[0]) {
      return {
        trimPx: computeSafeRadiusSvg(node, node.activePairs[0], cellPx * 0.36, cellPx),
        isGapped: false,
      };
    }
    return { trimPx: 0, isGapped: false };
  }
  if (node.isSwitchable && !isRayActiveAtNode(node, rayDir)) {
    return { trimPx: Math.min(cellPx * 0.34, segLenPx * 0.42), isGapped: true };
  }
  const activeTurnPair = node.activePairs.find(
    ([a, b]) => (a === rayDir || b === rayDir) && dirDiff(a, b) === 3,
  );
  if (activeTurnPair) {
    const isSlip = node.slipPairs.some(
      ([sa, sb]) =>
        (sa === activeTurnPair[0] && sb === activeTurnPair[1]) ||
        (sa === activeTurnPair[1] && sb === activeTurnPair[0]),
    );
    if (isSlip) {
      return {
        trimPx: computeSafeRadiusSvg(node, activeTurnPair, cellPx * 0.56, cellPx),
        isGapped: false,
      };
    }
    if (cornerMode === 'rounded') {
      return {
        trimPx: computeSafeRadiusSvg(node, activeTurnPair, cellPx * 0.36, cellPx),
        isGapped: false,
      };
    }
  }
  return { trimPx: 0, isGapped: false };
}

function svgTrackSegment(
  seg: TrackSegment,
  nodes: Map<string, ComputedNode>,
  lineMap: Map<string, RailLine>,
  levelMap: Map<string, ElevationLevel>,
  theme: ThemePalette,
  cellPx: number,
  baseTrackWidth: number,
  showSwitchGaps: boolean,
  cornerMode: 'rounded' | 'sharp',
  isSingleFloor: boolean,
): string {
  const dir12 = dirBetween(seg.p1, seg.p2);
  if (dir12 === null) return '';
  const dir21 = ((dir12 + 4) % 8) as Dir8;
  const w1 = gridToWorld(seg.p1, cellPx);
  const w2 = gridToWorld(seg.p2, cellPx);
  const dx = w2.wx - w1.wx;
  const dy = w2.wy - w1.wy;
  const len = Math.hypot(dx, dy);
  if (len < 1) return '';
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const n1 = nodes.get(nodeKey(seg.levelId, seg.p1));
  const n2 = nodes.get(nodeKey(seg.levelId, seg.p2));
  const t1 = computeTrimSvg(n1, dir12, len, cellPx, showSwitchGaps, cornerMode);
  const t2 = computeTrimSvg(n2, dir21, len, cellPx, showSwitchGaps, cornerMode);

  const sx = w1.wx + ux * t1.trimPx;
  const sy = w1.wy + uy * t1.trimPx;
  const ex = w2.wx - ux * t2.trimPx;
  const ey = w2.wy - uy * t2.trimPx;

  const line = lineMap.get(seg.lineId);
  const color = resolveLineColor(line, theme);
  const sw = Math.max(2, baseTrackWidth * (line ? line.width / 4 : 1));
  const cap = t1.isGapped || t2.isGapped ? 'butt' : 'round';
  const dashAttr =
    seg.style === 'dashed' || seg.structure === 'tunnel' ? ' stroke-dasharray="8 6"' : '';

  const out: string[] = [];

  if (seg.structure === 'bridge') {
    const deckHalf = sw * 0.5 + 5.5;
    const flare = 5;
    for (const side of [-1, 1]) {
      const ox = nx * deckHalf * side;
      const oy = ny * deckHalf * side;
      const d = `M ${fmt(w1.wx + ox - ux * flare + nx * flare * 0.7 * side)} ${fmt(w1.wy + oy - uy * flare + ny * flare * 0.7 * side)} L ${fmt(w1.wx + ox)} ${fmt(w1.wy + oy)} L ${fmt(w2.wx + ox)} ${fmt(w2.wy + oy)} L ${fmt(w2.wx + ox + ux * flare + nx * flare * 0.7 * side)} ${fmt(w2.wy + oy + uy * flare + ny * flare * 0.7 * side)}`;
      out.push(
        `<path d="${d}" fill="none" stroke="${theme.bridgeMarker}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`,
      );
    }
  }

  out.push(
    `<line x1="${fmt(sx)}" y1="${fmt(sy)}" x2="${fmt(ex)}" y2="${fmt(ey)}" stroke="${color}" stroke-width="${fmt(sw)}" stroke-linecap="${cap}"${dashAttr} />`,
  );

  if (seg.style === 'dual-gauge') {
    const off = sw * 0.85 + 1.5;
    out.push(
      `<line x1="${fmt(sx + nx * off)}" y1="${fmt(sy + ny * off)}" x2="${fmt(ex + nx * off)}" y2="${fmt(ey + ny * off)}" stroke="${color}" stroke-width="${fmt(Math.max(1.2, sw * 0.38))}" stroke-dasharray="5 3" />`,
    );
  }

  if (!isSingleFloor && seg.structure === 'ramp' && seg.rampToLevelId) {
    const fromLv = levelMap.get(seg.levelId);
    const toLv = levelMap.get(seg.rampToLevelId);
    if (fromLv && toLv && fromLv.id !== toLv.id) {
      const up = toLv.elevation > fromLv.elevation;
      const txt = `${up ? '↗' : '↘'} ${toLv.shortName}`;
      const mx = (sx + ex) / 2 + nx * 16;
      const my = (sy + ey) / 2 + ny * 16;
      out.push(svgPill(mx, my, txt, toLv.badgeColor, '#FFFFFF'));
    }
  }

  if (seg.endCap1 && seg.endCap1 !== 'none') {
    out.push(svgEndCap(w1.wx, w1.wy, -ux, -uy, seg.endCap1, color, sw, theme, seg.arrowLabel1));
  }
  if (seg.endCap2 && seg.endCap2 !== 'none') {
    out.push(svgEndCap(w2.wx, w2.wy, ux, uy, seg.endCap2, color, sw, theme, seg.arrowLabel2));
  }

  if (seg.label) {
    const side = seg.structure === 'ramp' ? -1 : 1;
    const mx = (w1.wx + w2.wx) / 2 + nx * 14 * side;
    const my = (w1.wy + w2.wy) / 2 + ny * 14 * side;
    out.push(
      `<text x="${fmt(mx)}" y="${fmt(my + 3)}" text-anchor="middle" font-size="11" font-weight="600" fill="${theme.textColor}" stroke="${theme.canvasBg}" stroke-width="3" paint-order="stroke">${escapeXml(seg.label)}</text>`,
    );
  }

  return out.join('\n');
}

function svgEndCap(
  x: number,
  y: number,
  ux: number,
  uy: number,
  cap: 'buffer' | 'arrow',
  color: string,
  sw: number,
  theme: ThemePalette,
  arrowLabel?: string,
): string {
  const nx = -uy;
  const ny = ux;
  if (cap === 'buffer') {
    const half = sw * 0.5 + 6;
    return `<line x1="${fmt(x + nx * half)}" y1="${fmt(y + ny * half)}" x2="${fmt(x - nx * half)}" y2="${fmt(y - ny * half)}" stroke="${color}" stroke-width="${fmt(Math.max(2.6, sw * 0.85))}" stroke-linecap="square" />`;
  }
  const tipX = x + ux * 10;
  const tipY = y + uy * 10;
  const baseX = x - ux * 2;
  const baseY = y - uy * 2;
  const wing = sw * 0.7 + 4.5;
  const pts = `${fmt(tipX)},${fmt(tipY)} ${fmt(baseX + nx * wing)},${fmt(baseY + ny * wing)} ${fmt(baseX - nx * wing)},${fmt(baseY - ny * wing)}`;
  const out = [`<polygon points="${pts}" fill="${color}" />`];
  if (arrowLabel) {
    const anchor = ux > 0.3 ? 'start' : ux < -0.3 ? 'end' : 'middle';
    out.push(
      `<text x="${fmt(tipX + ux * 8)}" y="${fmt(tipY + uy * 8 + 4)}" text-anchor="${anchor}" font-size="11" font-weight="600" fill="${theme.textColor}">${escapeXml(arrowLabel)}</text>`,
    );
  }
  return out.join('\n');
}

function svgNodeGeometry(
  node: ComputedNode,
  lineMap: Map<string, RailLine>,
  theme: ThemePalette,
  cellPx: number,
  baseTrackWidth: number,
  showSwitchGaps: boolean,
  cornerMode: 'rounded' | 'sharp',
): string {
  const pos = gridToWorld(node.point, cellPx);
  const firstRay = node.rays[0];
  const line = firstRay ? lineMap.get(firstRay.lineId) : undefined;
  const color = resolveLineColor(line, theme);
  const sw = Math.max(2, baseTrackWidth * (line ? line.width / 4 : 1));
  const out: string[] = [];

  for (const slipPair of node.slipPairs) {
    const isActive = isPairActiveAtNode(node, slipPair);
    const radius = computeSafeRadiusSvg(node, slipPair, cellPx * 0.56, cellPx);
    const uA = dirUnitVec(slipPair[0]);
    const uB = dirUnitVec(slipPair[1]);
    const ax = pos.wx + uA.ux * radius;
    const ay = pos.wy + uA.uy * radius;
    const bx = pos.wx + uB.ux * radius;
    const by = pos.wy + uB.uy * radius;

    if (!showSwitchGaps || isActive) {
      out.push(
        `<path d="M ${fmt(ax)} ${fmt(ay)} Q ${fmt(pos.wx)} ${fmt(pos.wy)} ${fmt(bx)} ${fmt(by)}" fill="none" stroke="${color}" stroke-width="${fmt(isActive ? sw : Math.max(2, sw * 0.75))}" stroke-linecap="round" />`,
      );
    } else {
      out.push(
        `<path d="M ${fmt(ax)} ${fmt(ay)} Q ${fmt(pos.wx)} ${fmt(pos.wy)} ${fmt(bx)} ${fmt(by)}" fill="none" stroke="${color}" stroke-opacity="0.35" stroke-width="${fmt(Math.max(1.6, sw * 0.58))}" stroke-dasharray="5 4" />`,
      );
    }
  }

  if (cornerMode === 'rounded' && (showSwitchGaps || node.effectiveKind === 'bend')) {
    for (const pair of node.activePairs) {
      if (dirDiff(pair[0], pair[1]) !== 3) continue;
      const isSlip = node.slipPairs.some(
        ([a, b]) => (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0]),
      );
      if (isSlip) continue;
      const radius = computeSafeRadiusSvg(node, pair, cellPx * 0.36, cellPx);
      const uA = dirUnitVec(pair[0]);
      const uB = dirUnitVec(pair[1]);
      out.push(
        `<path d="M ${fmt(pos.wx + uA.ux * radius)} ${fmt(pos.wy + uA.uy * radius)} Q ${fmt(pos.wx)} ${fmt(pos.wy)} ${fmt(pos.wx + uB.ux * radius)} ${fmt(pos.wy + uB.uy * radius)}" fill="none" stroke="${color}" stroke-width="${fmt(sw)}" stroke-linecap="round" />`,
      );
    }
  }

  if (node.label) {
    out.push(
      `<text x="${fmt(pos.wx + 8)}" y="${fmt(pos.wy - 8)}" font-size="10" font-weight="700" font-family="'JetBrains Mono', monospace" fill="${theme.textColor}">${escapeXml(node.label)}</text>`,
    );
  }

  return out.join('\n');
}

function svgFacility(
  fac: FacilityItem,
  levelMap: Map<string, ElevationLevel>,
  theme: ThemePalette,
  cellPx: number,
): string {
  const { wx, wy } = gridToWorld(fac.pos, cellPx);
  const color = fac.color || theme.textColor;
  const deg = (dirAngleRad(fac.rotation) * 180) / Math.PI;
  const out: string[] = [`<g transform="translate(${fmt(wx)}, ${fmt(wy)})">`];

  switch (fac.kind) {
    case 'stairs':
    case 'escalator': {
      out.push(
        `<g transform="rotate(${fmt(deg)})"><rect x="-11" y="-7" width="22" height="14" rx="2" fill="${theme.canvasBg}" stroke="${color}" stroke-width="1.6" />`,
      );
      for (let x = -7; x <= 7; x += 4) {
        out.push(`<line x1="${x}" y1="-5" x2="${x}" y2="5" stroke="${color}" stroke-width="1.4" />`);
      }
      out.push(`</g>`);
      const target = fac.toLevelId ? levelMap.get(fac.toLevelId) : undefined;
      const caption = fac.text || (target ? `↕${target.shortName}` : fac.kind === 'stairs' ? '樓梯' : '電扶梯');
      out.push(
        `<text x="0" y="19" text-anchor="middle" font-size="10" font-weight="600" fill="${theme.textColor}">${escapeXml(caption)}</text>`,
      );
      break;
    }
    case 'elevator': {
      out.push(
        `<rect x="-9" y="-9" width="18" height="18" rx="3" fill="${theme.canvasBg}" stroke="${color}" stroke-width="1.6" />`,
      );
      out.push(
        `<text x="0" y="3.5" text-anchor="middle" font-size="10" font-weight="700" fill="${color}">EV</text>`,
      );
      const target = fac.toLevelId ? levelMap.get(fac.toLevelId) : undefined;
      const caption = fac.text || (target ? `↕${target.shortName}` : '');
      if (caption) {
        out.push(
          `<text x="0" y="21" text-anchor="middle" font-size="10" font-weight="600" fill="${theme.textColor}">${escapeXml(caption)}</text>`,
        );
      }
      break;
    }
    case 'signal': {
      out.push(
        `<g transform="rotate(${fmt(deg)})"><line x1="-8" y1="7" x2="-8" y2="-7" stroke="${color}" stroke-width="1.8" /><line x1="-8" y1="0" x2="1" y2="0" stroke="${color}" stroke-width="1.8" /><circle cx="6" cy="0" r="5" fill="#22C55E" stroke="${color}" stroke-width="1.5" /></g>`,
      );
      if (fac.text) {
        out.push(
          `<text x="0" y="19" text-anchor="middle" font-size="10" font-weight="600" fill="${theme.textColor}">${escapeXml(fac.text)}</text>`,
        );
      }
      break;
    }
    case 'stop-marker': {
      out.push(
        `<polygon points="0,-8 8,0 0,8 -8,0" fill="${theme.canvasBg}" stroke="#EA580C" stroke-width="1.8" /><line x1="-3.5" y1="-3.5" x2="3.5" y2="3.5" stroke="#EA580C" stroke-width="1.6" /><line x1="3.5" y1="-3.5" x2="-3.5" y2="3.5" stroke="#EA580C" stroke-width="1.6" />`,
      );
      if (fac.text) {
        out.push(
          `<text x="0" y="19" text-anchor="middle" font-size="10" font-weight="700" fill="#EA580C">${escapeXml(fac.text)}</text>`,
        );
      }
      break;
    }
    case 'level-crossing': {
      out.push(
        `<g transform="rotate(${fmt(deg)})"><line x1="-8" y1="-8" x2="8" y2="8" stroke="#DC2626" stroke-width="2.4" stroke-linecap="round" /><line x1="8" y1="-8" x2="-8" y2="8" stroke="#DC2626" stroke-width="2.4" stroke-linecap="round" /></g>`,
      );
      break;
    }
    case 'station-building': {
      const label = fac.text || '站房';
      const w = Math.max(54, label.length * 13 + 18);
      out.push(
        `<rect x="${fmt(-w / 2)}" y="-13" width="${fmt(w)}" height="26" rx="4" fill="${theme.canvasBg}" stroke="${color}" stroke-width="2" />`,
      );
      out.push(
        `<text x="0" y="4" text-anchor="middle" font-size="12" font-weight="700" fill="${color}">${escapeXml(label)}</text>`,
      );
      break;
    }
    case 'label': {
      out.push(
        `<text x="0" y="4" text-anchor="middle" font-size="13" font-weight="600" fill="${color}">${escapeXml(fac.text || '')}</text>`,
      );
      break;
    }
  }

  out.push(`</g>`);
  return out.join('\n');
}

function svgCrossLevelBadge(
  badge: CrossLevelTransferBadge,
  theme: ThemePalette,
  cellPx: number,
): string {
  const { wx, wy } = gridToWorld(badge.point, cellPx);
  const bg =
    badge.direction === 'departing' ? badge.toLevel.badgeColor : badge.fromLevel.badgeColor;
  return svgPill(wx, wy - 16, badge.label, bg || theme.rampBadgeBg, '#FFFFFF');
}

function svgPill(cx: number, cy: number, text: string, bg: string, fg: string): string {
  const w = Math.max(40, text.length * 9.5 + 12);
  const h = 17;
  return `<g><rect x="${fmt(cx - w / 2)}" y="${fmt(cy - h / 2)}" width="${fmt(w)}" height="${h}" rx="8" fill="${bg}" /><text x="${fmt(cx)}" y="${fmt(cy + 3.5)}" text-anchor="middle" font-size="10" font-weight="700" fill="${fg}">${escapeXml(text)}</text></g>`;
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
