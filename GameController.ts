import {
  COLOR_SWATCHES,
  EYE_OPTIONS,
  PATTERN_OPTIONS,
  POWERUP_META,
  WORLD_HALF_H,
  WORLD_HALF_W,
  lerpAngle,
} from '../shared/types.ts';
import type {
  ActiveEffects,
  ClientMessage,
  EliminationSummary,
  GameEvent,
  LeaderboardEntry,
  MinimapWorm,
  NetFood,
  NetPowerUp,
  NetWorm,
  ServerMessage,
  SkillCharges,
  SkillType,
  SnapshotPayload,
  SocialState,
  TeamInviteNotification,
  TeamLobbyState,
  WormCustomization,
} from '../shared/types.ts';
import {
  drawArenaBackground,
  drawFoodItem,
  drawMinimap,
  drawPowerUpOrb,
  drawWorm,
} from './renderUtils.ts';
import { soundEngine } from './soundEngine.ts';

export interface HudState {
  roomCode: string;
  humans: number;
  totalWorms: number;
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
  nearWall: number;
  milestonePrev: number;
  milestoneTarget: number;
  leaderboard: LeaderboardEntry[];
  killFeed: Array<{ id: number; text: string; color: string }>;
  connected: boolean;
  reconnecting: boolean;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface FloatingText {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface DemoWorm {
  worm: NetWorm;
  targetAngle: number;
  thinkTimer: number;
}

export interface ControllerCallbacks {
  onHudUpdate: (hud: HudState) => void;
  onEliminated: (summary: EliminationSummary) => void;
  onConnectionError: (message: string) => void;
  onJoined: (roomCode: string, allTimeBest: number) => void;
  onPauseToggle: () => void;
  onSocialUpdate: (social: SocialState) => void;
  onSocialToast: (message: string, tone: 'info' | 'success' | 'error') => void;
  onTeamUpdate: (team: TeamLobbyState | null) => void;
  onTeamInvite: (invite: TeamInviteNotification) => void;
  onTeamMatchStart: (roomCode: string, botCount: number) => void;
}

const MAX_PARTICLES = 280;
const MAX_FLOATING = 56;

export class GameController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private callbacks: ControllerCallbacks;

  private ws: WebSocket | null = null;
  private connected = false;
  private reconnecting = false;
  private destroyed = false;
  private selfId: string | null = null;
  private worldHalfW = WORLD_HALF_W;
  private worldHalfH = WORLD_HALF_H;

  private mode: 'demo' | 'live' = 'demo';
  private paused = false;

  private registerConfig: {
    playerId?: string;
    name: string;
    customization: WormCustomization;
  } | null = null;

  private activeJoinConfig: {
    name: string;
    roomCode: string;
    customization: WormCustomization;
    teamCode?: string;
    botCount?: number;
  } | null = null;

  private prevSnapshot: SnapshotPayload | null = null;
  private currSnapshot: SnapshotPayload | null = null;
  private snapArrivalMs = 0;
  private snapIntervalMs = 66;

  private camX = 0;
  private camY = 0;
  private zoom = 1;
  private shakeMag = 0;
  private hitstopTimer = 0;
  private wasLeader = false;

  private steerAngle = 0;
  private pointerActive = false;
  private pointerX = 0;
  private pointerY = 0;
  private mouseBoost = false;
  private touchBoost = false;
  private heldKeys: Set<string> = new Set();
  private lastInputSentAt = 0;

  private particles: Particle[] = [];
  private floats: FloatingText[] = [];
  private killFeed: Array<{ id: number; text: string; color: string; expiresAt: number }> = [];
  private killFeedCounter = 1;

  private demoWorms: DemoWorm[] = [];
  private demoFoods: NetFood[] = [];
  private demoPowerUps: NetPowerUp[] = [];

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private lastHudPushMs = 0;
  private lastMinimapMs = 0;
  private width = 1;
  private height = 1;
  private dpr = 1;
  private boostParticleAccum = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: ControllerCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not initialize 2D canvas context');
    this.ctx = context;
    this.callbacks = callbacks;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 3,
        color: '#FFFFFF',
      });
    }
    for (let i = 0; i < MAX_FLOATING; i++) {
      this.floats.push({
        active: false,
        x: 0,
        y: 0,
        vy: -42,
        text: '',
        color: '#FFFFFF',
        life: 0,
        maxLife: 1,
        scale: 1,
      });
    }

    this.initDemoWorld();
    this.handleResize();
    this.bindListeners();
    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  public connectSocial(playerId: string | undefined, name: string, customization: WormCustomization): void {
    this.registerConfig = { playerId, name, customization };
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.openSocket();
  }

  public sendSocial(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public updateProfile(name: string, customization: WormCustomization): void {
    if (this.registerConfig) {
      this.registerConfig.name = name;
      this.registerConfig.customization = customization;
    }
    this.sendSocial({ type: 'update_profile', name, customization });
  }

  public useSkill(skill: SkillType): void {
    soundEngine.unlock();
    this.sendSocial({ type: 'use_skill', skill });
  }

  public setMinimapCanvas(el: HTMLCanvasElement | null): void {
    this.minimapCanvas = el;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.clearHeldInputs();
  }

  public setTouchBoost(active: boolean): void {
    this.touchBoost = active;
    if (active) soundEngine.unlock();
  }

  public setTouchSteer(dx: number, dy: number): void {
    if (Math.hypot(dx, dy) > 0.12) {
      this.steerAngle = Math.atan2(dy, dx);
      this.pointerActive = false;
    }
  }

  public startLiveMatch(
    name: string,
    roomCode: string,
    customization: WormCustomization,
    teamCode?: string,
    botCount?: number,
  ): void {
    soundEngine.unlock();
    this.activeJoinConfig = { name, roomCode, customization, teamCode, botCount };
    this.mode = 'live';
    this.paused = false;
    this.wasLeader = false;
    this.prevSnapshot = null;
    this.currSnapshot = null;
    this.killFeed = [];

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'join',
          name,
          roomCode,
          customization,
          teamCode,
          botCount,
        }),
      );
    } else {
      this.openSocket();
    }
  }

  public returnToDemo(): void {
    this.mode = 'demo';
    this.paused = false;
    this.activeJoinConfig = null;
    this.clearHeldInputs();
    this.sendSocial({ type: 'leave' });
    this.selfId = null;
    this.prevSnapshot = null;
    this.currSnapshot = null;
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.unbindListeners();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private openSocket(): void {
    if (this.destroyed) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.reconnecting = false;
      if (this.registerConfig) {
        ws.send(
          JSON.stringify({
            type: 'register',
            playerId: this.registerConfig.playerId,
            name: this.registerConfig.name,
            customization: this.registerConfig.customization,
          }),
        );
      }
      if (this.mode === 'live' && this.activeJoinConfig) {
        ws.send(
          JSON.stringify({
            type: 'join',
            name: this.activeJoinConfig.name,
            roomCode: this.activeJoinConfig.roomCode,
            customization: this.activeJoinConfig.customization,
            teamCode: this.activeJoinConfig.teamCode,
            botCount: this.activeJoinConfig.botCount,
          }),
        );
      }
    };

    ws.onmessage = (ev) => {
      let msg: ServerMessage | null = null;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (!msg) return;

      switch (msg.type) {
        case 'registered':
          if (this.registerConfig) this.registerConfig.playerId = msg.social.playerId;
          this.callbacks.onSocialUpdate(msg.social);
          this.callbacks.onTeamUpdate(msg.team);
          break;
        case 'social_update':
          this.callbacks.onSocialUpdate(msg.social);
          break;
        case 'social_toast':
          this.callbacks.onSocialToast(msg.message, msg.tone);
          break;
        case 'team_update':
          this.callbacks.onTeamUpdate(msg.team);
          break;
        case 'team_invite_received':
          soundEngine.playPowerUp();
          this.callbacks.onTeamInvite(msg.invite);
          break;
        case 'team_match_start':
          this.callbacks.onTeamMatchStart(msg.roomCode, msg.botCount);
          break;
        case 'welcome':
          this.selfId = msg.selfId;
          this.worldHalfW = msg.worldHalfW;
          this.worldHalfH = msg.worldHalfH;
          this.callbacks.onJoined(msg.roomCode, msg.allTimeBest);
          break;
        case 'snapshot': {
          const now = performance.now();
          if (this.currSnapshot) {
            this.prevSnapshot = this.currSnapshot;
            this.snapIntervalMs = Math.max(25, Math.min(140, now - this.snapArrivalMs));
          } else {
            this.prevSnapshot = msg.data;
            const self = msg.data.worms.find((w) => w.id === msg.data.selfId);
            if (self && self.segments.length >= 2) {
              this.camX = self.segments[0];
              this.camY = self.segments[1];
            }
          }
          this.currSnapshot = msg.data;
          this.snapArrivalMs = now;
          this.processServerEvents(msg.data.events, msg.data.selfId);
          break;
        }
        case 'eliminated':
          soundEngine.playDeath();
          this.hitstopTimer = 0.065;
          this.shakeMag = Math.max(this.shakeMag, 16);
          this.callbacks.onEliminated(msg.summary);
          break;
        case 'error':
          this.callbacks.onConnectionError(msg.message);
          break;
      }
    };

    ws.onclose = () => {
      this.connected = false;
      if (!this.destroyed) {
        this.reconnecting = true;
        window.setTimeout(() => {
          if (!this.destroyed) this.openSocket();
        }, 1600);
      }
    };

    ws.onerror = () => {
      // handled cleanly in onclose
    };
  }

  private processServerEvents(events: GameEvent[], selfId: string): void {
    const now = performance.now();
    for (const e of events) {
      if (e.type === 'eat' && e.x !== undefined && e.y !== undefined) {
        const val = e.value ?? 4;
        soundEngine.playEat(val);
        this.spawnBurst(e.x, e.y, e.color ?? '#FDE047', val >= 12 ? 11 : 5, 100);
        this.spawnFloatingText(
          e.x,
          e.y - 10,
          `+${val}`,
          val >= 16 ? '#FDE047' : '#FFFFFF',
          val >= 16 ? 1.32 : 1.0,
        );
      } else if (e.type === 'milestone' && e.x !== undefined && e.y !== undefined) {
        soundEngine.playCrown();
        this.spawnBurst(e.x, e.y, '#FDE047', 22, 220);
        this.spawnFloatingText(e.x, e.y - 24, `+${e.bonusCoins ?? 15} COINS!`, '#FDE047', 1.45);
      } else if (e.type === 'powerup' && e.x !== undefined && e.y !== undefined && e.powerUp) {
        soundEngine.playPowerUp();
        const meta = POWERUP_META[e.powerUp];
        this.spawnBurst(e.x, e.y, meta.color, 18, 190);
        this.spawnFloatingText(e.x, e.y - 18, `${meta.label}!`, meta.color, 1.3);
        this.shakeMag = Math.max(this.shakeMag, 4.5);
      } else if (e.type === 'shield_break' && e.x !== undefined && e.y !== undefined) {
        soundEngine.playShieldBreak();
        this.spawnBurst(e.x, e.y, '#38BDF8', 24, 240);
        if (e.victimId === selfId) {
          this.hitstopTimer = 0.055;
          this.shakeMag = Math.max(this.shakeMag, 12);
          this.spawnFloatingText(e.x, e.y - 18, 'SHIELD SAVED!', '#38BDF8', 1.32);
        }
      } else if (e.type === 'kill') {
        if (e.killerId === selfId) {
          soundEngine.playKill();
          this.hitstopTimer = 0.045;
          this.shakeMag = Math.max(this.shakeMag, 9);
          if (e.x !== undefined && e.y !== undefined) {
            this.spawnFloatingText(e.x, e.y - 26, 'ELIMINATED!', '#FDE047', 1.4);
          }
        }
        if (e.killerName && e.victimName) {
          this.killFeed.unshift({
            id: this.killFeedCounter++,
            text: `${e.killerName} cut off ${e.victimName}`,
            color: e.killerId === selfId ? '#4ADE80' : '#F8FAFC',
            expiresAt: now + 4500,
          });
          this.killFeed = this.killFeed.slice(0, 3);
        }
      } else if (e.type === 'death_burst' && e.x !== undefined && e.y !== undefined) {
        const primary = e.color ?? '#22D3EE';
        const secondary = e.secondaryColor ?? '#FFFFFF';
        this.spawnBurst(e.x, e.y, primary, 24, 240);
        this.spawnBurst(e.x, e.y, secondary, 16, 190);
        if (e.segments) {
          for (let i = 0; i < e.segments.length; i += 4) {
            this.spawnBurst(e.segments[i], e.segments[i + 1], i % 8 === 0 ? primary : secondary, 4, 120);
          }
        }
      } else if (e.type === 'leader_change' && e.newLeaderId === selfId && !this.wasLeader) {
        soundEngine.playCrown();
      }
    }
    this.killFeed = this.killFeed.filter((k) => k.expiresAt > now);
  }

  private spawnBurst(x: number, y: number, color: string, count: number, speedMax: number): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      const a = Math.random() * Math.PI * 2;
      const spd = 25 + Math.random() * speedMax;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * spd;
      p.vy = Math.sin(a) * spd;
      p.maxLife = 0.35 + Math.random() * 0.45;
      p.life = p.maxLife;
      p.size = 2.6 + Math.random() * 4.5;
      p.color = color;
      spawned++;
    }
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string, scale = 1): void {
    for (let i = 0; i < this.floats.length; i++) {
      const f = this.floats[i];
      if (f.active) continue;
      f.active = true;
      f.x = x;
      f.y = y;
      f.vy = -52;
      f.text = text;
      f.color = color;
      f.maxLife = 0.85;
      f.life = f.maxLife;
      f.scale = scale;
      return;
    }
  }

  private initDemoWorld(): void {
    this.demoWorms = [];
    this.demoFoods = [];
    this.demoPowerUps = [];

    for (let i = 0; i < 110; i++) {
      const x = (Math.random() - 0.5) * 1800;
      const y = (Math.random() - 0.5) * 1100;
      const cat = i % 10 === 0 ? 'node' : i % 3 === 0 ? 'sweet' : 'fruit';
      this.demoFoods.push({
        id: i + 1,
        x,
        y,
        value: cat === 'node' ? 18 : cat === 'sweet' ? 10 : 5,
        radius: cat === 'node' ? 15 : cat === 'sweet' ? 15 : 14,
        category: cat,
        variant: i % 7,
        color: COLOR_SWATCHES[i % COLOR_SWATCHES.length],
        secondaryColor: '#FFFFFF',
        phase: Math.random() * Math.PI * 2,
      });
    }

    const demoNames = ['Nova', 'Mochi', 'Volt', 'Skye', 'Pixel', 'Comet', 'Lumi'];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const sx = Math.cos(ang) * 320;
      const sy = Math.sin(ang) * 200;
      const segs: number[] = [];
      for (let s = 0; s < 32; s++) {
        segs.push(sx - Math.cos(ang + 1.1) * s * 7.5, sy - Math.sin(ang + 1.1) * s * 7.5);
      }
      this.demoWorms.push({
        worm: {
          id: `demo_${i}`,
          playerId: null,
          teamCode: null,
          name: demoNames[i],
          isBot: true,
          customization: {
            primaryColor: i === 0 ? '#EF4444' : i === 1 ? '#8B5CF6' : COLOR_SWATCHES[(i * 2) % COLOR_SWATCHES.length],
            secondaryColor: i === 0 ? '#1E293B' : i === 1 ? '#EC4899' : '#FFFFFF',
            pattern: i === 0 ? 'stripes' : i === 1 ? 'gradient' : PATTERN_OPTIONS[i % PATTERN_OPTIONS.length].id,
            eyeStyle: EYE_OPTIONS[i % EYE_OPTIONS.length].id,
            accessory: i === 1 ? 'crown' : i === 3 ? 'halo' : 'none',
          },
          segments: segs,
          angle: ang + 1.1,
          radius: i === 0 ? 22 : 18,
          score: 220,
          length: 32,
          kills: 0,
          boosting: i === 1,
          boostEnergy: 1,
          effects: { magnet: 0, shield: 0, surge: 0, double: 0, zoom: 0 },
          telegraph: 0,
          spawnShield: 0,
          isLeader: i === 1,
          isFriend: false,
          isTeammate: false,
        },
        targetAngle: ang + 1.3,
        thinkTimer: Math.random() * 0.4,
      });
    }
  }

  private stepDemo(dt: number): void {
    for (const d of this.demoWorms) {
      d.thinkTimer -= dt;
      const hx = d.worm.segments[0];
      const hy = d.worm.segments[1];
      if (d.thinkTimer <= 0) {
        d.thinkTimer = 0.35 + Math.random() * 0.5;
        if (Math.abs(hx) > 720 || Math.abs(hy) > 420) {
          d.targetAngle = Math.atan2(-hy, -hx);
        } else {
          d.targetAngle = d.worm.angle + (Math.random() - 0.5) * 1.4;
        }
      }
      d.worm.angle = lerpAngle(d.worm.angle, d.targetAngle, 2.2 * dt);
      const speed = d.worm.boosting ? 195 : 138;
      d.worm.segments[0] = hx + Math.cos(d.worm.angle) * speed * dt;
      d.worm.segments[1] = hy + Math.sin(d.worm.angle) * speed * dt;
      const count = d.worm.segments.length / 2;
      for (let i = 1; i < count; i++) {
        const px = d.worm.segments[(i - 1) * 2];
        const py = d.worm.segments[(i - 1) * 2 + 1];
        const cx = d.worm.segments[i * 2];
        const cy = d.worm.segments[i * 2 + 1];
        const dx = cx - px;
        const dy = cy - py;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist > 7.5) {
          d.worm.segments[i * 2] = px + (dx / dist) * 7.5;
          d.worm.segments[i * 2 + 1] = py + (dy / dist) * 7.5;
        }
      }
    }
    this.camX = Math.sin(this.elapsedSec * 0.14) * 180;
    this.camY = Math.cos(this.elapsedSec * 0.11) * 100;
    this.zoom = 0.9;
  }

  private loop = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsedSec += dt;

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.renderFrame(nowMs, true);
      return;
    }

    this.stepParticles(dt);

    if (this.mode === 'demo') {
      this.stepDemo(dt);
    } else {
      this.sendInputIfNeeded(nowMs);
    }

    if (this.shakeMag > 0) {
      this.shakeMag = Math.max(0, this.shakeMag - dt * 34);
    }

    this.renderFrame(nowMs, false);
  };

  private sendInputIfNeeded(nowMs: number): void {
    if (!this.ws || this.ws.readyState !== 1) return;
    if (nowMs - this.lastInputSentAt < 38) return;

    let kx = 0;
    let ky = 0;
    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) kx -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) kx += 1;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) ky -= 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) ky += 1;

    if (!this.paused) {
      if (kx !== 0 || ky !== 0) {
        this.steerAngle = Math.atan2(ky, kx);
      } else if (this.pointerActive) {
        const dx = this.pointerX - this.width / 2;
        const dy = this.pointerY - this.height / 2;
        if (dx * dx + dy * dy > 100) {
          this.steerAngle = Math.atan2(dy, dx);
        }
      }
    }

    const boost =
      !this.paused &&
      (this.mouseBoost ||
        this.touchBoost ||
        this.heldKeys.has('Space') ||
        this.heldKeys.has('ShiftLeft') ||
        this.heldKeys.has('ShiftRight'));

    if (boost) soundEngine.playBoostPulse();

    this.ws.send(
      JSON.stringify({
        type: 'input',
        angle: Math.round(this.steerAngle * 1000) / 1000,
        boost,
      }),
    );
    this.lastInputSentAt = nowMs;
  }

  private stepParticles(dt: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const damp = Math.pow(0.08, dt);
      p.vx *= damp;
      p.vy *= damp;
    }

    for (let i = 0; i < this.floats.length; i++) {
      const f = this.floats[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.active = false;
        continue;
      }
      f.y += f.vy * dt;
      f.vy *= Math.pow(0.35, dt);
    }
  }

  private renderFrame(nowMs: number, frozen: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    let wormsToDraw: NetWorm[] = [];
    let foodsToDraw: NetFood[] = [];
    let powerUpsToDraw: NetPowerUp[] = [];
    let minimapWorms: MinimapWorm[] = [];
    let nearWall = 0;

    if (this.mode === 'demo') {
      wormsToDraw = this.demoWorms.map((d) => d.worm);
      foodsToDraw = this.demoFoods;
      powerUpsToDraw = this.demoPowerUps;
    } else if (this.currSnapshot) {
      const curr = this.currSnapshot;
      const prev = this.prevSnapshot ?? curr;
      const alpha = frozen
        ? 0
        : Math.max(0, Math.min(1, (nowMs - this.snapArrivalMs) / Math.max(20, this.snapIntervalMs)));

      const prevMap = new Map<string, NetWorm>();
      for (const pw of prev.worms) prevMap.set(pw.id, pw);

      wormsToDraw = curr.worms.map((cw) => {
        const pw = prevMap.get(cw.id);
        if (!pw || pw.segments.length !== cw.segments.length) return cw;
        const blended = new Array(cw.segments.length);
        for (let i = 0; i < cw.segments.length; i++) {
          blended[i] = pw.segments[i] + (cw.segments[i] - pw.segments[i]) * alpha;
        }
        return { ...cw, segments: blended, angle: lerpAngle(pw.angle, cw.angle, Math.abs(alpha)) };
      });

      foodsToDraw = curr.foods;
      powerUpsToDraw = curr.powerUps;
      minimapWorms = curr.minimapWorms;
      this.worldHalfW = curr.worldHalfW;
      this.worldHalfH = curr.worldHalfH;
      nearWall = curr.selfStats?.nearWall ?? 0;

      const self = wormsToDraw.find((w) => w.id === curr.selfId);
      if (self && self.segments.length >= 2) {
        const hx = self.segments[0];
        const hy = self.segments[1];
        this.camX += (hx - this.camX) * 0.16;
        this.camY += (hy - this.camY) * 0.16;

        const baseZoom = Math.max(0.54, Math.min(1.02, 1.02 - (self.radius - 13) * 0.014));
        const targetZoom = self.effects.zoom > 0 ? baseZoom * 0.68 : baseZoom;
        this.zoom += (targetZoom - this.zoom) * 0.06;

        if (self.boosting && !frozen) {
          this.boostParticleAccum++;
          if (this.boostParticleAccum >= 2) {
            this.boostParticleAccum = 0;
            const ti = Math.max(0, self.segments.length - 2);
            this.spawnBurst(
              self.segments[ti],
              self.segments[ti + 1],
              self.effects.surge > 0 ? '#34D399' : '#FFFFFF',
              1,
              60,
            );
          }
        }
      }

      if (curr.selfStats) this.wasLeader = curr.selfStats.isLeader;

      if (nowMs - this.lastHudPushMs > 95) {
        this.lastHudPushMs = nowMs;
        this.callbacks.onHudUpdate({
          roomCode: curr.roomCode,
          humans: curr.humans,
          totalWorms: curr.totalWorms,
          score: curr.selfStats?.score ?? 0,
          length: curr.selfStats?.length ?? 0,
          kills: curr.selfStats?.kills ?? 0,
          coins: curr.selfStats?.coins ?? 0,
          rank: curr.selfStats?.rank ?? 1,
          boostEnergy: curr.selfStats?.boostEnergy ?? 1,
          effects: curr.selfStats?.effects ?? { magnet: 0, shield: 0, surge: 0, double: 0, zoom: 0 },
          skills: curr.selfStats?.skills ?? { magnet: 0, surge: 0, zoom: 0 },
          survivalSec: curr.selfStats?.survivalSec ?? 0,
          isLeader: curr.selfStats?.isLeader ?? false,
          nearWall,
          milestonePrev: curr.selfStats?.milestonePrev ?? 0,
          milestoneTarget: curr.selfStats?.milestoneTarget ?? 100,
          leaderboard: curr.leaderboard,
          killFeed: this.killFeed.map(({ id, text, color }) => ({ id, text, color })),
          connected: this.connected,
          reconnecting: this.reconnecting,
        });
      }

      if (this.minimapCanvas && nowMs - this.lastMinimapMs > 55) {
        this.lastMinimapMs = nowMs;
        drawMinimap(
          this.minimapCanvas,
          curr.worldHalfW,
          curr.worldHalfH,
          minimapWorms,
          powerUpsToDraw,
        );
      }
    }

    const shakeX = this.shakeMag > 0 ? (Math.random() - 0.5) * 2 * this.shakeMag : 0;
    const shakeY = this.shakeMag > 0 ? (Math.random() - 0.5) * 2 * this.shakeMag : 0;

    drawArenaBackground(
      ctx,
      this.width,
      this.height,
      this.camX + shakeX,
      this.camY + shakeY,
      this.zoom,
      this.worldHalfW,
      this.worldHalfH,
      this.elapsedSec,
    );

    ctx.save();
    ctx.translate(this.width / 2, this.height / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-(this.camX + shakeX), -(this.camY + shakeY));

    for (let i = 0; i < foodsToDraw.length; i++) {
      drawFoodItem(ctx, foodsToDraw[i], this.elapsedSec);
    }

    for (let i = 0; i < powerUpsToDraw.length; i++) {
      drawPowerUpOrb(ctx, powerUpsToDraw[i], this.elapsedSec);
    }

    let selfWorm: NetWorm | null = null;
    for (let i = 0; i < wormsToDraw.length; i++) {
      const w = wormsToDraw[i];
      if (this.mode === 'live' && w.id === this.selfId) {
        selfWorm = w;
        continue;
      }
      drawWorm(ctx, w, this.elapsedSec, false, this.mode === 'live');
    }
    if (selfWorm) {
      drawWorm(ctx, selfWorm, this.elapsedSec, true, true);
    }

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const t = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.45 + t * 0.65), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.floats.length; i++) {
      const f = this.floats[i];
      if (!f.active) continue;
      const t = Math.max(0, f.life / f.maxLife);
      const pop = t > 0.78 ? 1 + (1 - t) * 1.4 : 1;
      ctx.globalAlpha = Math.min(1, t * 1.4);
      ctx.font = `800 ${Math.round(18 * f.scale * pop)}px Outfit, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(7, 15, 34, 0.92)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // Subtle crimson edge vignette when approaching giant Death Border Wall!
    if (this.mode === 'live' && nearWall > 0.02) {
      const vg = ctx.createRadialGradient(
        this.width / 2,
        this.height / 2,
        Math.min(this.width, this.height) * 0.25,
        this.width / 2,
        this.height / 2,
        Math.max(this.width, this.height) * 0.7,
      );
      vg.addColorStop(0, 'rgba(239, 68, 68, 0)');
      vg.addColorStop(1, `rgba(239, 68, 68, ${nearWall * 0.42})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    ctx.restore();
  }

  private clearHeldInputs(): void {
    this.heldKeys.clear();
    this.mouseBoost = false;
    this.touchBoost = false;
  }

  private handleResize = (): void => {
    const parent = this.canvas.parentElement;
    this.width = parent ? parent.clientWidth : window.innerWidth;
    this.height = parent ? parent.clientHeight : window.innerHeight;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.pointerActive = true;
    this.pointerX = e.clientX;
    this.pointerY = e.clientY;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.target !== this.canvas) return;
    if (this.mode !== 'live' || this.paused) return;
    if (e.pointerType === 'mouse' && e.button === 0) {
      soundEngine.unlock();
      this.mouseBoost = true;
    }
  };

  private handlePointerUp = (): void => {
    this.mouseBoost = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.code === 'Escape' && this.mode === 'live') {
      e.preventDefault();
      this.callbacks.onPauseToggle();
      return;
    }

    if (this.mode === 'live' && !this.paused) {
      if (e.code === 'Digit1') {
        this.useSkill('magnet');
        return;
      }
      if (e.code === 'Digit2') {
        this.useSkill('surge');
        return;
      }
      if (e.code === 'Digit3') {
        this.useSkill('zoom');
        return;
      }
      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        e.preventDefault();
      }
      soundEngine.unlock();
      this.heldKeys.add(e.code);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.clearHeldInputs();
  };

  private handleVisibility = (): void => {
    if (document.hidden) this.clearHeldInputs();
  };

  private bindListeners(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  private unbindListeners(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
  }
}
