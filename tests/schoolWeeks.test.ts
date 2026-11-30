import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkIsReportEarly, getTodayDateStr } from '../src/utils/schoolWeeks';

test('scores legacy report timestamps in Vietnam time', () => {
  assert.deepEqual(checkIsReportEarly({ created_at: '2026-11-30T00:31:00Z' }), {
    isEarly: false,
    timeStr: '07:31',
    minutesEarly: 0,
  });
  assert.equal(checkIsReportEarly({
    reported_time: '25:78',
    created_at: '2026-11-29T17:00:00Z',
  }).timeStr, '00:00');
});

test('honors zero minutes in the configured deadline and saved time', () => {
  assert.equal(checkIsReportEarly({ reported_time: '07:01' }, '07:00').isEarly, false);
  assert.equal(checkIsReportEarly({ reported_time: '00:01' }, '00:00').isEarly, false);
  assert.equal(checkIsReportEarly({ reported_time: '07:00:00' }, '07:00').isEarly, true);
});

test('gets the Vietnam date across the UTC day boundary', (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-29T17:00:00Z') });
  assert.equal(getTodayDateStr(), '2026-11-30');
});
