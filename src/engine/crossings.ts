import type {
  ElevationLevel,
  GridPoint,
  LevelCrossingPoint,
  StationZone,
  TrackSegment,
} from '../types/track';
import { segmentProperIntersection } from './geometry';

export interface CrossLevelTransferBadge {
  point: GridPoint;
  fromLevel: ElevationLevel;
  toLevel: ElevationLevel;
  /** 'departing' = 從目前樓層往他層；'arriving' = 從他層銜接至目前樓層 */
  direction: 'departing' | 'arriving';
  goingUp: boolean;
  label: string;
}

/**
 * 偵測不同高程樓層間的軌道立體交會點（例如 2F 高架軌道跨越 1F 地面軌道）。
 * 若高層線段於交點處恰好被節點切分，會自動以空間位置去重，避免重疊繪製雙重橋梁記號。
 */
export function detectLevelCrossings(
  segments: TrackSegment[],
  levels: ElevationLevel[],
  visibleLevelIds?: Set<string>,
): LevelCrossingPoint[] {
  const elevMap = new Map<string, number>();
  for (const lv of levels) {
    elevMap.set(lv.id, lv.elevation);
  }

  const activeSegments = visibleLevelIds
    ? segments.filter((s) => visibleLevelIds.has(s.levelId))
    : segments;

  const crossings: LevelCrossingPoint[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < activeSegments.length; i++) {
    const a = activeSegments[i];
    const ea = elevMap.get(a.levelId) ?? 0;

    for (let j = i + 1; j < activeSegments.length; j++) {
      const b = activeSegments[j];
      const eb = elevMap.get(b.levelId) ?? 0;
      if (ea === eb) continue;

      const hit = segmentProperIntersection(a.p1, a.p2, b.p1, b.p2);
      if (!hit) continue;

      // 過濾純端點相觸但並未跨越的情況：至少有一方須嚴格跨越內部，或兩方皆在線段上
      const aInterior = hit.t > 0.02 && hit.t < 0.98;
      const bInterior = hit.u > 0.02 && hit.u < 0.98;
      if (!aInterior && !bInterior) continue;

      const upperSeg = ea > eb ? a : b;
      const lowerSeg = ea > eb ? b : a;
      const upperElevation = Math.max(ea, eb);
      const lowerElevation = Math.min(ea, eb);

      // 以座標與高低樓層配對去重
      const dedupKey = `${Math.round(hit.x * 2)},${Math.round(hit.y * 2)}:${upperSeg.levelId}>${lowerSeg.levelId}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const upperAngleRad = Math.atan2(
        upperSeg.p2.y - upperSeg.p1.y,
        upperSeg.p2.x - upperSeg.p1.x,
      );
      const lowerAngleRad = Math.atan2(
        lowerSeg.p2.y - lowerSeg.p1.y,
        lowerSeg.p2.x - lowerSeg.p1.x,
      );

      const isTunnelUnderpass =
        lowerSeg.structure === 'tunnel' || (lowerElevation < 0 && upperElevation >= 0);

      crossings.push({
        x: hit.x,
        y: hit.y,
        upperSeg,
        lowerSeg,
        upperElevation,
        lowerElevation,
        upperAngleRad,
        lowerAngleRad,
        isTunnelUnderpass,
      });
    }
  }

  // 依高程由低到高排序，繪製時確保最高層橋梁覆蓋在最上方
  crossings.sort((a, b) => a.upperElevation - b.upperElevation);
  return crossings;
}

/**
 * 計算指定樓層的「跨層軌道銜接標示」（供單層檢視、車站分層展開與單車站單層匯出使用）。
 * 若某條斜坡軌道（ramp）從 A 層通往 B 層：
 * - 在 A 層顯示「↗ 往 B」或「↘ 往 B」
 * - 在 B 層對應銜接點顯示「↗ 自 A」或「↘ 自 A」
 */
export function getCrossLevelBadgesForLevel(
  segments: TrackSegment[],
  levels: ElevationLevel[],
  targetLevelId: string,
  zoneFilter?: StationZone,
): CrossLevelTransferBadge[] {
  const levelMap = new Map(levels.map((l) => [l.id, l]));
  const badges: CrossLevelTransferBadge[] = [];
  const seen = new Set<string>();

  const inZone = (pt: GridPoint): boolean => {
    if (!zoneFilter) return true;
    const pad = 4; // 容許 1 格邊緣銜接
    return (
      pt.x >= zoneFilter.x1 - pad &&
      pt.x <= zoneFilter.x2 + pad &&
      pt.y >= zoneFilter.y1 - pad &&
      pt.y <= zoneFilter.y2 + pad
    );
  };

  for (const seg of segments) {
    if (seg.structure !== 'ramp' || !seg.rampToLevelId) continue;
    const fromLv = levelMap.get(seg.levelId);
    const toLv = levelMap.get(seg.rampToLevelId);
    if (!fromLv || !toLv || fromLv.id === toLv.id) continue;

    const goingUp = toLv.elevation > fromLv.elevation;
    const arrow = goingUp ? '▲' : '▼';

    if (seg.levelId === targetLevelId && inZone(seg.p2)) {
      const k = `dep:${seg.p2.x},${seg.p2.y}:${toLv.id}`;
      if (!seen.has(k)) {
        seen.add(k);
        badges.push({
          point: seg.p2,
          fromLevel: fromLv,
          toLevel: toLv,
          direction: 'departing',
          goingUp,
          label: `${arrow} 往 ${toLv.shortName}`,
        });
      }
    } else if (seg.rampToLevelId === targetLevelId && inZone(seg.p2)) {
      const k = `arr:${seg.p2.x},${seg.p2.y}:${fromLv.id}`;
      if (!seen.has(k)) {
        seen.add(k);
        badges.push({
          point: seg.p2,
          fromLevel: fromLv,
          toLevel: toLv,
          direction: 'arriving',
          goingUp,
          label: `${goingUp ? '▼' : '▲'} 接 ${fromLv.shortName}`,
        });
      }
    }
  }

  return badges;
}

/** 判斷給定車站區域涵蓋了哪些有內容（軌道／月台／設施）的樓層，依高程由高至低排列 */
export function getLevelsInStationZone(
  zone: StationZone,
  levels: ElevationLevel[],
  segments: TrackSegment[],
  platforms: { levelId: string; points: GridPoint[] }[],
  facilities: { levelId: string; pos: GridPoint }[],
): ElevationLevel[] {
  const activeIds = new Set<string>();

  const ptInZone = (p: GridPoint) =>
    p.x >= zone.x1 && p.x <= zone.x2 && p.y >= zone.y1 && p.y <= zone.y2;

  for (const seg of segments) {
    const segMinX = Math.min(seg.p1.x, seg.p2.x);
    const segMaxX = Math.max(seg.p1.x, seg.p2.x);
    const segMinY = Math.min(seg.p1.y, seg.p2.y);
    const segMaxY = Math.max(seg.p1.y, seg.p2.y);
    const overlaps =
      segMaxX >= zone.x1 && segMinX <= zone.x2 && segMaxY >= zone.y1 && segMinY <= zone.y2;
    if (overlaps) {
      activeIds.add(seg.levelId);
      if (seg.structure === 'ramp' && seg.rampToLevelId) {
        activeIds.add(seg.rampToLevelId);
      }
    }
  }

  for (const pl of platforms) {
    if (pl.points.some(ptInZone)) activeIds.add(pl.levelId);
  }

  for (const fac of facilities) {
    if (ptInZone(fac.pos)) activeIds.add(fac.levelId);
  }

  return levels
    .filter((l) => activeIds.has(l.id))
    .sort((a, b) => b.elevation - a.elevation);
}
