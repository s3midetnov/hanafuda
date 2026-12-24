import { useSyncExternalStore } from 'react';
import {
  PROTOCOL_VERSION,
  type Action, type ClientMessage, type EndReason, type ErrorCode, type RoomMessage, type Rules, type ServerMessage,
} from '@hanafuda/engine';

const SERVER_URL: string = import.meta.env.VITE_SERVER_URL;
const PING_MS = 15_000;
const PONG_TIMEOUT_MS = 6_000;
const MAX_BACKOFF_MS = 8_000;

type Goal = { create: Rules } | { join: string };

export interface ConnectionState {
  /**
   * idle: not in a room and not trying to enter one.
   * ended: the room is gone, but the final result is still on screen.
   */
  status: 'idle' | 'connecting' | 'online' | 'reconnecting' | 'ended';
  attempts: number;
  room: RoomMessage | null;
  /** Local time at which the room closes because the opponent is offline. */
  closesAt: number | null;
  notice: { ended: EndReason } | { error: ErrorCode } | null;
}

const IDLE: ConnectionState = { status: 'idle', attempts: 0, room: null, closesAt: null, notice: null };

let state = IDLE;
let goal: Goal | null = null;
let ws: WebSocket | null = null;
let retry: number | undefined;
let pongTimer: number | undefined;
const listeners = new Set<() => void>();

function set(patch: Partial<ConnectionState>): void {
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
}

export const useConnection = (): ConnectionState =>
  useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), () => state);

const TOKEN_KEY = 'hanafuda.token';
const ROOM_KEY = 'hanafuda.room';

/** Random secret that lets this browser return to its seat. */
function token(): string {
  let value = localStorage.getItem(TOKEN_KEY);
  if (!value) {
    value = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(TOKEN_KEY, value);
  }
  return value;
}

export const lastRoom = (): string | null => localStorage.getItem(ROOM_KEY);
export const roomLink = (code: string): string => `${location.origin}${import.meta.env.BASE_URL}#/r/${code}`;
const codeInUrl = (): string | null => /^#\/r\/([A-Za-z0-9]+)$/.exec(location.hash)?.[1].toUpperCase() ?? null;

function setUrl(code: string | null): void {
  history.replaceState(null, '', code ? `#/r/${code}` : location.pathname);
}

export const createRoom = (rules: Rules): void => start({ create: rules });
export const joinRoom = (code: string): void => start({ join: code.trim().toUpperCase() });

function start(next: Goal): void {
  finish(null);
  goal = next;
  // Keeps the invite code across a reload while the server is unreachable.
  if ('join' in next) setUrl(next.join);
  set({ status: 'connecting', attempts: 0 });
  open();
}

/** Drops the connection and returns to the home screen. */
function finish(notice: ConnectionState['notice']): void {
  goal = null;
  dropSocket();
  setUrl(null);
  set({ ...IDLE, notice });
}

export function leaveRoom(): void {
  send({ t: 'leave' });
  // When cancelling an attempt to return, keep the room so it can be retried.
  if (state.room) localStorage.removeItem(ROOM_KEY);
  finish(null);
}

export const dismissNotice = (): void => set({ notice: null });
export const sendAction = (action: Action): void => {
  if (state.room) send({ t: 'act', ver: state.room.ver, action });
};
export const sendReady = (): void => {
  if (state.room) send({ t: 'ready', ver: state.room.ver });
};

function send(msg: ClientMessage): void {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function dropSocket(): void {
  clearTimeout(retry);
  clearTimeout(pongTimer);
  pongTimer = undefined;
  const old = ws;
  ws = null; // handlers of the old socket check this and do nothing
  old?.close();
}

function open(): void {
  dropSocket();
  const socket = new WebSocket(SERVER_URL);
  ws = socket;
  socket.onopen = () => {
    if (ws !== socket || !goal) return;
    const hello = { v: PROTOCOL_VERSION, token: token() };
    send('create' in goal ? { t: 'create', ...hello, rules: goal.create } : { t: 'join', ...hello, code: goal.join });
  };
  socket.onmessage = (e) => {
    if (ws === socket) receive(JSON.parse(e.data));
  };
  socket.onclose = () => {
    if (ws === socket) reconnect();
  };
}

function reconnect(): void {
  dropSocket();
  if (!goal) return;
  const attempts = state.attempts + 1;
  set({ status: state.room ? 'reconnecting' : 'connecting', attempts });
  retry = window.setTimeout(open, Math.min(MAX_BACKOFF_MS, 250 * 2 ** attempts));
}

function receive(msg: ServerMessage): void {
  clearTimeout(pongTimer);
  pongTimer = undefined;
  switch (msg.t) {
    case 'room':
      goal = { join: msg.code };
      localStorage.setItem(ROOM_KEY, msg.code);
      setUrl(msg.code);
      set({
        status: 'online', attempts: 0, room: msg,
        closesAt: msg.closesIn === null ? null : Date.now() + msg.closesIn,
      });
      break;
    case 'end':
      if (msg.reason !== 'replaced') localStorage.removeItem(ROOM_KEY);
      if (state.room?.view?.phase === 'matchEnd') {
        const { room } = state;
        finish({ ended: msg.reason });
        set({ status: 'ended', room });
      } else {
        finish({ ended: msg.reason });
      }
      break;
    case 'error':
      // A rejected move inside a room is harmless: the next state corrects the screen.
      if (msg.code === 'bad' && state.room) break;
      if (msg.code === 'noRoom') localStorage.removeItem(ROOM_KEY);
      finish({ error: msg.code });
      break;
  }
}

/** Notices dead connections, which phones often leave half-open. */
function ping(): void {
  if (!goal || pongTimer !== undefined || ws?.readyState !== WebSocket.OPEN) return;
  send({ t: 'ping' });
  pongTimer = window.setTimeout(reconnect, PONG_TIMEOUT_MS);
}

function wake(): void {
  if (!goal || document.visibilityState !== 'visible') return;
  if (ws?.readyState === WebSocket.OPEN) ping();
  else open();
}

function followUrl(): void {
  const code = codeInUrl();
  if (code && code !== state.room?.code) joinRoom(code);
}

export function initConnection(): void {
  setInterval(ping, PING_MS);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('hashchange', followUrl);
  followUrl();
}
