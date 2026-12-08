import {
  HALF_CELL_UNITS,
  UNITS_PER_CELL,
  type Dir8,
  type DoubleTrackSide,
  type GridPoint,
} from '../types/track';

/** 8 方向整數單位向量（螢幕座標：+X 向東，+Y 向南） */
export const DIR_VECTORS: Record<Dir8, { dx: number; dy: number }> = {
  0: { dx: 1, dy: 0 }, // 東 E
  1: { dx: 1, dy: 1 }, // 東南 SE
  2: { dx: 0, dy: 1 }, // 南 S
  3: { dx: -1, dy: 1 }, // 西南 SW
  4: { dx: -1, dy: 0 }, // 西 W
  5: { dx: -1, dy: -1 }, // 西北 NW
  6: { dx: 0, dy: -1 }, // 北 N
  7: { dx: 1, dy: -1 }, // 東北 NE
};

export const DIR_LABELS_ZH: Record<Dir8, string> = {
  0: '東',
  1: '東南',
  2: '南',
  3: '西南',
  4: '西',
  5: '西北',
  6: '北',
  7: '東北',
};

export const DIR_ARROWS: Record<Dir8, string> = {
  0: '→',
  1: '↘',
  2: '↓',
  3: '↙',
  4: '←',
  5: '↖',
  6: '↑',
  7: '↗',
};

export function pointKey(p: GridPoint): string {
  return `${p.x},${p.y}`;
}

export function nodeKey(levelId: string, p: GridPoint): string {
  return `${levelId}:${p.x},${p.y}`;
}

export function pointsEqual(a: GridPoint, b: GridPoint): boolean {
  return a.x === b.x && a.y === b.y;
}

export function oppositeDir(d: Dir8): Dir8 {
  return ((d + 4) % 8) as Dir8;
}

/**
 * 兩方向間的最短步進差（0..4）：
 * - 4: 180° 直通
 * - 3: 135° 鈍角（45° 偏轉，合法道岔／順暢彎道）
 * - 2: 90° 直角（不可轉轍）
 * - 1: 45° 銳角（不可轉轍）
 * - 0: 同向重疊
 */
export function dirDiff(a: Dir8, b: Dir8): number {
  const diff = (a - b + 8) % 8;
  return diff > 4 ? 8 - diff : diff;
}

export function dirAngleRad(d: Dir8): number {
  return (d * Math.PI) / 4;
}

export function dirUnitVec(d: Dir8): { ux: number; uy: number } {
  const { dx, dy } = DIR_VECTORS[d];
  const len = Math.hypot(dx, dy);
  return { ux: dx / len, uy: dy / len };
}

/** 判斷從 p1 到 p2 是否為嚴格的 8 方向之一，並回傳方向 */
export function dirBetween(p1: GridPoint, p2: GridPoint): Dir8 | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (dx === 0 && dy === 0) return null;
  if (dy === 0) return dx > 0 ? 0 : 4;
  if (dx === 0) return dy > 0 ? 2 : 6;
  if (Math.abs(dx) === Math.abs(dy)) {
    if (dx > 0 && dy > 0) return 1;
    if (dx < 0 && dy > 0) return 3;
    if (dx < 0 && dy < 0) return 5;
    return 7;
  }
  return null;
}

/** 座標轉換：邏輯整數單位 ↔ 畫布世界像素 */
export function gridToWorld(p: GridPoint, cellPx: number): { wx: number; wy: number } {
  const scale = cellPx / UNITS_PER_CELL;
  return { wx: p.x * scale, wy: p.y * scale };
}

export function worldToGridSnap(
  wx: number,
  wy: number,
  cellPx: number,
  halfGrid: boolean,
): GridPoint {
  const step = halfGrid ? HALF_CELL_UNITS : UNITS_PER_CELL;
  const rawX = (wx / cellPx) * UNITS_PER_CELL;
  const rawY = (wy / cellPx) * UNITS_PER_CELL;
  return {
    x: Math.round(rawX / step) * step,
    y: Math.round(rawY / step) * step,
  };
}

/**
 * 將任意起終點拆解為 1 段（直接 8 方向）或 2 段（直向＋45° 斜向，135° 順暢折角）的 8 方向折線。
 * 絕不產生生硬的 90° 直角折彎。
 */
export function buildOctilinearPath(
  start: GridPoint,
  end: GridPoint,
  diagFirst = false,
): GridPoint[] {
  if (pointsEqual(start, end)) return [start];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);

  if (ax === 0 || ay === 0 || ax === ay) {
    return [start, end];
  }

  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  const diag = Math.min(ax, ay);

  let mid: GridPoint;
  if (diagFirst) {
    mid = { x: start.x + sx * diag, y: start.y + sy * diag };
  } else if (ax > ay) {
    mid = { x: start.x + sx * (ax - diag), y: start.y };
  } else {
    mid = { x: start.x, y: start.y + sy * (ay - diag) };
  }
  return [start, mid, end];
}

