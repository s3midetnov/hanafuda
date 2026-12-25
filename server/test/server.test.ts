import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  CARDS, DEFAULT_RULES, PROTOCOL_VERSION, matches,
  type Action, type ClientMessage, type RoomMessage, type ServerMessage,
} from '@hanafuda/engine';
import { startServer, type ServerOptions } from '../src/server';

const ORIGIN = 'http://test';
const A = 'a'.repeat(22);
const B = 'b'.repeat(22);
let cleanup: (() => void)[] = [];
afterEach(() => {
  cleanup.forEach((f) => f());
  cleanup = [];
});

async function boot(opts: Partial<ServerOptions> = {}): Promise<string> {
  const s = startServer({ allowedOrigins: [ORIGIN], ...opts });
  await new Promise<void>((r) => s.http.listen(0, '127.0.0.1', r));
  cleanup.push(() => s.close());
  return `ws://127.0.0.1:${(s.http.address() as AddressInfo).port}`;
}

class Peer {
  inbox: ServerMessage[] = [];
  raw: string[] = [];
  closed = false;
  closeReason = '';
  private wake: (() => void)[] = [];
  private constructor(public ws: WebSocket) {
    ws.on('message', (d) => {
      this.raw.push(d.toString());
      this.inbox.push(JSON.parse(d.toString()));
      this.wake.splice(0).forEach((f) => f());
    });
    ws.on('close', (code, reason) => { this.closed = true; this.closeReason = `${code} ${reason}`; });
  }
  static async open(url: string, origin = ORIGIN): Promise<Peer> {
    const ws = new WebSocket(url, { origin });
    const p = new Peer(ws);
    await new Promise<void>((res, rej) => { ws.on('open', () => res()); ws.on('error', rej); });
    return p;
  }
  send(m: ClientMessage | object) { this.ws.send(JSON.stringify(m)); }
  /** Consumes messages up to and including the first match. */
  async until<T extends ServerMessage>(test: (m: ServerMessage) => boolean): Promise<T> {
    const deadline = Date.now() + 3000;
    for (;;) {
      const i = this.inbox.findIndex(test);
      if (i >= 0) return this.inbox.splice(0, i + 1)[i] as T;
      if (Date.now() > deadline) throw new Error(`timeout; closed: ${this.closeReason || 'no'}; last: ` + this.raw.at(-1)?.slice(0, 200));
      await new Promise<void>((r) => { this.wake.push(r); setTimeout(r, 100); });
    }
  }
  room(test: (m: RoomMessage) => boolean = () => true) {
    return this.until<RoomMessage>((m) => m.t === 'room' && test(m));
  }
}

const create = (token = A) => ({ t: 'create', v: PROTOCOL_VERSION, token, rules: { ...DEFAULT_RULES, rounds: 3 } });
const join = (code: string, token = B) => ({ t: 'join', v: PROTOCOL_VERSION, token, code });

async function pair(url: string) {
  const a = await Peer.open(url);
  a.send(create());
  const { code } = await a.room();
  const b = await Peer.open(url);
  b.send(join(code));
  const mb = await b.room((m) => m.view !== null);
  const ma = await a.room((m) => m.view !== null);
  return { a, b, ma, mb, code };
}

function move(m: RoomMessage): Action {
  const v = m.view!;
  if (v.phase === 'play') return { type: 'play', card: v.hand[0] };
  if (v.phase === 'decide') return { type: v.koikoi[v.seat] ? 'stop' : 'koikoi' };
  return { type: 'choose', card: matches(v.field, v.pending!)[0] };
}

