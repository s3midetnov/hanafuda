import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CARDS } from '@hanafuda/engine';
import { t } from './strings';

export const CARD_RATIO = 839 / 512;
const artUrl = (name: string) => `${import.meta.env.BASE_URL}cards/Hanafuda_${name}.svg`;

export function cardName(id: number): string {
  const { month, type } = CARDS[id];
  return `${t.months[month - 1]}, ${t.flowers[month - 1]}, ${t.cardTypes[type]}`;
}

/** `moves` marks the one place on the table where a card is, so its movement can be animated. */
export function CardImage({ id, className = '', moves = false }: { id: number | null; className?: string; moves?: boolean }) {
  return (
    <img
      className={`card ${className}`}
      src={artUrl(id === null ? 'card_back' : CARDS[id].key)}
      alt={id === null ? t.cardBack : cardName(id)}
      data-card={id ?? undefined}
      data-flip={moves && id !== null ? id : undefined}
      draggable={false}
      width={512}
      height={839}
    />
  );
}

/** Lays out `count` cards as large as the available space allows. */
export function CardGrid({ count, gap = 6, max = 110, className = '', onClick, children }: {
  count: number; gap?: number; max?: number; className?: string; onClick?: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ cols: 4, width: 0 });

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = el;
      let best = { cols: 1, width: 0 };
      for (let cols = 1; cols <= count; cols++) {
        const rows = Math.ceil(count / cols);
        const width = Math.min(max, (w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows / CARD_RATIO);
        if (width > best.width) best = { cols, width };
      }
      setFit({ cols: best.cols, width: Math.floor(best.width) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [count, gap, max]);

  const style = { '--cols': fit.cols, '--w': `${fit.width}px`, '--gap': `${gap}px` } as CSSProperties;
  return (
    <div ref={ref} className={`grid-box ${className}`} onClick={onClick}>
      <div className="grid" style={style}>{children}</div>
    </div>
  );
}
