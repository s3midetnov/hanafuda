import { describe, expect, it } from 'vitest';
import {
  CARDS, DEFAULT_RULES, HOUSE_RULES, act, cardId, matches, newMatch, nextRound, viewFor,
  type Action, type GameState, type Rules,
} from '../src';
import { c, rng, shuffler } from './helpers';

const CUP = 'September_Tane';
const kasuKeys = CARDS.filter((x) => x.type === 'kasu').map((x) => x.key);

/** A state mid-round. Seat 0 is dealer and to move; cards need not add up to 48. */
function setup(o: {
  hand: string[]; opp?: string[]; field?: string[]; deck: string[];
  captured?: string[]; oppCaptured?: string[]; rules?: Partial<Rules>; round?: number;
}): GameState {
  const s = newMatch({ ...DEFAULT_RULES, ...o.rules }, 0, shuffler(rng(1)));
  return {
    ...s,
    round: o.round ?? 1,
    hands: [c(...o.hand), c(...(o.opp ?? ['May_Kasu_1', 'May_Kasu_2']))],
    field: c(...(o.field ?? [])),
    deck: c(...o.deck),
    captured: [c(...(o.captured ?? [])), c(...(o.oppCaptured ?? []))],
  };
}
const play = (s: GameState, key: string, seat: 0 | 1 = 0) => act(s, seat, { type: 'play', card: cardId(key) });

describe('turn flow', () => {
  it('captures none, one, a chosen one of two, or all three', () => {
    let s = play(setup({ hand: ['January_Hikari', 'July_Tane'], deck: ['February_Tane'] }), 'January_Hikari');
    expect(s.field).toEqual(c('January_Hikari', 'February_Tane'));
    expect(s.turn).toBe(1);

    s = play(setup({ hand: ['January_Hikari', 'July_Tane'], field: ['January_Kasu_1'], deck: ['February_Tane'] }), 'January_Hikari');
    expect(s.captured[0]).toEqual(c('January_Hikari', 'January_Kasu_1'));

    s = play(setup({ hand: ['January_Hikari', 'July_Tane'], field: ['January_Kasu_1', 'January_Tanzaku'], deck: ['February_Tane'] }), 'January_Hikari');
    expect(s.phase).toBe('chooseHand');
    expect(() => act(s, 0, { type: 'choose', card: cardId('February_Tane') })).toThrow();
    s = act(s, 0, { type: 'choose', card: cardId('January_Tanzaku') });
    expect(s.captured[0]).toEqual(c('January_Hikari', 'January_Tanzaku'));
    expect(s.field).toEqual(c('January_Kasu_1', 'February_Tane'));

    s = play(setup({ hand: ['January_Hikari', 'July_Tane'], field: ['January_Kasu_1', 'January_Kasu_2', 'January_Tanzaku'], deck: ['February_Tane'], round: 2 }), 'January_Hikari');
    expect(s.captured[0]).toHaveLength(4);
  });
  it('lets the drawn card choose too, and logs the turn', () => {
    let s = play(setup({ hand: ['January_Hikari', 'July_Tane'], field: ['February_Kasu_1', 'February_Kasu_2'], deck: ['February_Tane'] }), 'January_Hikari');
    expect(s.phase).toBe('chooseDeck');
    s = act(s, 0, { type: 'choose', card: cardId('February_Kasu_2') });
    expect(s.log[1]).toEqual({
      seat: 0, koikoi: false,
      hand: { card: cardId('January_Hikari'), took: [] },
      deck: { card: cardId('February_Tane'), took: c('February_Kasu_2') },
    });
  });
  it('rejects illegal actions', () => {
    const s = setup({ hand: ['January_Hikari'], deck: ['February_Tane'] });
    expect(() => play(s, 'May_Kasu_1', 1)).toThrow('Not your turn');
    expect(() => play(s, 'May_Kasu_1')).toThrow('not in hand');
    expect(() => act(s, 0, { type: 'koikoi' })).toThrow();
    expect(() => act(s, 0, { type: 'stop' })).toThrow();
    expect(() => act(s, 0, { type: 'choose', card: 0 })).toThrow();
  });
});

