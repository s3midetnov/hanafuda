import { randomInt } from 'node:crypto';
import {
  CARDS, CODE_ALPHABET, CODE_LENGTH, act, newMatch, nextRound, other, viewFor,
  type Action, type EndReason, type GameState, type Rules, type Seat, type ServerMessage,
} from '@hanafuda/engine';

export interface Client {
  send(msg: ServerMessage): void;
  /** Called when the client no longer belongs to a room. */
  detach(): void;
}

interface Player {
  token: string;
  client: Client | null;
  offlineSince: number | null;
  ready: boolean;
}

export interface Room {
  code: string;
  rules: Rules;
  players: [Player, Player | null];
  game: GameState | null;
  ver: number;
  lastActivity: number;
}

export interface RoomLimits {
  maxRooms: number;
  /** How long a room survives with a player offline. */
  offlineMs: number;
  /** How long a room survives without any player action. */
  idleMs: number;
}

export const DEFAULT_LIMITS: RoomLimits = { maxRooms: 200, offlineMs: 10 * 60_000, idleMs: 2 * 60 * 60_000 };

export function secureShuffle(): number[] {
  const a = CARDS.map((c) => c.id);
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class Rooms {
  private rooms = new Map<string, Room>();

  constructor(private limits: RoomLimits = DEFAULT_LIMITS, private now: () => number = Date.now) {}

  get size(): number {
    return this.rooms.size;
  }

  create(token: string, rules: Rules, client: Client): Room | null {
    // A browser has at most one room waiting for an opponent.
    for (const r of this.rooms.values()) {
      if (r.players[0].token === token && !r.players[1]) this.close(r, 'replaced');
    }
    if (this.rooms.size >= this.limits.maxRooms) return null;
    let code: string;
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (this.rooms.has(code));
    const room: Room = {
      code, rules, game: null, ver: 0, lastActivity: this.now(),
      players: [{ token, client, offlineSince: null, ready: false }, null],
    };
    this.rooms.set(code, room);
    this.broadcast(room);
    return room;
  }

  join(code: string, token: string, client: Client): Room | 'noRoom' | 'full' {
    const room = this.rooms.get(code);
    if (!room) return 'noRoom';
    const returning = room.players.find((p) => p?.token === token);
    if (returning) {
      const old = returning.client;
      if (old && old !== client) {
        old.send({ t: 'end', reason: 'replaced' });
        old.detach();
      }
      returning.client = client;
      returning.offlineSince = null;
    } else {
      if (room.players[1]) return 'full';
      room.players[1] = { token, client, offlineSince: null, ready: false };
      room.game = newMatch(room.rules, randomInt(2) as Seat, secureShuffle);
      room.ver++;
    }
    room.lastActivity = this.now();
    this.broadcast(room);
    return room;
  }

  /** Throws IllegalAction for moves the rules do not allow. */
  act(room: Room, client: Client, ver: number, action: Action): void {
    const seat = this.seatOf(room, client);
    if (seat === null || !room.game) return;
    const paused = !room.players.every((p) => p?.client);
    if (ver !== room.ver || paused) {
      this.sendTo(room, seat);
      return;
    }
    room.game = act(room.game, seat, action);
    this.changed(room);
  }

  ready(room: Room, client: Client, ver: number): void {
    const seat = this.seatOf(room, client);
    if (seat === null || !room.game || ver !== room.ver) return;
    const { phase } = room.game;
    if (phase !== 'roundEnd' && phase !== 'matchEnd') return;
    if (phase === 'roundEnd') {
      if (room.game.result?.winner !== seat) return;
      room.game = nextRound(room.game, secureShuffle);
      this.changed(room);
      return;
    }
    room.players[seat]!.ready = true;
    room.lastActivity = this.now();
    if (room.players.every((p) => p?.ready)) {
      room.game = newMatch(room.rules, randomInt(2) as Seat, secureShuffle);
      for (const p of room.players) p!.ready = false;
      this.changed(room);
    } else {
      this.broadcast(room);
    }
  }

  leave(room: Room, client: Client): void {
    const seat = this.seatOf(room, client);
    if (seat === null) return;
    room.players[seat]!.client = null;
    client.detach();
    this.close(room, 'opponentLeft');
  }

  disconnect(room: Room, client: Client): void {
    const seat = this.seatOf(room, client);
    if (seat === null) return;
    const player = room.players[seat]!;
    player.client = null;
    player.offlineSince = this.now();
    this.broadcast(room);
  }

  /** Closes rooms that were abandoned. */
  sweep(): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      const offline = room.players.some((p) => p?.offlineSince != null && now - p.offlineSince >= this.limits.offlineMs);
      if (offline || now - room.lastActivity >= this.limits.idleMs) this.close(room, 'timeout');
    }
  }

  private seatOf(room: Room, client: Client): Seat | null {
    const i = room.players.findIndex((p) => p?.client === client);
    return i < 0 ? null : (i as Seat);
  }

  private changed(room: Room): void {
    room.ver++;
    room.lastActivity = this.now();
    this.broadcast(room);
  }

  private close(room: Room, reason: EndReason): void {
    this.rooms.delete(room.code);
    for (const p of room.players) {
      p?.client?.send({ t: 'end', reason });
      p?.client?.detach();
    }
  }

  private broadcast(room: Room): void {
    this.sendTo(room, 0);
    this.sendTo(room, 1);
  }

  private sendTo(room: Room, seat: Seat): void {
    const me = room.players[seat];
    if (!me?.client) return;
    const opp = room.players[other(seat)];
    me.client.send({
      t: 'room',
      code: room.code,
      rules: room.rules,
      ver: room.ver,
      opponent: !opp ? 'absent' : opp.client ? 'online' : 'offline',
      youReady: me.ready,
      opponentReady: opp?.ready ?? false,
      closesIn: opp?.offlineSince == null ? null : Math.max(0, opp.offlineSince + this.limits.offlineMs - this.now()),
      view: room.game && viewFor(room.game, seat),
    });
  }
}
