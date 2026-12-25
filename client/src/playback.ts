import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { other, type Placement, type PlayerView, type Seat } from '@hanafuda/engine';
import { t } from './strings';

/** Only the end-to-end test speeds this up. */
const SPEED = Number(import.meta.env.VITE_PLAYBACK_SPEED ?? 1);
const MOVE_MS = 380;
const LAND_MS = 950;
const COLLECT_MS = 450;
const KOIKOI_MS = 1100;
/** The loser cannot delay the next round, but still gets to read the result. */
const RESULT_MS = 5000;

export interface Frame {
  view: PlayerView;
  /** A card lying on top of the field card it matches. */
  cover: { card: number; target: number } | null;
  caption: string | null;
  /** Where a card that was not visible before comes from. */
  origin: 'deck' | 'opponent';
  /** New deal: every card comes from the deck. */
  deal: boolean;
  hold: number;
}

interface Event extends Placement {
  seat: Seat;
  from: 'hand' | 'deck';
}

const still = (view: PlayerView, origin: Frame['origin'] = 'deck'): Frame =>
  ({ view, cover: null, caption: null, origin, deal: false, hold: 0 });

const events = (view: PlayerView): Event[] =>
  [...view.log].reverse().flatMap((l) => [
    ...(l.hand ? [{ ...l.hand, seat: l.seat, from: 'hand' as const }] : []),
    ...(l.deck ? [{ ...l.deck, seat: l.seat, from: 'deck' as const }] : []),
  ]);

/** Splits the change between two views into steps that can be shown one by one. */
export function framesBetween(prev: PlayerView, next: PlayerView): Frame[] {
  if (next.round !== prev.round || next.history.length < prev.history.length) return [{ ...still(next), deal: true }];
  const fresh = events(next).slice(events(prev).length);
  const last = still(next, next.phase === 'chooseHand' && next.turn !== next.seat ? 'opponent' : 'deck');

  const frames: Frame[] = [];
  let v: PlayerView = { ...prev, phase: 'play' };
  const opp = other(next.seat);
  if (next.koikoi[opp] > prev.koikoi[opp]) {
    frames.push({ ...still(v), caption: t.opponentKoikoi, hold: KOIKOI_MS });
  }
  for (const e of fresh) {
    const mine = e.seat === v.seat;
    const wasPending = v.pending === e.card;
    v = {
      ...v,
      turn: e.seat,
      pending: null,
      hand: v.hand.filter((c) => c !== e.card),
      opponentHandCount: v.opponentHandCount - (!mine && e.from === 'hand' && !wasPending ? 1 : 0),
      deckCount: v.deckCount - (e.from === 'deck' && !wasPending ? 1 : 0),
      field: e.took.length ? v.field : [...v.field, e.card],
    };
    const step: Omit<Frame, 'view' | 'cover' | 'hold'> = {
      caption: t.event(mine, e.from, e.card, e.took.length),
      origin: e.from === 'hand' ? 'opponent' : 'deck',
      deal: false,
    };
    const cover = e.took.length ? { card: e.card, target: e.took[0] } : null;
    frames.push({ ...step, view: v, cover, hold: LAND_MS });
    if (e.took.length) {
      const captured: PlayerView['captured'] = [...v.captured];
      captured[e.seat] = [...captured[e.seat], e.card, ...e.took];
      v = { ...v, captured, field: v.field.filter((c) => !e.took.includes(c)) };
      frames.push({ ...step, view: v, cover: null, hold: COLLECT_MS });
    }
  }
  return [...frames, last];
}

/** Shows incoming views one after another. `busy` is true until the newest one is on screen. */
export function usePlayback(ver: number, view: PlayerView): { frame: Frame; busy: boolean } {
  const [shown, setShown] = useState({ frame: still(view), ver });
  const ref = useRef({ queue: [] as { ver: number; view: PlayerView }[], queued: ver, current: view, since: Date.now(), running: false, alive: true });

  useEffect(() => {
    const p = ref.current;
    p.alive = true;
    return () => { p.alive = false; };
  }, []);

  useEffect(() => {
    const p = ref.current;
    if (ver === p.queued) return;
    p.queued = ver;
    p.queue.push({ ver, view });
    if (!p.running) void run();

    async function run() {
      p.running = true;
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms / SPEED));
      while (p.alive && p.queue.length) {
        const next = p.queue.shift()!;
        const { current } = p;
        const lost = current.phase === 'roundEnd' && current.result?.winner !== current.seat;
        if (lost) await wait(Math.max(0, RESULT_MS - (Date.now() - p.since) * SPEED));
        const all = framesBetween(current, next.view);
        // After an absence only the outcome matters.
        const frames = document.hidden || all.length > 8 ? all.slice(-1) : all;
        for (const [i, frame] of frames.entries()) {
          if (!p.alive) return;
          setShown({ frame, ver: i === frames.length - 1 ? next.ver : -1 });
          if (frame.hold) await wait(frame.hold);
        }
        p.current = next.view;
        p.since = Date.now();
      }
      p.running = false;
    }
  }, [ver, view]);

  return { frame: shown.frame, busy: shown.ver !== ver };
}

/** Moves cards smoothly from where they were in the previous frame. */
export function useCardMotion(root: RefObject<HTMLElement | null>, frame: Frame): void {
  const places = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    // A microtask runs after child grids have settled their size, but before painting.
    queueMicrotask(() => {
      const el = root.current;
      if (!el) return;
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const cards = [...el.querySelectorAll<HTMLElement>('[data-flip]')];
      for (const card of cards) card.getAnimations().forEach((a) => a.cancel());
      const origin = el.querySelector(`[data-origin="${frame.origin}"]`)?.getBoundingClientRect();
      const first = places.current.size === 0;
      for (const card of cards) {
        const id = card.dataset.flip!;
        const to = card.getBoundingClientRect();
        const from = frame.deal ? origin : places.current.get(id) ?? origin;
        places.current.set(id, to);
        if (first || calm || !from || !to.width) continue;
        const dx = from.left - to.left;
        const dy = from.top - to.top;
        if (Math.abs(dx) + Math.abs(dy) < 2) continue;
        const scale = Math.min(from.width / to.width, 3);
        card.animate(
          [{ transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${scale})`, zIndex: 1 },
            { transformOrigin: '0 0', transform: 'none', zIndex: 1 }],
          { duration: MOVE_MS / SPEED, easing: 'cubic-bezier(.3, .7, .3, 1)' },
        );
      }
    });
  }, [root, frame]);
}
