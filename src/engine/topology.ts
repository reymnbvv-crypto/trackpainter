import {
  type ComputedNode,
  type Dir8,
  type GridPoint,
  type IncidentRay,
  type JunctionKind,
  type NodeOverride,
  type RoutePair,
  type SwitchStateOption,
  type TrackSegment,
} from '../types/track';
import {
  DIR_ARROWS,
  DIR_LABELS_ZH,
  createId,
  dirBetween,
  dirDiff,
  isPointStrictlyOnSegment,
  nodeKey,
  pointsEqual,
  segmentProperIntersection,
} from './geometry';

export const JUNCTION_KIND_LABELS: Record<JunctionKind, string> = {
  endpoint: '軌道端點',
  straight: '直線續接',
  bend: '45° 順暢彎道',
  corner: '銳／直角轉折',
  turnout: '單開道岔',
  wye: '對稱 Y 型道岔',
  'three-way': '對稱三開道岔',
  'double-branch': '雙向分岔道岔',
  'crossing-90': '90° 平面交叉（無道岔）',
  'crossing-45': '45° 菱形交叉（無道岔）',
  'single-slip-1': '單式交分道岔（側 A）',
  'single-slip-2': '單式交分道岔（側 B）',
  'double-slip': '複式交分道岔',
  complex: '複合多向交會',
  none: '無道岔',
};

function pairLabel(a: Dir8, b: Dir8): string {
  return `${DIR_LABELS_ZH[a]}${DIR_ARROWS[a]}↔${DIR_LABELS_ZH[b]}${DIR_ARROWS[b]}`;
}

function canonicalSegmentKey(levelId: string, p1: GridPoint, p2: GridPoint): string {
  const forward = p1.x < p2.x || (p1.x === p2.x && p1.y <= p2.y);
  const a = forward ? p1 : p2;
  const b = forward ? p2 : p1;
  return `${levelId}:${a.x},${a.y}|${b.x},${b.y}`;
}

/**
 * 將新繪製的軌道線段加入既有軌道網路，並在「相同樓層」內自動執行平面分割（Planarization）：
 * 1. 若新線段端點落於同層既有線段內部 → 自動將既有線段切分出交會節點。
 * 2. 若兩同層線段相交於內部點 → 雙向自動切分（在 1/4 格整數座標系中精準落點）。
 * 3. 不同樓層的線段絕不互切，交會改由 crossings.ts 渲染為立體高架／地下交會。
 */
export function addSegmentsWithPlanarization(
  existing: TrackSegment[],
  incoming: TrackSegment[],
): TrackSegment[] {
  if (incoming.length === 0) return existing;

  const affectedLevels = new Set(incoming.map((s) => s.levelId));
  const untouched = existing.filter((s) => !affectedLevels.has(s.levelId));
  const result: TrackSegment[] = [...untouched];

  for (const levelId of affectedLevels) {
    const levelExisting = existing.filter((s) => s.levelId === levelId);
    const levelIncoming = incoming.filter(
      (s) => s.levelId === levelId && !pointsEqual(s.p1, s.p2) && dirBetween(s.p1, s.p2) !== null,
    );
    const combined = [...levelExisting, ...levelIncoming];

    // 收集每條線段的所有內部分割點
    const splitPointsMap = new Map<string, GridPoint[]>();
    for (const seg of combined) {
      splitPointsMap.set(seg.id, []);
    }

    for (let i = 0; i < combined.length; i++) {
      const a = combined[i];
      for (let j = i + 1; j < combined.length; j++) {
        const b = combined[j];

        // 檢查端點是否落在另一條線段內部（含 T 型分岔與共線重疊）
        if (isPointStrictlyOnSegment(a.p1, b.p1, b.p2)) {
          splitPointsMap.get(b.id)!.push(a.p1);
        }
        if (isPointStrictlyOnSegment(a.p2, b.p1, b.p2)) {
          splitPointsMap.get(b.id)!.push(a.p2);
        }
        if (isPointStrictlyOnSegment(b.p1, a.p1, a.p2)) {
          splitPointsMap.get(a.id)!.push(b.p1);
        }
        if (isPointStrictlyOnSegment(b.p2, a.p1, a.p2)) {
          splitPointsMap.get(a.id)!.push(b.p2);
        }

        // 檢查非平行內部交叉點
        const hit = segmentProperIntersection(a.p1, a.p2, b.p1, b.p2);
        if (hit && hit.t > 1e-6 && hit.t < 1 - 1e-6 && hit.u > 1e-6 && hit.u < 1 - 1e-6) {
          const pt: GridPoint = { x: Math.round(hit.x), y: Math.round(hit.y) };
          if (isPointStrictlyOnSegment(pt, a.p1, a.p2)) {
            splitPointsMap.get(a.id)!.push(pt);
          }
          if (isPointStrictlyOnSegment(pt, b.p1, b.p2)) {
            splitPointsMap.get(b.id)!.push(pt);
          }
        }
      }
    }

    // 依距離起點的順序切分線段，並去除完全重複線段（後加入的新線段優先覆蓋樣式）
    const dedupMap = new Map<string, TrackSegment>();
    for (const seg of combined) {
      const splits = splitPointsMap.get(seg.id) ?? [];
      const subSegments = splitSingleSegment(seg, splits);
      for (const sub of subSegments) {
        const key = canonicalSegmentKey(sub.levelId, sub.p1, sub.p2);
        dedupMap.set(key, sub);
      }
    }

    result.push(...dedupMap.values());
  }

  return result;
}

