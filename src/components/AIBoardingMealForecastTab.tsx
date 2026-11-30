import type { MealPortionOverride, MealPortionOverrides } from '../types';
import { boardingCountsByCampus, kitchenIngredients, mealStandardForDay, monthlyMealStandard, parseMealDecimal, weeklyIngredientStandards, weeklyOrderQuantity, MEALS } from '../services/mealStandards';
import {plannedMeals} from '../services/mealPlanning';
import {StorageService, subscribeRealtime} from '../services/storage';
import {getSupabaseClient} from '../services/supabase';
import {getTodayDateStr,addDaysToDateStr,formatDateVN} from '../utils/schoolWeeks';
import {matchClassReport} from '../utils/studentUtils';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSchool } from '../contexts/SchoolContext';
import { useAuth } from '../contexts/AuthContext';
import {
  Sparkles,
  Utensils,
  Calendar,
  RefreshCw,
  AlertTriangle,
  FileSpreadsheet,
  Coffee,
  Sun,
  Moon,
} from 'lucide-react';
import * as XLSX from 'xlsx';

interface MealDayForecast {
  date: string;
  dayOfWeek: string;
  predictedBreakfast: number;
  predictedLunch: number;
  predictedDinner: number;
  notes: string;
}

interface MealForecastData {
  dailyForecasts: MealDayForecast[];
  campusMeals: Array<{ date: string; campusId: string; campusName: string;
    servings: ReturnType<typeof plannedMeals> }>;
}

