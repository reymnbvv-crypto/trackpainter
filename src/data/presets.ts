import type { PresetEntry } from '../components/TopBar';
import { addSegmentsWithPlanarization } from '../engine/topology';
import { createEmptyProject, createStarterProject } from '../store/useEditorStore';
import type { ProjectData, TrackSegment } from '../types/track';

/** 範例 2：雙層立體共構車站（1F 地面＋2F 高架＋站內跨層聯絡引道＋高架橋立交標誌） */
function createDoubleDeckStationPreset(): ProjectData {
  const proj = createEmptyProject('新都會雙層立體共構站');

  const rawSegs: TrackSegment[] = [
    // ===== 1F 地面層（幹線雙線＋西側剪式渡線＋東側跨層上坡聯絡軌）=====
    {
      id: 'dd-1f-u',
      p1: { x: 4, y: 20 },
      p2: { x: 100, y: 20 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      endCap1: 'arrow',
      arrowLabel1: '往西（地面）',
      endCap2: 'arrow',
      arrowLabel2: '往東（地面）',
    },
    {
      id: 'dd-1f-d',
      p1: { x: 4, y: 28 },
      p2: { x: 100, y: 28 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      endCap1: 'arrow',
      endCap2: 'arrow',
    },
    // 1F 西咽喉單渡線
    {
      id: 'dd-1f-xo',
      p1: { x: 20, y: 28 },
      p2: { x: 28, y: 20 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    // 1F 東咽喉往 2F 之跨層聯絡斜坡引道（位於站區內，分層展開時自動顯示 ▲往2F / ▼接1F）
    {
      id: 'dd-ramp-branch',
      p1: { x: 72, y: 20 },
      p2: { x: 76, y: 16 },
      levelId: 'L-1F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'dd-ramp-up',
      p1: { x: 76, y: 16 },
      p2: { x: 88, y: 16 },
      levelId: 'L-1F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'ramp',
      rampToLevelId: 'L-2F',
      label: '聯絡引道',
    },

    // ===== 2F 高架層（西側斜向高架跨越 1F 地面線＋雙層疊合島式月台＋銜接聯絡線）=====
    {
      id: 'dd-2f-in1',
      p1: { x: 8, y: 36 },
      p2: { x: 24, y: 20 },
      levelId: 'L-2F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'normal',
      endCap1: 'arrow',
      arrowLabel1: '高架線往西南',
    },
    {
      id: 'dd-2f-u',
      p1: { x: 24, y: 20 },
      p2: { x: 84, y: 20 },
      levelId: 'L-2F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'dd-2f-join',
      p1: { x: 84, y: 20 },
      p2: { x: 88, y: 16 },
      levelId: 'L-2F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'dd-2f-u-out',
      p1: { x: 84, y: 20 },
      p2: { x: 100, y: 20 },
      levelId: 'L-2F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'normal',
      endCap2: 'arrow',
      arrowLabel2: '高架往東',
    },
    {
      id: 'dd-2f-u-spur',
      p1: { x: 88, y: 16 },
      p2: { x: 100, y: 16 },
      levelId: 'L-2F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'normal',
      endCap2: 'buffer',
      label: '高架折返',
    },
    {
      id: 'dd-2f-in2',
      p1: { x: 12, y: 40 },
      p2: { x: 24, y: 28 },
      levelId: 'L-2F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'normal',
      endCap1: 'arrow',
    },
    {
      id: 'dd-2f-d',
      p1: { x: 24, y: 28 },
      p2: { x: 100, y: 28 },
      levelId: 'L-2F',
      lineId: 'line-blue',
      style: 'solid',
      structure: 'normal',
      endCap2: 'arrow',
    },
  ];

  proj.segments = addSegmentsWithPlanarization([], rawSegs);
  proj.nodeOverrides = {
    'L-1F:72,20': { stateIndex: 1, label: '21' },
    'L-2F:84,20': { stateIndex: 0, label: '22' },
  };

  proj.platforms = [
    {
      id: 'dd-pl-1f',
      levelId: 'L-1F',
      name: '1F 地面島式月台',
      trackNumbers: '1 · 2 番線',
      points: [
        { x: 32, y: 22 },
        { x: 68, y: 22 },
        { x: 68, y: 26 },
        { x: 32, y: 26 },
      ],
      showSafetyLine: true,
      showCanopy: false,
    },
    {
      id: 'dd-pl-2f',
      levelId: 'L-2F',
      name: '2F 高架島式月台',
      trackNumbers: '3 · 4 番線',
      color: '#DBEAFE',
      points: [
        { x: 32, y: 22 },
        { x: 68, y: 22 },
        { x: 68, y: 26 },
        { x: 32, y: 26 },
      ],
      showSafetyLine: true,
      showCanopy: true,
    },
  ];

  proj.facilities = [
    {
      id: 'dd-ev-1f',
      kind: 'elevator',
      pos: { x: 40, y: 24 },
      levelId: 'L-1F',
      toLevelId: 'L-2F',
      rotation: 0,
    },
    {
      id: 'dd-st-1f',
      kind: 'stairs',
      pos: { x: 58, y: 24 },
      levelId: 'L-1F',
      toLevelId: 'L-2F',
      rotation: 0,
    },
    {
      id: 'dd-ev-2f',
      kind: 'elevator',
      pos: { x: 40, y: 24 },
      levelId: 'L-2F',
      toLevelId: 'L-1F',
      rotation: 0,
    },
    {
      id: 'dd-st-2f',
      kind: 'stairs',
      pos: { x: 58, y: 24 },
      levelId: 'L-2F',
      toLevelId: 'L-1F',
      rotation: 0,
    },
    {
      id: 'dd-bldg',
      kind: 'station-building',
      pos: { x: 50, y: 12 },
      levelId: 'L-1F',
      rotation: 0,
      text: '東口站房 / 剪票口',
    },
  ];

  proj.stationZones = [
    {
      id: 'zone-double-deck',
      name: '新都會雙層車站',
      subtitle: '1F 地面 ＋ 2F 高架共構',
      x1: 24,
      y1: 10,
      x2: 92,
      y2: 34,
      color: '#0284C7',
    },
  ];

  return proj;
}

/** 範例 3：大型港灣式終點站咽喉（雙複式交分梯線＋剪式渡線＋4 股道止衝擋） */
function createTerminalThroatPreset(): ProjectData {
  const proj = createEmptyProject('大型港灣終點站咽喉');

  const rawSegs: TrackSegment[] = [
    // 4 條平行股道（y = 12, 20, 28, 36）
    {
      id: 'tm-1',
      p1: { x: 40, y: 12 },
      p2: { x: 88, y: 12 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      label: '1 番線',
      endCap2: 'buffer',
    },
    {
      id: 'tm-2',
      p1: { x: 4, y: 20 },
      p2: { x: 88, y: 20 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      label: '2 番線',
      endCap1: 'arrow',
      arrowLabel1: '上行幹線',
      endCap2: 'buffer',
    },
    {
      id: 'tm-3',
      p1: { x: 4, y: 28 },
      p2: { x: 88, y: 28 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      label: '3 番線',
      endCap1: 'arrow',
      arrowLabel1: '下行幹線',
      endCap2: 'buffer',
    },
    {
      id: 'tm-4',
      p1: { x: 40, y: 36 },
      p2: { x: 88, y: 36 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      label: '4 番線',
      endCap2: 'buffer',
    },
    // 西側剪式渡線（於 x=12..20 連接 2 番與 3 番，中間 16,24 為 90° 菱形交叉）
    {
      id: 'tm-sc-1',
      p1: { x: 12, y: 20 },
      p2: { x: 20, y: 28 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'tm-sc-2',
      p1: { x: 12, y: 28 },
      p2: { x: 20, y: 20 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    // 主咽喉雙複式交分梯線（橫跨 1~4 番線！）
    {
      id: 'tm-lad-1',
      p1: { x: 20, y: 36 },
      p2: { x: 44, y: 12 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'tm-lad-2',
      p1: { x: 20, y: 12 },
      p2: { x: 44, y: 36 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    // 延伸機走／牽出線
    {
      id: 'tm-lead-1',
      p1: { x: 8, y: 12 },
      p2: { x: 20, y: 12 },
      levelId: 'L-1F',
      lineId: 'line-siding',
      style: 'solid',
      structure: 'normal',
      endCap1: 'buffer',
      label: '機走牽出線',
    },
    {
      id: 'tm-lead-2',
      p1: { x: 8, y: 36 },
      p2: { x: 20, y: 36 },
      levelId: 'L-1F',
      lineId: 'line-siding',
      style: 'solid',
      structure: 'normal',
      endCap1: 'buffer',
    },
  ];

  proj.segments = addSegmentsWithPlanarization([], rawSegs);
  // 將梯線與本線的 4 處 45° 四叉節點設定為複式交分與單式交分！
  proj.nodeOverrides = {
    'L-1F:36,20': { mode: 'double-slip', stateIndex: 2, label: '11D' },
    'L-1F:28,28': { mode: 'double-slip', stateIndex: 0, label: '12D' },
    'L-1F:28,20': { mode: 'single-slip-1', stateIndex: 1, label: '13S' },
    'L-1F:36,28': { mode: 'double-slip', stateIndex: 3, label: '14D' },
  };

  // 港灣式 U 型連結月台（多邊形月台完美示範！）
  proj.platforms = [
    {
      id: 'tm-pl-bay',
      levelId: 'L-1F',
      name: '1 · 2 番港灣月台',
      trackNumbers: '1 番 ／ 2 番',
      points: [
        { x: 52, y: 14 },
        { x: 92, y: 14 },
        { x: 92, y: 38 },
        { x: 52, y: 38 },
        { x: 52, y: 38 },
      ].slice(0, 4),
      showSafetyLine: true,
      showCanopy: true,
    },
  ];
  // 繪製精緻的兩座島式月台＋端頭大廳連結（精準 0.5 格留白）
  proj.platforms = [
    {
      id: 'tm-pl-1',
      levelId: 'L-1F',
      name: '第 1 月台',
      trackNumbers: '1 · 2 番線',
      points: [
        { x: 52, y: 14 },
        { x: 88, y: 14 },
        { x: 88, y: 18 },
        { x: 52, y: 18 },
      ],
      showSafetyLine: true,
      showCanopy: true,
    },
    {
      id: 'tm-pl-2',
      levelId: 'L-1F',
      name: '第 2 月台',
      trackNumbers: '3 · 4 番線',
      points: [
        { x: 52, y: 30 },
        { x: 88, y: 30 },
        { x: 88, y: 34 },
        { x: 52, y: 34 },
      ],
      showSafetyLine: true,
      showCanopy: true,
    },
  ];

  proj.facilities = [
    {
      id: 'tm-bldg',
      kind: 'station-building',
      pos: { x: 94, y: 24 },
      levelId: 'L-1F',
      rotation: 0,
      text: '終點站頭端大廳',
    },
    {
      id: 'tm-sig-1',
      kind: 'signal',
      pos: { x: 48, y: 10 },
      levelId: 'L-1F',
      rotation: 4,
      text: '出發 1R',
    },
    {
      id: 'tm-stop-1',
      kind: 'stop-marker',
      pos: { x: 84, y: 16 },
      levelId: 'L-1F',
      rotation: 0,
      text: '12輛',
    },
  ];

  proj.stationZones = [
    {
      id: 'zone-terminal',
      name: '港灣終點總站',
      subtitle: '多複式交分咽喉',
      x1: 16,
      y1: 8,
      x2: 98,
      y2: 40,
      color: '#059669',
    },
  ];

  return proj;
}

/** 範例 4：45° 斜向雙線車站（驗證斜向 1.5 格等距補償與斜向多邊形月台） */
function createDiagonalDoubleTrackPreset(): ProjectData {
  const proj = createEmptyProject('斜向雙線等距與高架交會示範');

  const rawSegs: TrackSegment[] = [
    // 外線（直向 y=40 → 45° 東北斜向 x+y=64 → 直向 y=16）
    {
      id: 'dg-a1',
      p1: { x: 8, y: 40 },
      p2: { x: 24, y: 40 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      endCap1: 'arrow',
      arrowLabel1: '往西',
    },
    {
      id: 'dg-a2',
      p1: { x: 24, y: 40 },
      p2: { x: 48, y: 16 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'dg-a3',
      p1: { x: 48, y: 16 },
      p2: { x: 76, y: 16 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      endCap2: 'arrow',
      arrowLabel2: '往東',
    },
    // 內線（直向 y=44 隔 1.0 格 → 45° 東北斜向 x+y=70 隔 1.5 格軸向差 → 直向 y=20 隔 1.0 格！）
    {
      id: 'dg-b1',
      p1: { x: 8, y: 44 },
      p2: { x: 26, y: 44 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      endCap1: 'arrow',
    },
    {
      id: 'dg-b2',
      p1: { x: 26, y: 44 },
      p2: { x: 50, y: 20 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    {
      id: 'dg-b3',
      p1: { x: 50, y: 20 },
      p2: { x: 76, y: 20 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
      endCap2: 'arrow',
    },
    // 斜線上精準對齊 0.5 格的水平單渡線！
    {
      id: 'dg-xo',
      p1: { x: 32, y: 32 },
      p2: { x: 38, y: 32 },
      levelId: 'L-1F',
      lineId: 'line-main',
      style: 'solid',
      structure: 'normal',
    },
    // 2F 高架直行線立體跨越斜向雙線（自動產生斜角高架橋標誌！）
    {
      id: 'dg-2f-bridge',
      p1: { x: 44, y: 6 },
      p2: { x: 44, y: 48 },
      levelId: 'L-2F',
      lineId: 'line-red',
      style: 'solid',
      structure: 'normal',
      label: '2F 跨線高架',
      endCap1: 'arrow',
      arrowLabel1: '往北',
      endCap2: 'arrow',
      arrowLabel2: '往南',
    },
  ];

  proj.segments = addSegmentsWithPlanarization([], rawSegs);

  // 45° 斜向多邊形岸式月台（完美貼合 45° 斜線軌道！）
  proj.platforms = [
    {
      id: 'dg-pl-nw',
      levelId: 'L-1F',
      name: '斜向岸式月台',
      trackNumbers: '1 番線',
      points: [
        { x: 24, y: 36 },
        { x: 38, y: 22 },
        { x: 34, y: 18 },
        { x: 20, y: 32 },
      ],
      showSafetyLine: true,
      showCanopy: true,
    },
    {
      id: 'dg-pl-se',
      levelId: 'L-1F',
      name: '斜向南側月台',
      trackNumbers: '2 番線',
      points: [
        { x: 32, y: 42 },
        { x: 46, y: 28 },
        { x: 50, y: 32 },
        { x: 36, y: 46 },
      ],
      showSafetyLine: true,
      showCanopy: false,
    },
  ];

  proj.stationZones = [
    {
      id: 'zone-diag',
      name: '斜線彎道站',
      subtitle: '45° 雙線等距配位',
      x1: 16,
      y1: 12,
      x2: 56,
      y2: 48,
      color: '#D97706',
    },
  ];

  return proj;
}

export const PRESET_CATALOG: PresetEntry[] = [
  {
    id: 'starter-central',
    name: '中央車站示範（複式交分＋高架立交）',
    description: '1F 雙待避線＋中央島式月台＋複式交分咽喉＋2F 高架立體交會',
    build: createStarterProject,
  },
  {
    id: 'double-deck-station',
    name: '新都會雙層立體共構站（分層展開首選）',
    description: '1F 地面與 2F 高架上下雙層島式月台、跨層聯絡引道與電梯動線',
    build: createDoubleDeckStationPreset,
  },
  {
    id: 'terminal-throat',
    name: '港灣終點總站（多複式交分＋剪式渡線）',
    description: '4 股道港灣止衝擋、剪式渡線、雙複式交分梯線與單式交分',
    build: createTerminalThroatPreset,
  },
  {
    id: 'diagonal-double',
    name: '45° 斜向雙線車站（斜向等距補償）',
    description: '驗證 1.5 格軸向等距配位、斜線 0.5 格渡線與 45° 多邊形月台',
    build: createDiagonalDoubleTrackPreset,
  },
];