function splitSingleSegment(seg: TrackSegment, rawSplits: GridPoint[]): TrackSegment[] {
  if (rawSplits.length === 0) return [seg];

  // 依 p1 → p2 投影距離排序並去重
  const dx = seg.p2.x - seg.p1.x;
  const dy = seg.p2.y - seg.p1.y;
  const uniqueMap = new Map<string, GridPoint>();
  for (const pt of rawSplits) {
    if (!pointsEqual(pt, seg.p1) && !pointsEqual(pt, seg.p2)) {
      uniqueMap.set(`${pt.x},${pt.y}`, pt);
    }
  }
  const ordered = [...uniqueMap.values()].sort((a, b) => {
    const da = (a.x - seg.p1.x) * dx + (a.y - seg.p1.y) * dy;
    const db = (b.x - seg.p1.x) * dx + (b.y - seg.p1.y) * dy;
    return da - db;
  });

  if (ordered.length === 0) return [seg];

  const chain: GridPoint[] = [seg.p1, ...ordered, seg.p2];
  const out: TrackSegment[] = [];
  for (let i = 0; i < chain.length - 1; i++) {
    const isFirst = i === 0;
    const isLast = i === chain.length - 2;
    out.push({
      ...seg,
      id: i === 0 ? seg.id : createId('seg'),
      p1: chain[i],
      p2: chain[i + 1],
      endCap1: isFirst ? seg.endCap1 : 'none',
      endCap2: isLast ? seg.endCap2 : 'none',
      arrowLabel1: isFirst ? seg.arrowLabel1 : undefined,
      arrowLabel2: isLast ? seg.arrowLabel2 : undefined,
    });
  }
  return out;
}

/**
 * 分析單一節點的 8 方向拓撲，判定其自然道岔種類、可切換調適模式與開通狀態清單。
 */
