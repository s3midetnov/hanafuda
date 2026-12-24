import {
  BOAR, BUTTERFLIES, CARDS, CRANE, CURTAIN, DEER, MOON, PHOENIX, RAIN_MAN, SAKE_CUP, monthOf,
} from './cards';
import { HOUSE_RULES, type HouseRules, type Rules } from './rules';

export type YakuId =
  | 'goko' | 'shiko' | 'ameshiko' | 'sanko'
  | 'inoshikacho' | 'akatan' | 'aotan' | 'akatanAotan' | 'tsukifuda'
  | 'hanami' | 'tsukimi'
  | 'tane' | 'tanzaku' | 'kasu'
  | 'dealtHand';

export interface Yaku {
  id: YakuId;
  points: number;
}

/** Yaku of one group replace one another: only the best one counts. */
const GROUPS = {
  goko: 'lights', shiko: 'lights', ameshiko: 'lights', sanko: 'lights',
  inoshikacho: 'inoshikacho', tane: 'animals',
  akatanAotan: 'ribbons', akatan: 'ribbons', aotan: 'ribbons', tanzaku: 'ribbons',
  tsukifuda: 'month', hanami: 'hanami', tsukimi: 'tsukimi', kasu: 'plains', dealtHand: 'dealtHand',
} as const satisfies Record<YakuId, string>;

export type YakuGroup = (typeof GROUPS)[YakuId];
export const yakuGroup = (id: YakuId): YakuGroup => GROUPS[id];

export const YAKU_POINTS = {
  goko: 15, shiko: 10, ameshiko: 8, sanko: 6,
  inoshikacho: 5, akatan: 6, aotan: 6, akatanAotan: 12, tsukifuda: 4,
  hanami: 5, tsukimi: 5,
  tane: 1, tanzaku: 1, kasu: 1,
} as const;

const ids = (test: (c: (typeof CARDS)[number]) => boolean) => CARDS.filter(test).map((c) => c.id);

export const DRY_LIGHTS = [CRANE, CURTAIN, MOON, PHOENIX];
export const ALL_LIGHTS = [...DRY_LIGHTS, RAIN_MAN];
export const INOSHIKACHO = [BOAR, DEER, BUTTERFLIES];
export const AKATAN = ids((c) => c.ribbon === 'poetry');
export const AOTAN = ids((c) => c.ribbon === 'blue');
export const HANAMI = [CURTAIN, SAKE_CUP];
export const TSUKIMI = [MOON, SAKE_CUP];

/** A card of this month lying on the field blocks the viewing yaku. */
export const HANAMI_BLOCKER_MONTH = 11;
export const TSUKIMI_BLOCKER_MONTH = 12;

export interface YakuContext {
  field: readonly number[];
  /** Month of the current round, for tsukifuda. */
  month: number;
  rules: Rules;
  house?: HouseRules;
}

export const isKasu = (id: number, house: HouseRules = HOUSE_RULES): boolean =>
  CARDS[id].type === 'kasu' || (house.sakeCupIsKasu && id === SAKE_CUP);

export function evaluateYaku(captured: readonly number[], ctx: YakuContext): Yaku[] {
  const { field, month, rules, house = HOUSE_RULES } = ctx;
  const own = new Set(captured);
  const hasAll = (set: readonly number[]) => set.every((id) => own.has(id));
  const count = (test: (id: number) => boolean) => captured.filter(test).length;
  const yaku: Yaku[] = [];
  const add = (id: keyof typeof YAKU_POINTS, extra = 0) => yaku.push({ id, points: YAKU_POINTS[id] + extra });

  const dry = DRY_LIGHTS.filter((id) => own.has(id)).length;
  const rain = own.has(RAIN_MAN);
  if (dry === 4) add(rain ? 'goko' : 'shiko');
  else if (dry === 3) add(rain ? 'ameshiko' : 'sanko');

  // Always 5, but scores together with the five-animal yaku.
  if (hasAll(INOSHIKACHO)) add('inoshikacho');

  // Every animal, ribbon or plain beyond the ones a yaku needs adds a point.
  const tane = count((id) => CARDS[id].type === 'tane');
  if (tane >= 5) add('tane', tane - 5);

  const tanzaku = count((id) => CARDS[id].type === 'tanzaku');
  const akatan = hasAll(AKATAN);
  const aotan = hasAll(AOTAN);
  if (akatan && aotan) add('akatanAotan', tanzaku - 6);
  else if (akatan) add('akatan', tanzaku - 3);
  else if (aotan) add('aotan', tanzaku - 3);
  else if (tanzaku >= 5) add('tanzaku', tanzaku - 5);

  if (count((id) => monthOf(id) === month) === 4) add('tsukifuda');

  const kasu = count((id) => isKasu(id, house));
  if (kasu >= 10) add('kasu', kasu - 10);

  if (rules.viewingYaku) {
    const hanami = hasAll(HANAMI) && !isBlocked('hanami', field);
    const tsukimi = hasAll(TSUKIMI) && !isBlocked('tsukimi', field);
    const supported = yaku.length > 0 || (house.viewingYakuSupportEachOther && hanami && tsukimi);
    if (supported && hanami) add('hanami');
    if (supported && tsukimi) add('tsukimi');
  }
  return yaku;
}

export function isBlocked(id: 'hanami' | 'tsukimi', field: readonly number[]): boolean {
  const blocker = id === 'hanami' ? HANAMI_BLOCKER_MONTH : TSUKIMI_BLOCKER_MONTH;
  return field.some((c) => monthOf(c) === blocker);
}

export const sumPoints = (yaku: readonly Yaku[]): number => yaku.reduce((s, y) => s + y.points, 0);
