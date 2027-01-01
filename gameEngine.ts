import fs from 'fs';
import path from 'path';
import type { WebSocket } from 'ws';
import {
  ACCESSORY_OPTIONS,
  COLOR_SWATCHES,
  DEFAULT_MIN_SCORE,
  EYE_OPTIONS,
  MILESTONE_TARGETS,
  PATTERN_OPTIONS,
  POWERUP_DURATIONS,
  PUBLIC_ROOM_CODE,
  WORLD_HALF_H,
  WORLD_HALF_W,
  lerpAngle,
  normalizeAngle,
  sanitizeCustomization,
  sanitizeName,
  sanitizeRoomCode,
} from '../shared/types.ts';
import type {
  ActiveEffects,
  EliminationSummary,
  FoodCategory,
  GameEvent,
  GlobalScoreRecord,
  LeaderboardEntry,
  MinimapWorm,
  NetFood,
  NetPowerUp,
  NetWorm,
  Point,
  PowerUpType,
  RoomSummary,
  ServerMessage,
  SkillCharges,
  SkillType,
  WormCustomization,
} from '../shared/types.ts';
import type { SocialStore } from './socialStore.ts';

const SIM_HZ = 30;
const BROADCAST_EVERY = 2;
const MAX_FOOD_BASE = 460;
const MAX_POWERUPS = 10;
const PUBLIC_TARGET_WORMS = 18;
const SEGMENT_SPACING = 7.2;
const MAX_SEGMENTS = 200;
const BASE_SPEED = 212;
const BOOST_SPEED = 378;
const SURGE_SPEED = 420;
const BOOST_DRAIN_PER_SEC = 7.2;
const MAX_GLOBAL_RECORDS = 50;
const LEADERBOARD_FILE = path.resolve(process.cwd(), 'data', 'leaderboard.json');

const BOT_NAMES = [
  'Nova',
  'Pixel',
  'Comet',
  'Mochi',
  'Volt',
  'Kairo',
  'Breeze',
  'Echo',
  'Ziggy',
  'Orion',
  'Skye',
  'Tango',
  'Blaze',
  'Lumi',
  'Riko',
  'Yuki',
  'Sora',
  'Zest',
  'Nimbus',
  'Drift',
  'Ruby',
  'Flash',
];

const FRUIT_COLORS: Array<[string, string]> = [
  ['#C4DF16', '#84CC16'], // 0: Golden-green Apple
  ['#EF4444', '#F87171'], // 1: Crisp Red Apple
  ['#E11D48', '#22C55E'], // 2: Cherry Pair
  ['#F43F5E', '#16A34A'], // 3: Plump Tomato
  ['#22C55E', '#15803D'], // 4: Broccoli
  ['#92400E', '#FDE68A'], // 5: Mushroom
  ['#FB923C', '#FDE047'], // 6: Citrus Orange
];

const SWEET_COLORS: Array<[string, string]> = [
  ['#F97316', '#FDE047'], // 0: Pizza Slice
  ['#FBBF24', '#FEF08A'], // 1: Swiss Cheese
  ['#EC4899', '#FEF08A'], // 2: Glazed Donut
  ['#22D3EE', '#F8FAFC'], // 3: Star Candy
];

const NODE_COLORS: Array<[string, string]> = [
  ['#38BDF8', '#E0F2FE'],
  ['#A855F7', '#F3E8FF'],
  ['#34D399', '#D1FAE5'],
  ['#FBBF24', '#FEF3C7'],
];

const POWERUP_TYPES: PowerUpType[] = ['magnet', 'surge', 'zoom', 'shield', 'double'];

interface ServerWorm {
  id: string;
  playerId: string | null;
  teamCode: string | null;
  name: string;
  isBot: boolean;
  customization: WormCustomization;
  segments: Point[];
  angle: number;
  targetAngle: number;
  inputBoost: boolean;
  boosting: boolean;
  boostEnergy: number;
  score: number;
  bestLength: number;
  mass: number;
  radius: number;
  kills: number;
  coins: number;
  milestoneIdx: number;
  effects: ActiveEffects;
  skills: SkillCharges;
  spawnShield: number;
  telegraph: number;
  alive: boolean;
  joinedAt: number;
  boostDropAccum: number;
  aiState: {
    thinkTimer: number;
    wanderAngle: number;
    lungeCooldown: number;
    lungeDuration: number;
  };
  socket: WebSocket | null;
  clientEvents: GameEvent[];
}

interface ServerFood {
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
  vx: number;
  vy: number;
}

interface ServerPowerUp {
  id: number;
  x: number;
  y: number;
  type: PowerUpType;
  phase: number;
  expiresAt: number;
}

interface Room {
  code: string;
  worldHalfW: number;
  worldHalfH: number;
  botTarget: number;
  worms: Map<string, ServerWorm>;
  foods: Map<number, ServerFood>;
  powerUps: Map<number, ServerPowerUp>;
  events: GameEvent[];
  nextFoodId: number;
  nextPowerUpId: number;
  leaderId: string | null;
  createdAt: number;
  emptySince: number | null;
  tickCount: number;
}

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function computeRadius(score: number): number {
  return Math.min(38, 13 + Math.pow(Math.max(0, score), 0.37) * 1.55);
}

function computeDesiredSegments(score: number): number {
  return Math.min(MAX_SEGMENTS, Math.floor(15 + Math.pow(Math.max(0, score), 0.56) * 2.2));
}

function clampInsideRect(
  x: number,
  y: number,
  halfW: number,
  halfH: number,
  margin: number,
): Point {
  const maxX = halfW - margin;
  const maxY = halfH - margin;
  return {
    x: Math.max(-maxX, Math.min(maxX, x)),
    y: Math.max(-maxY, Math.min(maxY, y)),
  };
}

function randomInRect(halfW: number, halfH: number, margin: number): Point {
  return {
    x: randomRange(-(halfW - margin), halfW - margin),
    y: randomRange(-(halfH - margin), halfH - margin),
  };
}

