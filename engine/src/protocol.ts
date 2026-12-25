import type { Action, PlayerView } from './game';
import type { Rules } from './rules';

/** Bump on any incompatible message or rules change. */
export const PROTOCOL_VERSION = 2;

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

/** `token` is a random per-browser secret that identifies a returning player. */
export type ClientMessage =
  | { t: 'create'; v: number; token: string; rules: Rules }
  /** Takes a free seat, or returns to the seat already held by this token. */
  | { t: 'join'; v: number; token: string; code: string }
  | { t: 'act'; ver: number; action: Action }
  /** Next round (only the winner decides), or a rematch (both must agree). */
  | { t: 'ready'; ver: number }
  | { t: 'leave' }
  | { t: 'ping' };

export interface RoomMessage {
  t: 'room';
  code: string;
  rules: Rules;
  /** State version; actions must quote it, so stale taps are ignored. */
  ver: number;
  opponent: 'absent' | 'online' | 'offline';
  youReady: boolean;
  opponentReady: boolean;
  /** Milliseconds until the room closes because the opponent is offline. */
  closesIn: number | null;
  view: PlayerView | null;
}

export type EndReason = 'opponentLeft' | 'timeout' | 'replaced';
export type ErrorCode = 'version' | 'noRoom' | 'full' | 'busy' | 'bad';

export type ServerMessage =
  | RoomMessage
  | { t: 'end'; reason: EndReason }
  | { t: 'error'; code: ErrorCode }
  | { t: 'pong' };
