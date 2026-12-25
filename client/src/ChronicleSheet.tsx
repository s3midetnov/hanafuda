import type { Placement, PlayerView } from '@hanafuda/engine';
import { CardImage } from './Card';
import { Sheet } from './Sheet';
import { t } from './strings';

/** Every turn of the current round, newest first. */
export function ChronicleSheet({ view, onClose }: { view: PlayerView; onClose: () => void }) {
  const turns = view.log.map((l, i) => ({ ...l, n: view.log.length - i })).filter((l) => l.hand);
  const step = (verb: string, p: Placement | null) => p && (
    <div className="step">
      <span>{verb}</span>
      <CardImage id={p.card} />
      <span>{p.took.length ? t.tookCards : t.staysOnTable}</span>
      {p.took.map((id) => <CardImage key={id} id={id} />)}
    </div>
  );
  return (
    <Sheet title={t.chronicle} onClose={onClose}>
      <p className="hint">{t.chronicleHint(t.months[view.round - 1])}</p>
      {turns.length === 0 && <p>{t.chronicleEmpty}</p>}
      <ol className="chronicle">
        {turns.map((l) => (
          <li key={l.n} className={l.seat === view.seat ? 'mine' : ''}>
            <h3>{l.n}. {l.seat === view.seat ? t.you : t.opponent}{l.koikoi && <span className="tag hot">{t.koikoi}</span>}</h3>
            {step(t.playedFromHand, l.hand)}
            {step(t.drewFromDeck, l.deck)}
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