function randomBotCustomization(): WormCustomization {
  const p = COLOR_SWATCHES[Math.floor(Math.random() * COLOR_SWATCHES.length)];
  let s = COLOR_SWATCHES[Math.floor(Math.random() * COLOR_SWATCHES.length)];
  if (s === p) s = '#F8FAFC';
  const pattern = PATTERN_OPTIONS[Math.floor(Math.random() * PATTERN_OPTIONS.length)].id;
  const eyeStyle = EYE_OPTIONS[Math.floor(Math.random() * EYE_OPTIONS.length)].id;
  const accChance = Math.random();
  const accessory =
    accChance < 0.45
      ? 'none'
      : ACCESSORY_OPTIONS[1 + Math.floor(Math.random() * (ACCESSORY_OPTIONS.length - 1))].id;
  return {
    primaryColor: p,
    secondaryColor: s,
    pattern,
    eyeStyle,
    accessory,
  };
}

export class GameServerEngine {
  private rooms: Map<string, Room> = new Map();
  private clientToRoom: Map<string, string> = new Map();
  private globalLeaderboard: GlobalScoreRecord[] = [];
  private socialStore: SocialStore;
  private idCounter = 1;
  private interval: NodeJS.Timeout | null = null;
  private lastTick = Date.now();

  constructor(socialStore: SocialStore) {
    this.socialStore = socialStore;
    this.loadLeaderboard();
    this.getOrCreateRoom(PUBLIC_ROOM_CODE, PUBLIC_TARGET_WORMS);
  }

  public start(): void {
    if (this.interval) return;
    this.lastTick = Date.now();
    this.interval = setInterval(() => {
      const now = Date.now();
      const rawDt = (now - this.lastTick) / 1000;
      this.lastTick = now;
      const dt = Math.min(Math.max(rawDt, 0.005), 0.05);
      this.stepAll(dt, now);
    }, 1000 / SIM_HZ);
  }

  public stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  public getGlobalLeaderboard(): GlobalScoreRecord[] {
    return this.globalLeaderboard.slice(0, 25);
  }

