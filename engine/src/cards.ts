export type CardType = 'hikari' | 'tane' | 'tanzaku' | 'kasu';
export type Ribbon = 'poetry' | 'blue' | 'plain';

export interface Card {
  id: number;
  month: number; // 1..12
  type: CardType;
  ribbon?: Ribbon;
  /** Stable key, also the art file name: e.g. "January_Hikari", "January_Kasu_1". */
  key: string;
}

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const LAYOUT: { types: CardType[]; ribbon?: Ribbon }[] = [
  { types: ['hikari', 'tanzaku', 'kasu', 'kasu'], ribbon: 'poetry' },
  { types: ['tane', 'tanzaku', 'kasu', 'kasu'], ribbon: 'poetry' },
  { types: ['hikari', 'tanzaku', 'kasu', 'kasu'], ribbon: 'poetry' },
  { types: ['tane', 'tanzaku', 'kasu', 'kasu'], ribbon: 'plain' },
  { types: ['tane', 'tanzaku', 'kasu', 'kasu'], ribbon: 'plain' },
  { types: ['tane', 'tanzaku', 'kasu', 'kasu'], ribbon: 'blue' },
  { types: ['tane', 'tanzaku', 'kasu', 'kasu'], ribbon: 'plain' },
  { types: ['hikari', 'tane', 'kasu', 'kasu'] },
  { types: ['tane', 'tanzaku', 'kasu', 'kasu'], ribbon: 'blue' },
  { types: ['tane', 'tanzaku', 'kasu', 'kasu'], ribbon: 'blue' },
  { types: ['hikari', 'tane', 'tanzaku', 'kasu'], ribbon: 'plain' },
  { types: ['hikari', 'kasu', 'kasu', 'kasu'] },
];

const title = (s: string) => s[0].toUpperCase() + s.slice(1);

export const CARDS: readonly Card[] = LAYOUT.flatMap(({ types, ribbon }, m) => {
  const kasuTotal = types.filter((t) => t === 'kasu').length;
  let kasu = 0;
  return types.map((type, i): Card => {
    const suffix = type === 'kasu' && kasuTotal > 1 ? `_${++kasu}` : '';
    return {
      id: m * 4 + i,
      month: m + 1,
      type,
      ...(type === 'tanzaku' ? { ribbon } : {}),
      key: `${MONTHS[m]}_${title(type)}${suffix}`,
    };
  });
});

export function cardId(key: string): number {
  const card = CARDS.find((c) => c.key === key);
  if (!card) throw new Error(`Unknown card: ${key}`);
  return card.id;
}

export const monthOf = (id: number): number => CARDS[id].month;

export const CRANE = cardId('January_Hikari');
export const CURTAIN = cardId('March_Hikari');
export const MOON = cardId('August_Hikari');
export const RAIN_MAN = cardId('November_Hikari');
export const PHOENIX = cardId('December_Hikari');
export const SAKE_CUP = cardId('September_Tane');
export const BUTTERFLIES = cardId('June_Tane');
export const BOAR = cardId('July_Tane');
export const DEER = cardId('October_Tane');
