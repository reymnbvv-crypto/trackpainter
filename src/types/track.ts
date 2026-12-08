/**
 * TrackPainter 核心資料型別定義
 * 座標採用 1:1 正方形格線的整數邏輯單位（UNITS_PER_CELL = 4）：
 * - 1.0 格 = 4 單位
 * - 0.5 格（按住 Alt）= 2 單位
 * - 0.5 格斜線交點 = 1 單位
 * 全程使用整數座標，徹底消除浮點數交點誤差。
 */

export const UNITS_PER_CELL = 4;
export const HALF_CELL_UNITS = 2;
export const DEFAULT_CELL_PX = 40;

export interface GridPoint {
  x: number;
  y: number;
}

/**
 * 8 方向（螢幕座標系：+X 向東，+Y 向南）
 * 0: E, 1: SE, 2: S, 3: SW, 4: W, 5: NW, 6: N, 7: NE
 */
export type Dir8 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type RoutePair = [Dir8, Dir8];

export interface ElevationLevel {
  id: string;
  name: string;
  shortName: string;
  /** 高程排序值：地下為負數（如 -2, -1），地面為 0，高架為正數（1, 2...） */
  elevation: number;
  visible: boolean;
  badgeColor: string;
}

export interface RailLine {
  id: string;
  name: string;
  color: string;
  width: number;
}

export type TrackStructure = 'normal' | 'bridge' | 'tunnel' | 'ramp';
export type TrackStyle = 'solid' | 'dashed' | 'electrified' | 'dual-gauge';
export type EndCapType = 'none' | 'buffer' | 'arrow';

export interface TrackSegment {
  id: string;
  p1: GridPoint;
  p2: GridPoint;
  levelId: string;
  lineId: string;
  style: TrackStyle;
  structure: TrackStructure;
  /** 當 structure === 'ramp' 時，標示從 p1 往 p2 銜接的目標樓層 */
  rampToLevelId?: string;
  label?: string;
  endCap1?: EndCapType;
  endCap2?: EndCapType;
  arrowLabel1?: string;
  arrowLabel2?: string;
}

export type JunctionKind =
  | 'endpoint'
  | 'straight'
  | 'bend'
  | 'corner'
  | 'turnout'
  | 'wye'
  | 'three-way'
  | 'double-branch'
  | 'crossing-90'
  | 'crossing-45'
  | 'single-slip-1'
  | 'single-slip-2'
  | 'double-slip'
  | 'complex'
  | 'none';

export interface NodeOverride {
  mode?: JunctionKind;
  stateIndex: number;
  label?: string;
}

export interface IncidentRay {
  dir: Dir8;
  segmentId: string;
  lineId: string;
  otherPoint: GridPoint;
}

export interface SwitchStateOption {
  label: string;
  /** 目前開通的進路配對（以節點發出的兩個方向表示） */
  activePairs: RoutePair[];
}

export interface ComputedNode {
  key: string;
  point: GridPoint;
  levelId: string;
  rays: IncidentRay[];
  naturalKind: JunctionKind;
  effectiveKind: JunctionKind;
  allowedModes: JunctionKind[];
  switchStates: SwitchStateOption[];
  activeStateIndex: number;
  activePairs: RoutePair[];
  /** 在此節點需要繪製交分轉轍內弧線的 135° 配對（單式交分 1 條、複式交分 2 條） */
  slipPairs: RoutePair[];
  /** 是否為具有開通切換狀態的道岔節點 */
  isSwitchable: boolean;
  label?: string;
}

export interface Platform {
  id: string;
  points: GridPoint[];
  levelId: string;
  name: string;
  trackNumbers?: string;
  color?: string;
  showSafetyLine: boolean;
  showCanopy: boolean;
}

export interface StationZone {
  id: string;
  name: string;
  subtitle?: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

export type FacilityKind =
  | 'stairs'
  | 'escalator'
  | 'elevator'
  | 'signal'
  | 'stop-marker'
  | 'level-crossing'
  | 'station-building'
  | 'label';

export interface FacilityItem {
  id: string;
  kind: FacilityKind;
  pos: GridPoint;
  levelId: string;
  toLevelId?: string;
  rotation: Dir8;
  text?: string;
  color?: string;
}

export interface ThemePalette {
  id: string;
  name: string;
  description: string;
  isDark: boolean;
  canvasBg: string;
  gridMajor: string;
  gridMinor: string;
  gridHalf: string;
  defaultTrackColor: string;
  platformFill: string;
  platformStroke: string;
  platformSafetyLine: string;
  platformText: string;
  bridgeMarker: string;
  tunnelMarker: string;
  rampBadgeBg: string;
  rampBadgeText: string;
  textColor: string;
  mutedText: string;
  selectionAccent: string;
  switchIndicator: string;
  zoneBorder: string;
}

export interface StyleConfig {
  themeId: string;
  customCanvasBg?: string;
  customTrackColor?: string;
  customPlatformFill?: string;
  trackWidth: number;
  cornerMode: 'rounded' | 'sharp';
  showSwitchGaps: boolean;
  showGrid: boolean;
  showStationZones: boolean;
  showNodeHandles: boolean;
  onionSkinOpacity: number;
}

export type ToolMode =
  | 'select'
  | 'switch'
  | 'track-single'
  | 'track-double'
  | 'stamp'
  | 'platform-rect'
  | 'platform-poly'
  | 'station-zone'
  | 'facility'
  | 'eraser';

export type DoubleTrackSide = 'right' | 'left';

export interface ProjectData {
  version: 1;
  title: string;
  levels: ElevationLevel[];
  lines: RailLine[];
  segments: TrackSegment[];
  nodeOverrides: Record<string, NodeOverride>;
  platforms: Platform[];
  stationZones: StationZone[];
  facilities: FacilityItem[];
  style: StyleConfig;
}

export interface SelectionState {
  type: 'none' | 'node' | 'segment' | 'platform' | 'zone' | 'facility';
  id: string | null;
}

export interface LevelCrossingPoint {
  x: number;
  y: number;
  upperSeg: TrackSegment;
  lowerSeg: TrackSegment;
  upperElevation: number;
  lowerElevation: number;
  /** 上層線段方向角度（弧度） */
  upperAngleRad: number;
  /** 下層線段方向角度（弧度） */
  lowerAngleRad: number;
  /** 若下層為隧道或地下層穿越地面層 */
  isTunnelUnderpass: boolean;
}
