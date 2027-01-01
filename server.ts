import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { GameServerEngine } from './src/server/gameEngine.ts';
import { SocialStore } from './src/server/socialStore.ts';
import type { ClientMessage, SkillType } from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  const socialStore = new SocialStore();
  const engine = new GameServerEngine(socialStore);
  engine.start();

  // REST API routes
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: engine.getRoomSummaries().length });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: engine.getRoomSummaries() });
  });

  app.post('/api/rooms', (_req, res) => {
    const code = engine.createPrivateRoom();
    res.status(201).json({ code });
  });

  app.get('/api/leaderboard', (_req, res) => {
    res.json({ records: engine.getGlobalLeaderboard() });
  });

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket: WebSocket) => {
    let wormId: string | null = null;
    let playerId: string | null = null;

    socket.on('message', (raw) => {
      let msg: ClientMessage | null = null;
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf-8');
        msg = JSON.parse(text) as ClientMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'register': {
          const result = socialStore.register(socket, msg.playerId, msg.name, msg.customization);
          playerId = result.social.playerId;
          if (socket.readyState === 1) {
            socket.send(
              JSON.stringify({
                type: 'registered',
                social: result.social,
                team: result.team,
              }),
            );
          }
          break;
        }
        case 'update_profile': {
          if (playerId) {
            socialStore.updateProfile(playerId, msg.name, msg.customization);
          }
          break;
        }
        case 'team_create': {
          if (playerId) {
            socialStore.createTeam(playerId);
          }
          break;
        }
        case 'team_join': {
          if (playerId) {
            socialStore.joinTeam(playerId, msg.teamCode);
          }
          break;
        }
        case 'team_leave': {
          if (playerId) {
            socialStore.leaveTeam(playerId);
          }
          break;
        }
        case 'team_ready': {
          if (playerId) {
            socialStore.setTeamReady(playerId, Boolean(msg.ready));
          }
          break;
        }
        case 'team_config': {
          if (playerId) {
            socialStore.setTeamBotCount(playerId, Number(msg.botCount));
          }
          break;
        }
        case 'team_start': {
          if (playerId) {
            socialStore.startTeamMatch(playerId);
          }
          break;
        }
        case 'team_invite': {
          if (playerId) {
            socialStore.inviteFriendToTeam(playerId, msg.targetPlayerId);
          }
          break;
        }
        case 'friend_request': {
          if (playerId) {
            socialStore.sendFriendRequest(playerId, msg.targetPlayerId);
          }
          break;
        }
        case 'friend_respond': {
          if (playerId) {
            socialStore.respondFriendRequest(playerId, msg.fromPlayerId, Boolean(msg.accept));
          }
          break;
        }
        case 'friend_remove': {
          if (playerId) {
            socialStore.removeFriend(playerId, msg.targetPlayerId);
          }
          break;
        }
        case 'join': {
          if (wormId) {
            engine.removePlayer(wormId, true);
            wormId = null;
          }
          wormId = engine.joinPlayer(
            socket,
            playerId,
            msg.name,
            msg.roomCode,
            msg.customization,
            msg.teamCode ?? (playerId ? socialStore.getTeamCode(playerId) : null),
            msg.botCount,
          );
          break;
        }
        case 'input': {
          if (wormId) {
            engine.handleInput(wormId, Number(msg.angle), Boolean(msg.boost));
          }
          break;
        }
        case 'use_skill': {
          if (wormId && (msg.skill === 'magnet' || msg.skill === 'surge' || msg.skill === 'zoom')) {
            engine.handleUseSkill(wormId, msg.skill as SkillType);
          }
          break;
        }
        case 'leave': {
          if (wormId) {
            engine.removePlayer(wormId, true);
            wormId = null;
          }
          break;
        }
        case 'ping': {
          if (socket.readyState === 1) {
            socket.send(JSON.stringify({ type: 'pong', t: msg.t }));
          }
          break;
        }
      }
    });

    socket.on('close', () => {
      if (wormId) {
        engine.removePlayer(wormId, true);
        wormId = null;
      }
      if (playerId) {
        socialStore.disconnect(playerId);
        playerId = null;
      }
    });

    socket.on('error', () => {
      if (wormId) {
        engine.removePlayer(wormId, true);
        wormId = null;
      }
      if (playerId) {
        socialStore.disconnect(playerId);
        playerId = null;
      }
    });
  });

  const shutdown = () => {
    engine.stop();
    wss.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FREINDS WORMS IO listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
