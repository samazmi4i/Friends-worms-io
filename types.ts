export type GamePhase = 'TITLE_MENU' | 'LOBBY' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type WormPattern =
  | 'solid'
  | 'stripes'
  | 'dots'
  | 'chevron'
  | 'scales'
  | 'gradient'
  | 'galaxy';

export type EyeStyle =
  | 'classic'
  | 'angry'
  | 'cute'
  | 'sleepy'
  | 'visor'
  | 'wink'
  | 'starry';

export type AccessoryType =
  | 'none'
  | 'crown'
  | 'tophat'
  | 'wizard'
  | 'halo'
  | 'party'
  | 'horns'
  | 'headphones';

export type FoodCategory = 'fruit' | 'sweet' | 'node' | 'trail';

export type PowerUpType = 'magnet' | 'shield' | 'surge' | 'double' | 'zoom';

export type SkillType = 'magnet' | 'surge' | 'zoom';

export interface WormCustomization {
  primaryColor: string;
  secondaryColor: string;
  pattern: WormPattern;
  eyeStyle: EyeStyle;
  accessory: AccessoryType;
}

export interface Point {
  x: number;
  y: number;
}

export interface ActiveEffects {
  magnet: number;
  shield: number;
  surge: number;
  double: number;
  zoom: number;
}

export interface SkillCharges {
  magnet: number;
  surge: number;
  zoom: number;
}

export interface NetWorm {
  id: string;
  playerId: string | null;
  teamCode: string | null;
  name: string;
  isBot: boolean;
  customization: WormCustomization;
  segments: number[];
  angle: number;
  radius: number;
  score: number;
  length: number;
  kills: number;
  boosting: boolean;
  boostEnergy: number;
  effects: ActiveEffects;
  telegraph: number;
  spawnShield: number;
  isLeader: boolean;
  isFriend: boolean;
  isTeammate: boolean;
}

export interface NetFood {
  id: number;
  x: number;
  y: number;
  value: number;
  radius: number;
  category: FoodCategory;
  variant: number;
  color: string;
  secondaryColor: string;
  phase: number;
}

export interface NetPowerUp {
  id: number;
  x: number;
  y: number;
  type: PowerUpType;
  phase: number;
}

export interface MinimapWorm {
  id: string;
  x: number;
  y: number;
  color: string;
  radius: number;
  isLeader: boolean;
  isSelf: boolean;
  isFriend: boolean;
  isTeammate: boolean;
}

export interface LeaderboardEntry {
  id: string;
  playerId: string | null;
  name: string;
  score: number;
  kills: number;
  length: number;
  color: string;
  isBot: boolean;
  isLeader: boolean;
  isSelf: boolean;
  isFriend: boolean;
  isTeammate: boolean;
}

export interface GlobalScoreRecord {
  id: string;
  name: string;
  score: number;
  kills: number;
  length: number;
  primaryColor: string;
  secondaryColor: string;
  pattern: WormPattern;
  accessory: AccessoryType;
  achievedAt: number;
}

export interface RoomSummary {
  code: string;
  humans: number;
  bots: number;
  topScore: number;
  isPublic: boolean;
}

export interface FriendEntry {
  playerId: string;
  name: string;
  customization: WormCustomization;
  status: 'online' | 'lobby' | 'playing' | 'offline';
  teamCode: string | null;
}

export interface FriendRequestEntry {
  fromId: string;
  fromName: string;
  customization: WormCustomization;
  createdAt: number;
}

export interface SocialState {
  playerId: string;
  name: string;
  friends: FriendEntry[];
  incomingRequests: FriendRequestEntry[];
  sentRequests: Array<{ toId: string; toName: string; createdAt: number }>;
}

export interface TeamMember {
  playerId: string;
  name: string;
  customization: WormCustomization;
  ready: boolean;
  isHost: boolean;
  inMatch: boolean;
}

export interface TeamLobbyState {
  code: string;
  hostId: string;
  botCount: number;
  inMatch: boolean;
  members: TeamMember[];
}

export interface TeamInviteNotification {
  fromId: string;
  fromName: string;
  teamCode: string;
  createdAt: number;
}

export interface GameEvent {
  type:
    | 'eat'
    | 'powerup'
    | 'kill'
    | 'shield_break'
    | 'leader_change'
    | 'death_burst'
    | 'milestone';
  x?: number;
  y?: number;
  value?: number;
  color?: string;
  secondaryColor?: string;
  powerUp?: PowerUpType;
  killerName?: string;
  victimName?: string;
  victimId?: string;
  killerId?: string;
  segments?: number[];
  newLeaderId?: string;
  bonusCoins?: number;
  milestoneTarget?: number;
}

