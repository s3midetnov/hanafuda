import { describe, expect, it } from 'vitest';
import { CARDS, DEFAULT_RULES, HOUSE_RULES, evaluateYaku, type HouseRules, type Rules } from '../src';
import { c } from './helpers';

const LIGHTS = ['January_Hikari', 'March_Hikari', 'August_Hikari', 'December_Hikari'];
const CUP = 'September_Tane';
const kasu = (n: number) => CARDS.filter((x) => x.type === 'kasu').slice(0, n).map((x) => x.key);

function ev(keys: string[], o: { field?: string[]; month?: number; rules?: Partial<Rules>; house?: Partial<HouseRules> } = {}) {
  const list = evaluateYaku(c(...keys), {
    field: c(...(o.field ?? [])),
    month: o.month ?? 5,
    rules: { ...DEFAULT_RULES, ...o.rules },
    house: { ...HOUSE_RULES, ...o.house },
  });
  return Object.fromEntries(list.map((y) => [y.id, y.points]));
}

describe('deck', () => {
  it('has the right composition', () => {
    const n = (t: string) => CARDS.filter((x) => x.type === t).length;
    expect([n('hikari'), n('tane'), n('tanzaku'), n('kasu')]).toEqual([5, 9, 10, 24]);
    expect(CARDS.every((x, i) => x.id === i)).toBe(true);
    expect(new Set(CARDS.map((x) => x.key)).size).toBe(48);
  });
});

describe('yaku', () => {
  it('scores lights exclusively', () => {
    const rain = 'November_Hikari';
    expect(ev(LIGHTS.slice(0, 3))).toEqual({ sanko: 6 });
    expect(ev([...LIGHTS.slice(0, 2), rain])).toEqual({});
    expect(ev([...LIGHTS.slice(0, 3), rain])).toEqual({ ameshiko: 8 });
    expect(ev(LIGHTS)).toEqual({ shiko: 10 });
    expect(ev([...LIGHTS, rain])).toEqual({ goko: 15 });
  });
  it('scores inoshikacho', () => {
    expect(ev(['June_Tane', 'July_Tane', 'October_Tane'])).toEqual({ inoshikacho: 5 });
    expect(ev(['June_Tane', 'July_Tane', 'October_Tane', 'May_Tane'])).toEqual({ inoshikacho: 5 });
    expect(ev(['June_Tane', 'July_Tane', 'October_Tane', 'May_Tane', 'April_Tane'])).toEqual({ inoshikacho: 5, tane: 1 });
  });
  it('scores ribbons', () => {
    const red = ['January_Tanzaku', 'February_Tanzaku', 'March_Tanzaku'];
    const blue = ['June_Tanzaku', 'September_Tanzaku', 'October_Tanzaku'];
    expect(ev(red)).toEqual({ akatan: 6 });
    expect(ev(blue)).toEqual({ aotan: 6 });
    const plain = ['April_Tanzaku', 'May_Tanzaku', 'July_Tanzaku', 'November_Tanzaku'];
    expect(ev([...blue, plain[0]])).toEqual({ aotan: 7 });
    expect(ev([...red, blue[0]])).toEqual({ akatan: 7 });
    // The five-ribbon yaku never comes on top of a coloured set.
    expect(ev([...red, plain[0], plain[1]])).toEqual({ akatan: 8 });
    expect(ev([...red, ...blue])).toEqual({ akatanAotan: 12 });
    expect(ev([...red, ...blue, plain[0]])).toEqual({ akatanAotan: 13 });
    expect(ev([...plain, red[0]])).toEqual({ tanzaku: 1 });
    expect(ev([...plain, red[0], blue[0]])).toEqual({ tanzaku: 2 });
  });
  it('scores counting yaku from the threshold', () => {
    const tane = ['February_Tane', 'April_Tane', 'May_Tane', 'June_Tane', 'July_Tane', 'August_Tane']; // no deer
    expect(ev(tane.slice(0, 4))).toEqual({});
    expect(ev(tane.slice(0, 5))).toEqual({ tane: 1 });
    expect(ev(tane)).toEqual({ tane: 2 });
    expect(ev(kasu(9), { month: 12 })).toEqual({});
    expect(ev(kasu(10), { month: 12 })).toEqual({ kasu: 1 });
    expect(ev(kasu(12), { month: 12 })).toEqual({ kasu: 3 });
  });
  it('scores tsukifuda only for the round month', () => {
    const jan = ['January_Hikari', 'January_Tanzaku', 'January_Kasu_1', 'January_Kasu_2'];
    expect(ev(jan, { month: 1 })).toEqual({ tsukifuda: 4 });
    expect(ev(jan, { month: 2 })).toEqual({});
  });
  it('sake cup as kasu follows the house rule', () => {
    expect(ev([...kasu(9), CUP])).toEqual({});
    expect(ev([...kasu(9), CUP], { house: { sakeCupIsKasu: true } })).toEqual({ kasu: 1 });
  });
});

describe('viewing yaku', () => {
  const base = kasu(10);
  const hanami = [...base, CUP, 'March_Hikari'];
  const tsukimi = [...base, CUP, 'August_Hikari'];

  it('needs another yaku', () => {
    expect(ev([CUP, 'March_Hikari'])).toEqual({});
    expect(ev(hanami)).toEqual({ kasu: 1, hanami: 5 });
    expect(ev(tsukimi)).toEqual({ kasu: 1, tsukimi: 5 });
  });
  it('do not support each other unless the house rule says so', () => {
    const both = [CUP, 'March_Hikari', 'August_Hikari'];
    const house = { viewingYakuSupportEachOther: true };
    expect(ev(both)).toEqual({});
    expect(ev(both, { house })).toEqual({ hanami: 5, tsukimi: 5 });
    expect(ev(both, { house, field: ['December_Kasu_1'] })).toEqual({});
  });
  it('is blocked by its own month on the field only', () => {
    expect(ev(hanami, { field: ['November_Kasu'] })).toEqual({ kasu: 1 });
    expect(ev(hanami, { field: ['December_Kasu_1'] })).toEqual({ kasu: 1, hanami: 5 });
    expect(ev(tsukimi, { field: ['December_Kasu_1'] })).toEqual({ kasu: 1 });
    expect(ev(tsukimi, { field: ['November_Kasu'] })).toEqual({ kasu: 1, tsukimi: 5 });
  });
  it('can be switched off', () => {
    expect(ev(hanami, { rules: { viewingYaku: false } })).toEqual({ kasu: 1 });
  });
});