function classifyNode(
  key: string,
  levelId: string,
  point: GridPoint,
  rays: IncidentRay[],
  override?: NodeOverride,
): ComputedNode {
  // 依方向 0..7 排序，確保配對順序穩定不漂移
  const sortedRays = [...rays].sort((a, b) => a.dir - b.dir);
  const dirs = sortedRays.map((r) => r.dir);

  const straightPairs: RoutePair[] = [];
  const turnPairs: RoutePair[] = [];

  for (let i = 0; i < dirs.length; i++) {
    for (let j = i + 1; j < dirs.length; j++) {
      const d = dirDiff(dirs[i], dirs[j]);
      if (d === 4) straightPairs.push([dirs[i], dirs[j]]);
      else if (d === 3) turnPairs.push([dirs[i], dirs[j]]);
    }
  }

  let naturalKind: JunctionKind = 'none';
  let allowedModes: JunctionKind[] = ['none'];

  if (dirs.length === 1) {
    naturalKind = 'endpoint';
    allowedModes = ['endpoint'];
  } else if (dirs.length === 2) {
    const d = dirDiff(dirs[0], dirs[1]);
    naturalKind = d === 4 ? 'straight' : d === 3 ? 'bend' : 'corner';
    allowedModes = [naturalKind];
  } else if (dirs.length === 3) {
    if (straightPairs.length === 1 && turnPairs.length === 1) {
      // 單直線向 45° 拉出一支線 → 自動產生單開道岔
      naturalKind = 'turnout';
      allowedModes = ['turnout', 'none'];
    } else if (straightPairs.length === 0 && turnPairs.length === 2) {
      // 對稱 Y 型道岔（1 幹道配 2 條 135° 分支）
      naturalKind = 'wye';
      allowedModes = ['wye', 'none'];
    } else {
      // 例如 90° T 型交會 → 不產生道岔
      naturalKind = 'none';
      allowedModes = ['none'];
    }
  } else if (dirs.length === 4) {
    if (straightPairs.length === 2 && turnPairs.length === 0) {
      // 南北 × 東西，或兩 45° 斜線互垂 → 90° 平面交叉（不產生道岔）
      naturalKind = 'crossing-90';
      allowedModes = ['crossing-90'];
    } else if (straightPairs.length === 2 && turnPairs.length === 2) {
      // 直向 × 45° 斜線交會 → 預設無道岔（菱形交叉），可調適為單式／複式交分！
      naturalKind = 'crossing-45';
      allowedModes = ['crossing-45', 'single-slip-1', 'single-slip-2', 'double-slip'];
    } else if (straightPairs.length === 1 && turnPairs.length === 2) {
      // 判斷兩個 135° 分支是否共用同一幹道端點（三開道岔 vs 雙向異側分岔）
      const [s1, s2] = straightPairs[0];
      const countS1 = turnPairs.filter(([a, b]) => a === s1 || b === s1).length;
      const countS2 = turnPairs.filter(([a, b]) => a === s2 || b === s2).length;
      if (countS1 === 2 || countS2 === 2) {
        naturalKind = 'three-way';
        allowedModes = ['three-way', 'none'];
      } else {
        naturalKind = 'double-branch';
        allowedModes = ['double-branch', 'none'];
      }
    } else {
      naturalKind = 'complex';
      allowedModes = ['complex', 'none'];
    }
  } else if (dirs.length >= 5) {
    naturalKind = 'complex';
    allowedModes = ['complex', 'none'];
  }

  // 若使用者有手動調適且該模式對此幾何仍合法，採用使用者覆寫
  const effectiveKind: JunctionKind =
    override?.mode && allowedModes.includes(override.mode) ? override.mode : naturalKind;

  // 依據有效型態建立開通狀態選項與交分弧線清單
  let switchStates: SwitchStateOption[] = [];
  let slipPairs: RoutePair[] = [];

  switch (effectiveKind) {
    case 'straight':
    case 'bend':
    case 'corner':
      switchStates = [{ label: '連通', activePairs: [[dirs[0], dirs[1]]] }];
      break;

    case 'turnout': {
      const st = straightPairs[0];
      const tr = turnPairs[0];
      switchStates = [
        { label: `定位直通 (${pairLabel(st[0], st[1])})`, activePairs: [st] },
        { label: `反位側向 (${pairLabel(tr[0], tr[1])})`, activePairs: [tr] },
      ];
      break;
    }

    case 'wye': {
      const [p1, p2] = turnPairs;
      switchStates = [
        { label: `開通 A (${pairLabel(p1[0], p1[1])})`, activePairs: [p1] },
        { label: `開通 B (${pairLabel(p2[0], p2[1])})`, activePairs: [p2] },
      ];
      break;
    }

    case 'three-way': {
      const st = straightPairs[0];
      const [t1, t2] = turnPairs;
      switchStates = [
        { label: `定位直通 (${pairLabel(st[0], st[1])})`, activePairs: [st] },
        { label: `側向 A (${pairLabel(t1[0], t1[1])})`, activePairs: [t1] },
        { label: `側向 B (${pairLabel(t2[0], t2[1])})`, activePairs: [t2] },
      ];
      break;
    }

    case 'double-branch': {
      const st = straightPairs[0];
      const [t1, t2] = turnPairs;
      switchStates = [
        { label: `直通 (${pairLabel(st[0], st[1])})`, activePairs: [st] },
        { label: `分支 A (${pairLabel(t1[0], t1[1])})`, activePairs: [t1] },
        { label: `分支 B (${pairLabel(t2[0], t2[1])})`, activePairs: [t2] },
      ];
      break;
    }

    case 'crossing-90':
    case 'crossing-45':
      switchStates = [{ label: '雙向平面直通', activePairs: straightPairs }];
      break;

    case 'single-slip-1': {
      const slip = turnPairs[0];
      slipPairs = [slip];
      switchStates = [
        { label: '雙線直通', activePairs: straightPairs },
        { label: `交分轉轍 (${pairLabel(slip[0], slip[1])})`, activePairs: [slip] },
      ];
      break;
    }

    case 'single-slip-2': {
      const slip = turnPairs[1];
      slipPairs = [slip];
      switchStates = [
        { label: '雙線直通', activePairs: straightPairs },
        { label: `交分轉轍 (${pairLabel(slip[0], slip[1])})`, activePairs: [slip] },
      ];
      break;
    }

    case 'double-slip': {
      const [st1, st2] = straightPairs;
      const [sl1, sl2] = turnPairs;
      slipPairs = [sl1, sl2];
      switchStates = [
        { label: `直通 A (${pairLabel(st1[0], st1[1])})`, activePairs: [st1] },
        { label: `直通 B (${pairLabel(st2[0], st2[1])})`, activePairs: [st2] },
        { label: `交分 1 (${pairLabel(sl1[0], sl1[1])})`, activePairs: [sl1] },
        { label: `交分 2 (${pairLabel(sl2[0], sl2[1])})`, activePairs: [sl2] },
      ];
      break;
    }

    case 'complex': {
      const allValid = [...straightPairs, ...turnPairs];
      if (allValid.length > 0) {
        switchStates = allValid.map((pair, idx) => ({
          label: `進路 ${idx + 1} (${pairLabel(pair[0], pair[1])})`,
          activePairs: [pair],
        }));
      }
      break;
    }

    case 'endpoint':
    case 'none':
    default:
      switchStates = [];
      break;
  }

  const isSwitchable = switchStates.length > 1;
  const rawIdx = override?.stateIndex ?? 0;
  const activeStateIndex = switchStates.length > 0 ? ((rawIdx % switchStates.length) + switchStates.length) % switchStates.length : 0;
  const activePairs = switchStates[activeStateIndex]?.activePairs ?? [];

  return {
    key,
    point,
    levelId,
    rays: sortedRays,
    naturalKind,
    effectiveKind,
    allowedModes,
    switchStates,
    activeStateIndex,
    activePairs,
    slipPairs,
    isSwitchable,
    label: override?.label,
  };
}

