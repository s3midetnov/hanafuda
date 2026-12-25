import { useEffect, useRef, useState } from 'react';
import {
  CARDS, cardId, currentYaku, matches, multiplierFor, other, sumPoints,
  type CardType, type PlayerView, type RoomMessage, type Seat, type Yaku,
} from '@hanafuda/engine';
import { CardGrid, CardImage, cardName } from './Card';
import { leaveRoom, sendAction, sendReady } from './connection';
import { useCardMotion, usePlayback } from './playback';
import { t } from './strings';

/** Card that shows the plant of a month; the plain November card does not. */
const monthCard = (month: number) => (month === 11 ? cardId('November_Tanzaku') : month * 4 - 1);

const PILES: CardType[] = ['hikari', 'tane', 'tanzaku', 'kasu'];

export function Game({ room, view: latest, closesAt, online, ended, onYaku, onChronicle }: {
  room: RoomMessage; view: PlayerView; closesAt: number | null; online: boolean; ended: boolean;
  onYaku: () => void; onChronicle: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  const { frame, busy } = usePlayback(room.ver, latest);
  useCardMotion(root, frame);
  const { view, cover } = frame;
  const [selected, setSelected] = useState<number | null>(null);
  const me = view.seat;
  const opp = other(me);
  const myTurn = !busy && view.turn === me && online && room.opponent === 'online';
  const over = view.phase === 'roundEnd' || view.phase === 'matchEnd';
  const choosing = view.phase === 'chooseHand' || view.phase === 'chooseDeck';
  const picked = selected !== null && view.hand.includes(selected) ? selected : null;

  const play = (card: number) => {
    setSelected(null);
    sendAction({ type: 'play', card });
  };
  const canPlay = myTurn && view.phase === 'play';
  const options = choosing && view.pending !== null ? matches(view.field, view.pending) : [];

  let status: string;
  if (ended) status = '';
  else if (!online) status = t.reconnecting;
  else if (over) status = '';
  else if (frame.caption) status = frame.caption;
  else if (view.turn !== me) status = view.phase === 'decide' ? t.opponentDeciding : choosing ? t.opponentChoosing : t.opponentTurn;
  else if (choosing) status = view.phase === 'chooseHand' ? t.chooseMatchHand : t.chooseMatchDeck;
  else if (view.phase === 'decide') status = t.decideTitle;
  else status = picked === null ? t.yourTurn : t.tapAgain;

  return (
    <main ref={root} className="game" data-ver={busy ? undefined : room.ver}>
      <header className="bar">
        <button className="quiet" onClick={() => { if (ended || confirm(t.leaveConfirm)) leaveRoom(); }} aria-label={t.leave}>✕</button>
        <div className="round">
          <CardImage id={monthCard(view.round)} />
          <div>
            <strong>{t.months[view.round - 1]}</strong>
            <small>{t.round(view.round, view.rules.rounds)}</small>
          </div>
        </div>
        <button className="quiet" onClick={onChronicle}>{t.chronicle}</button>
        <button className="quiet" onClick={onYaku}>{t.yakuTitle}</button>
      </header>

      <PlayerBar view={view} seat={opp} />

      <CardGrid className="field" count={Math.max(12, view.field.length + 1) + 1}
        onClick={() => { if (canPlay && picked !== null) play(picked); }}>
        <div className="deck" data-origin="deck">
          <CardImage id={null} />
          <span aria-label={t.deckCount(view.deckCount)}>{view.deckCount}</span>
        </div>
        {view.field.map((id) => (
          <div key={id} className="slot">
            <CardImage id={id} moves />
            {cover?.target === id && <CardImage id={cover.card} className="cover" moves />}
          </div>
        ))}
        {choosing && view.turn !== me && view.pending !== null && <CardImage id={view.pending} moves />}
      </CardGrid>

      <p className={`status ${myTurn && !over ? 'active' : ''} ${frame.caption ? 'caption' : ''}`} role="status">
        {online && room.opponent === 'offline' && closesAt !== null ? <Countdown until={closesAt} /> : status}
      </p>

      <PlayerBar view={view} seat={me} />

      <div className="hand-area">
        {!over && view.turn === me && view.phase !== 'play' && view.hand.length > 0 && (
          <div className="held" role="group" aria-label={t.yourHand}>
            {view.hand.map((id) => <CardImage key={id} id={id} moves />)}
          </div>
        )}
        {over ? (
          <Result room={room} view={view} ended={ended} />
        ) : choosing && view.turn === me ? (
          <div className="panel choose">
            <CardImage id={view.pending!} moves />
            <span aria-hidden="true">→</span>
            {options.map((id) => (
              <button key={id} className="card-button" disabled={!myTurn} aria-label={cardName(id)}
                onClick={() => sendAction({ type: 'choose', card: id })}>
                <CardImage id={id} />
              </button>
            ))}
          </div>
        ) : view.phase === 'decide' && view.turn === me ? (
          <Decision view={view} enabled={myTurn} />
        ) : (
          <CardGrid className="hand" count={8} max={90}>
            {view.hand.map((id) => (
              <button key={id} className={`card-button ${picked === id ? 'picked' : ''}`} aria-pressed={picked === id}
                aria-label={cardName(id)} onClick={() => (canPlay && picked === id ? play(id) : setSelected(id))}>
                <CardImage id={id} moves />
              </button>
            ))}
          </CardGrid>
        )}
      </div>
    </main>
  );
}

function PlayerBar({ view, seat }: { view: PlayerView; seat: Seat }) {
  const mine = seat === view.seat;
  return (
    <section className={`player ${view.turn === seat ? 'turn' : ''}`} aria-label={mine ? t.you : t.opponent}>
      <div className="who">
        <strong data-origin={mine ? undefined : 'opponent'}>{mine ? t.you : t.opponent}</strong>
        {view.dealer === seat && <span className="tag">{t.dealer}</span>}
        {view.koikoi[seat] > 0 && <span className="tag hot">{t.koikoi}{view.koikoi[seat] > 1 && ` ×${view.koikoi[seat]}`}</span>}
        {!mine && <span className="dim">{t.handCount(view.opponentHandCount)}</span>}
        <span className="score">{t.points(view.scores[seat])}</span>
      </div>
      <div className="piles">
        {PILES.map((type) => {
          const cards = view.captured[seat].filter((id) => CARDS[id].type === type);
          return (
            <div key={type} className={`pile ${type}`}
              aria-label={`${t.pileNames[type]}: ${cards.length}`} role="group">
              <div className="stack">{cards.map((id) => <span key={id}><CardImage id={id} moves /></span>)}</div>
              <small>{cards.length || ''}</small>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const YakuLines = ({ yaku }: { yaku: Yaku[] }) => (
  <ul className="lines">
    {yaku.map((y) => <li key={y.id}><span>{t.yaku[y.id]}</span><strong>{y.points}</strong></li>)}
  </ul>
);

function Decision({ view, enabled }: { view: PlayerView; enabled: boolean }) {
  const yaku = currentYaku(view, view.seat);
  const base = sumPoints(yaku);
  const multiplier = multiplierFor(view, view.seat, base);
  return (
    <div className="panel">
      <div className="details">
        <YakuLines yaku={yaku} />
        {multiplier > 1 && <p>{t.multiplier(multiplier)}</p>}
      </div>
      <div className="actions">
        <button disabled={!enabled} onClick={() => sendAction({ type: 'koikoi' })}>{t.koikoi}<small>{t.koikoiHint}</small></button>
        <button disabled={!enabled} className="primary" onClick={() => sendAction({ type: 'stop' })}>{t.stop(base * multiplier)}</button>
      </div>
    </div>
  );
}

function Result({ room, view, ended }: { room: RoomMessage; view: PlayerView; ended: boolean }) {
  const { result, seat, scores } = view;
  if (!result) return null;
  const won = result.winner === seat;
  const final = view.phase === 'matchEnd';
  const diff = scores[seat] - scores[other(seat)];
  const roundTitle = result.kind === 'exhausted' ? (won ? t.exhaustedYou : t.exhaustedOpponent) : won ? t.roundWon : t.roundLost;
  return (
    <div className="panel result">
      {final && <h2>{diff > 0 ? t.matchWon : diff < 0 ? t.matchLost : t.matchTied} {scores[seat]}:{scores[other(seat)]}</h2>}
      <h3>{roundTitle}{result.kind !== 'exhausted' && `, +${result.points}`}</h3>
      <div className="details">
        <YakuLines yaku={result.yaku} />
        {result.multiplier > 1 && <p>{t.multiplier(result.multiplier)}</p>}
        {room.opponentReady && !ended && <p>{t.opponentIsReady}</p>}
      </div>
      <div className="actions">
        {final && <button onClick={leaveRoom}>{t.leave}</button>}
        {final || won ? (
          <button className="primary" disabled={room.youReady || ended} onClick={sendReady}>
            {room.youReady ? t.waitingReady : final ? t.rematch : t.nextRound}
          </button>
        ) : <p className="follow">{t.winnerContinues}</p>}
      </div>
    </div>
  );
}

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const s = Math.max(0, Math.ceil((until - now) / 1000));
  return <>{t.opponentOffline(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)}</>;
}
