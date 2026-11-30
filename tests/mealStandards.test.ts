import assert from 'node:assert/strict';
import test from 'node:test';
import { boardingCountsByCampus, kitchenIngredients, mealStandardForDay, monthlyMealStandard, parseMealDecimal, weeklyIngredientStandards, weeklyOrderQuantity } from '../src/services/mealStandards';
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

test('applies saved portions and price for one weekday and updates the weekly order', () => {
  const changes = { '1': { 'Trứng gà ta': { quantities: [0, 2, 0], price: 5000 } } };
  const egg = mealStandardForDay(1, changes).ingredients.find(row => row.name === 'Trứng gà ta')!;
  assert.equal(egg.quantities[1] * egg.price! * 32, 320000);
  assert.equal(mealStandardForDay(3, changes).ingredients.find(row => row.name === egg.name)?.quantities[1], 1);
  assert.equal(weeklyIngredientStandards(changes).find(row => row.name === egg.name)?.quantity, 6);
  assert.equal(mealStandardForDay(5, { '5': { [egg.name]: { quantities: [0, 1, 10] } } })
    .ingredients.find(row => row.name === egg.name)?.quantities[2], 0);
});

test('kitchen issue multiplies each portion by the reported meal count', () => {
  const meals = { breakfast: 100, lunch: 80, dinner: 0 };
  const result = kitchenIngredients(1, meals);
  const vegetables = result.ingredients.find(row => row.name === 'Rau, củ, quả')!;
  assert.equal(vegetables.total, 13.96);
  assert.equal(vegetables.issuedByMeal[2], 0);
  assert.equal(vegetables.cost, 237320);
  assert.equal(result.ingredients.find(row => row.name.startsWith('Gạo'))?.cost, null);
  assert.deepEqual(kitchenIngredients(5, { ...meals, dinner: 12 }).missingMeals, ['Tối']);
  assert.deepEqual(kitchenIngredients(6, meals).missingMeals, ['Sáng', 'Trưa']);
});

test('adds and removes ingredients for one weekday and keeps unlike units separate', () => {
  const updates = {
    '1': { 'Trứng gà ta': { removed: true }, 'Sữa': { unit: 'hộp', price: 6000, quantities: [1, 0, 0] } },
    '3': { 'Sữa': { unit: 'lít', price: 25000, quantities: [0.2, 0, 0] } },
  };
  const { ingredients } = kitchenIngredients(1, { breakfast: 30, lunch: 30, dinner: 30 }, updates);
  assert.equal(ingredients.some(row => row.name === 'Trứng gà ta'), false);
  assert.equal(ingredients.find(row => row.name === 'Sữa')?.cost, 180000);
  assert.equal(mealStandardForDay(3, updates).ingredients.some(row => row.name === 'Trứng gà ta'), true);
  const weekly = weeklyIngredientStandards(updates);
  assert.equal(weekly.find(row => row.name === 'Trứng gà ta')?.quantity, 4);
  assert.deepEqual(weekly.filter(row => row.name === 'Sữa').map(row => row.unit), ['hộp', 'lít']);
});

test('uses the dated menu for daily kitchen reports without changing the weekly template', () => {
  const overrides = {
    '1': { 'Trứng gà ta': { quantities: [0, 2, 0] } },
    '2026-11-30': { 'Trứng gà ta': { removed: true }, 'Sữa': { unit: 'hộp', price: 5000, quantities: [1, 0, 0] } },
  };
  const meals = { breakfast: 17, lunch: 22, dinner: 0 };
  const daily = kitchenIngredients(1, meals, overrides, '2026-11-30').ingredients;
  assert.equal(daily.some(row => row.name === 'Trứng gà ta'), false);
  assert.equal(daily.find(row => row.name === 'Sữa')?.cost, 85000);
  const following = kitchenIngredients(1, meals, overrides, '2026-12-07').ingredients;
  assert.equal(following.find(row => row.name === 'Trứng gà ta')?.total, 44);
  assert.equal(weeklyIngredientStandards(overrides).some(row => row.name === 'Sữa'), false);
});

test('accepts decimal commas while typing and calculates month totals from daily menus', () => {
  assert.equal(parseMealDecimal('0,'), 0);
  assert.equal(parseMealDecimal('0,0032'), .0032);
  assert.equal(parseMealDecimal('0.0032'), .0032);
  assert.equal(parseMealDecimal('0,0,32'), null);
  const month = monthlyMealStandard('2026-11');
  assert.equal(month.budget, 899500);
  assert.ok(Math.abs(month.ingredients.find(item => item.name === 'Muối i ốt')!.cost! - 885.6) < 0.00001);
  assert.ok(Math.abs(month.ingredients.reduce((sum, item) => sum + (item.cost ?? 0), 0) - 900149.1) < 0.00001);
});
