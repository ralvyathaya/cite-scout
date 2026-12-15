import { expect, it } from 'vitest';
import {
  marketIds,
  patchBody,
  promptMarketId,
  withPrimary,
  type ProjectMarket,
} from '../../src/client/pages/v2/project-markets';

const m = (id: string, row: string, isPrimary: boolean): ProjectMarket => ({
  id: row,
  marketId: id,
  country: id.slice(0, 2),
  language: id.slice(3),
  isPrimary,
});
const list = [m('DE-de', 'r1', false), m('FR-fr', 'r2', true)];

it('lists the main market first', () => {
  expect(marketIds(list)).toEqual(['FR-fr', 'DE-de']);
});

it('moves a market to the front to make it main, ignoring unknown ids', () => {
  expect(withPrimary(['FR-fr', 'DE-de'], 'DE-de')).toEqual(['DE-de', 'FR-fr']);
  expect(withPrimary(['FR-fr'], 'JP-ja')).toEqual(['FR-fr']);
});

it('builds the PATCH body with the first market as primary', () => {
  expect(patchBody(['DE-de', 'FR-fr'], 4)).toEqual({
    expectedContextVersion: 4,
    markets: [
      { country: 'DE', language: 'de', primary: true },
      { country: 'FR', language: 'fr', primary: false },
    ],
  });
});

it('maps a prompt market row id to a market id, null when unknown or missing', () => {
  expect(promptMarketId('r1', list)).toBe('DE-de');
  expect(promptMarketId('zzz', list)).toBeNull();
  expect(promptMarketId(null, list)).toBeNull();
});
