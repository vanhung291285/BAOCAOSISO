import assert from 'node:assert/strict';
import test from 'node:test';
import { boardingCountsByCampus, mealStandardForDay, weeklyIngredientStandards, weeklyOrderQuantity } from '../src/services/mealStandards';
import type { Campus, ClassItem, Student } from '../src/types';

test('uses the published budget, Friday schedule and supplied rice quantities', () => {
  const monday = mealStandardForDay(1);
  assert.deepEqual(monday.budgets, [8000, 19250, 19250]);
  assert.deepEqual(monday.ingredients.find(row => row.name.startsWith('Gạo'))?.quantities, [.18, .18, .18]);
  assert.deepEqual(mealStandardForDay(2).ingredients.find(row => row.name.startsWith('Gạo'))?.quantities, [0, .18, .18]);
  const friday = mealStandardForDay(5);
  assert.equal(friday.budgets.reduce((sum, value) => sum + value, 0) * 32, 872000);
  assert.ok(friday.ingredients.every(row => row.quantities[2] === 0));
  assert.deepEqual(mealStandardForDay(6), { budgets: [0, 0, 0], ingredients: [] });
});

test('groups boarding students by their class campus and counts each student once', () => {
  const classes = [
    { id: 'a', class_name: '6A1', campus_id: 'main' },
    { id: 'b', class_name: '6A1', campus_id: 'branch' },
  ] as ClassItem[];
  const campuses = [{ id: 'main', name: 'Điểm chính' }, { id: 'branch', name: 'Suối Lư' }] as Campus[];
  function student(id: string, class_id: string, isBoarding: boolean): Student {
    return { id, class_id, full_name: id, isBoarding } as Student;
  }
  const students = [student('1', 'a', true), student('1', 'a', true), student('2', 'b', true),
    student('3', 'a', false), student('4', '6A1', true), student('5', 'outside', true)];
  assert.deepEqual(boardingCountsByCampus(classes, students, campuses).map(group => [group.id, group.students]), [
    ['main', 1], ['branch', 1],
  ]);
});

test('aggregates the weekly menu and applies stock and extra in ingredient units', () => {
  const articles = weeklyIngredientStandards();
  const eggs = articles.find(item => item.name === 'Trứng gà ta')!;
  assert.equal(eggs.quantity, 5);
  assert.equal(weeklyOrderQuantity(eggs.quantity, 440, 0, 30), 2230);
  assert.equal(weeklyOrderQuantity(2, 337, 4, 0), 670);
  assert.equal(weeklyOrderQuantity(2, 1, 4, 0), 0);
});
