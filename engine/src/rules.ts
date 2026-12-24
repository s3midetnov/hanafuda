export type MatchLength = 3 | 6 | 12;

/** Settings the room creator picks. */
export interface Rules {
  rounds: MatchLength;
  /** x2 when the hand is worth 7 or more points. */
  doubleSeven: boolean;
  /** x2 when the opponent called koi-koi during the round. */
  doubleKoikoi: boolean;
  /** Hanami-zake and tsukimi-zake. */
  viewingYaku: boolean;
}

export const DEFAULT_RULES: Rules = {
  rounds: 12,
  doubleSeven: false,
  doubleKoikoi: false,
  viewingYaku: true,
};

/** House rules without a UI setting. Flip a value here to change the game. */
export interface HouseRules {
  /** Sake cup counts towards the 10 kasu as well as tane. */
  sakeCupIsKasu: boolean;
  /** Hanami-zake and tsukimi-zake together satisfy "needs another yaku". */
  viewingYakuSupportEachOther: boolean;
  /** Being dealt four of a month or four pairs wins the round immediately. */
  dealtHandWins: boolean;
}

export const HOUSE_RULES: HouseRules = {
  sakeCupIsKasu: false,
  viewingYakuSupportEachOther: false,
  dealtHandWins: false,
};

export const DEALER_PRIVILEGE_POINTS = 1;
export const DEALT_HAND_POINTS = 6;

/** Validates untrusted input. */
export function parseRules(x: unknown): Rules | null {
  if (typeof x !== 'object' || x === null) return null;
  const r = x as Record<string, unknown>;
  if (r.rounds !== 3 && r.rounds !== 6 && r.rounds !== 12) return null;
  const { rounds, doubleSeven, doubleKoikoi, viewingYaku } = r;
  if (typeof doubleSeven !== 'boolean' || typeof doubleKoikoi !== 'boolean' || typeof viewingYaku !== 'boolean') return null;
  return { rounds, doubleSeven, doubleKoikoi, viewingYaku };
}
