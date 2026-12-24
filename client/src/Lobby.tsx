import { useState } from 'react';
import { leaveRoom, roomLink } from './connection';
import { t } from './strings';

export function Lobby({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const url = roomLink(code);

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ title: t.title, text: t.shareText, url });
      } else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      // The player closed the share dialog; the code stays visible.
    }
  }

  return (
    <main className="lobby">
      <h1>{t.waitingTitle}</h1>
      <output className="code" aria-label={t.roomCode}>{code}</output>
      <p>{t.waitingHint}</p>
      <button className="primary" onClick={share}>{copied ? t.copied : t.share}</button>
      <button className="quiet" onClick={leaveRoom}>{t.cancel}</button>
    </main>
  );
}
