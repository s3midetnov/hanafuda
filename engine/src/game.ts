import { CARDS, monthOf } from './cards';
import {
  DEALER_PRIVILEGE_POINTS, DEALT_HAND_POINTS, HOUSE_RULES, type HouseRules, type Rules,
} from './rules';
import { evaluateYaku, sumPoints, yakuGroup, type Yaku, type YakuGroup } from './yaku';

export type Seat = 0 | 1;
export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);

export type Phase =
  | 'play' // active player plays a hand card
  | 'chooseHand' // played card matches two field cards
  | 'chooseDeck' // drawn card matches two field cards
  | 'decide' // koi-koi or stop
  | 'roundEnd'
  | 'matchEnd';

export interface Placement {
  card: number;
  /** Field cards taken together with `card`; empty when it stays on the field. */
  took: number[];
}

export interface TurnLog {
  seat: Seat;
  hand: Placement | null;
  deck: Placement | null;
  koikoi: boolean;
}

export interface RoundResult {
  kind: 'stop' | 'exhausted' | 'dealt';
  winner: Seat;
  yaku: Yaku[];
  base: number;
  multiplier: number;
  points: number;
}

export type Declared = Partial<Record<YakuGroup, number>>;

/** Everything both players may see. */
export interface PublicState {
  rules: Rules;
  round: number; // 1-based, equals the round's month
  dealer: Seat;
  turn: Seat;
  phase: Phase;
  field: number[];
  captured: [number[], number[]];
  scores: [number, number];
  koikoi: [number, number];
  /** Most points already declared per yaku when koi-koi was called. */
  declared: [Declared, Declared];
  /** Card waiting for a match choice. */
  pending: number | null;
  /** Current turn first, then the one before it. */
  log: TurnLog[];
  result: RoundResult | null;
  /** Points per finished round, [seat 0, seat 1]. */
  history: [number, number][];
}

export interface GameState extends PublicState {
  hands: [number[], number[]];
  deck: number[];
  house: HouseRules;
}

/** What one player receives. Never holds the opponent's hand or the deck. */
export interface PlayerView extends PublicState {
  seat: Seat;
  hand: number[];
  opponentHandCount: number;
  deckCount: number;
}

export type Action =
  | { type: 'play'; card: number }
  | { type: 'choose'; card: number }
  | { type: 'koikoi' }
  | { type: 'stop' };

export class IllegalAction extends Error {}

/** Returns a freshly shuffled permutation of 0..47. */
export type Shuffle = () => number[];

const hasFourOfMonth = (cards: readonly number[]) =>
  cards.some((c) => cards.filter((d) => monthOf(d) === monthOf(c)).length === 4);

function isWinningDeal(hand: readonly number[]): boolean {
  if (hasFourOfMonth(hand)) return true;
  const months = new Set(hand.map(monthOf));
  return months.size === 4 && [...months].every((m) => hand.filter((c) => monthOf(c) === m).length === 2);
}

export function newMatch(rules: Rules, dealer: Seat, shuffle: Shuffle, house: HouseRules = HOUSE_RULES): GameState {
  return deal({ rules, house, round: 1, dealer, scores: [0, 0], history: [] }, shuffle);
}

type RoundSeed = Pick<GameState, 'rules' | 'house' | 'round' | 'dealer' | 'scores' | 'history'>;

function deal(seed: RoundSeed, shuffle: Shuffle): GameState {
  for (;;) {
    const cards = shuffle();
    if (cards.length !== CARDS.length || new Set(cards).size !== CARDS.length) throw new Error('Bad shuffle');
    const field = cards.slice(16, 24);
    // Nobody could ever capture four of a month lying on the field.
    if (hasFourOfMonth(field)) continue;
    const hands: [number[], number[]] = [cards.slice(0, 8), cards.slice(8, 16)].map((h) =>
      h.sort((a, b) => a - b)) as [number[], number[]];
    const wins = seed.house.dealtHandWins ? hands.map(isWinningDeal) : [false, false];
    if (wins[0] && wins[1]) continue;

    const state: GameState = {
      ...seed,
      turn: seed.dealer,
      phase: 'play',
      hands,
      field,
      deck: cards.slice(24),
      captured: [[], []],
      koikoi: [0, 0],
      declared: [{}, {}],
      pending: null,
      log: [],
      result: null,
    };
    if (wins[0] || wins[1]) {
      finish(state, 'dealt', wins[0] ? 0 : 1, [{ id: 'dealtHand', points: DEALT_HAND_POINTS }], DEALT_HAND_POINTS, 1);
    } else {
      startTurn(state, seed.dealer);
    }
    return state;
  }
}

/** Deals the next round; the previous round's winner becomes dealer. */
export function nextRound(state: GameState, shuffle: Shuffle): GameState {
  if (state.phase !== 'roundEnd' || !state.result) throw new IllegalAction('Round is not over');
  const { rules, house, scores, history } = state;
  return deal({ rules, house, scores, history, round: state.round + 1, dealer: state.result.winner }, shuffle);
}

/** Field cards the given card can capture. */
export const matches = (field: readonly number[], card: number): number[] =>
  field.filter((c) => monthOf(c) === monthOf(card));