describe('koi-koi', () => {
  // Capturing the January pair completes ten kasu.
  const nine = kasuKeys.filter((k) => !k.startsWith('January')).slice(0, 9);
  const base = { hand: ['January_Kasu_1', 'July_Tane', 'April_Tane'], field: ['January_Tanzaku'], captured: nine };

  it('offers the choice and scores on stop', () => {
    const s = play(setup({ ...base, deck: ['October_Tane'] }), 'January_Kasu_1');
    expect(s.phase).toBe('decide');
    const end = act(s, 0, { type: 'stop' });
    expect(end.result).toMatchObject({ kind: 'stop', winner: 0, points: 1 });
    expect(end.scores).toEqual([1, 0]);
  });
  it('does not prompt again until a yaku improves', () => {
    let s = play(setup({ ...base, deck: ['October_Tane', 'May_Tane', 'June_Tane'], opp: ['May_Tanzaku', 'May_Kasu_2'] }), 'January_Kasu_1');
    s = act(s, 0, { type: 'koikoi' });
    expect(s.log[1].koikoi).toBe(true);
    s = play(s, 'May_Tanzaku', 1);
    s = play(s, 'July_Tane');
    expect(s.phase).toBe('play');
    expect(s.turn).toBe(1);
  });
  it('blocked and unblocked viewing yaku: prompts for new yaku even if the total drops, not for repeats', () => {
    let s = setup({
      hand: ['January_Kasu_1', 'April_Tane', 'July_Tane', 'October_Kasu_1'],
      opp: ['November_Kasu', 'November_Tane', 'May_Kasu_2'],
      field: ['January_Tanzaku', 'April_Tanzaku', 'July_Kasu_1'],
      deck: ['October_Tanzaku', 'December_Kasu_1', 'December_Kasu_2', 'June_Kasu_1', 'December_Kasu_3'],
      // Nine kasu and the hanami pair.
      captured: [
        'February_Kasu_1', 'February_Kasu_2', 'March_Kasu_1', 'March_Kasu_2', 'May_Kasu_1',
        'June_Kasu_2', 'August_Kasu_1', 'August_Kasu_2', 'September_Kasu_1',
        CUP, 'March_Hikari', 'February_Tane', 'May_Tane',
      ],
    });
    s = play(s, 'January_Kasu_1');
    expect(s.phase).toBe('decide'); // kasu 1 + hanami 5
    s = act(s, 0, { type: 'koikoi' });
    s = play(s, 'November_Kasu', 1); // blocks hanami
    // Draws December_Kasu_2 onto December_Kasu_1: twelve kasu are worth 3, less
    // than the 6 declared before, but the kasu yaku itself improved.
    s = play(s, 'April_Tane');
    expect(s.phase).toBe('decide');
    s = act(s, 0, { type: 'koikoi' });
    s = play(s, 'November_Tane', 1); // takes the blocker away
    expect(s.field.some((id) => CARDS[id].month === 11)).toBe(false);
    s = play(s, 'October_Kasu_1'); // october ribbon was on the field: kasu improves
    expect(s.phase).toBe('decide');
    const end = act(s, 0, { type: 'stop' });
    expect(end.result!.yaku.map((y) => y.id)).toContain('hanami');
  });
  it('an unblocked, already declared viewing yaku does not prompt by itself', () => {
    let s = play(setup({
      ...base,
      hand: ['January_Kasu_1', 'April_Tane', 'July_Tane'],
      opp: ['November_Kasu', 'November_Tane'],
      captured: [...nine, CUP, 'March_Hikari'],
      deck: ['October_Tane', 'June_Tane', 'May_Tane', 'February_Tane', 'August_Tane'],
    }), 'January_Kasu_1');
    s = act(s, 0, { type: 'koikoi' });
    s = play(s, 'November_Kasu', 1);
    s = play(s, 'April_Tane');
    expect(s.turn).toBe(1);
    s = play(s, 'November_Tane', 1);
    s = play(s, 'July_Tane');
    expect(s.phase).not.toBe('decide');
  });
  it('a viewing yaku unblocked by the opponent activates after your next turn', () => {
    let s = setup({
      ...base,
      hand: ['January_Kasu_1', 'April_Tane', 'July_Tane'],
      field: ['January_Tanzaku', 'November_Kasu'],
      opp: ['November_Tane', 'May_Kasu_2'],
      captured: [...nine, CUP, 'March_Hikari'],
      deck: ['October_Tane', 'June_Tane', 'May_Tane'],
    });
    s = act(play(s, 'January_Kasu_1'), 0, { type: 'koikoi' });
    expect(s.declared[0]).toEqual({ plains: 1 });
    s = play(s, 'November_Tane', 1);
    expect(s.phase).toBe('play');
    s = play(s, 'April_Tane');
    expect(s.phase).toBe('decide');
    expect(act(s, 0, { type: 'stop' }).result!.points).toBe(6);
  });
  it('prompts again when an extra ribbon joins aotan', () => {
    let s = play(setup({
      hand: ['June_Kasu_1', 'April_Kasu_1', 'July_Tane'], field: ['June_Tanzaku', 'April_Tanzaku'],
      captured: ['September_Tanzaku', 'October_Tanzaku'], opp: ['May_Kasu_1', 'December_Kasu_1'],
      deck: ['February_Tane', 'August_Tane', 'March_Hikari'],
    }), 'June_Kasu_1');
    s = act(s, 0, { type: 'koikoi' });
    s = play(play(s, 'May_Kasu_1', 1), 'April_Kasu_1');
    expect(s.phase).toBe('decide');
    expect(act(s, 0, { type: 'stop' }).result).toMatchObject({ yaku: [{ id: 'aotan', points: 7 }], points: 7 });
  });
  it('stops automatically on the last hand card', () => {
    const s = play(setup({ ...base, hand: ['January_Kasu_1'], deck: ['October_Tane'] }), 'January_Kasu_1');
    expect(s.phase).toBe('roundEnd');
    expect(s.result).toMatchObject({ kind: 'stop', winner: 0, points: 1 });
  });
  it('gives the dealer 1 point when hands run out, even after koi-koi', () => {
    let s = setup({ hand: [], opp: ['May_Kasu_1'], deck: ['February_Tane'], rules: { doubleKoikoi: true, doubleSeven: true } });
    s = { ...s, turn: 1, koikoi: [0, 1] };
    s = play(s, 'May_Kasu_1', 1);
    expect(s.result).toMatchObject({ kind: 'exhausted', winner: 0, points: 1 });
    expect(nextRound(s, shuffler(rng(2))).dealer).toBe(0);
  });
  it.each([
    [false, false, 8], [true, false, 16], [false, true, 16], [true, true, 32],
  ])('multipliers: seven=%s koikoi=%s -> %i', (doubleSeven, doubleKoikoi, points) => {
    let s = setup({
      hand: ['January_Hikari', 'July_Tane'], field: ['January_Kasu_1'], deck: ['October_Tane'],
      captured: ['March_Hikari', 'August_Hikari', 'November_Hikari'], rules: { doubleSeven, doubleKoikoi },
    });
    s = { ...s, koikoi: [0, 1] };
    s = act(play(s, 'January_Hikari'), 0, { type: 'stop' });
    expect(s.result!.points).toBe(points);
  });
});

