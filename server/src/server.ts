import { createServer, type Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  IllegalAction, PROTOCOL_VERSION, parseRules,
  type Action, type ClientMessage, type ServerMessage,
} from '@hanafuda/engine';
import { DEFAULT_LIMITS, Rooms, type Client, type Room, type RoomLimits } from './rooms';

export interface ServerOptions {
  allowedOrigins: string[];
  limits?: RoomLimits;
  maxConnections?: number;
  heartbeatMs?: number;
  /** Connections sending more than this are closed. */
  messagesPerSecond?: number;
}

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/** Validates untrusted input. */
export function parseMessage(raw: string): ClientMessage | null {
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  switch (m.t) {
    case 'ping':
    case 'leave':
      return { t: m.t };
    case 'create': {
      // Report old clients as outdated even if their other fields changed.
      if (m.v !== PROTOCOL_VERSION) return { t: 'create', v: Number(m.v), token: '', rules: null as never };
      const rules = parseRules(m.rules);
      return rules && typeof m.token === 'string' && TOKEN.test(m.token) ? { t: 'create', v: m.v, token: m.token, rules } : null;
    }
    case 'join':
      if (m.v !== PROTOCOL_VERSION) return { t: 'join', v: Number(m.v), token: '', code: '' };
      return typeof m.code === 'string' && typeof m.token === 'string' && TOKEN.test(m.token)
        ? { t: 'join', v: m.v, token: m.token, code: m.code.toUpperCase() } : null;
    case 'ready':
      return Number.isInteger(m.ver) ? { t: 'ready', ver: m.ver } : null;
    case 'act': {
      const action = parseAction(m.action);
      return action && Number.isInteger(m.ver) ? { t: 'act', ver: m.ver, action } : null;
    }
    default:
      return null;
  }
}

function parseAction(a: any): Action | null {
  if (typeof a !== 'object' || a === null) return null;
  if (a.type === 'koikoi' || a.type === 'stop') return { type: a.type };
  if ((a.type === 'play' || a.type === 'choose') && Number.isInteger(a.card)) return { type: a.type, card: a.card };
  return null;
}

export function startServer(opts: ServerOptions): { http: Server; rooms: Rooms; close(): void } {
  const { allowedOrigins, limits = DEFAULT_LIMITS, maxConnections = 500, heartbeatMs = 25_000, messagesPerSecond = 20 } = opts;
  const rooms = new Rooms(limits);
  const http = createServer((req, res) => {
    const ok = req.url === '/health';
    res.writeHead(ok ? 200 : 404, { 'content-type': 'text/plain' }).end(ok ? 'ok' : 'not found');
  });
  const wss = new WebSocketServer({
    server: http,
    maxPayload: 2048,
    verifyClient: ({ origin }: { origin: string }) =>
      allowedOrigins.includes(origin) && wss.clients.size < maxConnections,
  });
  const alive = new WeakSet<WebSocket>();
  const seated = new WeakSet<WebSocket>();

  wss.on('connection', (ws) => {
    let room: Room | null = null;
    let budget = messagesPerSecond;
    let budgetAt = Date.now();
    alive.add(ws);

    const send = (msg: ServerMessage) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    };
    const client: Client = {
      send,
      detach: () => {
        room = null;
        seated.delete(ws);
      },
    };

    ws.on('pong', () => alive.add(ws));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      if (room) rooms.disconnect(room, client);
    });
    ws.on('message', (data) => {
      const now = Date.now();
      if (now - budgetAt >= 1000) {
        budget = messagesPerSecond;
        budgetAt = now;
      }
      if (--budget < 0) return ws.close(1008, 'rate limit');
      alive.add(ws);

      const msg = parseMessage(data.toString());
      if (!msg) return send({ t: 'error', code: 'bad' });
      switch (msg.t) {
        case 'ping':
          return send({ t: 'pong' });
        case 'create':
        case 'join': {
          if (msg.v !== PROTOCOL_VERSION) return send({ t: 'error', code: 'version' });
          if (room) return send({ t: 'error', code: 'bad' });
          const r = msg.t === 'create'
            ? rooms.create(msg.token, msg.rules, client) ?? 'busy'
            : rooms.join(msg.code, msg.token, client);
          if (typeof r === 'string') return send({ t: 'error', code: r });
          room = r;
          seated.add(ws);
          return;
        }
        case 'leave':
          if (room) rooms.leave(room, client);
          return;
        case 'ready':
          if (room) rooms.ready(room, client, msg.ver);
          return;
        case 'act':
          if (!room) return;
          try {
            rooms.act(room, client, msg.ver, msg.action);
          } catch (e) {
            if (!(e instanceof IllegalAction)) throw e;
            send({ t: 'error', code: 'bad' });
          }
      }
    });
  });

  // Finds half-open sockets (locked phones) and drops clients that never join a room.
  const waiting = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const idle = !seated.has(ws) && waiting.has(ws);
      if (!alive.has(ws) || idle) {
        ws.terminate();
        continue;
      }
      if (seated.has(ws)) waiting.delete(ws);
      else waiting.add(ws);
      alive.delete(ws);
      ws.ping();
    }
  }, heartbeatMs);
  const sweeper = setInterval(() => rooms.sweep(), Math.min(10_000, limits.offlineMs));

  return {
    http,
    rooms,
    close() {
      clearInterval(heartbeat);
      clearInterval(sweeper);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      http.close();
    },
  };
}
