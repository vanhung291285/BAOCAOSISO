import assert from 'node:assert/strict';
import test from 'node:test';
import { classReportMonthRange, monthlyClassReportText } from '../src/services/classReportPeriod';

test('month-to-date uses day 01, caps current month at today, and respects leap years', () => {
  assert.deepEqual(classReportMonthRange('2026-11', '2026-11-13'), { start: '2026-11-01', end: '2026-11-13' });
  assert.deepEqual(classReportMonthRange('2024-02', '2026-11-13'), { start: '2024-02-01', end: '2024-02-29' });
  assert.equal(classReportMonthRange('2026-12', '2026-11-13'), null);
});

test('monthly text presents attendance, total absences and missing meal reports separately', () => {
  const text = monthlyClassReportText('Tháng 11/2026', '7B1', 'Trần Thọ', {
    totalStudents: 38, avgPresent: 37, avgAbsent: 1, presentRate: 97.4,
    dayByDay: [{ date: '2026-11-02', present: 37, absent: 1 }, { date: '2026-11-03', present: 37, absent: 1 }],
  }, { totalBoarding: 28, totalMeals: 0, totalBreakfast: 0, totalLunch: 0, totalDinner: 0, reportedDays: 0 },
  [{ studentName: 'Học sinh A', absentCount: 2, reasons: ['Ốm'] }], [], []);
  assert.match(text, /Tổng số lượt vắng ghi nhận: 2/);
  assert.match(text, /02\/11\/2026/);
  assert.match(text, /Chưa có báo ăn đã gửi/);
  assert.match(text, /V\. ĐỀ XUẤT/);
});