it('plays a full match with a reconnect every few turns, never leaking hidden cards', async () => {
  // The scripted players are much faster than people.
  const url = await boot({ messagesPerSecond: 10_000 });
  const p = await pair(url);
  const peers = [p.a, p.b];
  let msgs = [p.ma, p.mb];
  for (let step = 1; ; step++) {
    const v0 = msgs[0].view!;
    const v1 = msgs[1].view!;
    // Every card a message reveals is public or the receiver's own.
    for (const [mine, theirs] of [[v0, v1], [v1, v0]]) {
      expect(mine.opponentHandCount).toBe(theirs.hand.length);
      expect('hands' in mine || 'deck' in mine).toBe(false);
      const text = JSON.stringify(mine);
      expect(text).not.toContain(JSON.stringify(theirs.hand).replace(/^\[\]$/, 'never'));
      const seen = [...mine.hand, ...mine.field, ...mine.captured.flat(), ...(mine.pending === null ? [] : [mine.pending])];
      expect(seen.length + mine.opponentHandCount + mine.deckCount).toBe(CARDS.length);
    }
    if (v0.phase === 'matchEnd') break;
    const ver = msgs[0].ver;
    if (v0.phase === 'roundEnd') {
      // Only the winner may start the next round.
      const winner = v0.result!.winner === v0.seat ? 0 : 1;
      peers[1 - winner].send({ t: 'ready', ver });
      peers[1 - winner].send({ t: 'ping' });
      await peers[1 - winner].until((m) => m.t === 'pong');
      expect(peers[winner].inbox).toEqual([]);
      peers[winner].send({ t: 'ready', ver });
    } else {
      const i = v0.turn === v0.seat ? 0 : 1;
      if (step % 7 === 0) {
        // Drop the active player mid-turn and come back with the same token.
        peers[i].ws.terminate();
        expect((await peers[1 - i].room((m) => m.opponent === 'offline')).closesIn).toBeGreaterThan(0);
        peers[i] = await Peer.open(url);
        peers[i].send(join(p.code, i === 0 ? A : B));
        const back = await peers[i].room();
        expect(back.view).toEqual(msgs[i].view);
        await peers[1 - i].room((m) => m.opponent === 'online');
      }
      peers[i].send({ t: 'act', ver, action: move(msgs[i]) });
    }
    msgs = await Promise.all(peers.map((x) => x.room((m) => m.ver === ver + 1)));
  }
  expect(msgs[0].view!.history).toHaveLength(3);
  // Rematch.
  const ver = msgs[0].ver;
  peers.forEach((x) => x.send({ t: 'ready', ver }));
  expect((await peers[0].room((m) => m.ver === ver + 1)).view).toMatchObject({ round: 1, scores: [0, 0] });
});

it('pauses while the opponent is offline and ignores stale or illegal actions', async () => {
  const { a, b, ma, mb } = await pair(await boot());
  const mine = ma.view!.turn === ma.view!.seat;
  const [act, wait, m] = mine ? [a, b, ma] : [b, a, mb];
  wait.send({ t: 'act', ver: m.ver, action: { type: 'play', card: 0 } });
  await wait.until((x) => x.t === 'error' && x.code === 'bad');
  act.send({ t: 'act', ver: m.ver - 1, action: move(m) });
  expect((await act.room()).ver).toBe(m.ver);
  wait.ws.terminate();
  await act.room((x) => x.opponent === 'offline');
  act.send({ t: 'act', ver: m.ver, action: move(m) });
  expect(await act.room()).toMatchObject({ ver: m.ver, opponent: 'offline' });
});

it('reports missing, full and outdated rooms, and bad input', async () => {
  const url = await boot();
  const { code } = await pair(url);
  const x = await Peer.open(url);
  const error = (code: string) => x.until((m) => m.t === 'error' && m.code === code);
  x.send(join('NOPE22', 'c'.repeat(22))); await error('noRoom');
  x.send(join(code, 'c'.repeat(22))); await error('full');
  x.send({ ...create(), v: 999 }); await error('version');
  x.send({ ...create(), rules: { rounds: 5 } }); await error('bad');
  x.ws.send('not json'); await error('bad');
  x.send({ t: 'act', ver: 1, action: { type: 'play', card: 'x' } }); await error('bad');
  x.send({ t: 'ping' }); await x.until((m) => m.t === 'pong');
});

it('tells the opponent about leaving, timeouts and replaced connections', async () => {
  const url = await boot({ limits: { maxRooms: 5, offlineMs: 150, idleMs: 60_000 } });
  const one = await pair(url);
  one.a.send({ t: 'leave' });
  await one.b.until((m) => m.t === 'end' && m.reason === 'opponentLeft');

  const two = await pair(url);
  two.a.ws.terminate();
  await two.b.until((m) => m.t === 'end' && m.reason === 'timeout');

  const three = await pair(url);
  const again = await Peer.open(url);
  again.send(join(three.code, A));
  await three.a.until((m) => m.t === 'end' && m.reason === 'replaced');
  // The replaced socket closing must not mark the player offline.
  three.a.ws.terminate();
  await new Promise((r) => setTimeout(r, 50));
  expect(three.b.inbox.some((m) => m.t === 'room' && m.opponent === 'offline')).toBe(false);
});

it('rejects foreign origins, floods, room overflow and idle sockets', async () => {
  const url = await boot({ limits: { maxRooms: 1, offlineMs: 60_000, idleMs: 60_000 }, heartbeatMs: 100 });
  await expect(Peer.open(url, 'http://evil')).rejects.toThrow('401');
  const a = await Peer.open(url);
  a.send(create());
  await a.room();
  const b = await Peer.open(url);
  b.send(create(B));
  await b.until((m) => m.t === 'error' && m.code === 'busy');
  await new Promise((r) => setTimeout(r, 300));
  expect(b.closed).toBe(true); // never joined
  expect(a.closed).toBe(false);
  for (let i = 0; i < 50; i++) a.send({ t: 'ping' });
  await new Promise((r) => setTimeout(r, 100));
  expect(a.closed).toBe(true);
});
