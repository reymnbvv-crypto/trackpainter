import type { StampCatalogItem } from '../components/ToolPalette';
import type { StampPreviewOutput } from '../components/CanvasViewport';
import type { GridPoint, JunctionKind, NodeOverride } from '../types/track';
import { nodeKey } from './geometry';

interface StampSegDef {
  p1: GridPoint;
  p2: GridPoint;
  endCap2?: 'none' | 'buffer' | 'arrow';
}

interface StampOverrideDef {
  point: GridPoint;
  mode: JunctionKind;
  stateIndex?: number;
}

interface StampDefinition {
  id: string;
  name: string;
  hint: string;
  segments: StampSegDef[];
  overrides?: StampOverrideDef[];
}

/**
 * 所有印章座標皆以 4 的倍數（1.0 格 = 4 邏輯單位）定義，
 * 使 90° 旋轉與 45° 同構投影 M45_half((x-y)/2, (x+y)/2) 均嚴格保持 8 方向與整數 0.5 格對齊。
 */
const STAMP_DEFINITIONS: StampDefinition[] = [
  {
    id: 'single-turnout',
    name: '單開道岔',
    hint: '左／右開（F 翻轉）',
    segments: [
      { p1: { x: -8, y: 0 }, p2: { x: 8, y: 0 } },
      { p1: { x: 0, y: 0 }, p2: { x: 8, y: -8 } },
    ],
  },
  {
    id: 'wye-turnout',
    name: '對稱 Y 型道岔',
    hint: '雙向對稱分岔',
    segments: [
      { p1: { x: -8, y: 0 }, p2: { x: 0, y: 0 } },
      { p1: { x: 0, y: 0 }, p2: { x: 8, y: -8 } },
      { p1: { x: 0, y: 0 }, p2: { x: 8, y: 8 } },
    ],
  },
  {
    id: 'three-way',
    name: '對稱三開道岔',
    hint: '三進路分岔',
    segments: [
      { p1: { x: -8, y: 0 }, p2: { x: 8, y: 0 } },
      { p1: { x: 0, y: 0 }, p2: { x: 8, y: -8 } },
      { p1: { x: 0, y: 0 }, p2: { x: 8, y: 8 } },
    ],
  },
  {
    id: 'single-crossover',
    name: '單渡線（間距 1 格）',
    hint: '雙線單向轉線',
    segments: [
      { p1: { x: -4, y: 0 }, p2: { x: 12, y: 0 } },
      { p1: { x: -4, y: 4 }, p2: { x: 12, y: 4 } },
      { p1: { x: 0, y: 0 }, p2: { x: 4, y: 4 } },
    ],
  },
  {
    id: 'scissors-crossover',
    name: '剪式渡線（X 型雙渡）',
    hint: '含中央菱形交叉',
    segments: [
      { p1: { x: -4, y: 0 }, p2: { x: 12, y: 0 } },
      { p1: { x: -4, y: 4 }, p2: { x: 12, y: 4 } },
      { p1: { x: 0, y: 0 }, p2: { x: 4, y: 4 } },
      { p1: { x: 0, y: 4 }, p2: { x: 4, y: 0 } },
    ],
  },
  {
    id: 'single-slip',
    name: '單式交分道岔',
    hint: '單側轉轍弧線',
    segments: [
      { p1: { x: -8, y: 0 }, p2: { x: 8, y: 0 } },
      { p1: { x: -8, y: 8 }, p2: { x: 8, y: -8 } },
    ],
    overrides: [{ point: { x: 0, y: 0 }, mode: 'single-slip-1', stateIndex: 0 }],
  },
  {
    id: 'double-slip',
    name: '複式交分道岔',
    hint: '雙側轉轍（4 進路）',
    segments: [
      { p1: { x: -8, y: 0 }, p2: { x: 8, y: 0 } },
      { p1: { x: -8, y: 8 }, p2: { x: 8, y: -8 } },
    ],
    overrides: [{ point: { x: 0, y: 0 }, mode: 'double-slip', stateIndex: 0 }],
  },
  {
    id: 'double-slip-ladder',
    name: '雙線複式交分梯線',
    hint: '站場咽喉雙交分',
    segments: [
      { p1: { x: -8, y: 0 }, p2: { x: 16, y: 0 } },
      { p1: { x: -8, y: 8 }, p2: { x: 16, y: 8 } },
      { p1: { x: -4, y: 12 }, p2: { x: 12, y: -4 } },
    ],
    overrides: [
      { point: { x: 8, y: 0 }, mode: 'double-slip', stateIndex: 0 },
      { point: { x: 0, y: 8 }, mode: 'double-slip', stateIndex: 0 },
    ],
  },
  {
    id: 'pocket-siding',
    name: '中央袋狀折返線',
    hint: '含 Y 型分岔與止衝擋',
    segments: [
      { p1: { x: -8, y: -4 }, p2: { x: 20, y: -4 } },
      { p1: { x: -8, y: 4 }, p2: { x: 20, y: 4 } },
      { p1: { x: -4, y: -4 }, p2: { x: 0, y: 0 } },
      { p1: { x: -4, y: 4 }, p2: { x: 0, y: 0 } },
      { p1: { x: 0, y: 0 }, p2: { x: 12, y: 0 }, endCap2: 'buffer' },
    ],
  },
];

export const STAMP_CATALOG: StampCatalogItem[] = STAMP_DEFINITIONS.map((d) => ({
  id: d.id,
  name: d.name,
  hint: d.hint,
}));

/**
 * 精準 8 方向變換：先水平鏡像（選擇性）、再套用 90° 旋轉，
 * 若為奇數次 45° 旋轉則以嚴格同構映射 ((x-y)/2, (x+y)/2) 轉至斜向 0.5 格對齊座標。
 */
function transformStampPoint(pt: GridPoint, rotationSteps45: number, flipped: boolean): GridPoint {
  let x = pt.x;
  let y = flipped ? -pt.y : pt.y;

  const steps = ((rotationSteps45 % 8) + 8) % 8;
  const rot90 = Math.floor(steps / 2);
  for (let i = 0; i < rot90; i++) {
    const nx = -y;
    const ny = x;
    x = nx;
    y = ny;
  }

  if (steps % 2 === 1) {
    const nx = (x - y) / 2;
    const ny = (x + y) / 2;
    x = Math.round(nx);
    y = Math.round(ny);
  }

  return { x, y };
}

export function buildStampAtOrigin(
  stampId: string,
  origin: GridPoint,
  levelId: string,
  rotationSteps45: number,
  flipped: boolean,
): StampPreviewOutput | null {
  const def = STAMP_DEFINITIONS.find((d) => d.id === stampId);
  if (!def) return null;

  const shift = (p: GridPoint): GridPoint => {
    const t = transformStampPoint(p, rotationSteps45, flipped);
    return { x: origin.x + t.x, y: origin.y + t.y };
  };

  const segments = def.segments.map((s) => ({
    p1: shift(s.p1),
    p2: shift(s.p2),
    endCap2: s.endCap2,
  }));

  let overrides: Record<string, NodeOverride> | undefined;
  if (def.overrides && def.overrides.length > 0) {
    overrides = {};
    for (const ov of def.overrides) {
      const worldPt = shift(ov.point);
      overrides[nodeKey(levelId, worldPt)] = {
        mode: ov.mode,
        stateIndex: ov.stateIndex ?? 0,
      };
    }
  }

  return { segments, overrides };
}