/**
 * 合併連續同方向的冗餘中間點（例如連續點了兩段向東的直線），
 * 讓多基準點連續拉線在雙線等距配位與寫入軌道時結構更精簡俐落。
 */
export function simplifyOctilinearPolyline(pts: GridPoint[]): GridPoint[] {
  if (pts.length <= 2) return pts;
  const out: GridPoint[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const curr = pts[i];
    const prev = out[out.length - 1];
    if (pointsEqual(curr, prev)) continue;
    if (out.length >= 2) {
      const prevPrev = out[out.length - 2];
      const d1 = dirBetween(prevPrev, prev);
      const d2 = dirBetween(prev, curr);
      if (d1 !== null && d1 === d2) {
        out[out.length - 1] = curr;
        continue;
      }
    }
    out.push(curr);
  }
  return out;
}

/**
 * 計算斜向 45° 線段對應的軸向偏移值（邏輯單位），
 * 讓雙線在直向與 45° 斜向之間保持視覺等距（誤差 ≤ 6%）且轉折點精準落於 0.5 格線上。
 * 例如：直向 1 格（4 單位）→ 斜向軸向差 1.5 格（6 單位，垂直間距 1.06 格）。
 */
function getDiagonalAxialOffset(spacingUnits: number): number {
  if (spacingUnits <= 2) return 3; // 0.5 格 → 垂直間距 0.53 格
  const ideal = spacingUnits * Math.SQRT2;
  // 對齊至最接近的 0.5 格（2 邏輯單位）
  return Math.max(2, Math.round(ideal / HALF_CELL_UNITS) * HALF_CELL_UNITS);
}

interface ImplicitLine {
  nx: number;
  ny: number;
  c: number;
}

function makeOffsetLine(
  p: GridPoint,
  dir: Dir8,
  spacingUnits: number,
  sideSign: 1 | -1,
): ImplicitLine {
  const { dx, dy } = DIR_VECTORS[dir];
  // 右手法向量（螢幕座標 +Y 向下）：(-dy, dx)
  const nx = -dy;
  const ny = dx;
  const isDiag = dx !== 0 && dy !== 0;
  const shift = isDiag ? getDiagonalAxialOffset(spacingUnits) : spacingUnits;
  return {
    nx,
    ny,
    c: nx * p.x + ny * p.y + sideSign * shift,
  };
}

function intersectImplicitLines(l1: ImplicitLine, l2: ImplicitLine): GridPoint | null {
  const det = l1.nx * l2.ny - l1.ny * l2.nx;
  if (det === 0) return null;
  const x = (l1.c * l2.ny - l1.ny * l2.c) / det;
  const y = (l1.nx * l2.c - l1.c * l2.nx) / det;
  return { x: Math.round(x), y: Math.round(y) };
}

function offsetEndpoint(
  p: GridPoint,
  dir: Dir8,
  spacingUnits: number,
  sideSign: 1 | -1,
): GridPoint {
  const { dx, dy } = DIR_VECTORS[dir];
  const nx = -dy;
  const ny = dx;
  const isDiag = dx !== 0 && dy !== 0;
  if (!isDiag) {
    return {
      x: p.x + sideSign * spacingUnits * nx,
      y: p.y + sideSign * spacingUnits * ny,
    };
  }
  // 斜向端點沿法向量平移，確保端點嚴格落於偏移斜線上且端面垂直
  const k = getDiagonalAxialOffset(spacingUnits);
  const halfA = Math.floor(k / 2);
  const halfB = k - halfA;
  // nx^2 * halfA + ny^2 * halfB = k，保證精確落在 nx*x + ny*y = c
  return {
    x: p.x + sideSign * halfA * nx,
    y: p.y + sideSign * halfB * ny,
  };
}

/**
 * 雙線模式（Double-Track）：依據主折線自動產生平行對偶折線，
 * 解決 1:1 格線下直向與 45° 斜線的 √2 間距落差問題，轉折點自動以 0.5 格定型。
 */