export interface SnapshotPayload {
  t: number;
  roomCode: string;
  worldHalfW: number;
  worldHalfH: number;
  humans: number;
  totalWorms: number;
  selfId: string;
  worms: NetWorm[];
  foods: NetFood[];
  powerUps: NetPowerUp[];
  minimapWorms: MinimapWorm[];
  leaderboard: LeaderboardEntry[];
  events: GameEvent[];
  selfStats?: {
    score: number;
    length: number;
    kills: number;
    coins: number;
    rank: number;
    boostEnergy: number;
    effects: ActiveEffects;
    skills: SkillCharges;
    survivalSec: number;
    isLeader: boolean;
    nearWall: number; // 0..1 danger proximity
    milestonePrev: number;
    milestoneTarget: number;
  };
}

export interface EliminationSummary {
  score: number;
  bestLength: number;
  kills: number;
  coinsEarned: number;
  survivalSec: number;
  rank: number;
  killerName: string | null;
  reason: 'worm' | 'wall';
  madeGlobalTop: boolean;
  globalRank: number | null;
}

export type ClientMessage =
  | {
      type: 'register';
      playerId?: string;
      name: string;
      customization: WormCustomization;
    }
  | {
      type: 'update_profile';
      name: string;
      customization: WormCustomization;
    }
  | {
      type: 'join';
      name: string;
      roomCode: string;
      customization: WormCustomization;
      teamCode?: string;
      botCount?: number;
    }
  | {
      type: 'input';
      angle: number;
      boost: boolean;
    }
  | {
      type: 'use_skill';
      skill: SkillType;
    }
  | {
      type: 'leave';
    }
  | {
      type: 'team_create';
    }
  | {
      type: 'team_join';
      teamCode: string;
    }
  | {
      type: 'team_leave';
    }
  | {
      type: 'team_ready';
      ready: boolean;
    }
  | {
      type: 'team_config';
      botCount: number;
    }
  | {
      type: 'team_start';
    }
  | {
      type: 'team_invite';
      targetPlayerId: string;
    }
  | {
      type: 'friend_request';
      targetPlayerId: string;
    }
  | {
      type: 'friend_respond';
      fromPlayerId: string;
      accept: boolean;
    }
  | {
      type: 'friend_remove';
      targetPlayerId: string;
    }
  | {
      type: 'ping';
      t: number;
    };

export type ServerMessage =
  | {
      type: 'registered';
      social: SocialState;
      team: TeamLobbyState | null;
    }
  | {
      type: 'social_update';
      social: SocialState;
    }
  | {
      type: 'social_toast';
      message: string;
      tone: 'info' | 'success' | 'error';
    }
  | {
      type: 'team_update';
      team: TeamLobbyState | null;
    }
  | {
      type: 'team_invite_received';
      invite: TeamInviteNotification;
    }
  | {
      type: 'team_match_start';
      roomCode: string;
      botCount: number;
    }
  | {
      type: 'welcome';
      selfId: string;
      roomCode: string;
      worldHalfW: number;
      worldHalfH: number;
      serverTime: number;
      allTimeBest: number;
    }
  | {
      type: 'snapshot';
      data: SnapshotPayload;
    }
  | {
      type: 'eliminated';
      summary: EliminationSummary;
    }
  | {
      type: 'error';
      message: string;
    }
  | {
      type: 'pong';
      t: number;
    };

// Massive Rectangular Death Border Arena (matches landscape mobile & screenshot mini-map!)
export const WORLD_HALF_W = 2600;
export const WORLD_HALF_H = 1700;
export const WALL_THICKNESS = 68;
export const PUBLIC_ROOM_CODE = 'PUBLIC';
export const DEFAULT_MIN_SCORE = 12;

export const MILESTONE_TARGETS = [100, 250, 500, 1000, 2000, 4000, 7500, 15000, 30000, 60000, 100000];

export const POWERUP_DURATIONS: Record<PowerUpType, number> = {
  magnet: 10,
  shield: 12,
  surge: 7,
  double: 12,
  zoom: 12,
};

export const POWERUP_META: Record<
  PowerUpType,
  { label: string; color: string; short: string }
> = {
  magnet: { label: 'Magnet', color: '#3B82F6', short: 'MAG' },
  shield: { label: 'Shield', color: '#38BDF8', short: 'SHD' },
  surge: { label: 'Speed Surge', color: '#34D399', short: 'SPD' },
  double: { label: '2× Score', color: '#FBBF24', short: '2×' },
  zoom: { label: 'Wide View', color: '#A855F7', short: 'ZOOM' },
};

export const COLOR_SWATCHES: string[] = [
  '#EF4444', // Crimson Red
  '#8B5CF6', // Royal Violet
  '#3B82F6', // Sapphire Blue
  '#22D3EE', // Electric Cyan
  '#10B981', // Emerald Green
  '#A3E635', // Lime Volt
  '#FBBF24', // Solar Amber
  '#F97316', // Bright Orange
  '#EC4899', // Hot Pink
  '#F43F5E', // Coral Pulse
  '#F8FAFC', // Starlight White
  '#1E293B', // Midnight Ink
];

