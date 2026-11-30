import type { Campus, ClassItem, MealPortionOverrides, Student } from '../types';
import { isStudentBoarding, matchClassReport } from '../utils/studentUtils';

export const MEALS = ['Sáng', 'Trưa', 'Tối'] as const;
export const MEAL_BUDGET = [8000, 19250, 19250] as const;

type MealQuantities = readonly [number, number, number];
type Ingredient = readonly [name: string, unit: string, price: number | null, quantities: MealQuantities];

const mondayMenu: Ingredient[] = [
  ['Rau, củ, quả', 'kg', 17000, [.070, .087, .085]],
  ['Cà chua', 'kg', 20000, [.015, 0, 0]],
  ['Trứng gà ta', 'quả', 4500, [0, 1, 0]],
  ['Thịt lợn mông, vai sấn', 'kg', 155000, [0, .082, .063]],
  ['Chả cá thì là', 'kg', 120000, [0, 0, .062]],
  ['Thịt lợn mông, vai xay', 'kg', 155000, [.040, 0, 0]],
  ['Đường', 'kg', 25000, [0, .004, 0]],
  ['Dầu ăn Cái Lân', 'lít', 65000, [.001, .002, .004]],
];

const tuesdayMenu: Ingredient[] = [
  ['Rau, củ, quả', 'kg', 17000, [0, .085, .084]],
  ['Mì tôm Kokomi', 'gói', 4000, [1, 0, 0]],
  ['Mọc bò viên', 'kg', 155000, [.026, 0, 0]],
  ['Đậu phụ', 'kg', 25000, [0, .073, 0]],
  ['Thịt lợn mông, vai sấn', 'kg', 155000, [0, .069, 0]],
  ['Thịt lợn mông, vai xay', 'kg', 155000, [0, 0, .046]],
  ['Trứng gà ta', 'quả', 4500, [0, 1, 0]],
  ['Thịt gà lai', 'kg', 110000, [0, 0, .093]],
  ['Dầu ăn Cái Lân', 'lít', 65000, [0, .007, .002]],
];

const fridayMenu: Ingredient[] = [
  ['Rau, củ, quả', 'kg', 17000, [.070, .087, 0]],
  ...mondayMenu.filter(([name]) => name === 'Cà chua' || name === 'Trứng gà ta' || name === 'Thịt lợn mông, vai xay' || name === 'Đường'),
  ['Thịt lợn mông, vai sấn', 'kg', 155000, [0, .082, 0]],
  ['Dầu ăn Cái Lân', 'lít', 65000, [.001, .002, 0]],
];

const menus = [[], mondayMenu, tuesdayMenu, mondayMenu, tuesdayMenu, fridayMenu, []];