describe('deal', () => {
  const order = (...first: number[]) => [...first, ...CARDS.map((x) => x.id).filter((id) => !first.includes(id))];

  it('redeals four of a month on the field', () => {
    const bad = order(...Array.from({ length: 16 }, (_, i) => i), 16, 17, 18, 19);
    const good = shuffler(rng(3))();
    const queue = [bad, good];
    const s = newMatch(DEFAULT_RULES, 0, () => queue.shift()!);
    expect(queue).toHaveLength(0);
    expect(s.field).toEqual(good.slice(16, 24));
  });
  it('winning deals only count under the house rule', () => {
    const four = () => order(0, 1, 2, 3, 4, 8, 12, 16, 5, 9, 13, 17, 20, 24, 28, 32, 6, 10, 14, 18, 21, 25, 29, 33);
    expect(newMatch(DEFAULT_RULES, 1, four).phase).toBe('play');
    const s = newMatch(DEFAULT_RULES, 1, four, { ...HOUSE_RULES, dealtHandWins: true });
    expect(s.result).toMatchObject({ kind: 'dealt', winner: 0, points: 6 });
  });
});

describe('random matches', () => {
  it('conserve cards, terminate and never leak hidden cards', () => {
    const random = rng(42);
    const shuffle = shuffler(random);
    const pick = <T,>(a: T[]) => a[Math.floor(random() * a.length)];
    const kinds = new Set<string>();
    for (let g = 0; g < 1000; g++) {
      const rules: Rules = { rounds: 3, doubleSeven: random() < 0.5, doubleKoikoi: random() < 0.5, viewingYaku: random() < 0.8 };
      let s = newMatch(rules, pick<0 | 1>([0, 1]), shuffle);
      for (let steps = 0; s.phase !== 'matchEnd'; steps++) {
        if (steps > 500) throw new Error('does not terminate');
        if (s.phase === 'roundEnd') {
          kinds.add(s.result!.kind);
          s = nextRound(s, shuffle);
          continue;
        }
        const a: Action =
          s.phase === 'play' ? { type: 'play', card: pick(s.hands[s.turn]) }
          : s.phase === 'decide' ? { type: random() < 0.7 ? 'koikoi' : 'stop' }
          : { type: 'choose', card: pick(matches(s.field, s.pending!)) };
        s = act(s, s.turn, a);
        const all = [...s.hands.flat(), ...s.field, ...s.deck, ...s.captured.flat(), ...(s.pending === null ? [] : [s.pending])];
        if (all.length !== 48 || new Set(all).size !== 48) throw new Error('cards lost');
      }
      expect(s.history).toHaveLength(3);
      expect(s.scores[0]).toBe(s.history.reduce((t, r) => t + r[0], 0));
    }
    expect(kinds).toEqual(new Set(['stop', 'exhausted']));
  }, 30_000);
  it('views contain no hidden state', () => {
    const s = newMatch(DEFAULT_RULES, 0, shuffler(rng(7)));
    const v = viewFor(s, 0) as unknown as Record<string, unknown>;
    expect(v.hands).toBeUndefined();
    expect(v.deck).toBeUndefined();
    expect(v.hand).toEqual(s.hands[0]);
    const visible = new Set([...s.hands[0], ...s.field]);
    const known = [v.hand, v.field, ...(v.captured as number[][])].flat() as number[];
    expect(known.every((id) => visible.has(id))).toBe(true);
  });
});