export const PRESET_PALETTES: Array<{
  name: string;
  primary: string;
  secondary: string;
  pattern: WormPattern;
  eyeStyle: EyeStyle;
  accessory: AccessoryType;
}> = [
  {
    name: 'Ruby Stripe',
    primary: '#EF4444',
    secondary: '#1E293B',
    pattern: 'stripes',
    eyeStyle: 'cute',
    accessory: 'none',
  },
  {
    name: 'Berry Glow',
    primary: '#8B5CF6',
    secondary: '#EC4899',
    pattern: 'gradient',
    eyeStyle: 'cute',
    accessory: 'crown',
  },
  {
    name: 'Solar Blaze',
    primary: '#F97316',
    secondary: '#F8FAFC',
    pattern: 'chevron',
    eyeStyle: 'angry',
    accessory: 'horns',
  },
  {
    name: 'Mint Surge',
    primary: '#10B981',
    secondary: '#FBBF24',
    pattern: 'dots',
    eyeStyle: 'classic',
    accessory: 'halo',
  },
  {
    name: 'Cyan Bolt',
    primary: '#22D3EE',
    secondary: '#3B82F6',
    pattern: 'scales',
    eyeStyle: 'visor',
    accessory: 'headphones',
  },
  {
    name: 'Party Star',
    primary: '#EC4899',
    secondary: '#FBBF24',
    pattern: 'galaxy',
    eyeStyle: 'starry',
    accessory: 'party',
  },
];

export const PATTERN_OPTIONS: Array<{ id: WormPattern; label: string }> = [
  { id: 'solid', label: 'Solid' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'dots', label: 'Polka Dots' },
  { id: 'chevron', label: 'Chevron' },
  { id: 'scales', label: 'Scales' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'galaxy', label: 'Galaxy' },
];

export const EYE_OPTIONS: Array<{ id: EyeStyle; label: string }> = [
  { id: 'classic', label: 'Classic' },
  { id: 'cute', label: 'Cute' },
  { id: 'angry', label: 'Fierce' },
  { id: 'sleepy', label: 'Chill' },
  { id: 'visor', label: 'Visor' },
  { id: 'wink', label: 'Wink' },
  { id: 'starry', label: 'Starry' },
];

export const ACCESSORY_OPTIONS: Array<{ id: AccessoryType; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'crown', label: 'Crown' },
  { id: 'tophat', label: 'Top Hat' },
  { id: 'wizard', label: 'Wizard' },
  { id: 'halo', label: 'Halo' },
  { id: 'party', label: 'Party Hat' },
  { id: 'horns', label: 'Horns' },
  { id: 'headphones', label: 'Headset' },
];

export const DEFAULT_CUSTOMIZATION: WormCustomization = {
  primaryColor: '#8B5CF6',
  secondaryColor: '#EC4899',
  pattern: 'stripes',
  eyeStyle: 'cute',
  accessory: 'crown',
};

const VALID_PATTERNS = new Set<string>(PATTERN_OPTIONS.map((p) => p.id));
const VALID_EYES = new Set<string>(EYE_OPTIONS.map((e) => e.id));
const VALID_ACCESSORIES = new Set<string>(ACCESSORY_OPTIONS.map((a) => a.id));
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeCustomization(input: unknown): WormCustomization {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const primaryColor =
    typeof raw.primaryColor === 'string' && HEX_COLOR_RE.test(raw.primaryColor)
      ? raw.primaryColor.toUpperCase()
      : DEFAULT_CUSTOMIZATION.primaryColor;
  const secondaryColor =
    typeof raw.secondaryColor === 'string' && HEX_COLOR_RE.test(raw.secondaryColor)
      ? raw.secondaryColor.toUpperCase()
      : DEFAULT_CUSTOMIZATION.secondaryColor;
  const pattern =
    typeof raw.pattern === 'string' && VALID_PATTERNS.has(raw.pattern)
      ? (raw.pattern as WormPattern)
      : DEFAULT_CUSTOMIZATION.pattern;
  const eyeStyle =
    typeof raw.eyeStyle === 'string' && VALID_EYES.has(raw.eyeStyle)
      ? (raw.eyeStyle as EyeStyle)
      : DEFAULT_CUSTOMIZATION.eyeStyle;
  const accessory =
    typeof raw.accessory === 'string' && VALID_ACCESSORIES.has(raw.accessory)
      ? (raw.accessory as AccessoryType)
      : DEFAULT_CUSTOMIZATION.accessory;
  return { primaryColor, secondaryColor, pattern, eyeStyle, accessory };
}

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Player';
  const cleaned = raw.replace(/[^a-zA-Z0-9 _-]/g, '').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Player';
}

export function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return PUBLIC_ROOM_CODE;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (!cleaned || cleaned === PUBLIC_ROOM_CODE) return PUBLIC_ROOM_CODE;
  return cleaned;
}

export function sanitizePlayerId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function lerpAngle(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}
