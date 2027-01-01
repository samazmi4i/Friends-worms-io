import fs from 'fs';
import path from 'path';
import type { WebSocket } from 'ws';
import {
  DEFAULT_CUSTOMIZATION,
  sanitizeCustomization,
  sanitizeName,
  sanitizePlayerId,
} from '../shared/types.ts';
import type {
  FriendEntry,
  FriendRequestEntry,
  ServerMessage,
  SocialState,
  TeamLobbyState,
  WormCustomization,
} from '../shared/types.ts';

const SOCIAL_FILE = path.resolve(process.cwd(), 'data', 'social.json');

interface StoredProfile {
  playerId: string;
  name: string;
  customization: WormCustomization;
  friends: string[];
  incomingRequests: Array<{ fromId: string; createdAt: number }>;
  sentRequests: Array<{ toId: string; createdAt: number }>;
}

interface OnlineSession {
  playerId: string;
  socket: WebSocket;
  status: 'online' | 'lobby' | 'playing';
  teamCode: string | null;
}

interface TeamRecord {
  code: string;
  hostId: string;
  botCount: number;
  inMatch: boolean;
  members: Map<string, { ready: boolean; inMatch: boolean }>;
  createdAt: number;
}

function randomCode(len = 4, prefix = ''): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = prefix;
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export class SocialStore {
  private profiles: Map<string, StoredProfile> = new Map();
  private sessions: Map<string, OnlineSession> = new Map();
  private teams: Map<string, TeamRecord> = new Map();

  constructor() {
    this.load();
  }

  public register(
    socket: WebSocket,
    rawPlayerId: unknown,
    rawName: unknown,
    rawCustomization: unknown,
  ): { social: SocialState; team: TeamLobbyState | null } {
    let playerId = sanitizePlayerId(rawPlayerId);
    const name = sanitizeName(rawName);
    const customization = sanitizeCustomization(rawCustomization);

    if (!playerId || !playerId.startsWith('W') || playerId.length < 4) {
      playerId = this.generatePlayerId();
    }

    let profile = this.profiles.get(playerId);
    if (!profile) {
      profile = {
        playerId,
        name,
        customization,
        friends: [],
        incomingRequests: [],
        sentRequests: [],
      };
      this.profiles.set(playerId, profile);
    } else {
      profile.name = name;
      profile.customization = customization;
    }

    this.sessions.set(playerId, {
      playerId,
      socket,
      status: 'online',
      teamCode: null,
    });

    this.save();
    this.notifyFriendsOf(playerId);

    const team = this.findTeamForPlayer(playerId);
    if (team) {
      const sess = this.sessions.get(playerId);
      if (sess) {
        sess.teamCode = team.code;
        sess.status = team.inMatch ? 'playing' : 'lobby';
      }
    }

    return {
      social: this.buildSocialState(playerId),
      team: team ? this.buildTeamState(team) : null,
    };
  }

  public updateProfile(
    playerId: string,
    rawName: unknown,
    rawCustomization: unknown,
  ): void {
    const profile = this.profiles.get(playerId);
    if (!profile) return;
    profile.name = sanitizeName(rawName);
    profile.customization = sanitizeCustomization(rawCustomization);
    this.save();
    this.pushSocial(playerId);
    this.notifyFriendsOf(playerId);
    const team = this.findTeamForPlayer(playerId);
    if (team) this.broadcastTeam(team);
  }

  public setStatus(playerId: string, status: 'online' | 'lobby' | 'playing'): void {
    const sess = this.sessions.get(playerId);
    if (!sess) return;
    sess.status = status;
    const team = this.findTeamForPlayer(playerId);
    if (team) {
      const m = team.members.get(playerId);
      if (m) m.inMatch = status === 'playing';
      this.broadcastTeam(team);
    }
    this.notifyFriendsOf(playerId);
  }

  public disconnect(playerId: string): void {
    const sess = this.sessions.get(playerId);
    if (!sess) return;
    this.sessions.delete(playerId);
    this.notifyFriendsOf(playerId);
  }

  public isFriend(playerA: string | null, playerB: string | null): boolean {
    if (!playerA || !playerB || playerA === playerB) return false;
    const p = this.profiles.get(playerA);
    return p ? p.friends.includes(playerB) : false;
  }

  public getTeamCode(playerId: string): string | null {
    return this.sessions.get(playerId)?.teamCode ?? null;
  }

  public sendFriendRequest(fromId: string, rawTargetId: unknown): void {
    const targetId = sanitizePlayerId(rawTargetId);
    if (!targetId) {
      this.sendToast(fromId, 'Enter a valid Friend ID (like W4829).', 'error');
      return;
    }
    if (targetId === fromId) {
      this.sendToast(fromId, 'You cannot add yourself as a friend.', 'error');
      return;
    }
    const fromProfile = this.profiles.get(fromId);
    const targetProfile = this.profiles.get(targetId);
    if (!fromProfile || !targetProfile) {
      this.sendToast(fromId, `Player ${targetId} not found yet. Ask them to open the game first.`, 'error');
      return;
    }
    if (fromProfile.friends.includes(targetId)) {
      this.sendToast(fromId, `${targetProfile.name} is already your friend.`, 'info');
      return;
    }

    // Auto-accept if mutual incoming request already exists!
    const reciprocalIdx = fromProfile.incomingRequests.findIndex((r) => r.fromId === targetId);
    if (reciprocalIdx >= 0) {
      this.respondFriendRequest(fromId, targetId, true);
      return;
    }

    if (targetProfile.incomingRequests.some((r) => r.fromId === fromId)) {
      this.sendToast(fromId, 'Friend request already sent.', 'info');
      return;
    }

    const now = Date.now();
    targetProfile.incomingRequests.push({ fromId, createdAt: now });
    fromProfile.sentRequests.push({ toId: targetId, createdAt: now });
    this.save();

    this.pushSocial(fromId);
    this.pushSocial(targetId);
    this.sendToast(fromId, `Friend request sent to ${targetProfile.name}!`, 'success');
    this.sendToast(targetId, `${fromProfile.name} sent you a friend request!`, 'info');
  }

  public respondFriendRequest(playerId: string, rawFromId: unknown, accept: boolean): void {
    const fromId = sanitizePlayerId(rawFromId);
    const me = this.profiles.get(playerId);
    const other = this.profiles.get(fromId);
    if (!me) return;

    me.incomingRequests = me.incomingRequests.filter((r) => r.fromId !== fromId);
    if (other) {
      other.sentRequests = other.sentRequests.filter((r) => r.toId !== playerId);
    }

    if (accept && other) {
      if (!me.friends.includes(fromId)) me.friends.push(fromId);
      if (!other.friends.includes(playerId)) other.friends.push(playerId);
      this.sendToast(playerId, `You and ${other.name} are now friends!`, 'success');
      this.sendToast(fromId, `${me.name} accepted your friend request!`, 'success');
    }

    this.save();
    this.pushSocial(playerId);
    if (other) this.pushSocial(fromId);
  }

  public removeFriend(playerId: string, rawTargetId: unknown): void {
    const targetId = sanitizePlayerId(rawTargetId);
    const me = this.profiles.get(playerId);
    const other = this.profiles.get(targetId);
    if (!me) return;

    me.friends = me.friends.filter((id) => id !== targetId);
    if (other) {
      other.friends = other.friends.filter((id) => id !== playerId);
    }
    this.save();
    this.pushSocial(playerId);
    if (other) this.pushSocial(targetId);
    this.sendToast(playerId, 'Friend removed.', 'info');
  }

  public createTeam(playerId: string): TeamLobbyState | null {
    this.leaveTeam(playerId);
    let code = randomCode(4);
    for (let i = 0; i < 12; i++) {
      if (!this.teams.has(code)) break;
      code = randomCode(4);
    }
    const team: TeamRecord = {
      code,
      hostId: playerId,
      botCount: 10,
      inMatch: false,
      members: new Map([[playerId, { ready: true, inMatch: false }]]),
      createdAt: Date.now(),
    };
    this.teams.set(code, team);

    const sess = this.sessions.get(playerId);
    if (sess) {
      sess.teamCode = code;
      sess.status = 'lobby';
    }
    this.broadcastTeam(team);
    this.notifyFriendsOf(playerId);
    return this.buildTeamState(team);
  }

  public joinTeam(playerId: string, rawCode: unknown): boolean {
    const code = sanitizePlayerId(rawCode).slice(0, 6);
    if (!code) {
      this.sendToast(playerId, 'Enter a valid Team Code.', 'error');
      return false;
    }
    let team = this.teams.get(code);
    if (!team) {
      this.sendToast(playerId, `Team ${code} not found. Check the code or create one.`, 'error');
      return false;
    }
    if (team.members.size >= 8 && !team.members.has(playerId)) {
      this.sendToast(playerId, `Team ${code} is full (max 8 players).`, 'error');
      return false;
    }

    // Leave old team first if different
    const current = this.findTeamForPlayer(playerId);
    if (current && current.code !== code) {
      this.leaveTeam(playerId);
    }

    team.members.set(playerId, { ready: true, inMatch: team.inMatch });
    const sess = this.sessions.get(playerId);
    if (sess) {
      sess.teamCode = code;
      sess.status = team.inMatch ? 'playing' : 'lobby';
    }

    this.broadcastTeam(team);
    this.notifyFriendsOf(playerId);
    this.sendToast(playerId, `Joined Team ${code}!`, 'success');

    // If team match is already live, auto-notify this player to jump in!
    if (team.inMatch && sess) {
      this.send(sess.socket, {
        type: 'team_match_start',
        roomCode: team.code,
        botCount: team.botCount,
      });
    }
    return true;
  }

  public leaveTeam(playerId: string): void {
    const team = this.findTeamForPlayer(playerId);
    if (!team) return;

    team.members.delete(playerId);
    const sess = this.sessions.get(playerId);
    if (sess) {
      sess.teamCode = null;
      if (sess.status === 'lobby') sess.status = 'online';
      this.send(sess.socket, { type: 'team_update', team: null });
    }

    if (team.members.size === 0) {
      this.teams.delete(team.code);
    } else {
      if (team.hostId === playerId) {
        const nextHost = team.members.keys().next().value;
        if (nextHost) team.hostId = nextHost;
      }
      this.broadcastTeam(team);
    }
    this.notifyFriendsOf(playerId);
  }

  public setTeamReady(playerId: string, ready: boolean): void {
    const team = this.findTeamForPlayer(playerId);
    if (!team) return;
    const m = team.members.get(playerId);
    if (!m) return;
    m.ready = ready;
    this.broadcastTeam(team);
  }

  public setTeamBotCount(playerId: string, botCount: number): void {
    const team = this.findTeamForPlayer(playerId);
    if (!team || team.hostId !== playerId) return;
    team.botCount = Math.max(4, Math.min(18, Math.round(botCount)));
    this.broadcastTeam(team);
  }

  public startTeamMatch(playerId: string): { roomCode: string; botCount: number } | null {
    const team = this.findTeamForPlayer(playerId);
    if (!team) return null;
    if (team.hostId !== playerId) {
      this.sendToast(playerId, 'Only the team host can start the match.', 'info');
      return null;
    }

    team.inMatch = true;
    for (const [mid, member] of team.members.entries()) {
      member.inMatch = true;
      const sess = this.sessions.get(mid);
      if (sess) {
        sess.status = 'playing';
        this.send(sess.socket, {
          type: 'team_match_start',
          roomCode: team.code,
          botCount: team.botCount,
        });
      }
      this.notifyFriendsOf(mid);
    }
    this.broadcastTeam(team);
    return { roomCode: team.code, botCount: team.botCount };
  }

  public inviteFriendToTeam(fromId: string, rawTargetId: unknown): void {
    const targetId = sanitizePlayerId(rawTargetId);
    const fromProfile = this.profiles.get(fromId);
    const targetSess = this.sessions.get(targetId);
    if (!fromProfile) return;
    if (!targetSess) {
      this.sendToast(fromId, 'That friend is currently offline.', 'error');
      return;
    }
    let team = this.findTeamForPlayer(fromId);
    if (!team) {
      this.createTeam(fromId);
      team = this.findTeamForPlayer(fromId);
    }
    if (!team) return;

    this.send(targetSess.socket, {
      type: 'team_invite_received',
      invite: {
        fromId,
        fromName: fromProfile.name,
        teamCode: team.code,
        createdAt: Date.now(),
      },
    });
    this.sendToast(fromId, `Team invite (${team.code}) sent!`, 'success');
  }

  private findTeamForPlayer(playerId: string): TeamRecord | null {
    for (const team of this.teams.values()) {
      if (team.members.has(playerId)) return team;
    }
    return null;
  }

  private buildSocialState(playerId: string): SocialState {
    const profile = this.profiles.get(playerId);
    if (!profile) {
      return {
        playerId,
        name: 'Player',
        friends: [],
        incomingRequests: [],
        sentRequests: [],
      };
    }

    const friends: FriendEntry[] = profile.friends
      .map((fid) => {
        const fp = this.profiles.get(fid);
        if (!fp) return null;
        const sess = this.sessions.get(fid);
        return {
          playerId: fid,
          name: fp.name,
          customization: fp.customization,
          status: sess ? sess.status : 'offline',
          teamCode: sess?.teamCode ?? null,
        } satisfies FriendEntry;
      })
      .filter((x): x is FriendEntry => x !== null)
      .sort((a, b) => {
        const order = { lobby: 0, online: 1, playing: 2, offline: 3 };
        return order[a.status] - order[b.status];
      });

    const incomingRequests: FriendRequestEntry[] = profile.incomingRequests
      .map((r) => {
        const fp = this.profiles.get(r.fromId);
        if (!fp) return null;
        return {
          fromId: r.fromId,
          fromName: fp.name,
          customization: fp.customization,
          createdAt: r.createdAt,
        } satisfies FriendRequestEntry;
      })
      .filter((x): x is FriendRequestEntry => x !== null);

    const sentRequests = profile.sentRequests
      .map((r) => {
        const fp = this.profiles.get(r.toId);
        if (!fp) return null;
        return { toId: r.toId, toName: fp.name, createdAt: r.createdAt };
      })
      .filter((x): x is { toId: string; toName: string; createdAt: number } => x !== null);

    return {
      playerId,
      name: profile.name,
      friends,
      incomingRequests,
      sentRequests,
    };
  }

  private buildTeamState(team: TeamRecord): TeamLobbyState {
    const members = Array.from(team.members.entries()).map(([pid, info]) => {
      const p = this.profiles.get(pid);
      return {
        playerId: pid,
        name: p?.name ?? 'Player',
        customization: p?.customization ?? DEFAULT_CUSTOMIZATION,
        ready: info.ready,
        isHost: pid === team.hostId,
        inMatch: info.inMatch,
      };
    });
    return {
      code: team.code,
      hostId: team.hostId,
      botCount: team.botCount,
      inMatch: team.inMatch,
      members,
    };
  }

  private pushSocial(playerId: string): void {
    const sess = this.sessions.get(playerId);
    if (!sess) return;
    this.send(sess.socket, {
      type: 'social_update',
      social: this.buildSocialState(playerId),
    });
  }

  private notifyFriendsOf(playerId: string): void {
    const profile = this.profiles.get(playerId);
    if (!profile) return;
    for (const fid of profile.friends) {
      this.pushSocial(fid);
    }
  }

  private broadcastTeam(team: TeamRecord): void {
    const payload: ServerMessage = {
      type: 'team_update',
      team: this.buildTeamState(team),
    };
    for (const pid of team.members.keys()) {
      const sess = this.sessions.get(pid);
      if (sess) this.send(sess.socket, payload);
    }
  }

  private sendToast(playerId: string, message: string, tone: 'info' | 'success' | 'error'): void {
    const sess = this.sessions.get(playerId);
    if (!sess) return;
    this.send(sess.socket, { type: 'social_toast', message, tone });
  }

  private generatePlayerId(): string {
    for (let i = 0; i < 30; i++) {
      const id = `W${Math.floor(1000 + Math.random() * 9000)}`;
      if (!this.profiles.has(id)) return id;
    }
    return randomCode(5, 'W');
  }

  private send(socket: WebSocket, msg: ServerMessage): void {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify(msg));
    }
  }

  private load(): void {
    try {
      if (fs.existsSync(SOCIAL_FILE)) {
        const raw = fs.readFileSync(SOCIAL_FILE, 'utf-8');
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (item && typeof item.playerId === 'string') {
              this.profiles.set(item.playerId, {
                playerId: item.playerId,
                name: sanitizeName(item.name),
                customization: sanitizeCustomization(item.customization),
                friends: Array.isArray(item.friends) ? item.friends.filter((x: unknown) => typeof x === 'string') : [],
                incomingRequests: Array.isArray(item.incomingRequests) ? item.incomingRequests : [],
                sentRequests: Array.isArray(item.sentRequests) ? item.sentRequests : [],
              });
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  private save(): void {
    try {
      const dir = path.dirname(SOCIAL_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const data = Array.from(this.profiles.values()).slice(-500);
      fs.writeFileSync(SOCIAL_FILE, JSON.stringify(data, null, 2), 'utf-8');
    } catch {
      // non-fatal
    }
  }
}
