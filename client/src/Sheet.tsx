import { useEffect, useRef, type ReactNode } from 'react';
import { t } from './strings';

/** Modal bottom sheet built on the native dialog element. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet-body">
        <header>
          <h2>{title}</h2>
          <button className="quiet" onClick={onClose}>{t.close}</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
