import { expect, it } from 'vitest';
import { act, matches, newMatch, nextRound, viewFor, DEFAULT_RULES, type Action, type Seat } from '@hanafuda/engine';
import { framesBetween } from '../src/playback';
import { rng, shuffler } from '../../engine/test/helpers';

it('the steps shown to each player end exactly at the state sent by the server', () => {
  const random = rng(5);
  const pick = <T,>(a: T[]) => a[Math.floor(random() * a.length)];
  let steps = 0;
  for (let g = 0; g < 60; g++) {
    let s = newMatch({ ...DEFAULT_RULES, rounds: 3 }, 0, shuffler(random));
    while (s.phase !== 'matchEnd') {
      const before = s;
      if (s.phase === 'roundEnd') s = nextRound(s, shuffler(random));
      else {
        const a: Action = s.phase === 'play' ? { type: 'play', card: pick(s.hands[s.turn]) }
          : s.phase === 'decide' ? { type: random() < 0.7 ? 'koikoi' : 'stop' }
          : { type: 'choose', card: pick(matches(s.field, s.pending!)) };
        s = act(s, s.turn, a);
      }
      for (const seat of [0, 1] as Seat[]) {
        const next = viewFor(s, seat);
        const frames = framesBetween(viewFor(before, seat), next);
        expect(frames.at(-1)!.view).toBe(next);
        if (frames[0].deal || frames.length < 2) continue;
        steps++;
        const shown = frames.at(-2)!.view;
        // A drawn card waiting for a choice has left the deck without landing anywhere.
        const waiting = next.pending !== null ? 1 : 0;
        expect(shown.field).toEqual(next.field);
        expect(shown.captured).toEqual(next.captured);
        expect(shown.hand).toEqual(next.hand);
        expect(shown.opponentHandCount).toBe(next.opponentHandCount);
        expect(shown.deckCount - next.deckCount).toBeLessThanOrEqual(waiting);
        for (const f of frames) if (f.cover) expect(f.view.field).toContain(f.cover.target);
      }
    }
  }
  expect(steps).toBeGreaterThan(1000);
});