function DecimalCell({ value, onValue, label, disabled, moneyInput = false }: {
  value: number; onValue: (value: number) => void; label: string; disabled?: boolean; moneyInput?: boolean;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const formatted = value.toLocaleString('vi-VN', {
    useGrouping: false, minimumFractionDigits: moneyInput || value === 0 ? 0 : 4, maximumFractionDigits: 8,
  });
  return <input type="text" inputMode="decimal" value={typed ?? formatted} disabled={disabled}
    aria-label={label} className="w-24 rounded border border-slate-300 px-2 py-1"
    onBlur={() => setTyped(null)}
    onChange={event => {
      const raw = event.target.value;
      if (!/^\d*(?:[.,]\d*)?$/.test(raw)) return;
      setTyped(raw);
      const parsed = parseMealDecimal(raw);
      if (parsed !== null) onValue(parsed);
    }} />;
}

export const AIBoardingMealForecastTab: React.FC = () => {
  const { settings, activeYear, students, classes, campuses, updateSettings } = useSchool();
  const { currentUser, isBGH, isAdmin } = useAuth();

  const [isLoading, setIsLoading] = useState(false);
  const [forecastData, setForecastData] = useState<MealForecastData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [today, setToday] = useState(getTodayDateStr);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const issueDate = selectedDate ?? today;
  useEffect(() => {
    const updateToday = () => setToday(getTodayDateStr());
    const timer = window.setInterval(updateToday, 15000);
    window.addEventListener('focus', updateToday);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', updateToday);
    };
  }, []);
  const menuDay = new Date(`${issueDate}T12:00:00+07:00`).getUTCDay();
  const [issueCampus, setIssueCampus] = useState('');
  const requestVersion = useRef(0);
  const [orderAdjustments, setOrderAdjustments] = useState<Record<string, { stock: number; extra: number }>>({});
  const [campusId, setCampusId] = useState<string | null>(null);

  const scope=useMemo(()=>classes.filter(c=>c.active&&(!activeYear||c.school_year_id===activeYear.id)&&
    (currentUser?.role!=='GVCN'||c.homeroom_teacher_id===currentUser.id||!!currentUser.assigned_class_id&&matchClassReport(currentUser.assigned_class_id,c))),[classes,activeYear?.id,currentUser?.id,currentUser?.role,currentUser?.assigned_class_id]);
  const campusCounts = useMemo(() => boardingCountsByCampus(scope, students, campuses), [scope, students, campuses]);
  const totalBoardingStudents = campusCounts.reduce((sum, campus) => sum + campus.students, 0);
  const [draft, setDraft] = useState<MealPortionOverrides | null>(null);
  const [savingStandards, setSavingStandards] = useState(false);
  const [standardMessage, setStandardMessage] = useState('');
  const [newIngredientName, setNewIngredientName] = useState('');
  const [newIngredientUnit, setNewIngredientUnit] = useState('kg');
  const canEditStandards = isAdmin || isBGH;
  const savedOverrides = settings?.meal_portion_overrides;
  const overrides = { ...savedOverrides, ...Object.fromEntries(Object.entries(draft ?? {}).map(([day, rows]) =>
    [day, { ...savedOverrides?.[day], ...rows }])) };
  const standard = mealStandardForDay(menuDay, overrides, issueDate);
  const stageIngredient = (name: string, change: MealPortionOverride) => {
    if (!canEditStandards || savingStandards) return;
    setStandardMessage('');
    setDraft(previous => ({
      ...previous,
      [issueDate]: { ...previous?.[issueDate], [name]: change },
    }));
  };
  const editRow = (row: typeof standard.ingredients[number], change: MealPortionOverride) => {
    stageIngredient(row.name, { unit: row.unit, quantities: row.quantities, price: row.price, ...change });
  };
  const addIngredient = () => {
    const name = newIngredientName.trim();
    const unit = newIngredientUnit.trim();
    if (!name || !unit || !standard.budgets.some(Boolean)) return;
    if (standard.ingredients.some(row => row.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'))) {
      setStandardMessage('Tên hàng đã có trong thực đơn ngày này. Bạn có thể sửa định lượng ở dòng hiện có.');
      return;
    }
    stageIngredient(name, { unit, quantities: [0, 0, 0], price: 0 });
    setNewIngredientName('');
  };
  const saveStandards = async () => {
    if ((!isAdmin && !isBGH) || !draft || savingStandards) return;
    setSavingStandards(true);
    setStandardMessage('');
    try {
      await updateSettings({ meal_portion_overrides: overrides });
      setDraft(null);
      setStandardMessage('Đã lưu định mức khẩu phần và đơn giá.');
    } catch (error) {
      setStandardMessage(error instanceof Error ? error.message : 'Không lưu được định mức.');
    } finally {
      setSavingStandards(false);
    }
  };
  const menuLabel = formatDateVN(issueDate);
  const selectedCampus = campusCounts.find(campus => campus.id === campusId);
  const reportedCampuses = (forecastData?.campusMeals ?? []).filter(entry => entry.date === issueDate);
  const dayTotals = reportedCampuses.map(({ campusId, campusName, servings }) => ({
    id: campusId, name: campusName, students: servings.boardingStudents,
    counts: [servings.breakfast, servings.lunch, servings.dinner], notes: servings.notes,
  }));
  const planningCounts = dayTotals.filter(campus => !selectedCampus || campus.id === selectedCampus.id)
    .reduce((total, campus) => total.map((count, index) => count + campus.counts[index]), [0, 0, 0]);
  const ingredientRows = standard.ingredients.map(item => {
    const quantity = item.quantities.reduce((sum, value) => sum + value, 0);
    const totalQuantity = item.quantities.reduce((sum, value, meal) => sum + value * planningCounts[meal], 0);
    return { ...item, perStudent: item.price === null ? null : quantity * item.price,
      totalQuantity, cost: item.price === null ? null : totalQuantity * item.price };
  });
  const foodPerMeal = MEALS.map((_, meal) => ingredientRows.reduce(
    (sum, row) => sum + row.quantities[meal] * (row.price ?? 0), 0,
  ));
  const foodPerStudent = foodPerMeal.reduce((sum, amount) => sum + amount, 0);
  const foodCost = (counts: number[]) => foodPerMeal.reduce((sum, price, meal) => sum + price * counts[meal], 0);
  const money = (amount: number) => amount.toLocaleString('vi-VN', { maximumFractionDigits: 0 });
  const thousands = (amount: number) => (amount / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
  const month = issueDate.slice(0, 7);
  const monthly = monthlyMealStandard(month, overrides);
  const monthlyCost = monthly.ingredients.reduce((sum, row) => sum + (row.cost ?? 0), 0);
  const quantityText = (quantity: number) => quantity.toLocaleString('vi-VN', { maximumFractionDigits: 4 });
  const weeklyOrders = weeklyIngredientStandards(overrides).map(item => {
    const groups = campusCounts.map(campus => {
      const key = JSON.stringify([campus.id, item.name, item.unit]);
      const adjustment = orderAdjustments[key] ?? { stock: 0, extra: 0 };
      return { ...campus, ...adjustment, key,
        order: weeklyOrderQuantity(item.quantity, campus.students, adjustment.stock, adjustment.extra) };
    });
    return { ...item, groups, total: groups.reduce((sum, group) => sum + group.order, 0) };
  });
  const adjustOrder = (key: string, field: 'stock' | 'extra', value: number) => {
    setOrderAdjustments(previous => ({
      ...previous,
      [key]: { stock: 0, extra: 0, ...previous[key], [field]: Number.isFinite(value) ? Math.max(0, value) : 0 },
    }));
  };
  const upcomingDays=useMemo(()=>Array.from({length:7},(_,i)=>{
    const date=addDaysToDateStr(today,i);
    const dayIndex=new Date(`${date}T12:00:00+07:00`).getUTCDay();
    return {date,dayOfWeek:['Chủ nhật','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7'][dayIndex]};
  }),[today]);
  const fetchForecast=async()=>{
    const version = ++requestVersion.current;
    setIsLoading(true);setError(null);setForecastData(null);
    try {
      const client=getSupabaseClient();
      if(!client) throw new Error('Chưa kết nối máy chủ; chưa thể đối chiếu đăng ký suất ăn.');
      const offDays=await StorageService.getOffDays();
      const reports=[];
      const dates = [...new Set([...upcomingDays.map(day => day.date), issueDate])];
      if(scope.length) {
        for(let offset=0;;offset+=500) {
          const {data,error}=await client.from('boarding_reports').select('class_id,date,status,total_boarding_students,breakfast_count,lunch_count,dinner_count,updated_at')
            .in('date', dates).in('class_id',scope.map(c=>c.id)).order('id').range(offset,offset+499);
          if(error) throw new Error('Không tải được đăng ký suất ăn. Vui lòng thử lại.');
          reports.push(...(data||[]));if((data?.length||0)<500)break;
        }
      }
      const dailyForecasts=upcomingDays.map(d=>{
        const p=plannedMeals(d.date,scope,reports,settings||{},offDays);
        return {...d,predictedBreakfast:p.breakfast,predictedLunch:p.lunch,predictedDinner:p.dinner,notes:p.notes};
      });
      const campusMeals = dates.flatMap(date => campusCounts.map(campus => ({
        date, campusId: campus.id, campusName: campus.name,
        servings: plannedMeals(date, scope.filter(item => (item.campus_id || '') === campus.id), reports, settings || {}, offDays),
      })));
      if (version === requestVersion.current) setForecastData({ dailyForecasts, campusMeals });
    } catch (error) {
      if (version === requestVersion.current) setError(error instanceof Error ? error.message : 'Không tải được dữ liệu suất ăn.');
    } finally {
      if (version === requestVersion.current) setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchForecast();
    let refreshTimer: ReturnType<typeof setTimeout>;
    const unsubscribe = subscribeRealtime(event => {
      if (event?.table !== 'boarding_reports') return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => void fetchForecast(), 400);
    });
    return () => {
      requestVersion.current++;
      clearTimeout(refreshTimer);
      unsubscribe();
    };
  }, [scope, campuses, settings, upcomingDays, issueDate]);

  const kitchenDays = (forecastData?.campusMeals ?? []).map(entry => {
    const day = new Date(`${entry.date}T12:00:00+07:00`).getUTCDay();
    // Kitchen quantities use the saved configuration, including on exported sheets.
    return { ...entry, ...kitchenIngredients(day, entry.servings, savedOverrides, entry.date) };
  });
  const visibleKitchenDays = kitchenDays.filter(day => day.date === issueDate &&
    (!issueCampus || issueCampus === `campus:${day.campusId}`));
  const kitchenStatus = (day: typeof kitchenDays[number]) => {
    const { open, submitted, notes } = day.servings;
    if (day.missingMeals.length) return `Thiếu định mức bữa ${day.missingMeals.join(', ')}. ${notes}`;
    if (submitted < open) return `Tạm tính · ${notes}`;
    return notes;
  };

  // Export to Excel
  const handleExportExcel = () => {


    // Sheet 1: Suất ăn dự báo
    const forecastRows = (forecastData?.dailyForecasts ?? []).map((d) => ({
      'Ngày': d.date,
      'Thứ': d.dayOfWeek,
      'Bữa sáng (Suất)': d.predictedBreakfast,
      'Bữa trưa (Suất)': d.predictedLunch,
      'Bữa tối (Suất)': d.predictedDinner,
      'Tổng suất trong ngày': d.predictedBreakfast + d.predictedLunch + d.predictedDinner,
      'Trạng thái đối chiếu': d.notes,
      'Ghi chú': d.notes,
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(forecastRows), 'Dang_ky_suat_an');
    const budgets = dayTotals.map(campus => ({
      'Ngày': issueDate, 'Phân hiệu': campus.name, 'HS bán trú đã báo': campus.students,
      'Suất sáng': campus.counts[0], 'Suất trưa': campus.counts[1], 'Suất tối': campus.counts[2],
      'Định mức theo suất đã báo (nghìn đồng)': campus.counts.reduce((sum, count, meal) => sum + count * standard.budgets[meal], 0) / 1000,
      'Tổng tiền thực phẩm (nghìn đồng)': foodCost(campus.counts) / 1000, 'Trạng thái': campus.notes,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(budgets), 'Dinh_muc_phan_hieu');
    const orderingRows = weeklyOrders.map(item => ({
      'Tên hàng': item.name, 'ĐVT': item.unit, 'Định lượng/HS/tuần': item.quantity,
      ...Object.fromEntries(item.groups.flatMap(group => {
        const prefix = group.id ? `${group.name} [${group.id}]` : group.name;
        return [[`${prefix} - HS`, group.students], [`${prefix} - Tồn`, group.stock],
          [`${prefix} - Gọi thêm`, group.extra], [`${prefix} - Số lượng gọi`, group.order]];
      })),
      'Tổng toàn trường': Math.round(item.total * 10000) / 10000,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(orderingRows), 'Goi_thuc_pham_tuan');
    const kitchenRows = visibleKitchenDays.flatMap(day => {
      const header = { 'Ngày': day.date, 'Phân hiệu': day.campusName,
        'HS bán trú đã báo': day.servings.boardingStudents, 'Lớp đã báo': day.servings.submitted, 'Lớp cần báo': day.servings.open,
        'Suất sáng': day.servings.breakfast, 'Suất trưa': day.servings.lunch, 'Suất tối': day.servings.dinner,
        'Trạng thái': kitchenStatus(day) };
      if (!day.ingredients.length) return [{ ...header, 'Tên hàng': '' }];
      return day.ingredients.map(item => ({ ...header, 'Tên hàng': item.name, 'ĐVT': item.unit,
        'Định mức sáng/HS': item.quantities[0], 'Định mức trưa/HS': item.quantities[1], 'Định mức tối/HS': item.quantities[2],
        'Lượng sáng': item.issuedByMeal[0], 'Lượng trưa': item.issuedByMeal[1], 'Lượng tối': item.issuedByMeal[2],
        'Tổng lượng': item.total, 'Đơn giá (nghìn đồng)': item.price === null ? 'Được cấp' : item.price / 1000, 'Thành tiền (nghìn đồng)': item.cost === null ? '' : item.cost / 1000 }));
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kitchenRows), 'Nha_bep_theo_bao_an');
    const monthlyRows = monthly.ingredients.map(row => ({
      'Tháng': month, 'Tên hàng': row.name, 'ĐVT': row.unit, 'Lượng/HS/tháng': row.quantity,
      'Tiền/HS/tháng (nghìn đồng)': row.cost === null ? 'Được cấp' : row.cost / 1000,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthlyRows), 'Dinh_muc_thang_mot_HS');
    XLSX.writeFile(wb, `Du_Bao_Ban_Tru_AI_${activeYear?.name || '2026-2027'}.xlsx`);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-amber-900 via-orange-950 to-amber-950 text-white rounded-3xl p-6 sm:p-7 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-amber-400 text-slate-950 shadow-sm">
                <Sparkles className="w-3.5 h-3.5 text-slate-950 animate-pulse" />
                KẾ HOẠCH SUẤT ĂN BÁN TRÚ
              </span>
              <span className="text-xs font-bold text-amber-200">
                Quy mô: <strong>{totalBoardingStudents} học sinh bán trú</strong>
              </span>
            </div>

            <h2 className="text-lg sm:text-2xl font-black uppercase tracking-tight">
              KẾ HOẠCH SUẤT ĂN & DỰ TRÙ NGUYÊN LIỆU NHÀ BẾP
            </h2>

            <p className="text-xs sm:text-sm text-amber-100/90 leading-relaxed font-normal">
              Tổng hợp đăng ký báo ăn đã nộp, đối chiếu lịch ăn từng ngày. Ngày nghỉ không tự phát sinh suất ăn; ngày chưa có đăng ký được ghi rõ, không coi sĩ số là số học sinh ăn.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!dayTotals.length || !!draft || isLoading}
              title={draft ? 'Lưu hoặc bỏ thay đổi định mức trước khi xuất Excel' : undefined}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition-all border border-white/20 shadow-sm cursor-pointer disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              <span>Xuất Phiếu Dự Trù Excel</span>
            </button>

            <button
              type="button"
              onClick={fetchForecast}
              disabled={isLoading}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black transition-all shadow-md cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Đối chiếu đăng ký</span>
            </button>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="bg-white rounded-2xl p-12 text-center border border-slate-200 shadow-xs space-y-3">
          <Utensils className="w-10 h-10 text-amber-600 animate-bounce mx-auto" />
          <div className="text-sm font-bold text-slate-900">Đang đối chiếu lịch ăn và đăng ký trên máy chủ…</div>
          <div className="text-xs text-slate-500 max-w-md mx-auto">
            Đang tổng hợp đăng ký đã nộp, lịch ăn và ngày nghỉ. Đây là dự trù theo dữ liệu đăng ký, không phải dự báo AI.
          </div>
        </div>
      ) : error ? (
        <div className="bg-rose-50 rounded-2xl p-6 border border-rose-200 text-rose-800 text-xs space-y-2">
          <div className="font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <span>Lỗi dự báo suất ăn:</span>
          </div>
          <div>{error}</div>
          <button
            type="button"
            onClick={fetchForecast}
            className="px-3 py-1.5 bg-rose-600 text-white font-bold rounded-lg cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      ) : forecastData ? (
        <div className="space-y-5">
          {/* 7-Day Forecast Cards */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase text-slate-900 tracking-wider flex items-center gap-2">
                <Calendar className="w-4 h-4 text-amber-600" />
                <span>ĐĂNG KÝ SUẤT ĂN 7 NGÀY TỚI (SÁNG - TRƯA - TỐI)</span>
              </h3>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                Nguồn: đăng ký trên máy chủ
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
              {forecastData.dailyForecasts.map((d, idx) => {
                const totalDay = d.predictedBreakfast + d.predictedLunch + d.predictedDinner;
                const isSpecial = d.dayOfWeek.includes('Thứ 2') || d.dayOfWeek.includes('Thứ 6');

                return (
                  <div
                    key={idx}
                    className={`bg-white rounded-2xl p-3.5 border transition-all hover:shadow-md flex flex-col justify-between ${
                      isSpecial ? 'border-amber-300 ring-2 ring-amber-300/20' : 'border-slate-200'
                    }`}
                  >
                    <div>
                      {/* Header of day card */}
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div>
                          <div className="font-extrabold text-xs text-slate-900">{d.dayOfWeek}</div>
                          <div className="text-[10px] text-slate-400 font-medium">{d.date}</div>
                        </div>
                        <span className="text-xs font-black text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md">
                          {totalDay} suất
                        </span>
                      </div>

                      {/* 3 Meals Breakdown */}
                      <div className="py-2.5 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-slate-600 text-[11px]">
                            <Coffee className="w-3 h-3 text-amber-500" />
                            Sáng:
                          </span>
                          <strong className="font-bold text-slate-900">{d.predictedBreakfast}</strong>
                        </div>

                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-slate-600 text-[11px]">
                            <Sun className="w-3 h-3 text-orange-500" />
                            Trưa:
                          </span>
                          <strong className="font-bold text-slate-900">{d.predictedLunch}</strong>
                        </div>

                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-slate-600 text-[11px]">
                            <Moon className="w-3 h-3 text-indigo-500" />
                            Tối:
                          </span>
                          <strong className="font-bold text-slate-900">{d.predictedDinner}</strong>
                        </div>
                      </div>
                    </div>

                    {/* Note pill */}
                    <div className="pt-2 border-t border-slate-100 text-[10px] text-slate-500 leading-tight italic">
                      {d.notes}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      ) : null}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-black text-slate-900">Dự trù xuất thực phẩm theo báo ăn GVCN</h3>
            <p className="text-sm text-slate-600">Lượng xuất từng bữa = suất đã báo × định mức khẩu phần đã lưu cho ngày đó.</p>
          </div>
          <div className="flex flex-wrap gap-3 text-sm">
            <label>Ngày <input type="date" className="rounded-lg border border-slate-300 p-2" value={issueDate}
              onChange={event => { if (event.target.value) setSelectedDate(event.target.value); }} />
            </label>
            <button type="button" onClick={() => setSelectedDate(null)}
              className="rounded-lg border border-slate-300 px-3 py-2">Hôm nay</button>
            <label>Phân hiệu <select className="rounded-lg border border-slate-300 p-2" value={issueCampus}
              onChange={event => setIssueCampus(event.target.value)}>
              <option value="">Tất cả phân hiệu</option>
              {campusCounts.map(campus => <option key={campus.id} value={`campus:${campus.id}`}>{campus.name}</option>)}
            </select></label>
          </div>
        </div>
        {isLoading && <p className="text-sm text-slate-600">Đang đối chiếu báo ăn…</p>}
        {!isLoading && !visibleKitchenDays.length && <p className="text-sm text-slate-600">
          {error ? 'Chưa tải được báo ăn để tính lượng xuất.' : 'Chưa có phân hiệu trong phạm vi đã chọn.'}
        </p>}
        {visibleKitchenDays.map(day => <div key={day.campusId} className="rounded-xl border border-slate-200 p-3">
          <h4 className="text-sm font-bold">{day.campusName} · {money(day.servings.boardingStudents)} HS bán trú đã báo · Sáng {money(day.servings.breakfast)} · Trưa {money(day.servings.lunch)} · Tối {money(day.servings.dinner)} suất</h4>
          <p className={day.servings.submitted < day.servings.open || day.missingMeals.length ? 'text-sm text-amber-800' : 'text-sm text-slate-600'}>
            {kitchenStatus(day)}
          </p>
          {!!day.ingredients.length && <div className="mt-2 overflow-x-auto">
            <table className="w-full whitespace-nowrap text-sm">
              <thead className="bg-slate-100 text-left"><tr>
                {['Tên hàng', 'ĐVT', ...MEALS, 'Tổng lượng xuất', 'Đơn giá (nghìn đ)', 'Thành tiền (nghìn đ)']
                  .map(label => <th key={label} className="px-3 py-2">{label}</th>)}
              </tr></thead>
              <tbody>{day.ingredients.map(item => <tr key={item.name} className="border-b border-slate-100">
                <th scope="row" className="px-3 py-2 text-left">{item.name}</th><td className="px-3 py-2">{item.unit}</td>
                {item.issuedByMeal.map((amount, meal) => <td key={meal} className="px-3 py-2">{quantityText(amount)}</td>)}
                <td className="px-3 py-2 font-bold">{quantityText(item.total)}</td>
                <td className="px-3 py-2">{item.price === null ? 'Được cấp' : thousands(item.price)}</td>
                <td className="px-3 py-2">{item.cost === null ? '–' : thousands(item.cost)}</td>
              </tr>)}</tbody>
              <tfoot className="bg-emerald-50 font-bold"><tr>
                <th colSpan={7} scope="row" className="px-3 py-2 text-left">Tổng tiền dự trù</th>
                <td className="px-3 py-2">{thousands(day.ingredients.reduce((total, item) => total + (item.cost ?? 0), 0))}</td>
              </tr></tfoot>
            </table>
          </div>}
        </div>)}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900">Định mức bữa ăn theo phân hiệu</h3>
            <p className="text-sm text-slate-600">
              Ngày {menuLabel} · Mức khoán chuẩn/HS: sáng {thousands(standard.budgets[0])}, trưa {thousands(standard.budgets[1])}, tối {thousands(standard.budgets[2])} nghìn đồng.
            </p>
          </div>
          <label className="text-sm font-semibold">Ngày định mức
            <input type="date" className="ml-2 rounded-lg border border-slate-300 p-2" value={issueDate}
              onChange={event => { if (event.target.value) setSelectedDate(event.target.value); }} />
          </label>
        </div>
        <p className="text-sm text-slate-600">Số liệu theo báo ăn GVCN ngày {menuLabel}. Định mức chỉnh và lưu chỉ áp dụng cho ngày đã chọn.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm whitespace-nowrap">
            <thead className="bg-slate-100 text-left"><tr>
              {['Phân hiệu', 'HS bán trú đã báo', ...MEALS.map(meal => `Suất ${meal.toLowerCase()}`),
                'Định mức theo suất (nghìn đ)', 'Tổng tiền thực phẩm (nghìn đ)', 'Trạng thái'].map(label =>
                <th key={label} className="px-3 py-2">{label}</th>)}
            </tr></thead>
            <tbody>
              {dayTotals.map(campus =>
                <tr key={campus.id} className="border-b border-slate-100">
                  <th scope="row" className="px-3 py-2 text-left">{campus.name}</th>
                  <td className="px-3 py-2">{money(campus.students)}</td>
                  {campus.counts.map((count, meal) => <td key={meal} className="px-3 py-2">{money(count)}</td>)}
                  <td className="px-3 py-2">{thousands(campus.counts.reduce((sum, count, meal) => sum + count * standard.budgets[meal], 0))}</td>
                  <td className="px-3 py-2 font-bold">{thousands(foodCost(campus.counts))}</td>
                  <td className="px-3 py-2 whitespace-normal">{campus.notes}</td>
                </tr>)}
            </tbody>
          </table>
        </div>
        <details open className="space-y-3">
          <summary className="cursor-pointer text-sm font-bold">Cấu hình khẩu phần và đơn giá</summary>
          {(isAdmin || isBGH) && <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!draft || savingStandards} onClick={() => void saveStandards()}
              className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
              {savingStandards ? 'Đang lưu…' : 'Lưu định mức'}
            </button>
            {draft && <button type="button" disabled={savingStandards}
              onClick={() => { setDraft(null); setStandardMessage(''); }} className="px-2 py-2 text-sm underline">Bỏ thay đổi</button>}
            {standardMessage && <span role="status" className="text-sm">{standardMessage}</span>}
          </div>}
          {canEditStandards && standard.budgets.some(Boolean) && (
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 pb-3">
              <label className="text-sm">Tên nguyên liệu
                <input type="text" value={newIngredientName} maxLength={100} onChange={event => setNewIngredientName(event.target.value)}
                  disabled={savingStandards} className="ml-2 rounded-lg border border-slate-300 p-2" />
              </label>
              <label className="text-sm">Đơn vị tính
                <input type="text" value={newIngredientUnit} maxLength={20} onChange={event => setNewIngredientUnit(event.target.value)}
                  disabled={savingStandards} className="ml-2 w-24 rounded-lg border border-slate-300 p-2" />
              </label>
              <button type="button" onClick={addIngredient}
                disabled={savingStandards || !newIngredientName.trim() || !newIngredientUnit.trim()}
                className="rounded-lg border border-emerald-700 px-3 py-2 text-sm font-bold text-emerald-800 disabled:opacity-50">
                Thêm nguyên liệu
              </button>
            </div>
          )}
          <label className="text-sm">Phạm vi
            <select className="ml-2 rounded-lg border border-slate-300 p-2" value={selectedCampus ? `campus:${selectedCampus.id}` : 'all'}
              onChange={event => setCampusId(event.target.value === 'all' ? null : event.target.value.slice(7))}>
              <option value="all">Tất cả phân hiệu</option>
              {campusCounts.map(campus => <option key={campus.id} value={`campus:${campus.id}`}>{campus.name}</option>)}
            </select>
          </label>
          {ingredientRows.length ? <div className="overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead className="bg-slate-100 text-left"><tr>
                {['Nguyên liệu', 'ĐVT', 'Sáng/HS', 'Trưa/HS', 'Tối/HS', 'Đơn giá (nghìn đ)', 'Sáng (nghìn đ/HS)', 'Trưa (nghìn đ/HS)', 'Tối (nghìn đ/HS)', 'Cộng (nghìn đ/HS)', 'Tổng lượng', 'Thành tiền (nghìn đ)'].map(label =>
                  <th key={label} className="px-3 py-2">{label}</th>)}
                {canEditStandards && <th className="px-3 py-2">Thao tác</th>}
              </tr></thead>
              <tbody>{ingredientRows.map(row => <tr key={JSON.stringify([issueDate, row.name])} className="border-b border-slate-100">
                <th scope="row" className="px-3 py-2 text-left">{row.name}</th><td className="px-3 py-2">{row.unit}</td>
                {row.quantities.map((quantity, meal) => <td key={meal} className="px-3 py-2">
                  {(isAdmin || isBGH) && standard.budgets[meal] > 0
                    ? <DecimalCell value={quantity} disabled={savingStandards} label={`${MEALS[meal]}/HS · ${row.name}`}
                        onValue={value => editRow(row, { quantities: row.quantities.map((old, index) => index === meal ? value : old) })} />
                    : quantity ? quantityText(quantity) : '–'}
                </td>)}
                <td className="px-3 py-2">{row.price === null ? 'Được cấp' : (isAdmin || isBGH)
                  ? <DecimalCell value={row.price / 1000} disabled={savingStandards} moneyInput
                      label={`Đơn giá (nghìn đồng) · ${row.name}`}
                      onValue={value => editRow(row, { price: Math.round(value * 1000) })} />
                  : thousands(row.price)}</td>
                {row.quantities.map((quantity, meal) => <td key={meal} className="px-3 py-2">
                  {row.price === null ? '–' : thousands(quantity * row.price)}
                </td>)}
                <td className="px-3 py-2">{row.perStudent === null ? '–' : thousands(row.perStudent)}</td>
                <td className="px-3 py-2">{quantityText(row.totalQuantity)}</td>
                <td className="px-3 py-2">{row.cost === null ? '–' : thousands(row.cost)}</td>
                {canEditStandards && <td className="px-3 py-2">
                  <button type="button" disabled={savingStandards} onClick={() => stageIngredient(row.name, { removed: true })}
                    aria-label={`Xóa nguyên liệu ${row.name}`} className="rounded border border-red-200 px-2 py-1 text-red-700">
                    Xóa
                  </button>
                </td>}
              </tr>)}</tbody>
              <tfoot className="bg-emerald-50 font-bold"><tr>
                <th scope="row" colSpan={6} className="px-3 py-2 text-left">Tổng tiền thực phẩm</th>
                {foodPerMeal.map((value, meal) => <td key={meal} className="px-3 py-2">{thousands(value)}</td>)}
                <td className="px-3 py-2">{thousands(foodPerStudent)}</td><td />
                <td className="px-3 py-2">{thousands(foodCost(planningCounts))}</td>
                {canEditStandards && <td />}
              </tr></tfoot>
            </table>
          </div> : <p className="text-sm text-slate-600">{standard.budgets.some(Boolean) ? 'Thực đơn ngày này chưa có nguyên liệu.' : 'Không tổ chức ăn theo thực đơn mẫu.'}</p>}
          <p className="text-xs text-slate-600">Tiền nguyên liệu = tổng lượng từng bữa theo số suất GVCN đã báo × đơn giá. Tổng này có thể khác định mức tiền bữa ăn. Gạo được cấp chỉ tính khối lượng.</p>
        </details>
      </section>
      <details className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <summary className="cursor-pointer font-black">Tổng định mức tháng {month.slice(5)}/{month.slice(0, 4)} cho 1 học sinh</summary>
        <p className="text-sm text-slate-600">
          Cộng từng ngày theo thực đơn, giả định học sinh ăn đủ các bữa có trong mẫu. Số suất GVCN đã báo được dùng ở bảng xuất theo ngày.
        </p>
        <p className="text-sm font-semibold">Tiền nguyên liệu {thousands(monthlyCost)} nghìn đồng · Mức khoán {thousands(monthly.budget)} nghìn đồng</p>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-slate-100 text-left"><tr>
            {['Tên hàng', 'ĐVT', 'Lượng/HS/tháng', 'Tiền/HS/tháng (nghìn đ)'].map(label => <th key={label} className="px-3 py-2">{label}</th>)}
          </tr></thead>
          <tbody>{monthly.ingredients.map(row => <tr key={JSON.stringify([row.name, row.unit])} className="border-b border-slate-100">
            <th scope="row" className="px-3 py-2 text-left">{row.name}</th><td className="px-3 py-2">{row.unit}</td>
            <td className="px-3 py-2">{quantityText(row.quantity)}</td>
            <td className="px-3 py-2">{row.cost === null ? 'Được cấp' : thousands(row.cost)}</td>
          </tr>)}</tbody>
        </table></div>
      </details>
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <h3 className="font-black text-slate-900">Bảng gọi thực phẩm theo tuần</h3>
        <p className="text-sm text-slate-600">
          Dự trù tuần theo thực đơn mẫu. Điều chỉnh riêng từng ngày được dùng ở bảng xuất thực phẩm theo ngày. Lượng gọi = định lượng tuần × HS bán trú + gọi thêm − tồn tuần trước, tối thiểu 0.
          Các số điều chỉnh được dùng cho lần xuất Excel hiện tại.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-sm">
            <thead className="bg-slate-100">
              <tr>
                <th rowSpan={2} className="px-3 py-2 text-left">Tên hàng</th>
                <th rowSpan={2} className="px-3 py-2">ĐVT</th>
                {campusCounts.map(campus => <th key={campus.id} colSpan={4} scope="colgroup" className="border-l border-slate-300 px-3 py-2">{campus.name}</th>)}
                <th rowSpan={2} className="px-3 py-2">Tổng toàn trường</th>
              </tr>
              <tr>{campusCounts.flatMap(campus => ['HS bán trú', 'Tồn tuần trước', 'Gọi thêm', 'Số lượng gọi']
                .map(label => <th key={JSON.stringify([campus.id, label])} className="px-3 py-2">{label}</th>))}</tr>
            </thead>
            <tbody>{weeklyOrders.map(item => <tr key={JSON.stringify([item.name, item.unit])} className="border-b border-slate-100">
              <th scope="row" className="px-3 py-2 text-left">{item.name}</th>
              <td className="px-3 py-2">{item.unit}</td>
              {item.groups.map(group => <React.Fragment key={group.key}>
                <td className="border-l border-slate-200 px-3 py-2">{money(group.students)}</td>
                {(['stock', 'extra'] as const).map(field => <td key={field} className="px-2 py-2">
                  <DecimalCell value={group[field]}
                    label={`${field === 'stock' ? 'Tồn tuần trước' : 'Gọi thêm'} · ${group.name} · ${item.name}`}
                    onValue={value => adjustOrder(group.key, field, value)} />
                </td>)}
                <td className="bg-amber-100 px-3 py-2 font-bold">{quantityText(group.order)}</td>
              </React.Fragment>)}
              <td className="bg-emerald-50 px-3 py-2 font-bold">{quantityText(item.total)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