export function buildDoubleTrackPair(
  basePath: GridPoint[],
  spacingCells: number,
  side: DoubleTrackSide,
): { primary: GridPoint[]; secondary: GridPoint[] } {
  if (basePath.length < 2) {
    return { primary: basePath, secondary: [] };
  }
  const spacingUnits = Math.max(2, Math.round(spacingCells * UNITS_PER_CELL));
  const sideSign: 1 | -1 = side === 'right' ? 1 : -1;

  // 取得每段方向與偏移後的隱式直線方程式
  const dirs: Dir8[] = [];
  const lines: ImplicitLine[] = [];
  for (let i = 0; i < basePath.length - 1; i++) {
    const d = dirBetween(basePath[i], basePath[i + 1]);
    if (d === null) return { primary: basePath, secondary: [] };
    dirs.push(d);
    lines.push(makeOffsetLine(basePath[i], d, spacingUnits, sideSign));
  }

  const secondary: GridPoint[] = [];
  secondary.push(offsetEndpoint(basePath[0], dirs[0], spacingUnits, sideSign));

  for (let i = 0; i < lines.length - 1; i++) {
    const corner = intersectImplicitLines(lines[i], lines[i + 1]);
    if (corner) {
      secondary.push(corner);
    } else {
      secondary.push(offsetEndpoint(basePath[i + 1], dirs[i], spacingUnits, sideSign));
    }
  }

  secondary.push(
    offsetEndpoint(
      basePath[basePath.length - 1],
      dirs[dirs.length - 1],
      spacingUnits,
      sideSign,
    ),
  );

  // 若折線太短導致內側轉折反折，濾除不合法線段（仍確保方向一致）
  const validSecondary = validateParallelPath(secondary, dirs);
  return { primary: basePath, secondary: validSecondary };
}

function validateParallelPath(pts: GridPoint[], expectedDirs: Dir8[]): GridPoint[] {
  if (pts.length !== expectedDirs.length + 1) return [];
  const cleaned: GridPoint[] = [pts[0]];
  for (let i = 0; i < expectedDirs.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (pointsEqual(a, b)) continue;
    const d = dirBetween(a, b);
    if (d !== expectedDirs[i]) {
      // 內側過短造成反轉時，退回僅保留合法段或跳過
      return [];
    }
    cleaned.push(b);
  }
  return cleaned.length >= 2 ? cleaned : [];
}

/** 判斷點 p 是否嚴格落於線段 (a, b) 內部（不含端點） */
export function isPointStrictlyOnSegment(p: GridPoint, a: GridPoint, b: GridPoint): boolean {
  if (pointsEqual(p, a) || pointsEqual(p, b)) return false;
  const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x);
  if (cross !== 0) return false;
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
}

/** 判斷點 p 是否落於線段 (a, b) 上（含端點） */
export function isPointOnSegment(p: GridPoint, a: GridPoint, b: GridPoint): boolean {
  return pointsEqual(p, a) || pointsEqual(p, b) || isPointStrictlyOnSegment(p, a, b);
}

/**
 * 計算兩線段 (a1, a2) 與 (b1, b2) 的非平行交點。
 * - 若兩線段共線重疊或平行，回傳 null（共線重疊另由 isPointOnSegment 處理）。
 * - 回傳精準浮點座標以及對應參數 t, u ∈ [0, 1]。
 */
export function segmentProperIntersection(
  a1: GridPoint,
  a2: GridPoint,
  b1: GridPoint,
  b2: GridPoint,
): { x: number; y: number; t: number; u: number } | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;

  const denom = dax * dby - day * dbx;
  if (denom === 0) return null;

  const dx = b1.x - a1.x;
  const dy = b1.y - a1.y;

  const t = (dx * dby - dy * dbx) / denom;
  const u = (dx * day - dy * dax) / denom;

  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return {
    x: a1.x + t * dax,
    y: a1.y + t * day,
    t,
    u,
  };
}

/** 計算世界座標點到線段的最短距離（用於點擊選取與橡皮擦命中判定） */
export function distPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** 射線法判斷點是否在多邊形內部（用於月台選取與刪除） */
export function isPointInPolygon(px: number, py: number, poly: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** 計算多邊形質心（用於放置月台名稱與番線文字） */
export function polygonCentroid(pts: GridPoint[]): { x: number; y: number } {
  if (pts.length === 0) return { x: 0, y: 0 };
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area) < 1e-6) {
    const sx = pts.reduce((acc, p) => acc + p.x, 0);
    const sy = pts.reduce((acc, p) => acc + p.y, 0);
    return { x: sx / pts.length, y: sy / pts.length };
  }
  return { x: cx / (3 * area), y: cy / (3 * area) };
}

/** 產生短唯一 ID */
export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 依 45° 步進旋轉點（相對於原點，45° 旋轉精準保持 8 方向對齊！） */
export function rotatePointOctilinear(p: GridPoint, steps45: number): GridPoint {
  const s = ((steps45 % 8) + 8) % 8;
  // 8 方向旋轉保持視覺比例：90° 旋轉精準，45° 旋轉使用標準 8 方向格線對應
  let { x, y } = p;
  const rot90 = Math.floor(s / 2);
  for (let i = 0; i < rot90; i++) {
    const nx = -y;
    const ny = x;
    x = nx;
    y = ny;
  }
  if (s % 2 === 1) {
    // 45° 順時針投影回格線（x' = x - y, y' = x + y 再視需要微縮，保持 8 方向）
    // 對於印章組件，以 45° 方向映射並確保整數
    const nx = Math.round((x - y) / Math.SQRT2);
    const ny = Math.round((x + y) / Math.SQRT2);
    return { x: nx, y: ny };
  }
  return { x, y };
}
