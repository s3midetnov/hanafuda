import { useState } from 'react';
import { CODE_LENGTH, DEFAULT_RULES, type MatchLength, type Rules } from '@hanafuda/engine';
import { createRoom, joinRoom, lastRoom } from './connection';
import { t } from './strings';

const LENGTHS: MatchLength[] = [3, 6, 12];

export function Home({ onYaku }: { onYaku: () => void }) {
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);
  const [code, setCode] = useState('');
  const last = lastRoom();

  const toggle = (key: 'viewingYaku' | 'doubleSeven' | 'doubleKoikoi', label: string, hint: string) => (
    <label className="toggle">
      <span>{label}<small>{hint}</small></span>
      <input type="checkbox" role="switch" checked={rules[key]}
        onChange={(e) => setRules({ ...rules, [key]: e.target.checked })} />
    </label>
  );

  return (
    <main className="home">
      <header className="masthead">
        <span aria-hidden="true" lang="ja">花札</span>
        <div>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
      </header>

      {last && <button className="primary" onClick={() => joinRoom(last)}>{t.rejoin(last)}</button>}

      <section>
        <h2>{t.newGame}</h2>
        <div className="setting">
          <span id="rounds">{t.rounds}</span>
          <div className="segmented" role="group" aria-labelledby="rounds">
            {LENGTHS.map((n) => (
              <button key={n} aria-pressed={rules.rounds === n} onClick={() => setRules({ ...rules, rounds: n })}>{n}</button>
            ))}
          </div>
        </div>
        {toggle('viewingYaku', t.viewingYaku, t.viewingYakuHint)}
        {toggle('doubleSeven', t.doubleSeven, t.doubleSevenHint)}
        {toggle('doubleKoikoi', t.doubleKoikoi, t.doubleKoikoiHint)}
        <button className={last ? '' : 'primary'} onClick={() => createRoom(rules)}>{t.createRoom}</button>
      </section>

      <section>
        <h2>{t.joinTitle}</h2>
        <form className="join" onSubmit={(e) => { e.preventDefault(); joinRoom(code); }}>
          <input aria-label={t.roomCode} placeholder={t.roomCode} value={code} maxLength={CODE_LENGTH}
            autoCapitalize="characters" autoComplete="off" spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          <button disabled={code.length !== CODE_LENGTH}>{t.join}</button>
        </form>
      </section>

      <button onClick={onYaku}>{t.yakuReference}</button>

      <footer>
        {t.credits}{' '}
        <a href="https://commons.wikimedia.org/wiki/Category:SVG_Hanafuda_with_green_plants">
          Louie Mantia and Spenĉjo
        </a>,{' '}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>, {t.creditsUnmodified}
      </footer>
    </main>
  );
}
