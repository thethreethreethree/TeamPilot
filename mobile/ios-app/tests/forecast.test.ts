/**
 * The rep's forecast on the phone (Gong F30.7). Pinned: the quarter matches the website's rule; only the caller's own,
 * newest number for this quarter counts; a typed amount is sent only when it is a plain amount within the route's limit.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  FORECAST_NOT_SHOWN,
  FORECAST_UNCHECKED,
  forecastLanded,
  amountText,
  dueText,
  latestOwn,
  ownTarget,
  parseForecastAmount,
  periodLabel,
  periodOf,
  type ForecastData,
} from '@/lib/forecast';

const ME = 'u-me';
const data = (over: Partial<ForecastData> = {}): ForecastData => ({
  period: '2026-Q4',
  viewerId: ME,
  dueWeekday: 1,
  submissions: [],
  targets: [],
  ...over,
});
const sub = (userId: string, category: string, amount: number, createdAt: string, period = '2026-Q4') => ({
  userId, period, category, amount, createdAt, deals: [{}, {}],
});

test('the quarter is the website rule: months 1-3 are Q1 … 10-12 are Q4', () => {
  assert.equal(periodOf('2026-01-01'), '2026-Q1');
  assert.equal(periodOf('2026-03-31'), '2026-Q1');
  assert.equal(periodOf('2026-04-01'), '2026-Q2');
  assert.equal(periodOf('2026-12-07'), '2026-Q4');
  assert.equal(periodLabel('2026-Q4'), 'Q4 2026');
});

test('the newest own number for the quarter wins, whatever order the rows arrive in', () => {
  const d = data({
    submissions: [
      sub(ME, 'commit', 900, '2026-12-05T10:00:00Z'),
      sub(ME, 'commit', 1200, '2026-12-06T10:00:00Z'),
      sub(ME, 'commit', 700, '2026-12-04T10:00:00Z'),
    ],
  });
  assert.deepEqual(latestOwn(d, 'commit'), { amount: 1200, createdAt: '2026-12-06T10:00:00Z', deals: 2 });
  assert.equal(latestOwn(d, 'best_case'), null);
});

test('someone else’s number, or another quarter’s, is never shown as mine', () => {
  const d = data({
    submissions: [
      sub('u-other', 'commit', 5000, '2026-12-06T12:00:00Z'),
      sub(ME, 'commit', 3000, '2026-09-30T12:00:00Z', '2026-Q3'),
    ],
  });
  assert.equal(latestOwn(d, 'commit'), null);
});

test('my own target counts; a team target or someone else’s does not', () => {
  assert.equal(ownTarget(data({ targets: [{ userId: ME, period: '2026-Q4', amount: 50000, team: true }] })), null);
  assert.equal(ownTarget(data({ targets: [{ userId: 'u-other', period: '2026-Q4', amount: 1 }] })), null);
  assert.equal(ownTarget(data({ targets: [{ userId: ME, period: '2026-Q4', amount: 40000 }] })), 40000);
});

test('the due day is said, or said to be unreadable — never a default dressed as the setting', () => {
  assert.equal(dueText(1), 'Forecasts are due every Monday.');
  assert.equal(dueText(0), 'Forecasts are due every Sunday.');
  assert.equal(dueText(null), 'The due day couldn’t be read.');
  assert.equal(dueText(9), 'The due day couldn’t be read.');
});

test('a typed amount is sent only when it is a plain amount within the route’s limit', () => {
  assert.equal(parseForecastAmount('$12,500'), 12500);
  assert.equal(parseForecastAmount('12500.505'), 12500.51);
  assert.equal(parseForecastAmount('0'), 0);
  for (const bad of ['', '12k', '-5', '1.2.3', 'abc', '2000000000000']) {
    assert.equal(parseForecastAmount(bad), null, bad);
  }
  assert.equal(amountText(null), '—');
  assert.equal(amountText(12500), '$12,500');
});

test('the screen submits through the website’s route and is reachable from Home', () => {
  const screen = readFileSync(new URL('../src/app/(app)/forecast.tsx', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../src/app/(app)/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /\/api\/coach\/remote\/forecast/);
  assert.match(screen, /kind: 'submit'/);
  // The amount sent is the parsed one, never the raw text.
  assert.match(screen, /parseForecastAmount\(/);
  assert.match(home, /router\.push\('\/\(app\)\/forecast'\)/);
});

// Sweep 2026-12-26: a submission whose answer was lost is read back before anything is said.
test('forecastLanded: only a newer submission of the same category and amount counts', () => {
  const sub = (category: 'commit' | 'best_case', amount: number, createdAt: string, userId = 'me') =>
    ({ userId, period: '2026-Q4', category, amount, createdAt, deals: [] }) as unknown as ForecastData['submissions'][number];
  const data = (subs: ForecastData['submissions']) => ({ viewerId: 'me', period: '2026-Q4', submissions: subs, targets: [] }) as unknown as ForecastData;
  const old = sub('commit', 5000, '2026-12-20T10:00:00Z');
  assert.equal(forecastLanded(old.createdAt, data([old, sub('commit', 7000, '2026-12-26T10:00:00Z')]), 'commit', 7000), true);
  assert.equal(forecastLanded(old.createdAt, data([old]), 'commit', 5000), false);
  assert.equal(forecastLanded(old.createdAt, data([old, sub('commit', 6000, '2026-12-26T10:00:00Z')]), 'commit', 7000), false);
  assert.equal(forecastLanded(old.createdAt, data([old, sub('best_case', 7000, '2026-12-26T10:00:00Z')]), 'commit', 7000), false);
  assert.equal(forecastLanded(old.createdAt, data([old, sub('commit', 7000, '2026-12-26T10:00:00Z', 'someone')]), 'commit', 7000), false);
  assert.equal(forecastLanded(null, data([sub('commit', 7000, '2026-12-26T10:00:00Z')]), 'commit', 7000), true);
  assert.equal(forecastLanded(null, data([]), 'commit', 7000), false);
});

test('the forecast screen reads back a lost submission before saying nothing was sent', () => {
  const screen = readFileSync(join(process.cwd(), 'src/app/(app)/forecast.tsx'), 'utf8');
  const lost = screen.indexOf('if (answerLost(e) || answerTimedOut(e))');
  assert.ok(lost > 0);
  assert.ok(lost < screen.indexOf('Nothing was sent; try again.'));
  assert.ok(screen.indexOf('forecastLanded(before, d, category, amount)') > lost);
});

test('a read back that fails says the history was not read, never that the forecast is missing from it (cross-exam round 49)', () => {
  const screen = readFileSync(join(process.cwd(), 'src/app/(app)/forecast.tsx'), 'utf8');
  const landed = screen.indexOf('forecastLanded(before, d, category, amount)');
  const fail = screen.indexOf('} catch {', landed);
  assert.ok(landed > 0 && fail > landed);
  assert.ok(screen.indexOf('FORECAST_UNCHECKED', fail) > fail);
  assert.ok(screen.indexOf('FORECAST_UNCHECKED', fail) < screen.indexOf('return;', fail));
  assert.ok(screen.lastIndexOf('FORECAST_NOT_SHOWN', fail) > landed);
  assert.match(FORECAST_UNCHECKED, /could not be read/);
  assert.doesNotMatch(FORECAST_UNCHECKED, /not in your history/);
  assert.notEqual(FORECAST_UNCHECKED, FORECAST_NOT_SHOWN);
});
