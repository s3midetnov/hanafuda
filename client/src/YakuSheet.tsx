import { useState } from 'react';
import {
  AKATAN, ALL_LIGHTS, AOTAN, CARDS, DRY_LIGHTS, HANAMI, INOSHIKACHO, TSUKIMI, YAKU_POINTS,
  currentYaku, isBlocked, isKasu, monthOf, other, type PlayerView,
} from '@hanafuda/engine';
import { CardImage } from './Card';
import { Sheet } from './Sheet';
import { t } from './strings';

type Id = keyof typeof YAKU_POINTS;

const byType = (type: string) => CARDS.filter((c) => c.type === type).map((c) => c.id);

const ROWS: { id: Id; cards: number[]; need: number }[] = [
  { id: 'goko', cards: ALL_LIGHTS, need: 5 },
  { id: 'shiko', cards: DRY_LIGHTS, need: 4 },
  { id: 'ameshiko', cards: ALL_LIGHTS, need: 4 },
  { id: 'sanko', cards: DRY_LIGHTS, need: 3 },
  { id: 'akatanAotan', cards: [...AKATAN, ...AOTAN], need: 6 },
  { id: 'akatan', cards: AKATAN, need: 3 },
  { id: 'aotan', cards: AOTAN, need: 3 },
  { id: 'inoshikacho', cards: INOSHIKACHO, need: 3 },
  { id: 'hanami', cards: HANAMI, need: 2 },
  { id: 'tsukimi', cards: TSUKIMI, need: 2 },
  { id: 'tsukifuda', cards: [], need: 4 },
  { id: 'tane', cards: byType('tane'), need: 5 },
  { id: 'tanzaku', cards: byType('tanzaku'), need: 5 },
  { id: 'kasu', cards: CARDS.map((c) => c.id).filter((id) => isKasu(id)), need: 10 },
];

/** Yaku list; inside a game also shows each player's progress. */
export function YakuSheet({ view, onClose }: { view: PlayerView | null; onClose: () => void }) {
  const [mine, setMine] = useState(true);
  const seat = view && (mine ? view.seat : other(view.seat));
  const own = view && seat !== null ? view.captured[seat] : [];
  const rival = view && seat !== null ? view.captured[other(seat)] : [];
  const done = new Map(view && seat !== null ? currentYaku(view, seat).map((y) => [y.id, y.points]) : []);

  return (
    <Sheet title={t.yakuTitle} onClose={onClose}>
      {view && (
        <div className="segmented" role="group">
          <button aria-pressed={mine} onClick={() => setMine(true)}>{t.you}</button>
          <button aria-pressed={!mine} onClick={() => setMine(false)}>{t.opponent}</button>
        </div>
      )}
      <ul className="yaku-list">
        {ROWS.map(({ id, cards: fixed, need }) => {
          const cards = id === 'tsukifuda'
            ? CARDS.filter((c) => c.month === (view?.round ?? 1)).map((c) => c.id) : fixed;
          const have = cards.filter((c) => own.includes(c)).length;
          const viewing = id === 'hanami' || id === 'tsukimi';
          const off = viewing && view && !view.rules.viewingYaku;
          const blocked = viewing && view && !off && isBlocked(id, view.field);
          const tags = [
            t.yakuNotes[id],
            id === 'tsukifuda' && view && t.tsukifudaNow(t.months[monthOf(cards[0]) - 1]),
          ].filter(Boolean);
          return (
            <li key={id} className={`${done.has(id) ? 'done' : ''} ${off ? 'off' : ''}`}>
              <div className="yaku-head">
                <span>{t.yaku[id]}</span>
                <span className="num">
                  {view && <span className="progress">{Math.min(have, 99)}/{need}</span>}
                  <strong>{done.get(id) ?? YAKU_POINTS[id]}</strong>
                </span>
              </div>
              {(tags.length > 0 || off || blocked) && (
                <p>
                  {tags.join(' ')}
                  {off && <b> {t.yakuOff}.</b>}
                  {blocked && <b> {t.yakuBlocked}.</b>}
                </p>
              )}
              <div className="yaku-cards">
                {cards.map((c) => (
                  <CardImage key={c} id={c}
                    className={!view || own.includes(c) ? '' : rival.includes(c) ? 'lost' : 'missing'} />
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="hint">{t.dealerRule}</p>
    </Sheet>
  );
}