export function boardingCountsByCampus(classes: ClassItem[], students: Student[], campuses: Campus[]) {
  const groups = new Map<string, { id: string; name: string; students: number }>();
  const campusNames = new Map(campuses.map(campus => [campus.id, campus.name]));
  const classGroups = new Map(classes.map(item => {
    const id = item.campus_id || '';
    if (!groups.has(id)) groups.set(id, { id, name: campusNames.get(id) || 'Chưa gán phân hiệu', students: 0 });
    return [item.id, groups.get(id)!];
  }));
  const seen = new Set<string>();
  for (const student of students) {
    if (!isStudentBoarding(student) || seen.has(student.id)) continue;
    const exactGroup = classGroups.get(student.class_id);
    const matches = exactGroup ? [] : classes.filter(item => matchClassReport(student.class_id, item));
    const group = exactGroup ?? (matches.length === 1 ? classGroups.get(matches[0].id) : undefined);
    if (!group) continue;
    seen.add(student.id);
    group.students++;
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

export function mealStandardForDay(day: number, overrides?: MealPortionOverrides, date?: string) {
  const serves = day >= 1 && day <= 5;
  const noodleDay = day === 2 || day === 4;
  const ingredients: Ingredient[] = [
    ['Muối i ốt', 'kg', 6000, [noodleDay ? 0 : .002, .0032, .0032]],
    ['Mì chính', 'kg', 65000, [noodleDay ? 0 : .0015, .002, .002]],
    ['Hành khô', 'kg', 50000, [noodleDay ? 0 : .002, .002, .002]],
    ['Nước rửa bát', 'lít', 35000, [.001, .0025, .0025]],
    ['Gạo tẻ (được cấp)', 'kg', null, [noodleDay ? 0 : .180, .180, .180]],
    ...(menus[day] || []),
  ];
  const customRows = new Map(Object.entries({ ...overrides?.[String(day)], ...(date ? overrides?.[date] : undefined) }));
  const defaultNames = new Set(ingredients.map(([name]) => name));
  for (const [name, custom] of customRows) {
    if (!defaultNames.has(name) && custom.unit && !custom.removed) {
      ingredients.push([name, custom.unit, 0, [0, 0, 0]]);
    }
  }
  return {
    budgets: MEAL_BUDGET.map((value, meal) => serves && !(day === 5 && meal === 2) ? value : 0),
    ingredients: serves ? ingredients.flatMap(([name, unit, price, quantities]) => {
      const custom = customRows.get(name);
      if (custom?.removed) return [];
      return [{
        name, unit: custom?.unit ?? unit,
        price: custom?.price === undefined ? price : custom.price,
        quantities: quantities.map((quantity, meal) =>
          day === 5 && meal === 2 ? 0 : custom?.quantities?.[meal] ?? quantity),
      }];
    }) : [],
  };
}


export function weeklyIngredientStandards(overrides?: MealPortionOverrides) {
  const ingredients = new Map<string, { name: string; unit: string; quantity: number }>();
  for (const day of [1, 2, 3, 4, 5]) {
    for (const { name, unit, quantities } of mealStandardForDay(day, overrides).ingredients) {
      const quantity = quantities.reduce((sum, value) => sum + value, 0);
      const key = JSON.stringify([name, unit]);
      const previous = ingredients.get(key)?.quantity ?? 0;
      ingredients.set(key, { name, unit, quantity: Math.round((previous + quantity) * 10000) / 10000 });
    }
  }
  return [...ingredients.values()];
}

export function weeklyOrderQuantity(quantityPerStudent: number, students: number, stock: number, extra: number) {
  const required = Math.round(quantityPerStudent * students * 10000) / 10000;
  return Math.round(Math.max(0, required + extra - stock) * 10000) / 10000;
}

export function kitchenIngredients(
  day: number,
  servings: { breakfast: number; lunch: number; dinner: number },
  overrides?: MealPortionOverrides,
  date?: string,
) {
  const standard = mealStandardForDay(day, overrides, date);
  const counts = [servings.breakfast, servings.lunch, servings.dinner];
  const missingMeals = MEALS.filter((_, meal) => counts[meal] > 0 &&
    !standard.ingredients.some(item => item.quantities[meal] > 0));
  const ingredients = standard.ingredients.flatMap(item => {
    const quantities = item.quantities.map((portion, meal) => portion * counts[meal]);
    const total = Math.round(quantities.reduce((sum, quantity) => sum + quantity, 0) * 10000) / 10000;
    return total > 0 ? [{ ...item, issuedByMeal: quantities, total,
      cost: item.price === null ? null : total * item.price }] : [];
  });
  return { ingredients, missingMeals };
}

export function parseMealDecimal(input: string): number | null {
  if (!/^\d*(?:[.,]\d*)?$/.test(input)) return null;
  const value = Number(input.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

export function monthlyMealStandard(month: string, overrides?: MealPortionOverrides) {
  const [year, monthNumber] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const ingredients = new Map<string, { name: string; unit: string; quantity: number; cost: number | null }>();
  let budget = 0;
  for (let day = 1; day <= days; day++) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const standard = mealStandardForDay(new Date(Date.UTC(year, monthNumber - 1, day)).getUTCDay(), overrides, date);
    budget += standard.budgets.reduce((sum, value) => sum + value, 0);
    for (const item of standard.ingredients) {
      const key = JSON.stringify([item.name, item.unit]);
      const quantity = item.quantities.reduce((sum, value) => sum + value, 0);
      const previous = ingredients.get(key);
      const cost = item.price === null ? previous?.cost ?? null : (previous?.cost ?? 0) + item.price * quantity;
      ingredients.set(key, { name: item.name, unit: item.unit, quantity: (previous?.quantity ?? 0) + quantity, cost });
    }
  }
  return { budget, ingredients: [...ingredients.values()] };
}