/** 計算整個專案所有樓層的拓撲節點表 */
export function computeAllNodes(
  segments: TrackSegment[],
  nodeOverrides: Record<string, NodeOverride>,
): Map<string, ComputedNode> {
  const buckets = new Map<
    string,
    { levelId: string; point: GridPoint; raysByDir: Map<Dir8, IncidentRay> }
  >();

  const registerRay = (seg: TrackSegment, from: GridPoint, to: GridPoint) => {
    const dir = dirBetween(from, to);
    if (dir === null) return;
    const key = nodeKey(seg.levelId, from);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { levelId: seg.levelId, point: from, raysByDir: new Map() };
      buckets.set(key, bucket);
    }
    bucket.raysByDir.set(dir, {
      dir,
      segmentId: seg.id,
      lineId: seg.lineId,
      otherPoint: to,
    });
  };

  for (const seg of segments) {
    registerRay(seg, seg.p1, seg.p2);
    registerRay(seg, seg.p2, seg.p1);
  }

  const result = new Map<string, ComputedNode>();
  for (const [key, bucket] of buckets.entries()) {
    const rays = [...bucket.raysByDir.values()];
    result.set(key, classifyNode(key, bucket.levelId, bucket.point, rays, nodeOverrides[key]));
  }
  return result;
}

/** 判斷某個方向 ray 在給定節點的目前開通進路中是否處於「開通狀態」 */
export function isRayActiveAtNode(node: ComputedNode | undefined, dir: Dir8): boolean {
  if (!node || !node.isSwitchable) return true;
  return node.activePairs.some(([a, b]) => a === dir || b === dir);
}

/** 判斷一組 (a, b) 配對是否正是該節點目前開通的進路之一 */
export function isPairActiveAtNode(node: ComputedNode, pair: RoutePair): boolean {
  return node.activePairs.some(
    ([a, b]) => (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0]),
  );
}
