import type { ElevationLevel, RailLine, StyleConfig, ThemePalette } from '../types/track';

/**
 * 內建現代鐵道配線圖配色主題
 * 全面維持單線配線邏輯，透過色票與對比度自由切換製圖風格
 */
export const THEME_PRESETS: ThemePalette[] = [
  {
    id: 'classic-schematic',
    name: '經典配線圖',
    description: '暖白製圖紙底、深石墨主線與建築灰藍月台，最適合日常繪製與分享',
    isDark: false,
    canvasBg: '#F8F9FB',
    gridMajor: '#DCE2EB',
    gridMinor: '#EAEFF5',
    gridHalf: '#D2DBE8',
    defaultTrackColor: '#1E293B',
    platformFill: '#DCE7F3',
    platformStroke: '#5B7A9E',
    platformSafetyLine: '#EAB308',
    platformText: '#1E3A5F',
    bridgeMarker: '#475569',
    tunnelMarker: '#64748B',
    rampBadgeBg: '#0F172A',
    rampBadgeText: '#F8FAFC',
    textColor: '#0F172A',
    mutedText: '#64748B',
    selectionAccent: '#0284C7',
    switchIndicator: '#0EA5E9',
    zoneBorder: '#3B82F6',
  },
  {
    id: 'ctc-control',
    name: '行控中心 CTC',
    description: '深炭藍黑行控盤風格，高對比缺口開通進路，適合夜間編輯與調度演示',
    isDark: true,
    canvasBg: '#0D131A',
    gridMajor: '#1F2D3D',
    gridMinor: '#15202B',
    gridHalf: '#243547',
    defaultTrackColor: '#E2E8F0',
    platformFill: '#1B2D3E',
    platformStroke: '#38BDF8',
    platformSafetyLine: '#F59E0B',
    platformText: '#BAE6FD',
    bridgeMarker: '#94A3B8',
    tunnelMarker: '#64748B',
    rampBadgeBg: '#0284C7',
    rampBadgeText: '#F8FAFC',
    textColor: '#F1F5F9',
    mutedText: '#94A3B8',
    selectionAccent: '#38BDF8',
    switchIndicator: '#22C55E',
    zoneBorder: '#38BDF8',
  },
  {
    id: 'mono-print',
    name: '極簡黑白印刷',
    description: '高對比純白底與純黑線條，適合報告附圖、維基配線圖與紙本列印',
    isDark: false,
    canvasBg: '#FFFFFF',
    gridMajor: '#E2E2E2',
    gridMinor: '#F0F0F0',
    gridHalf: '#D4D4D4',
    defaultTrackColor: '#111111',
    platformFill: '#E5E7EB',
    platformStroke: '#374151',
    platformSafetyLine: '#6B7280',
    platformText: '#111827',
    bridgeMarker: '#111827',
    tunnelMarker: '#525252',
    rampBadgeBg: '#111827',
    rampBadgeText: '#FFFFFF',
    textColor: '#111111',
    mutedText: '#525252',
    selectionAccent: '#2563EB',
    switchIndicator: '#DC2626',
    zoneBorder: '#4B5563',
  },
  {
    id: 'blueprint',
    name: '工程藍圖',
    description: '經典鐵道建築工程藍圖配色，米白製圖線搭配深海藍圖紙',
    isDark: true,
    canvasBg: '#0F2744',
    gridMajor: '#1D416E',
    gridMinor: '#16355B',
    gridHalf: '#254F82',
    defaultTrackColor: '#F0F7FF',
    platformFill: '#1A3E68',
    platformStroke: '#7DD3FC',
    platformSafetyLine: '#FDE047',
    platformText: '#E0F2FE',
    bridgeMarker: '#BAE6FD',
    tunnelMarker: '#7DD3FC',
    rampBadgeBg: '#38BDF8',
    rampBadgeText: '#082F49',
    textColor: '#F0F9FF',
    mutedText: '#93C5FD',
    selectionAccent: '#FDE047',
    switchIndicator: '#34D399',
    zoneBorder: '#7DD3FC',
  },
];

export const DEFAULT_LEVELS: ElevationLevel[] = [
  { id: 'L-B2', name: 'B2 地下二層', shortName: 'B2', elevation: -2, visible: true, badgeColor: '#6366F1' },
  { id: 'L-B1', name: 'B1 地下一層', shortName: 'B1', elevation: -1, visible: true, badgeColor: '#0284C7' },
  { id: 'L-1F', name: '1F 地面層', shortName: '1F', elevation: 0, visible: true, badgeColor: '#059669' },
  { id: 'L-2F', name: '2F 高架一層', shortName: '2F', elevation: 1, visible: true, badgeColor: '#D97706' },
  { id: 'L-3F', name: '3F 高架二層', shortName: '3F', elevation: 2, visible: true, badgeColor: '#DC2626' },
];

export const DEFAULT_LINES: RailLine[] = [
  { id: 'line-main', name: '幹線 / 本線', color: '#1E293B', width: 4 },
  { id: 'line-siding', name: '側線 / 待避線', color: '#64748B', width: 3.2 },
  { id: 'line-red', name: '路線 A（紅）', color: '#DC2626', width: 4 },
  { id: 'line-blue', name: '路線 B（藍）', color: '#0284C7', width: 4 },
  { id: 'line-green', name: '路線 C（綠）', color: '#059669', width: 4 },
  { id: 'line-orange', name: '高速 / 優等線（橘）', color: '#EA580C', width: 4.5 },
];

export const DEFAULT_STYLE_CONFIG: StyleConfig = {
  themeId: 'classic-schematic',
  trackWidth: 4,
  cornerMode: 'rounded',
  showSwitchGaps: true,
  showGrid: true,
  showStationZones: true,
  showNodeHandles: false,
  onionSkinOpacity: 0.28,
};

export function resolveTheme(style: StyleConfig): ThemePalette {
  const base = THEME_PRESETS.find((t) => t.id === style.themeId) ?? THEME_PRESETS[0];
  return {
    ...base,
    canvasBg: style.customCanvasBg || base.canvasBg,
    defaultTrackColor: style.customTrackColor || base.defaultTrackColor,
    platformFill: style.customPlatformFill || base.platformFill,
  };
}

/** 依主題自動調整主線顏色（避免深色底配上預設深黑主線看不見） */
export function resolveLineColor(line: RailLine | undefined, theme: ThemePalette): string {
  if (!line) return theme.defaultTrackColor;
  if (line.id === 'line-main') {
    return theme.defaultTrackColor;
  }
  if (theme.isDark && line.id === 'line-siding') {
    return '#94A3B8';
  }
  return line.color;
}