/** Applies an action and returns a new state. Throws IllegalAction. */
export function act(prev: GameState, seat: Seat, action: Action): GameState {
  if (seat !== prev.turn) throw new IllegalAction('Not your turn');
  const s = structuredClone(prev);
  switch (action.type) {
    case 'play': {
      if (s.phase !== 'play') throw new IllegalAction('Cannot play now');
      const i = s.hands[seat].indexOf(action.card);
      if (i < 0) throw new IllegalAction('Card not in hand');
      s.hands[seat].splice(i, 1);
      place(s, action.card, 'hand');
      break;
    }
    case 'choose': {
      if ((s.phase !== 'chooseHand' && s.phase !== 'chooseDeck') || s.pending === null) {
        throw new IllegalAction('Nothing to choose');
      }
      if (!matches(s.field, s.pending).includes(action.card)) throw new IllegalAction('Not a match');
      const card = s.pending;
      s.pending = null;
      capture(s, card, [action.card], s.phase === 'chooseHand' ? 'hand' : 'deck');
      break;
    }
    case 'koikoi': {
      if (s.phase !== 'decide') throw new IllegalAction('Cannot call koi-koi now');
      for (const y of currentYaku(s, seat)) {
        const g = yakuGroup(y.id);
        s.declared[seat][g] = Math.max(s.declared[seat][g] ?? 0, y.points);
      }
      s.koikoi[seat]++;
      s.log[0].koikoi = true;
      startTurn(s, other(seat));
      break;
    }
    case 'stop':
      if (s.phase !== 'decide') throw new IllegalAction('Cannot stop now');
      stop(s, seat);
      break;
    default:
      throw new IllegalAction('Unknown action');
  }
  return s;
}

/** Works on the full state and on a player's view. */
export function currentYaku(s: PublicState & { house?: HouseRules }, seat: Seat): Yaku[] {
  return evaluateYaku(s.captured[seat], { field: s.field, month: s.round, rules: s.rules, house: s.house });
}

function startTurn(s: GameState, seat: Seat): void {
  s.turn = seat;
  s.phase = 'play';
  s.log = [{ seat, hand: null, deck: null, koikoi: false }, ...s.log.slice(0, 1)];
}

function place(s: GameState, card: number, from: 'hand' | 'deck'): void {
  const found = matches(s.field, card);
  if (found.length === 2) {
    s.pending = card;
    s.phase = from === 'hand' ? 'chooseHand' : 'chooseDeck';
    return;
  }
  capture(s, card, found, from);
}

function capture(s: GameState, card: number, took: number[], from: 'hand' | 'deck'): void {
  if (took.length === 0) {
    s.field.push(card);
  } else {
    s.field = s.field.filter((c) => !took.includes(c));
    s.captured[s.turn].push(card, ...took);
  }
  s.log[0][from] = { card, took };
  if (from === 'hand') place(s, s.deck.shift()!, 'deck');
  else endTurn(s);
}

function endTurn(s: GameState): void {
  const seat = s.turn;
  // Compare yaku one by one, not totals: a blocked viewing yaku can lower the
  // total in the same turn in which a new yaku forms.
  const improved = currentYaku(s, seat).some((y) => y.points > (s.declared[seat][yakuGroup(y.id)] ?? 0));
  if (improved) {
    // Without hand cards koi-koi could not gain anything.
    if (s.hands[seat].length === 0) stop(s, seat);
    else s.phase = 'decide';
    return;
  }
  if (s.hands[0].length === 0 && s.hands[1].length === 0) {
    finish(s, 'exhausted', s.dealer, [], DEALER_PRIVILEGE_POINTS, 1);
    return;
  }
  startTurn(s, other(seat));
}

function stop(s: GameState, seat: Seat): void {
  const yaku = currentYaku(s, seat);
  const base = sumPoints(yaku);
  finish(s, 'stop', seat, yaku, base, multiplierFor(s, seat, base));
}

export function multiplierFor(s: PublicState, seat: Seat, base: number): number {
  let multiplier = 1;
  if (s.rules.doubleSeven && base >= 7) multiplier *= 2;
  if (s.rules.doubleKoikoi && s.koikoi[other(seat)] > 0) multiplier *= 2;
  return multiplier;
}

function finish(
  s: GameState, kind: RoundResult['kind'], winner: Seat, yaku: Yaku[], base: number, multiplier: number,
): void {
  const points = base * multiplier;
  const row: [number, number] = winner === 0 ? [points, 0] : [0, points];
  s.scores = [s.scores[0] + row[0], s.scores[1] + row[1]];
  s.history = [...s.history, row];
  s.result = { kind, winner, yaku, base, multiplier, points };
  s.phase = s.round >= s.rules.rounds ? 'matchEnd' : 'roundEnd';
}

export function viewFor(s: GameState, seat: Seat): PlayerView {
  const { hands, deck, house: _house, ...pub } = s;
  return {
    ...pub,
    seat,
    hand: hands[seat],
    opponentHandCount: hands[other(seat)].length,
    deckCount: deck.length,
  };
}
