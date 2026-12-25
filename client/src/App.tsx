import { useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { dismissNotice, leaveRoom, useConnection } from './connection';
import { ChronicleSheet } from './ChronicleSheet';
import { Game } from './Game';
import { Home } from './Home';
import { Lobby } from './Lobby';
import { YakuSheet } from './YakuSheet';
import { t } from './strings';

export function App() {
  const { status, attempts, room, closesAt, notice } = useConnection();
  const [yakuOpen, setYakuOpen] = useState(false);
  const [chronicleOpen, setChronicleOpen] = useState(false);
  const { needRefresh: [updateReady], updateServiceWorker } = useRegisterSW();
  const outdated = notice !== null && 'error' in notice && notice.error === 'version';

  async function update() {
    if (updateReady) return updateServiceWorker(true);
    await (await navigator.serviceWorker?.getRegistration())?.update();
    location.reload();
  }

  const view = room?.view ?? null;
  return (
    <>
      {notice && (
        <div className="notice" role="alert">
          <span>{'ended' in notice ? t.ended[notice.ended] : t.errors[notice.error]}</span>
          {outdated ? <button onClick={update}>{t.updateNow}</button> : <button onClick={dismissNotice}>{t.close}</button>}
        </div>
      )}
      {status === 'idle' && updateReady && !outdated && (
        <div className="notice"><span>{t.updateReady}</span><button onClick={update}>{t.updateNow}</button></div>
      )}

      {status === 'idle' ? <Home onYaku={() => setYakuOpen(true)} />
        : !room ? (
          <main className="lobby">
            <p role="status">{attempts > 1 ? t.serverUnreachable : t.connecting}</p>
            <button className="quiet" onClick={leaveRoom}>{t.cancel}</button>
          </main>
        ) : !view ? <Lobby code={room.code} />
        : <Game key={room.code} room={room} view={view} closesAt={closesAt} online={status === 'online'} ended={status === 'ended'}
            onYaku={() => setYakuOpen(true)} onChronicle={() => setChronicleOpen(true)} />}
      {view && chronicleOpen && <ChronicleSheet view={view} onClose={() => setChronicleOpen(false)} />}

      {yakuOpen && <YakuSheet view={view} onClose={() => setYakuOpen(false)} />}
    </>
  );
}