  public getRoomSummaries(): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      let humans = 0;
      let bots = 0;
      let topScore = 0;
      for (const w of room.worms.values()) {
        if (!w.alive) continue;
        if (w.isBot) bots++;
        else humans++;
        if (w.score > topScore) topScore = w.score;
      }
      if (room.code === PUBLIC_ROOM_CODE || humans > 0) {
        out.push({
          code: room.code,
          humans,
          bots,
          topScore: Math.floor(topScore),
          isPublic: room.code === PUBLIC_ROOM_CODE,
        });
      }
    }
    return out.sort((a, b) => Number(b.isPublic) - Number(a.isPublic) || b.humans - a.humans);
  }

  public createPrivateRoom(botCount = 10): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
      if (!this.rooms.has(code)) {
        this.getOrCreateRoom(code, botCount);
        return code;
      }
    }
    const fallback = `R${Math.floor(100 + Math.random() * 899)}`;
    this.getOrCreateRoom(fallback, botCount);
    return fallback;
  }

  public joinPlayer(
    socket: WebSocket,
    playerId: string | null,
    rawName: unknown,
    rawRoomCode: unknown,
    rawCustomization: unknown,
    teamCode?: string | null,
    botCount?: number,
  ): string {
    const name = sanitizeName(rawName);
    const roomCode = sanitizeRoomCode(rawRoomCode);
    const customization = sanitizeCustomization(rawCustomization);
    const desiredBots =
      typeof botCount === 'number' && Number.isFinite(botCount)
        ? Math.max(4, Math.min(18, Math.round(botCount)))
        : roomCode === PUBLIC_ROOM_CODE
          ? PUBLIC_TARGET_WORMS
          : 10;

    const room = this.getOrCreateRoom(roomCode, desiredBots);
    if (roomCode !== PUBLIC_ROOM_CODE && typeof botCount === 'number') {
      room.botTarget = desiredBots;
    }

    const id = `p_${this.idCounter++}_${Math.random().toString(36).slice(2, 6)}`;
    const spawn = this.findSafeSpawn(room);
    const angle = Math.random() * Math.PI * 2;
    const segments: Point[] = [];
    const initSegs = computeDesiredSegments(DEFAULT_MIN_SCORE);
    for (let i = 0; i < initSegs; i++) {
      segments.push(
        clampInsideRect(
          spawn.x - Math.cos(angle) * i * SEGMENT_SPACING,
          spawn.y - Math.sin(angle) * i * SEGMENT_SPACING,
          room.worldHalfW,
          room.worldHalfH,
          48,
        ),
      );
    }

    const worm: ServerWorm = {
      id,
      playerId,
      teamCode: teamCode ?? null,
      name,
      isBot: false,
      customization,
      segments,
      angle,
      targetAngle: angle,
      inputBoost: false,
      boosting: false,
      boostEnergy: 1,
      score: DEFAULT_MIN_SCORE,
      bestLength: initSegs,
      mass: DEFAULT_MIN_SCORE,
      radius: computeRadius(DEFAULT_MIN_SCORE),
      kills: 0,
      coins: 0,
      milestoneIdx: 0,
      effects: { magnet: 0, shield: 0, surge: 0, double: 0, zoom: 0 },
      skills: { magnet: 1, surge: 1, zoom: 1 }, // Starter charges so players can try immediately!
      spawnShield: 2.8,
      telegraph: 0,
      alive: true,
      joinedAt: Date.now(),
      boostDropAccum: 0,
      aiState: {
        thinkTimer: 0,
        wanderAngle: angle,
        lungeCooldown: 0,
        lungeDuration: 0,
      },
      socket,
      clientEvents: [],
    };

    room.worms.set(id, worm);
    room.emptySince = null;
    this.clientToRoom.set(id, roomCode);
    if (playerId) {
      this.socialStore.setStatus(playerId, 'playing');
    }

    const welcome: ServerMessage = {
      type: 'welcome',
      selfId: id,
      roomCode,
      worldHalfW: room.worldHalfW,
      worldHalfH: room.worldHalfH,
      serverTime: Date.now(),
      allTimeBest: this.globalLeaderboard[0]?.score ?? 0,
    };
    this.send(socket, welcome);
    return id;
  }

  public handleInput(playerId: string, angle: number, boost: boolean): void {
    const roomCode = this.clientToRoom.get(playerId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    const worm = room?.worms.get(playerId);
    if (!worm || !worm.alive) return;
    if (Number.isFinite(angle)) {
      worm.targetAngle = normalizeAngle(angle);
    }
    worm.inputBoost = Boolean(boost);
  }

  public handleUseSkill(wormId: string, skill: SkillType): void {
    const roomCode = this.clientToRoom.get(wormId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    const worm = room?.worms.get(wormId);
    if (!worm || !worm.alive) return;
    if (worm.skills[skill] <= 0) return;
    worm.skills[skill]--;
    worm.effects[skill] = POWERUP_DURATIONS[skill];
    const head = worm.segments[0];
    worm.clientEvents.push({
      type: 'powerup',
      x: Math.round(head.x),
      y: Math.round(head.y),
      powerUp: skill,
    });
  }

  public removePlayer(wormId: string, saveAsLeave = true): void {
    const roomCode = this.clientToRoom.get(wormId);
    if (!roomCode) return;
    this.clientToRoom.delete(wormId);
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const worm = room.worms.get(wormId);
    if (!worm) return;
    if (worm.playerId) {
      const teamCode = this.socialStore.getTeamCode(worm.playerId);
      this.socialStore.setStatus(worm.playerId, teamCode ? 'lobby' : 'online');
    }
    if (saveAsLeave && worm.alive) {
      this.dropWormTrail(room, worm, 0.55);
      worm.alive = false;
    }
    room.worms.delete(wormId);
  }

  private getOrCreateRoom(code: string, botTarget = 10): Room {
    const existing = this.rooms.get(code);
    if (existing) return existing;

    const room: Room = {
      code,
      worldHalfW: WORLD_HALF_W,
      worldHalfH: WORLD_HALF_H,
      botTarget,
      worms: new Map(),
      foods: new Map(),
      powerUps: new Map(),
      events: [],
      nextFoodId: 1,
      nextPowerUpId: 1,
      leaderId: null,
      createdAt: Date.now(),
      emptySince: code === PUBLIC_ROOM_CODE ? null : Date.now(),
      tickCount: 0,
    };

    for (let i = 0; i < MAX_FOOD_BASE; i++) {
      this.spawnFood(room);
    }
    for (let i = 0; i < MAX_POWERUPS - 2; i++) {
      this.spawnPowerUp(room);
    }
    this.ensureBots(room);
    this.rooms.set(code, room);
    return room;
  }

  private findSafeSpawn(room: Room): Point {
    let best: Point = randomInRect(room.worldHalfW, room.worldHalfH, 320);
    let bestDist = 0;
    for (let attempt = 0; attempt < 18; attempt++) {
      const candidate = randomInRect(room.worldHalfW, room.worldHalfH, 320);
      let minD = Infinity;
      for (const w of room.worms.values()) {
        if (!w.alive || w.segments.length === 0) continue;
        const h = w.segments[0];
        const d = distSq(candidate.x, candidate.y, h.x, h.y);
        if (d < minD) minD = d;
      }
      if (minD > bestDist) {
        bestDist = minD;
        best = candidate;
      }
      if (minD > 460 * 460) break;
    }
    return best;
  }

  private spawnBot(room: Room): void {
    const usedNames = new Set(Array.from(room.worms.values()).map((w) => w.name));
    const available = BOT_NAMES.filter((n) => !usedNames.has(n));
    const name =
      available.length > 0
        ? available[Math.floor(Math.random() * available.length)]
        : `${BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]}${Math.floor(10 + Math.random() * 89)}`;

    const id = `bot_${this.idCounter++}`;
    const spawn = this.findSafeSpawn(room);
    const angle = Math.random() * Math.PI * 2;
    const initScore = Math.floor(randomRange(24, 180));
    const initSegs = computeDesiredSegments(initScore);
    const segments: Point[] = [];
    for (let i = 0; i < initSegs; i++) {
      segments.push(
        clampInsideRect(
          spawn.x - Math.cos(angle) * i * SEGMENT_SPACING,
          spawn.y - Math.sin(angle) * i * SEGMENT_SPACING,
          room.worldHalfW,
          room.worldHalfH,
          64,
        ),
      );
    }

    const bot: ServerWorm = {
      id,
      playerId: null,
      teamCode: null,
      name,
      isBot: true,
      customization: randomBotCustomization(),
      segments,
      angle,
      targetAngle: angle,
      inputBoost: false,
      boosting: false,
      boostEnergy: 1,
      score: initScore,
      bestLength: initSegs,
      mass: initScore,
      radius: computeRadius(initScore),
      kills: 0,
      coins: 0,
      milestoneIdx: 0,
      effects: { magnet: 0, shield: 0, surge: 0, double: 0, zoom: 0 },
      skills: { magnet: 0, surge: 0, zoom: 0 },
      spawnShield: 1.5,
      telegraph: 0,
      alive: true,
      joinedAt: Date.now(),
      boostDropAccum: 0,
      aiState: {
        thinkTimer: Math.random() * 0.25,
        wanderAngle: angle,
        lungeCooldown: randomRange(3, 8),
        lungeDuration: 0,
      },
      socket: null,
      clientEvents: [],
    };
    room.worms.set(id, bot);
  }

  private ensureBots(room: Room): void {
    let humans = 0;
    let bots = 0;
    for (const w of room.worms.values()) {
      if (!w.alive) continue;
      if (w.isBot) bots++;
      else humans++;
    }

    const desiredBots =
      room.code === PUBLIC_ROOM_CODE
        ? Math.max(8, PUBLIC_TARGET_WORMS - humans)
        : Math.max(4, room.botTarget - Math.max(0, humans - 2));

    while (bots < desiredBots) {
      this.spawnBot(room);
      bots++;
    }
  }

  private spawnFood(room: Room, at?: Point, overrides?: Partial<ServerFood>): ServerFood {
    const rawPos = at ?? randomInRect(room.worldHalfW, room.worldHalfH, 90);
    const pos = clampInsideRect(rawPos.x, rawPos.y, room.worldHalfW, room.worldHalfH, 40);
    const roll = Math.random();
    let category: FoodCategory = 'fruit';
    let value = 4;
    let radius = 14;
    let colors: [string, string] = FRUIT_COLORS[0];
    let variant = 0;

    if (overrides?.category) {
      category = overrides.category;
      variant = overrides.variant ?? 0;
      colors = [overrides.color ?? '#22D3EE', overrides.secondaryColor ?? '#F8FAFC'];
    } else if (roll > 0.91) {
      category = 'node';
      value = 18 + Math.floor(Math.random() * 10);
      radius = 16;
      variant = Math.floor(Math.random() * NODE_COLORS.length);
      colors = NODE_COLORS[variant];
    } else if (roll > 0.6) {
      category = 'sweet';
      value = 8 + Math.floor(Math.random() * 6);
      radius = 15.5;
      variant = Math.floor(Math.random() * SWEET_COLORS.length);
      colors = SWEET_COLORS[variant];
    } else {
      category = 'fruit';
      value = 4 + Math.floor(Math.random() * 5);
      radius = 13.5 + (value - 4) * 0.6;
      variant = Math.floor(Math.random() * FRUIT_COLORS.length);
      colors = FRUIT_COLORS[variant];
    }

    const food: ServerFood = {
      id: room.nextFoodId++,
      x: pos.x,
      y: pos.y,
      value: overrides?.value ?? value,
      radius: overrides?.radius ?? radius,
      category,
      variant: overrides?.variant ?? variant,
      color: overrides?.color ?? colors[0],
      secondaryColor: overrides?.secondaryColor ?? colors[1],
      phase: Math.random() * Math.PI * 2,
      vx: overrides?.vx ?? 0,
      vy: overrides?.vy ?? 0,
    };
    room.foods.set(food.id, food);
    return food;
  }

  private spawnPowerUp(room: Room): void {
    const pos = randomInRect(room.worldHalfW, room.worldHalfH, 240);
    const type = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
    const pu: ServerPowerUp = {
      id: room.nextPowerUpId++,
      x: pos.x,
      y: pos.y,
      type,
      phase: Math.random() * Math.PI * 2,
      expiresAt: Date.now() + 45000,
    };
    room.powerUps.set(pu.id, pu);
  }

  private dropWormTrail(room: Room, worm: ServerWorm, multiplier = 1): void {
    const segs = worm.segments;
    if (segs.length === 0) return;
    const totalFoodBudget = Math.max(28, Math.floor(worm.score * 0.72 * multiplier));
    const step = Math.max(1, Math.floor(segs.length / Math.min(54, segs.length)));
    const orbs: Point[] = [];
    for (let i = 0; i < segs.length; i += step) {
      orbs.push(segs[i]);
    }
    const perOrb = Math.max(6, Math.min(32, Math.round(totalFoodBudget / Math.max(1, orbs.length))));
    const flatPreview: number[] = [];

    for (let i = 0; i < orbs.length; i++) {
      const p = orbs[i];
      const jitterA = Math.random() * Math.PI * 2;
      const jitterR = randomRange(4, 24);
      const clamped = clampInsideRect(
        p.x + Math.cos(jitterA) * jitterR,
        p.y + Math.sin(jitterA) * jitterR,
        room.worldHalfW,
        room.worldHalfH,
        42,
      );

      // Mix juicy food drops with skin-colored glowing orbs!
      if (i % 3 === 0) {
        const fruitIdx = Math.floor(Math.random() * FRUIT_COLORS.length);
        const fc = FRUIT_COLORS[fruitIdx];
        this.spawnFood(room, clamped, {
          category: 'fruit',
          variant: fruitIdx,
          value: perOrb,
          radius: Math.min(18, 12.5 + perOrb * 0.25),
          color: fc[0],
          secondaryColor: fc[1],
          vx: Math.cos(jitterA) * randomRange(16, 56),
          vy: Math.sin(jitterA) * randomRange(16, 56),
        });
      } else {
        const usePrimary = i % 2 === 0;
        this.spawnFood(room, clamped, {
          category: 'trail',
          value: perOrb,
          radius: Math.min(16, 9.5 + perOrb * 0.22),
          color: usePrimary ? worm.customization.primaryColor : worm.customization.secondaryColor,
          secondaryColor: usePrimary
            ? worm.customization.secondaryColor
            : worm.customization.primaryColor,
          vx: Math.cos(jitterA) * randomRange(18, 62),
          vy: Math.sin(jitterA) * randomRange(18, 62),
        });
      }

      if (i % 2 === 0) {
        flatPreview.push(Math.round(clamped.x), Math.round(clamped.y));
      }
    }

    const head = clampInsideRect(segs[0].x, segs[0].y, room.worldHalfW, room.worldHalfH, 30);
    room.events.push({
      type: 'death_burst',
      x: Math.round(head.x),
      y: Math.round(head.y),
      color: worm.customization.primaryColor,
      secondaryColor: worm.customization.secondaryColor,
      victimId: worm.id,
      segments: flatPreview,
    });
  }

  private stepAll(dt: number, now: number): void {
    for (const [code, room] of this.rooms.entries()) {
      let humanCount = 0;
      for (const w of room.worms.values()) {
        if (!w.isBot && w.alive) humanCount++;
      }
      if (code !== PUBLIC_ROOM_CODE) {
        if (humanCount === 0) {
          if (room.emptySince === null) room.emptySince = now;
          if (now - room.emptySince > 120000) {
            this.rooms.delete(code);
            continue;
          }
        } else {
          room.emptySince = null;
        }
      }
      this.stepRoom(room, dt, now);
    }
  }

  private stepRoom(room: Room, dt: number, now: number): void {
    room.tickCount++;
    room.events = [];

    // 1. Food drift strictly clamped INSIDE giant Death Border Wall
    for (const f of room.foods.values()) {
      if (f.vx !== 0 || f.vy !== 0) {
        const next = clampInsideRect(
          f.x + f.vx * dt,
          f.y + f.vy * dt,
          room.worldHalfW,
          room.worldHalfH,
          36,
        );
        f.x = next.x;
        f.y = next.y;
        const damp = Math.pow(0.08, dt);
        f.vx *= damp;
        f.vy *= damp;
        if (Math.abs(f.vx) < 0.8) f.vx = 0;
        if (Math.abs(f.vy) < 0.8) f.vy = 0;
      }
    }
    if (room.foods.size < MAX_FOOD_BASE) {
      const toSpawn = Math.min(5, MAX_FOOD_BASE - room.foods.size);
      for (let i = 0; i < toSpawn; i++) this.spawnFood(room);
    }

    // 2. Power-ups
    for (const [id, pu] of room.powerUps.entries()) {
      if (now >= pu.expiresAt) room.powerUps.delete(id);
    }
    if (room.powerUps.size < MAX_POWERUPS && Math.random() < 0.03) {
      this.spawnPowerUp(room);
    }

    // 3. AI thinking
    for (const w of room.worms.values()) {
      if (!w.alive || !w.isBot) continue;
      this.stepBotAI(room, w, dt);
    }

    // 4. Worm movement + strict border wall check
    const eliminated: Array<{ worm: ServerWorm; killer: ServerWorm | null; reason: 'worm' | 'wall' }> = [];

    for (const w of room.worms.values()) {
      if (!w.alive) continue;

      if (w.spawnShield > 0) w.spawnShield = Math.max(0, w.spawnShield - dt);
      if (w.telegraph > 0) w.telegraph = Math.max(0, w.telegraph - dt);
      if (w.effects.magnet > 0) w.effects.magnet = Math.max(0, w.effects.magnet - dt);
      if (w.effects.shield > 0) w.effects.shield = Math.max(0, w.effects.shield - dt);
      if (w.effects.surge > 0) w.effects.surge = Math.max(0, w.effects.surge - dt);
      if (w.effects.double > 0) w.effects.double = Math.max(0, w.effects.double - dt);
      if (w.effects.zoom > 0) w.effects.zoom = Math.max(0, w.effects.zoom - dt);

      const hasSurge = w.effects.surge > 0;
      const canBoost = hasSurge || (w.score > 16 && w.boostEnergy > 0.05);
      w.boosting = hasSurge || (w.inputBoost && canBoost);

      let speed = BASE_SPEED;
      if (hasSurge) {
        speed = SURGE_SPEED;
        w.boostEnergy = Math.min(1, w.boostEnergy + dt * 0.28);
      } else if (w.boosting) {
        speed = BOOST_SPEED;
        w.boostEnergy = Math.max(0, w.boostEnergy - dt * 0.26);
        const drain = BOOST_DRAIN_PER_SEC * dt;
        w.score = Math.max(12, w.score - drain);
        w.boostDropAccum += drain;
        if (w.boostDropAccum >= 3.5) {
          w.boostDropAccum = 0;
          const tail = w.segments[w.segments.length - 1];
          if (tail) {
            this.spawnFood(room, { x: tail.x, y: tail.y }, {
              category: 'trail',
              value: 3,
              radius: 8,
              color: w.customization.primaryColor,
              secondaryColor: w.customization.secondaryColor,
            });
          }
        }
      } else {
        w.boostEnergy = Math.min(1, w.boostEnergy + dt * 0.34);
      }

      const turnRate = Math.max(2.6, 5.4 - (w.radius - 13) * 0.072);
      w.angle = lerpAngle(w.angle, w.targetAngle, turnRate * dt);

      const head = w.segments[0];
      const rawNx = head.x + Math.cos(w.angle) * speed * dt;
      const rawNy = head.y + Math.sin(w.angle) * speed * dt;

      // GIANT IMPENETRABLE DEATH BORDER WALL:
      // Any bot, friend, or player touching or crossing the border DIES instantly (even with Shield!)
      const hitWall =
        Math.abs(rawNx) + w.radius >= room.worldHalfW ||
        Math.abs(rawNy) + w.radius >= room.worldHalfH;

      // Strictly clamp so NO worm ever renders or travels outside the border
      const clampedHead = clampInsideRect(
        rawNx,
        rawNy,
        room.worldHalfW,
        room.worldHalfH,
        w.radius,
      );
      w.segments[0] = clampedHead;

      if (hitWall) {
        eliminated.push({ worm: w, killer: null, reason: 'wall' });
        continue;
      }

      // Follow spine smoothly (also strictly clamped inside border)
      for (let i = 1; i < w.segments.length; i++) {
        const prev = w.segments[i - 1];
        const curr = w.segments[i];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const d = Math.hypot(dx, dy);
        if (d > SEGMENT_SPACING) {
          const k = SEGMENT_SPACING / d;
          w.segments[i] = clampInsideRect(
            prev.x + dx * k,
            prev.y + dy * k,
            room.worldHalfW,
            room.worldHalfH,
            Math.max(8, w.radius * 0.8),
          );
        }
      }

      w.radius = computeRadius(w.score);
      w.mass = w.score;
      const desiredSegs = computeDesiredSegments(w.score);
      if (w.segments.length < desiredSegs) {
        const tail = w.segments[w.segments.length - 1];
        const addCount = Math.min(3, desiredSegs - w.segments.length);
        for (let i = 0; i < addCount; i++) {
          w.segments.push({ x: tail.x, y: tail.y });
        }
      } else if (w.segments.length > desiredSegs + 2) {
        w.segments.pop();
      }
      if (w.segments.length > w.bestLength) w.bestLength = w.segments.length;

      // Magnet attraction & eating
      const nx = clampedHead.x;
      const ny = clampedHead.y;
      const magnetRadius = w.effects.magnet > 0 ? 310 : w.radius + 36;
      const magnetSq = magnetRadius * magnetRadius;
      const eatDistBase = w.radius + 8;

      for (const [fid, food] of room.foods.entries()) {
        const dSq = distSq(nx, ny, food.x, food.y);
        if (dSq < magnetSq) {
          const d = Math.sqrt(dSq) || 1;
          const pull = w.effects.magnet > 0 ? 520 : 250;
          food.x += ((nx - food.x) / d) * pull * dt;
          food.y += ((ny - food.y) / d) * pull * dt;
        }
        const eatR = eatDistBase + food.radius * 0.72;
        if (dSq <= eatR * eatR) {
          const gain = food.value * (w.effects.double > 0 ? 2 : 1);
          w.score += gain;
          if (!w.isBot && food.value >= 8) {
            w.coins += food.category === 'node' ? 3 : 1;
          }
          room.foods.delete(fid);
          if (!w.isBot) {
            w.clientEvents.push({
              type: 'eat',
              x: Math.round(food.x),
              y: Math.round(food.y),
              value: gain,
              color: food.color,
            });
          }
        }
      }

      // Check Milestone progression
      const target = MILESTONE_TARGETS[w.milestoneIdx];
      if (!w.isBot && target !== undefined && w.score >= target) {
        const bonus = (w.milestoneIdx + 1) * 15;
        w.coins += bonus;
        w.milestoneIdx++;
        w.clientEvents.push({
          type: 'milestone',
          x: Math.round(nx),
          y: Math.round(ny),
          bonusCoins: bonus,
          milestoneTarget: target,
        });
      }

      // Power-up pickups (bank magnet/surge/zoom charges, activate shield/double immediately!)
      for (const [pid, pu] of room.powerUps.entries()) {
        const hitR = w.radius + 24;
        if (distSq(nx, ny, pu.x, pu.y) <= hitR * hitR) {
          if (pu.type === 'magnet' || pu.type === 'surge' || pu.type === 'zoom') {
            w.skills[pu.type] = Math.min(9, w.skills[pu.type] + 1);
            // Also grant immediate mini kick if none active
            if (w.effects[pu.type] <= 0) {
              w.effects[pu.type] = Math.min(6, POWERUP_DURATIONS[pu.type]);
            }
          } else {
            w.effects[pu.type] = POWERUP_DURATIONS[pu.type];
          }
          room.powerUps.delete(pid);
          if (!w.isBot) {
            w.clientEvents.push({
              type: 'powerup',
              x: Math.round(pu.x),
              y: Math.round(pu.y),
              powerUp: pu.type,
            });
          }
        }
      }
    }

    // 5. Head-vs-Body Collisions
    const deadSet = new Set(eliminated.map((e) => e.worm.id));
    const aliveList = Array.from(room.worms.values()).filter((w) => w.alive && !deadSet.has(w.id));

    for (const a of aliveList) {
      if (deadSet.has(a.id) || a.spawnShield > 0) continue;
      const headA = a.segments[0];
      const hitA = a.radius * 0.76;

      for (const b of aliveList) {
        if (a.id === b.id || deadSet.has(b.id) || b.spawnShield > 0) continue;
        const bHead = b.segments[0];
        const maxBound = b.segments.length * SEGMENT_SPACING + 95;
        if (Math.abs(headA.x - bHead.x) > maxBound || Math.abs(headA.y - bHead.y) > maxBound) {
          continue;
        }
        const hitB = b.radius * 0.84;
        const thresholdSq = (hitA + hitB) * (hitA + hitB);

        for (let i = 1; i < b.segments.length; i++) {
          const seg = b.segments[i];
          if (distSq(headA.x, headA.y, seg.x, seg.y) <= thresholdSq) {
            if (a.effects.shield > 0) {
              a.effects.shield = 0;
              a.spawnShield = 1.25;
              const away = Math.atan2(headA.y - seg.y, headA.x - seg.x);
              a.angle = away;
              a.targetAngle = away;
              room.events.push({
                type: 'shield_break',
                x: Math.round(headA.x),
                y: Math.round(headA.y),
                victimId: a.id,
              });
            } else {
              eliminated.push({ worm: a, killer: b, reason: 'worm' });
              deadSet.add(a.id);
            }
            break;
          }
        }
        if (deadSet.has(a.id)) break;
      }
    }

    // 6. Rank snapshot before deleting dead worms
    const rankedBefore = Array.from(room.worms.values())
      .filter((w) => w.alive)
      .sort((a, b) => b.score - a.score);

    for (const item of eliminated) {
      const { worm, killer, reason } = item;
      if (!worm.alive) continue;
      worm.alive = false;
      this.dropWormTrail(room, worm, 1);

      if (killer && killer.alive) {
        killer.kills++;
        killer.coins += 10;
        killer.score += 30 * (killer.effects.double > 0 ? 2 : 1);
        room.events.push({
          type: 'kill',
          x: Math.round(worm.segments[0].x),
          y: Math.round(worm.segments[0].y),
          killerName: killer.name,
          victimName: worm.name,
          killerId: killer.id,
          victimId: worm.id,
        });
      }

      if (!worm.isBot && worm.socket) {
        const rank = Math.max(1, rankedBefore.findIndex((x) => x.id === worm.id) + 1);
        const survivalSec = Math.max(1, Math.round((now - worm.joinedAt) / 1000));
        const globalRank = this.recordGlobalScore(worm);
        if (worm.playerId) {
          const teamCode = this.socialStore.getTeamCode(worm.playerId);
          this.socialStore.setStatus(worm.playerId, teamCode ? 'lobby' : 'online');
        }
        const summary: EliminationSummary = {
          score: Math.floor(worm.score),
          bestLength: worm.bestLength,
          kills: worm.kills,
          coinsEarned: worm.coins,
          survivalSec,
          rank,
          killerName: killer ? killer.name : null,
          reason,
          madeGlobalTop: globalRank !== null && globalRank <= 10,
          globalRank,
        };
        this.send(worm.socket, { type: 'eliminated', summary });
        this.clientToRoom.delete(worm.id);
        room.worms.delete(worm.id);
      } else {
        room.worms.delete(worm.id);
      }
    }

    this.ensureBots(room);

    // 7. Leader determination
    const sortedWorms = Array.from(room.worms.values())
      .filter((w) => w.alive)
      .sort((a, b) => b.score - a.score);
    const nextLeaderId = sortedWorms[0]?.id ?? null;
    if (nextLeaderId && nextLeaderId !== room.leaderId && room.leaderId !== null) {
      room.events.push({
        type: 'leader_change',
        newLeaderId: nextLeaderId,
        killerName: sortedWorms[0].name,
      });
    }
    room.leaderId = nextLeaderId;

    if (room.tickCount % BROADCAST_EVERY === 0) {
      this.broadcastSnapshots(room, sortedWorms, now);
    }
  }

  private stepBotAI(room: Room, bot: ServerWorm, dt: number): void {
    const ai = bot.aiState;
    ai.thinkTimer -= dt;
    ai.lungeCooldown -= dt;
    if (ai.lungeDuration > 0) {
      ai.lungeDuration -= dt;
      bot.inputBoost = true;
      if (ai.lungeDuration <= 0) bot.inputBoost = false;
    } else if (ai.thinkTimer <= 0) {
      bot.inputBoost = false;
    }

    const head = bot.segments[0];
    const margin = 280;
    const distLeft = head.x + room.worldHalfW;
    const distRight = room.worldHalfW - head.x;
    const distTop = head.y + room.worldHalfH;
    const distBottom = room.worldHalfH - head.y;

    // Strong inward steering from giant Death Border Wall so bots never recklessly suicided
    if (distLeft < margin || distRight < margin || distTop < margin || distBottom < margin) {
      let tx = 0;
      let ty = 0;
      if (distLeft < margin) tx += 1;
      if (distRight < margin) tx -= 1;
      if (distTop < margin) ty += 1;
      if (distBottom < margin) ty -= 1;
      bot.targetAngle = Math.atan2(ty, tx);
      bot.inputBoost = false;
      bot.telegraph = 0;
      return;
    }

    if (ai.thinkTimer > 0) return;
    ai.thinkTimer = randomRange(0.11, 0.22);

    let dangerX = 0;
    let dangerY = 0;
    let dangerCount = 0;
    let prey: ServerWorm | null = null;
    let preyDist = 330;

    for (const other of room.worms.values()) {
      if (other.id === bot.id || !other.alive) continue;
      const oHead = other.segments[0];
      const dHead = Math.hypot(oHead.x - head.x, oHead.y - head.y);
      if (dHead < preyDist && dHead > 95 && other.score > 20) {
        preyDist = dHead;
        prey = other;
      }

      const checkStep = other.segments.length > 50 ? 3 : 2;
      for (let i = 0; i < other.segments.length; i += checkStep) {
        const seg = other.segments[i];
        const dx = seg.x - head.x;
        const dy = seg.y - head.y;
        const dSq = dx * dx + dy * dy;
        const avoidR = 130 + bot.radius + other.radius;
        if (dSq < avoidR * avoidR && dSq > 1) {
          const d = Math.sqrt(dSq);
          const weight = (avoidR - d) / avoidR;
          dangerX -= (dx / d) * weight * 1.9;
          dangerY -= (dy / d) * weight * 1.9;
          dangerCount++;
        }
      }
    }

    if (dangerCount > 0 && Math.hypot(dangerX, dangerY) > 0.35) {
      bot.targetAngle = Math.atan2(dangerY, dangerX);
      bot.inputBoost = dangerCount >= 3 && bot.boostEnergy > 0.35;
      bot.telegraph = 0;
      return;
    }

    if (prey && ai.lungeCooldown <= 0 && bot.score > 50 && bot.boostEnergy > 0.5 && Math.random() < 0.25) {
      const pHead = prey.segments[0];
      const leadX = pHead.x + Math.cos(prey.angle) * 165;
      const leadY = pHead.y + Math.sin(prey.angle) * 165;
      bot.targetAngle = Math.atan2(leadY - head.y, leadX - head.x);
      bot.telegraph = 0.45;
      ai.lungeDuration = randomRange(0.5, 0.9);
      ai.lungeCooldown = randomRange(7, 13);
      return;
    }

    let bestScore = 0;
    let goalX = 0;
    let goalY = 0;
    let hasGoal = false;

    for (const pu of room.powerUps.values()) {
      const d = Math.hypot(pu.x - head.x, pu.y - head.y);
      if (d < 460) {
        const val = 380 / Math.max(40, d);
        if (val > bestScore) {
          bestScore = val;
          goalX = pu.x;
          goalY = pu.y;
          hasGoal = true;
        }
      }
    }

    for (const f of room.foods.values()) {
      const dSq = distSq(f.x, f.y, head.x, head.y);
      if (dSq > 420 * 420) continue;
      const d = Math.sqrt(dSq) || 1;
      const bonus = f.category === 'trail' ? 2.5 : f.category === 'node' ? 2.1 : 1;
      const val = (f.value * bonus * 25) / Math.max(30, d);
      if (val > bestScore) {
        bestScore = val;
        goalX = f.x;
        goalY = f.y;
        hasGoal = true;
      }
    }

    if (hasGoal) {
      bot.targetAngle = Math.atan2(goalY - head.y, goalX - head.x);
    } else {
      ai.wanderAngle += randomRange(-0.4, 0.4);
      bot.targetAngle = ai.wanderAngle;
    }
  }

  private broadcastSnapshots(room: Room, sortedWorms: ServerWorm[], now: number): void {
    const humans = sortedWorms.filter((w) => !w.isBot && w.socket);
    if (humans.length === 0) return;

    const humanCount = humans.length;
    const totalWorms = sortedWorms.length;

    const serializedPowerUps: NetPowerUp[] = Array.from(room.powerUps.values()).map((pu) => ({
      id: pu.id,
      x: Math.round(pu.x),
      y: Math.round(pu.y),
      type: pu.type,
      phase: pu.phase,
    }));

    for (const viewer of humans) {
      if (!viewer.socket || viewer.socket.readyState !== 1) continue;
      const vHead = viewer.segments[0];
      const baseZoom = Math.max(0.54, Math.min(1.02, 1.0 - (viewer.radius - 13) * 0.014));
      const zoomFactor = viewer.effects.zoom > 0 ? baseZoom * 0.68 : baseZoom;
      const cullDistX = 1220 / zoomFactor;
      const cullDistY = 820 / zoomFactor;

      const visibleWorms: NetWorm[] = [];
      for (const w of sortedWorms) {
        let inside = w.id === viewer.id;
        if (!inside) {
          for (let i = 0; i < w.segments.length; i += 3) {
            const s = w.segments[i];
            if (Math.abs(s.x - vHead.x) <= cullDistX && Math.abs(s.y - vHead.y) <= cullDistY) {
              inside = true;
              break;
            }
          }
        }
        if (!inside) continue;

        const flat: number[] = new Array(w.segments.length * 2);
        for (let i = 0; i < w.segments.length; i++) {
          flat[i * 2] = Math.round(w.segments[i].x * 10) / 10;
          flat[i * 2 + 1] = Math.round(w.segments[i].y * 10) / 10;
        }
        const isFriend = this.socialStore.isFriend(viewer.playerId, w.playerId);
        const isTeammate =
          Boolean(viewer.teamCode && w.teamCode && viewer.teamCode === w.teamCode) &&
          w.id !== viewer.id;

        visibleWorms.push({
          id: w.id,
          playerId: w.playerId,
          teamCode: w.teamCode,
          name: w.name,
          isBot: w.isBot,
          customization: w.customization,
          segments: flat,
          angle: Math.round(w.angle * 1000) / 1000,
          radius: Math.round(w.radius * 10) / 10,
          score: Math.floor(w.score),
          length: w.segments.length,
          kills: w.kills,
          boosting: w.boosting,
          boostEnergy: Math.round(w.boostEnergy * 100) / 100,
          effects: {
            magnet: Math.round(w.effects.magnet * 10) / 10,
            shield: Math.round(w.effects.shield * 10) / 10,
            surge: Math.round(w.effects.surge * 10) / 10,
            double: Math.round(w.effects.double * 10) / 10,
            zoom: Math.round(w.effects.zoom * 10) / 10,
          },
          telegraph: Math.round(w.telegraph * 100) / 100,
          spawnShield: Math.round(w.spawnShield * 10) / 10,
          isLeader: w.id === room.leaderId,
          isFriend,
          isTeammate,
        });
      }

      const visibleFoods: NetFood[] = [];
      for (const f of room.foods.values()) {
        if (Math.abs(f.x - vHead.x) <= cullDistX && Math.abs(f.y - vHead.y) <= cullDistY) {
          visibleFoods.push({
            id: f.id,
            x: Math.round(f.x),
            y: Math.round(f.y),
            value: f.value,
            radius: Math.round(f.radius * 10) / 10,
            category: f.category,
            variant: f.variant,
            color: f.color,
            secondaryColor: f.secondaryColor,
            phase: Math.round(f.phase * 100) / 100,
          });
        }
      }

      const minimapWorms: MinimapWorm[] = sortedWorms.map((w) => ({
        id: w.id,
        x: Math.round(w.segments[0].x),
        y: Math.round(w.segments[0].y),
        color: w.customization.primaryColor,
        radius: Math.round(w.radius),
        isLeader: w.id === room.leaderId,
        isSelf: w.id === viewer.id,
        isFriend: this.socialStore.isFriend(viewer.playerId, w.playerId),
        isTeammate:
          Boolean(viewer.teamCode && w.teamCode && viewer.teamCode === w.teamCode) &&
          w.id !== viewer.id,
      }));

      const lb: LeaderboardEntry[] = sortedWorms.slice(0, 9).map((w) => ({
        id: w.id,
        playerId: w.playerId,
        name: w.name,
        score: Math.floor(w.score),
        kills: w.kills,
        length: w.segments.length,
        color: w.customization.primaryColor,
        isBot: w.isBot,
        isLeader: w.id === room.leaderId,
        isSelf: w.id === viewer.id,
        isFriend: this.socialStore.isFriend(viewer.playerId, w.playerId),
        isTeammate:
          Boolean(viewer.teamCode && w.teamCode && viewer.teamCode === w.teamCode) &&
          w.id !== viewer.id,
      }));

      const rank = Math.max(1, sortedWorms.findIndex((w) => w.id === viewer.id) + 1);
      const wallMargin = Math.min(
        room.worldHalfW - Math.abs(vHead.x),
        room.worldHalfH - Math.abs(vHead.y),
      );
      const nearWall = wallMargin < 260 ? Math.max(0, Math.min(1, 1 - wallMargin / 260)) : 0;

      const milestonePrev = viewer.milestoneIdx === 0 ? 0 : MILESTONE_TARGETS[viewer.milestoneIdx - 1];
      const milestoneTarget =
        MILESTONE_TARGETS[viewer.milestoneIdx] ?? MILESTONE_TARGETS[MILESTONE_TARGETS.length - 1];

      const events =
        viewer.clientEvents.length > 0 ? [...room.events, ...viewer.clientEvents] : room.events;
      viewer.clientEvents = [];

      this.send(viewer.socket, {
        type: 'snapshot',
        data: {
          t: now,
          roomCode: room.code,
          worldHalfW: room.worldHalfW,
          worldHalfH: room.worldHalfH,
          humans: humanCount,
          totalWorms,
          selfId: viewer.id,
          worms: visibleWorms,
          foods: visibleFoods,
          powerUps: serializedPowerUps,
          minimapWorms,
          leaderboard: lb,
          events,
          selfStats: {
            score: Math.floor(viewer.score),
            length: viewer.segments.length,
            kills: viewer.kills,
            coins: viewer.coins,
            rank,
            boostEnergy: Math.round(viewer.boostEnergy * 100) / 100,
            effects: { ...viewer.effects },
            skills: { ...viewer.skills },
            survivalSec: Math.max(0, Math.floor((now - viewer.joinedAt) / 1000)),
            isLeader: viewer.id === room.leaderId,
            nearWall: Math.round(nearWall * 100) / 100,
            milestonePrev,
            milestoneTarget,
          },
        },
      });
    }
  }

  private recordGlobalScore(worm: ServerWorm): number | null {
    const score = Math.floor(worm.score);
    if (score < 20) return null;
    const record: GlobalScoreRecord = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: worm.name,
      score,
      kills: worm.kills,
      length: worm.bestLength,
      primaryColor: worm.customization.primaryColor,
      secondaryColor: worm.customization.secondaryColor,
      pattern: worm.customization.pattern,
      accessory: worm.customization.accessory,
      achievedAt: Date.now(),
    };
    this.globalLeaderboard.push(record);
    this.globalLeaderboard.sort((a, b) => b.score - a.score);
    this.globalLeaderboard = this.globalLeaderboard.slice(0, MAX_GLOBAL_RECORDS);
    this.saveLeaderboard();
    const idx = this.globalLeaderboard.findIndex((r) => r.id === record.id);
    return idx >= 0 ? idx + 1 : null;
  }

  private loadLeaderboard(): void {
    try {
      if (fs.existsSync(LEADERBOARD_FILE)) {
        const raw = fs.readFileSync(LEADERBOARD_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.globalLeaderboard = parsed
            .filter((r) => r && typeof r.name === 'string' && typeof r.score === 'number')
            .sort((a, b) => b.score - a.score)
            .slice(0, MAX_GLOBAL_RECORDS);
        }
      }
    } catch {
      this.globalLeaderboard = [];
    }
  }

  private saveLeaderboard(): void {
    try {
      const dir = path.dirname(LEADERBOARD_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify(this.globalLeaderboard, null, 2), 'utf-8');
    } catch {
      // non-fatal
    }
  }

  private send(socket: WebSocket, msg: ServerMessage): void {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify(msg));
    }
  }
}
