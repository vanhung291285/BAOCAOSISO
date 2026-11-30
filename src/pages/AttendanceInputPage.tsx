import { AttendanceDraftPanel } from '../components/AttendanceDraftPanel';
import { draftKey, writeDraft, removeDraft, type AttendanceDraft } from '../services/attendanceDrafts';
import { getSupabaseCredentials } from '../services/supabase';
import { AttendanceSaveError } from '../services/dailyReportPersistence';
import { isStorageQuotaError } from '../utils/safeStorage';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSchool } from '../contexts/SchoolContext';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { StorageService } from '../services/storage';
import { AbsentStudent, DailyReport, DailyReportValue, Student, BoardingDailyReport } from '../types';
import { DateNavigator } from '../components/DateNavigator';
import { getTodayDateStr, formatDateVN, addDaysToDateStr } from '../utils/schoolWeeks';
import { buildDefaultMealRecords, getMealScheduleForDate } from '../utils/boardingRules';
import { isValidStudentAddress, cleanStudentAddress, isStudentInClass, matchClassReport, normalizeClassKey, isStudentBoarding } from '../utils/studentUtils';
import { removeVietnameseAccents } from '../utils/studentExcelParser';
import {
  CheckCircle2,
  RotateCcw,
  Lock,
  AlertCircle,
  Calendar,
  Users,
  UserCheck,
  UserX,
  Plus,
  Trash2,
  ArrowLeft,
  Clock,
  Utensils,
  Home,
  Sparkles,
  ChevronDown,
  Check,
  FileText,
  AlertTriangle,
  Info,
  ShieldCheck,
  User,
  MapPin,
  Volume2,
  Code2,
  Phone,
  ExternalLink,
  Globe,
  FileCheck2,
  School,
  Download,
  FileSpreadsheet,
  ClipboardList,
  GraduationCap,
} from 'lucide-react';
import { getIndicatorMeta } from '../utils/indicatorIcons';
import { exportMonthlyBoardingExcel } from '../utils/exportBoardingExcel';

const normalizeStudentSearch = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

interface AttendanceInputPageProps {
  initialClassId?: string;
  initialDate?: string;
  onSavedSuccess?: () => void;
  onNavigate?: (path: string) => void;
}

export const AttendanceInputPage: React.FC<AttendanceInputPageProps> = ({
  initialClassId,
  initialDate,
  onSavedSuccess,
  onNavigate,
}) => {
  const { settings, classes, campuses, indicators, students, updateStudent, activeYear } = useSchool();
  const { currentUser, isGVCN, isAdmin, isBGH, logout } = useAuth();
  const { testSound, isSoundEnabled, isAudioBlocked } = useNotifications();
  const [isPlayingSoundTest, setIsPlayingSoundTest] = useState(false);
  const [isExportingBoarding, setIsExportingBoarding] = useState(false);
  const [showPostSubmitModal, setShowPostSubmitModal] = useState(false);

  const handleExit = () => {
    if (isGVCN) {
      // GVCN thoát sẽ quay về cửa sổ đăng nhập để lần báo cáo sau đăng nhập lại
      logout();
    } else if (onNavigate) {
      onNavigate('/dashboard');
    }
  };

  // Active indicators sorted by sort_order
  const enabledIndicators = useMemo(() => {
    return [...indicators]
      .filter((i) => i.enabled)
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [indicators]);

  // Selected date
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    return initialDate || getTodayDateStr();
  });

  // Find GVCN's assigned class by profile's assigned_class_id OR class's homeroom_teacher_id
  const myAssignedClass = useMemo(() => {
    if (!isGVCN || !currentUser) return null;
    const aId = currentUser.assigned_class_id;
    return (
      classes.find((c) => aId && c.id === aId) ||
      classes.find((c) => aId && c.class_name === aId) ||
      classes.find((c) => aId && matchClassReport(aId, c)) ||
      classes.find((c) => currentUser.id && c.homeroom_teacher_id === currentUser.id) ||
      null
    );
  }, [classes, isGVCN, currentUser]);

  // Selected class ID
  const [selectedClassId, setSelectedClassId] = useState<string>(() => {
    if (isGVCN) {
      if (currentUser?.assigned_class_id) {
        const found = classes.find((c) => matchClassReport(currentUser.assigned_class_id, c));
        if (found) return found.id;
        return currentUser.assigned_class_id;
      }
      const found = classes.find((c) => currentUser?.id && c.homeroom_teacher_id === currentUser.id);
      if (found) return found.id;
    }
    if (initialClassId) {
      const found = classes.find((c) => matchClassReport(initialClassId, c));
      if (found) return found.id;
      return initialClassId;
    }
    const firstActive = classes.find((c) => c.active && !c.is_locked);
    return firstActive?.id || classes[0]?.id || '';
  });

  // Keep in sync if initial props change
  useEffect(() => {
    if (initialDate && initialDate !== selectedDate) {
      setSelectedDate(initialDate);
    }
  }, [initialDate]);

  useEffect(() => {
    if (initialClassId && initialClassId !== selectedClassId && (!isGVCN || !myAssignedClass)) {
      const canonical = classes.find((c) => matchClassReport(initialClassId, c))?.id || initialClassId;
      setSelectedClassId(canonical);
    }
  }, [initialClassId, isGVCN, myAssignedClass, selectedClassId, classes]);

  // Keep selectedClassId in sync with teacher's assigned class
  useEffect(() => {
    if (isGVCN && myAssignedClass && selectedClassId !== myAssignedClass.id) {
      setSelectedClassId(myAssignedClass.id);
    } else if (!selectedClassId && classes.length > 0) {
      const firstActive = classes.find((c) => c.active && !c.is_locked);
      setSelectedClassId(firstActive?.id || classes[0]?.id || '');
    }
  }, [isGVCN, myAssignedClass, classes, selectedClassId]);

  // Get active selected class with tolerant matching
  const selectedClass = useMemo(() => {
    if (!selectedClassId) return null;
    return classes.find((c) => matchClassReport(selectedClassId, c)) || null;
  }, [classes, selectedClassId]);

  // Campus info for selected class
  const selectedCampus = useMemo(() => {
    if (!selectedClass?.campus_id) return null;
    return campuses.find((cp) => cp.id === selectedClass.campus_id) || null;
  }, [campuses, selectedClass]);

  const validClassIds = useMemo(() => {
    return new Set([
      selectedClassId,
      selectedClass?.id,
      selectedClass?.class_name,
    ].filter(Boolean) as string[]);
  }, [selectedClassId, selectedClass]);

  // Students belonging to selected class (with de-duplication)
  const classStudents = useMemo(() => {
    if (!selectedClassId) return [];
    const raw = students.filter((s) => isStudentInClass(s.class_id, selectedClassId, selectedClass?.class_name));
    const seenIds = new Set<string>();
    const unique: Student[] = [];
    for (const s of raw) {
      if (!s || !s.full_name) continue;
      if (seenIds.has(s.id)) continue;
      seenIds.add(s.id);
      unique.push(s);
    }
    return unique;
  }, [students, selectedClassId, selectedClass]);

  // Existing report & values
  const [existingReport, setExistingReport] = useState<DailyReport | null>(null);
  const [inheritedReport, setInheritedReport] = useState<{ report: DailyReport; values: DailyReportValue[] } | null>(null);
  const [isLoadingReport, setIsLoadingReport] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Day meal schedule for current date & settings
  const currentMealSchedule = useMemo(() => {
    return getMealScheduleForDate(selectedDate, undefined, settings);
  }, [selectedDate, settings]);

  // Form values: groupId -> { total, present, absent }
  const [formValues, setFormValues] = useState<Record<string, { total: number | ''; present: number | ''; absent: number | '' }>>({});
  const [absentStudents, setAbsentStudents] = useState<AbsentStudent[]>([]);
  const [notes, setNotes] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState('');
  useEffect(() => setStudentSearch(''), [selectedClassId]);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [showQuickAddModal, setShowQuickAddModal] = useState<boolean>(false);

  // Quick absent student temporary input
  const [newAbsentName, setNewAbsentName] = useState<string>('');
  const [newAbsentAddress, setNewAbsentAddress] = useState<string>('');
  const [newAbsentReason, setNewAbsentReason] = useState<string>('Ốm');
  const [newAbsentIsBoarding, setNewAbsentIsBoarding] = useState<boolean>(false);

  // Prevent unrelated roster/indicator realtime updates from resetting an in-progress report.
  const loadedReportKeyRef = useRef<string>('');
  // A cloud response must never replace an in-progress teacher edit.
  const editRevisionRef = useRef(0);
  const activeLoadRef = useRef(0);
  const currentReportKeyRef = useRef('');
  const [dirty, setDirty] = useState(false);
  const [draftEpoch, setDraftEpoch] = useState(0);
  const [formScope, setFormScope] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [saveConflict, setSaveConflict] = useState(false);
  const [expectedVersion, setExpectedVersion] = useState<string | null>(null);
  const pendingSendRef = useRef<{ fingerprint:string; token:string } | null>(null);
  const markEdited = () => { editRevisionRef.current += 1; setDirty(true); };
  const currentScope = `${selectedClassId}::${selectedDate}`;
  const draft: AttendanceDraft = {
    key: draftKey(getSupabaseCredentials().url, activeYear?.id || '', currentUser?.id || '', selectedClassId, selectedDate),
    userId: currentUser?.id || '', classId: selectedClassId, date: selectedDate,
    updatedAt: new Date().toISOString(), baseVersion: expectedVersion,
    values: formValues, notes, absentStudents,
  };


  // Auto-hide toast after 4s
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  // Check if report is locked
  const isLocked = existingReport?.status === 'LOCKED' || selectedClass?.is_locked;

  // Load report data whenever selectedClassId or selectedDate changes
  const loadClassReport = useCallback(async () => {
    if (!selectedClassId || !selectedDate) {
      setIsLoadingReport(false);
      return;
    }

    const requestId = ++activeLoadRef.current;
    const requestKey = `${selectedClassId}::${selectedDate}`;
    const revisionAtStart = editRevisionRef.current;
    const stillCurrent = () => requestId === activeLoadRef.current &&
      requestKey === currentReportKeyRef.current &&
      revisionAtStart === editRevisionRef.current;
    setIsLoadingReport(true);
    setLoadError(false);
    try {
      const { report, values } = await StorageService.getDailyReport(selectedClassId, selectedDate);
      if (!stillCurrent()) return;
      setExistingReport(report || null);
      setExpectedVersion(report?.updated_at ?? null);
      setSaveConflict(false);

      if (report) {
        setInheritedReport(null);
        setNotes(report.notes || '');
        const loadedAbsent = (report.absent_students || []).map((st) => {
          let addr = cleanStudentAddress(st.address);
          if (!addr) {
            const m = st.id
              ? classStudents.find((cs) => cs.id === st.id) || students.find((s) => s.id === st.id)
              : classStudents.find((cs) => (cs.full_name || '').trim().toLowerCase() === (st.full_name || '').trim().toLowerCase())
                || students.find((s) => (s.full_name || '').trim().toLowerCase() === (st.full_name || '').trim().toLowerCase());
            if (m && isValidStudentAddress(m.address || m.village)) {
              addr = cleanStudentAddress(m.address || m.village);
            }
          }
          return { ...st, address: addr };
        });
        setAbsentStudents(loadedAbsent);

        const newVals: Record<string, { total: number | ''; present: number | ''; absent: number | '' }> = {};
        values.forEach((v) => {
          newVals[v.indicator_group_id] = {
            total: v.total_count,
            present: v.present_count,
            absent: v.absent_count,
          };
        });

        // Ensure all active indicator groups have entry
        enabledIndicators.forEach((ig) => {
          if (!newVals[ig.id]) {
            newVals[ig.id] = { total: 0, present: 0, absent: 0 };
          }
        });

        setFormValues(newVals);
      } else {
        // No report for this date: Lấy đúng sĩ số gần nhất mà GVCN đã báo cáo
        const { report: latestReport, values: latestValues } = await StorageService.getLatestReport(selectedClassId, selectedDate);
        if (!stillCurrent()) return;

        if (latestReport && latestValues.length > 0) {
          setInheritedReport({ report: latestReport, values: latestValues });

          const enrolledCount = classStudents.length;

          // Lấy 100% số liệu sĩ số (Tổng số HS, Bán trú, Ngoại trú...) gần nhất của GVCN
          const newVals: Record<string, { total: number | ''; present: number | ''; absent: number | '' }> = {};
          latestValues.forEach((v) => {
            const totalCount = v.total_count !== undefined ? Number(v.total_count) : 0;
            newVals[v.indicator_group_id] = {
              total: totalCount,
              present: totalCount, // Mặc định đầu ngày mới là có mặt đủ sĩ số
              absent: 0,
            };
          });

          // Tự động đồng bộ chuẩn: Giữ 100% số liệu sĩ số (Tổng cả lớp, Bán trú, Ngoại trú) gần nhất do GVCN báo cáo
          enabledIndicators.forEach((ig, idx) => {
            const currentTotal = Number(newVals[ig.id]?.total || 0);
            const isMain = idx === 0 || ig.code === 'ALL' || ig.id === 'ig_all';
            const isBoarding = ig.id === 'ig_boarding' || ig.id === 'ig_boarding_half' || ig.code.includes('BOARDING') || ig.name.toLowerCase().includes('bán trú') || ig.name.toLowerCase().includes('ăn trưa');
            const isDay = ig.id === 'ig_day' || ig.id === 'ig_ngoaitru' || ig.code.includes('NON_BOARDING') || ig.code.includes('DAY') || ig.name.toLowerCase().includes('ngoại trú');

            if (isMain) {
              // Ưu tiên số liệu sĩ số cả lớp do GVCN đã báo cáo gần nhất (ví dụ 36 học sinh)
              const finalTotal = currentTotal > 0 ? Math.max(currentTotal, enrolledCount) : (enrolledCount > 0 ? enrolledCount : 35);
              newVals[ig.id] = {
                total: finalTotal,
                present: finalTotal,
                absent: 0,
              };
            } else if (isBoarding) {
              const expBoarding = classStudents.filter((s) => isStudentBoarding(s));
              const rosterBoarding = expBoarding.length;
              const finalBoarding = currentTotal > 0 ? currentTotal : (rosterBoarding > 0 ? rosterBoarding : 0);
              newVals[ig.id] = {
                total: finalBoarding,
                present: finalBoarding,
                absent: 0,
              };
            } else if (isDay) {
              const expBoarding = classStudents.filter((s) => isStudentBoarding(s)).length;
              const rosterDay = Math.max(0, enrolledCount - expBoarding);
              const finalDay = currentTotal > 0 ? currentTotal : rosterDay;
              newVals[ig.id] = {
                total: finalDay,
                present: finalDay,
                absent: 0,
              };
            } else if (!newVals[ig.id]) {
              newVals[ig.id] = { total: 0, present: 0, absent: 0 };
            }
          });

          // Tự động cân đối toán học: Tổng sĩ số cả lớp = Số HS Bán trú + Số HS Ngoại trú
          const mainInd = enabledIndicators[0];
          const bInd = enabledIndicators.find((i) => i.id === 'ig_boarding' || i.id === 'ig_boarding_half' || i.code.includes('BOARDING') || i.name.toLowerCase().includes('bán trú') || i.name.toLowerCase().includes('ăn trưa'));
          const dayInd = enabledIndicators.find((i) => i.id === 'ig_day' || i.id === 'ig_ngoaitru' || i.code.includes('NON_BOARDING') || i.code.includes('DAY') || i.name.toLowerCase().includes('ngoại trú'));

          if (mainInd && bInd && dayInd) {
            let mTot = Number(newVals[mainInd.id]?.total) || 0;
            let bTot = Number(newVals[bInd.id]?.total) || 0;
            let dTot = Number(newVals[dayInd.id]?.total) || 0;

            if (mTot > bTot && dTot === 0) {
              dTot = mTot - bTot;
              newVals[dayInd.id] = { total: dTot, present: dTot, absent: 0 };
            } else if (mTot < bTot + dTot) {
              mTot = bTot + dTot;
              newVals[mainInd.id] = { total: mTot, present: mTot, absent: 0 };
            } else if (mTot === bTot && dTot > 0) {
              mTot = bTot + dTot;
              newVals[mainInd.id] = { total: mTot, present: mTot, absent: 0 };
            }
          }

          setFormValues(newVals);
          setNotes('');
          setAbsentStudents([]);
        } else {
          setInheritedReport(null);
          // Fallback to smart defaults
          setNotes('');
          setAbsentStudents([]);

          const newVals: Record<string, { total: number | ''; present: number | ''; absent: number | '' }> = {};
          const enrolledCount = classStudents.length;

          const expBoarding = classStudents.filter((s) => isStudentBoarding(s));
          const boardingStudentsCount = expBoarding.length;

          const defaultTotal = enrolledCount > 0 ? enrolledCount : 35;
          const boardingTotal = boardingStudentsCount > 0 ? boardingStudentsCount : (defaultTotal > 30 ? defaultTotal - 6 : Math.round(defaultTotal * 0.8));
          const nonBoardingTotal = Math.max(0, defaultTotal - boardingTotal);

          enabledIndicators.forEach((ig, idx) => {
            if (idx === 0) {
              newVals[ig.id] = {
                total: defaultTotal,
                present: defaultTotal,
                absent: 0,
              };
            } else if (
              ig.id === 'ig_boarding' ||
              ig.id === 'ig_boarding_half' ||
              ig.code.includes('BOARDING') ||
              ig.name.toLowerCase().includes('bán trú') ||
              ig.name.toLowerCase().includes('ăn trưa')
            ) {
              newVals[ig.id] = {
                total: boardingTotal,
                present: boardingTotal,
                absent: 0,
              };
            } else if (
              ig.id === 'ig_day' ||
              ig.id === 'ig_ngoaitru' ||
              ig.code.includes('NON_BOARDING') ||
              ig.code.includes('DAY') ||
              ig.name.toLowerCase().includes('ngoại trú') ||
              ig.name.toLowerCase().includes('không ăn') ||
              ig.name.toLowerCase().includes('về nhà')
            ) {
              newVals[ig.id] = {
                total: nonBoardingTotal,
                present: nonBoardingTotal,
                absent: 0,
              };
            } else {
              newVals[ig.id] = {
                total: 0,
                present: 0,
                absent: 0,
              };
            }
          });

          setFormValues(newVals);
        }
      }
    } catch (err) {
      console.error('Error loading report for input:', err);
      if (stillCurrent()) { setLoadError(true); setToastMessage({ text: 'Không tải được bản máy chủ. Có thể khôi phục bản nháp nhưng cần tải lại dữ liệu trước khi gửi.', type: 'error' }); }
    } finally {
      if (requestId === activeLoadRef.current && requestKey === currentReportKeyRef.current) {
        setIsLoadingReport(false); setFormScope(requestKey);
        if (revisionAtStart !== editRevisionRef.current) setLoadError(true);
      }
    }
  }, [selectedClassId, selectedDate, enabledIndicators, classStudents]);

  // Set all present (0 absent) for today
  const handleResetAllPresent = () => {
    if (isLocked) return;
    markEdited();
    setFormValues((prev) => {
      const next: Record<string, { total: number | ''; present: number | ''; absent: number | '' }> = {};
      Object.entries(prev).forEach(([k, v]) => {
        const tot = typeof v.total === 'number' ? v.total : Number(v.total) || 0;
        next[k] = {
          total: v.total,
          present: tot,
          absent: 0,
        };
      });
      return next;
    });
    setAbsentStudents([]);
    setToastMessage({
      text: 'Đã đặt lại về trạng thái cả lớp có mặt đầy đủ (0 vắng)!',
      type: 'info',
    });
  };

  // Re-inherit previous day data
  const handleReinheritPreviousDay = () => {
    if (isLocked || !inheritedReport) return;
    markEdited();
    const newVals: Record<string, { total: number | ''; present: number | ''; absent: number | '' }> = {};
    inheritedReport.values.forEach((v) => {
      newVals[v.indicator_group_id] = {
        total: v.total_count,
        present: v.present_count,
        absent: v.absent_count,
      };
    });
    enabledIndicators.forEach((ig) => {
      if (!newVals[ig.id]) {
        newVals[ig.id] = { total: 0, present: 0, absent: 0 };
      }
    });
    setFormValues(newVals);
    setNotes(inheritedReport.report.notes || '');
    setAbsentStudents(inheritedReport.report.absent_students ? [...inheritedReport.report.absent_students] : []);
    setToastMessage({
      text: `Đã khôi phục dữ liệu từ báo cáo ngày ${formatDateVN(inheritedReport.report.report_date)}!`,
      type: 'success',
    });
  };

  useEffect(() => {
    const key = `${selectedClassId}::${selectedDate}`;
    if (!selectedClassId || !selectedDate || loadedReportKeyRef.current === key) return;
    setDirty(false); setSaveConflict(false); setFormScope(''); setExpectedVersion(null);
    pendingSendRef.current = null;
    loadedReportKeyRef.current = key;
    currentReportKeyRef.current = key;
    ++activeLoadRef.current;
    void loadClassReport().catch(() => {
      // Allow retry if the initial request fails unexpectedly.
      if (loadedReportKeyRef.current === key) loadedReportKeyRef.current = '';
    });
    // Only a class/date switch should initialize the editable form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClassId, selectedDate]);

  // Calculation mode logic
  // Calculation mode logic
  const inputMode = settings?.input_mode || 'MODE_2_TOTAL_ABSENT';

  // Helper to sync indicators from absent students list
  const syncIndicatorsWithAbsentStudents = useCallback(
    (studentsList: AbsentStudent[]) => {
      const totalAbsent = studentsList.length;
      const bAbsent = studentsList.filter((s) => isStudentBoarding(s)).length;
      const ntAbsent = studentsList.filter((s) => !isStudentBoarding(s)).length;

      setFormValues((prev) => {
        const next = { ...prev };

        // 1. Sync primary indicator
        if (enabledIndicators[0]) {
          const pId = enabledIndicators[0].id;
          const pCur = prev[pId] || { total: 0, present: 0, absent: 0 };
          const pTotal = typeof pCur.total === 'number' ? pCur.total : Number(pCur.total) || 0;
          next[pId] = {
            total: pCur.total,
            absent: totalAbsent,
            present: Math.max(0, pTotal - totalAbsent),
          };
        }

        // 2. Sync boarding indicator
        const bInd = enabledIndicators.find(
          (i) =>
            i.id === 'ig_boarding' ||
            i.id === 'ig_boarding_half' ||
            i.code.includes('BOARDING') ||
            i.name.toLowerCase().includes('bán trú') ||
            i.name.toLowerCase().includes('ăn trưa')
        );
        if (bInd && prev[bInd.id]) {
          const bCur = prev[bInd.id];
          const bTotal = typeof bCur.total === 'number' ? bCur.total : Number(bCur.total) || 0;
          next[bInd.id] = {
            total: bCur.total,
            absent: bAbsent,
            present: Math.max(0, bTotal - bAbsent),
          };
        }

        // 3. Sync day student / ngoai tru indicator
        const ntInd = enabledIndicators.find(
          (i) =>
            i.id === 'ig_day' ||
            i.id === 'ig_ngoaitru' ||
            i.code.includes('NON_BOARDING') ||
            i.code.includes('DAY') ||
            i.name.toLowerCase().includes('ngoại trú') ||
            i.name.toLowerCase().includes('không ăn') ||
            i.name.toLowerCase().includes('về nhà')
        );
        if (ntInd && prev[ntInd.id]) {
          const ntCur = prev[ntInd.id];
          const ntTotal = typeof ntCur.total === 'number' ? ntCur.total : Number(ntCur.total) || 0;
          next[ntInd.id] = {
            total: ntCur.total,
            absent: ntAbsent,
            present: Math.max(0, ntTotal - ntAbsent),
          };
        }

        return next;
      });
    },
    [enabledIndicators]
  );

  const handleValueChange = (
    groupId: string,
    field: 'total' | 'present' | 'absent',
    val: number | ''
  ) => {
    if (isLocked) return;
    markEdited();

    setFormValues((prev) => {
      const cur = prev[groupId] || { total: 0, present: 0, absent: 0 };
      const curTotal = cur.total === '' ? 0 : Number(cur.total);
      const curPresent = cur.present === '' ? 0 : Number(cur.present);
      const curAbsent = cur.absent === '' ? 0 : Number(cur.absent);

      const isPrimaryGroup = groupId === enabledIndicators[0]?.id;
      const bInd = enabledIndicators.find(
        (i) =>
          i.id === 'ig_boarding' ||
          i.id === 'ig_boarding_half' ||
          i.code.includes('BOARDING') ||
          i.name.toLowerCase().includes('bán trú') ||
          i.name.toLowerCase().includes('ăn trưa')
      );
      const isBoardingGroup = bInd && groupId === bInd.id;

      const ntInd = enabledIndicators.find(
        (i) =>
          i.id === 'ig_day' ||
          i.id === 'ig_ngoaitru' ||
          i.code.includes('NON_BOARDING') ||
          i.code.includes('DAY') ||
          i.name.toLowerCase().includes('ngoại trú') ||
          i.name.toLowerCase().includes('không ăn') ||
          i.name.toLowerCase().includes('về nhà')
      );
      const isNgoaiTruGroup = ntInd && groupId === ntInd.id;

      let updated: { total: number | ''; present: number | ''; absent: number | '' };

      if (val === '') {
        updated = { ...cur, [field]: '' };
        if (inputMode === 'MODE_2_TOTAL_ABSENT') {
          if (field === 'total') {
            updated = { total: '', absent: cur.absent, present: '' };
          } else if (field === 'absent') {
            updated = { total: cur.total, absent: '', present: cur.total === '' ? '' : curTotal };
          } else if (field === 'present') {
            updated = { total: cur.total, present: '', absent: cur.total === '' ? '' : curTotal };
          }
        } else if (inputMode === 'MODE_1_TOTAL_PRESENT') {
          if (field === 'total') {
            updated = { total: '', present: cur.present, absent: '' };
          } else if (field === 'present') {
            updated = { total: cur.total, present: '', absent: cur.total === '' ? '' : curTotal };
          } else if (field === 'absent') {
            updated = { total: cur.total, absent: '', present: cur.total === '' ? '' : curTotal };
          }
        }
      } else {
        const safeVal = Math.max(0, isNaN(Number(val)) ? 0 : Number(val));
        updated = { ...cur, [field]: safeVal };

        if (inputMode === 'MODE_2_TOTAL_ABSENT') {
          if (field === 'total') {
            const newAbsent = Math.min(curAbsent, safeVal);
            updated = {
              total: safeVal,
              absent: cur.absent === '' ? '' : newAbsent,
              present: Math.max(0, safeVal - newAbsent),
            };
          } else if (field === 'absent') {
            const safeAbsent = Math.min(safeVal, curTotal);
            updated = {
              total: cur.total,
              absent: safeAbsent,
              present: Math.max(0, curTotal - safeAbsent),
            };
          } else if (field === 'present') {
            const safePresent = Math.min(safeVal, curTotal);
            updated = {
              total: cur.total,
              present: safePresent,
              absent: Math.max(0, curTotal - safePresent),
            };
          }
        } else if (inputMode === 'MODE_1_TOTAL_PRESENT') {
          if (field === 'total') {
            const newPresent = Math.min(curPresent, safeVal);
            updated = {
              total: safeVal,
              present: cur.present === '' ? '' : newPresent,
              absent: Math.max(0, safeVal - newPresent),
            };
          } else if (field === 'present') {
            const safePresent = Math.min(safeVal, curTotal);
            updated = {
              total: cur.total,
              present: safePresent,
              absent: Math.max(0, curTotal - safePresent),
            };
          } else if (field === 'absent') {
            const safeAbsent = Math.min(safeVal, curTotal);
            updated = {
              total: cur.total,
              absent: safeAbsent,
              present: Math.max(0, curTotal - safeAbsent),
            };
          }
        }
      }

      const nextValues: Record<string, { total: number | ''; present: number | ''; absent: number | '' }> = {
        ...prev,
        [groupId]: updated,
      };

      // 1. Khi thao tác trên CHỈ TIÊU CHÍNH (Sĩ số cả lớp)
      if (isPrimaryGroup) {
        const pAbsent = updated.absent !== '' ? Number(updated.absent) || 0 : 0;

        // Nếu cả lớp báo có mặt đầy đủ (0 vắng) -> Bán trú & Ngoại trú vắng bắt buộc = 0
        if (pAbsent === 0) {
          if (bInd && nextValues[bInd.id]) {
            const bTot = Number(nextValues[bInd.id].total) || 0;
            nextValues[bInd.id] = { total: nextValues[bInd.id].total, present: bTot, absent: 0 };
          }
          if (ntInd && nextValues[ntInd.id]) {
            const ntTot = Number(nextValues[ntInd.id].total) || 0;
            nextValues[ntInd.id] = { total: nextValues[ntInd.id].total, present: ntTot, absent: 0 };
          }
          // Keep named absences until the teacher explicitly resets or removes them.
        } else {
          // Nếu cả lớp vắng N em (ví dụ vắng 2 hoặc 3)
          const bTot = bInd && nextValues[bInd.id] ? (Number(nextValues[bInd.id].total) || 0) : 0;
          const ntTot = ntInd && nextValues[ntInd.id] ? (Number(nextValues[ntInd.id].total) || 0) : 0;

          let currentBAbsent = bInd && nextValues[bInd.id] ? (Number(nextValues[bInd.id].absent) || 0) : 0;
          let currentNtAbsent = ntInd && nextValues[ntInd.id] ? (Number(nextValues[ntInd.id].absent) || 0) : 0;

          // Nếu trước đó cả 2 đều bằng 0 hoặc chưa khớp tổng -> Tự động phân bổ mặc định hợp lý
          if (currentBAbsent + currentNtAbsent === 0 || currentBAbsent + currentNtAbsent !== pAbsent) {
            currentBAbsent = Math.min(pAbsent, bTot);
            currentNtAbsent = Math.min(Math.max(0, pAbsent - currentBAbsent), ntTot);
          } else {
            currentBAbsent = Math.min(currentBAbsent, pAbsent, bTot);
            currentNtAbsent = Math.max(0, pAbsent - currentBAbsent);
          }

          if (bInd && nextValues[bInd.id]) {
            nextValues[bInd.id] = {
              total: nextValues[bInd.id].total,
              absent: currentBAbsent,
              present: Math.max(0, bTot - currentBAbsent),
            };
          }

          if (ntInd && nextValues[ntInd.id]) {
            nextValues[ntInd.id] = {
              total: nextValues[ntInd.id].total,
              absent: currentNtAbsent,
              present: Math.max(0, ntTot - currentNtAbsent),
            };
          }

          // Cập nhật danh sách học sinh vắng
          setAbsentStudents((prevAbsent) => {
            const newSlots: AbsentStudent[] = [];
            for (let i = 0; i < pAbsent; i++) {
              const existing = prevAbsent[i];
              newSlots.push({
                id: existing?.id,
                full_name: existing?.full_name || '',
                address: existing?.address || '',
                reason: existing?.reason || 'Ốm',
                isBoarding: i < currentBAbsent,
              });
            }
            return newSlots;
          });
        }
      }

      // 2 & 3. Khi thao tác trên CHỈ TIÊU BÁN TRÚ hoặc NGOẠI TRÚ
      if (isBoardingGroup || isNgoaiTruGroup) {
        const pId = enabledIndicators[0]?.id;
        if (pId && nextValues[pId]) {
          const bVal = bInd && nextValues[bInd.id] ? nextValues[bInd.id] : { total: 0, present: 0, absent: 0 };
          const ntVal = ntInd && nextValues[ntInd.id] ? nextValues[ntInd.id] : { total: 0, present: 0, absent: 0 };

          const bPres = bVal.present !== '' ? Number(bVal.present) || 0 : 0;
          const ntPres = ntVal.present !== '' ? Number(ntVal.present) || 0 : 0;
          const bAbs = bVal.absent !== '' ? Number(bVal.absent) || 0 : 0;
          const ntAbs = ntVal.absent !== '' ? Number(ntVal.absent) || 0 : 0;
          const bTot = bVal.total !== '' ? Number(bVal.total) || 0 : 0;
          const ntTot = ntVal.total !== '' ? Number(ntVal.total) || 0 : 0;

          if (bInd && ntInd) {
            const pTot = Number(nextValues[pId].total) || 0;

            // Nếu người dùng nhập Bán trú (ví dụ 30) mà Ngoại trú đang là 0, tự động suy ra Ngoại trú = Tổng - Bán trú (36 - 30 = 6)
            if (pTot > bTot && ntTot === 0 && bInd && groupId === bInd.id) {
              const autoNtTot = pTot - bTot;
              const autoNtPres = Math.max(0, autoNtTot - ntAbs);
              nextValues[ntInd.id] = {
                total: autoNtTot,
                present: autoNtPres,
                absent: ntAbs,
              };
            }

            const currentNtVal = nextValues[ntInd.id] || ntVal;
            const currentNtTot = currentNtVal.total !== '' ? Number(currentNtVal.total) || 0 : 0;
            const currentNtPres = currentNtVal.present !== '' ? Number(currentNtVal.present) || 0 : 0;

            const sumPresent = bPres + currentNtPres;
            const sumAbsent = bAbs + ntAbs;
            const finalPrimaryTotal = Math.max(pTot, bTot + currentNtTot);

            nextValues[pId] = {
              total: finalPrimaryTotal > 0 ? finalPrimaryTotal : pTot,
              present: sumPresent,
              absent: sumAbsent,
            };

            // Đồng bộ danh sách học sinh vắng tương ứng
            setAbsentStudents((prevAbsent) => {
              const newSlots: AbsentStudent[] = [];
              for (let i = 0; i < sumAbsent; i++) {
                const existing = prevAbsent[i];
                newSlots.push({
                  id: existing?.id,
                  full_name: existing?.full_name || '',
                  address: existing?.address || '',
                  reason: existing?.reason || 'Ốm',
                  isBoarding: i < bAbs,
                });
              }
              return newSlots;
            });
          } else if (bInd) {
            // Khi chỉ có nhóm Bán trú:
            const pCur = nextValues[pId];
            const pTot = Number(pCur.total) || 0;
            if (bTot > pTot) {
              nextValues[pId].total = bTot;
            }
            if (bAbs > (Number(pCur.absent) || 0) || (Number(pCur.absent) === 0 && bAbs > 0)) {
              const newPAbsent = bAbs;
              nextValues[pId].absent = newPAbsent;
              nextValues[pId].present = Math.max(0, (Number(nextValues[pId].total) || pTot) - newPAbsent);
            } else if (bPres > (Number(pCur.present) || 0)) {
              nextValues[pId].present = bPres;
            }

            setAbsentStudents((prevAbsent) => {
              const targetTotal = Number(nextValues[pId].absent) || 0;
              const newSlots: AbsentStudent[] = [];
              for (let i = 0; i < targetTotal; i++) {
                const existing = prevAbsent[i];
                newSlots.push({
                  id: existing?.id,
                  full_name: existing?.full_name || '',
                  address: existing?.address || '',
                  reason: existing?.reason || 'Ốm',
                  isBoarding: i < bAbs,
                });
              }
              return newSlots;
            });
          }
        }
      }

      return nextValues;
    });
  };

  // Add absent student
  const handleAddAbsentStudent = (
    name: string,
    address: string = '',
    reason: string = 'Ốm',
    isBoarding: boolean = false,
    studentId?: string
  ) => {
    if (isLocked) return;
    markEdited();
    const trimmedName = (name || '').trim();

    const studentMatch = studentId
      ? classStudents.find((s) => s.id === studentId)
      : classStudents.find(
          (s) => (s.full_name || '').trim().toLowerCase() === trimmedName.toLowerCase()
        );
    const finalId = studentId || studentMatch?.id || undefined;
    const finalAddress = cleanStudentAddress(
      ((address || '').trim() && (address || '').trim() !== '-')
        ? (address || '').trim()
        : (studentMatch?.address || studentMatch?.village || '')
    );
    const finalBoarding = isBoarding !== undefined ? isBoarding : !!studentMatch?.isBoarding;

    setAbsentStudents((prev) => {
      // Find first empty slot if any to fill it
      const emptyIdx = prev.findIndex((s) => !(s.full_name || '').trim());
      let nextList: AbsentStudent[];
      if (emptyIdx !== -1) {
        nextList = [...prev];
        nextList[emptyIdx] = {
          id: finalId,
          full_name: trimmedName,
          address: finalAddress,
          reason: reason || 'Ốm',
          isBoarding: finalBoarding,
        };
      } else {
        nextList = [
          ...prev,
          {
            id: finalId,
            full_name: trimmedName,
            address: finalAddress,
            reason: reason || 'Ốm',
            isBoarding: finalBoarding,
          },
        ];
      }

      syncIndicatorsWithAbsentStudents(nextList);
      return nextList;
    });

    setNewAbsentName('');
    setNewAbsentAddress('');
    setNewAbsentReason('Ốm');
    setNewAbsentIsBoarding(false);
    setShowQuickAddModal(false);
  };

  // Remove absent student
  const handleRemoveAbsentStudent = (index: number) => {
    if (isLocked) return;
    markEdited();

    setAbsentStudents((prev) => {
      const nextList = prev.filter((_, i) => i !== index);
      syncIndicatorsWithAbsentStudents(nextList);
      return nextList;
    });
  };

  // Update absent student row
  const handleUpdateAbsentStudent = (index: number, partial: Partial<AbsentStudent>) => {
    if (isLocked) return;
    markEdited();

    setAbsentStudents((prev) => {
      if (!prev[index]) return prev;
      const nextList = [...prev];

      let extra: Partial<AbsentStudent> = {};
      if (partial.id) {
        const match = classStudents.find((s) => s.id === partial.id);
        if (match) {
          const matchedAddr = cleanStudentAddress(match.address || match.village);
          if (matchedAddr && (!nextList[index].address || !cleanStudentAddress(nextList[index].address))) {
            extra.address = matchedAddr;
          }
          if (partial.isBoarding === undefined) {
            extra.isBoarding = !!match.isBoarding;
          }
        }
      }
      if (partial.full_name !== undefined) {
        const trimmed = (partial.full_name || '').trim();
        const matches = classStudents.filter(
          (s) => (s.full_name || '').trim().toLowerCase() === trimmed.toLowerCase()
        );
        if (matches.length >= 1) {
          const match = matches[0];
          if (!partial.id) extra.id = match.id;
          const matchedAddr = cleanStudentAddress(match.address || match.village);
          if (matchedAddr && (!nextList[index].address || !cleanStudentAddress(nextList[index].address))) {
            extra.address = matchedAddr;
          }
          if (partial.isBoarding === undefined) {
            extra.isBoarding = !!match.isBoarding;
          }
        }
      }

      nextList[index] = {
        ...nextList[index],
        ...partial,
        ...extra,
      };

      syncIndicatorsWithAbsentStudents(nextList);
      return nextList;
    });
  };

  // Comprehensive validation across all indicators, boarding/day student breakdown and absent list
  const validationResult = useMemo(() => {
    if (!selectedClassId) {
      return { isValid: false, error: 'Chưa chọn lớp học.' };
    }
    if (enabledIndicators.length === 0) {
      return { isValid: false, error: 'Chưa cấu hình nhóm chỉ tiêu.' };
    }

    // 1. Kiểm tra chỉ tiêu chính (Sĩ số cả lớp)
    const mainId = enabledIndicators[0]?.id;
    const mainVal = formValues[mainId];
    if (!mainVal) {
      return { isValid: false, error: 'Chưa có số liệu sĩ số cả lớp.' };
    }

    const mainTotal = Number(mainVal.total) || 0;
    const mainPresent = Number(mainVal.present) || 0;
    const mainAbsent = Number(mainVal.absent) || 0;

    if (mainTotal <= 0) {
      return { isValid: false, error: 'Tổng sĩ số cả lớp phải lớn hơn 0.' };
    }

    if (inputMode !== 'MODE_3_ALL_THREE' && mainPresent + mainAbsent !== mainTotal) {
      return {
        isValid: false,
        error: `Số liệu sĩ số cả lớp chưa khớp: Có mặt (${mainPresent}) + Vắng (${mainAbsent}) phải bằng Tổng (${mainTotal}).`,
      };
    }

    // 2. Tìm chỉ tiêu Bán trú và Ngoại trú (nếu có)
    const bInd = enabledIndicators.find(
      (i) =>
        i.id === 'ig_boarding' ||
        i.id === 'ig_boarding_half' ||
        i.code.includes('BOARDING') ||
        i.name.toLowerCase().includes('bán trú') ||
        i.name.toLowerCase().includes('ăn trưa')
    );
    const ntInd = enabledIndicators.find(
      (i) =>
        i.id === 'ig_day' ||
        i.id === 'ig_ngoaitru' ||
        i.code.includes('NON_BOARDING') ||
        i.code.includes('DAY') ||
        i.name.toLowerCase().includes('ngoại trú') ||
        i.name.toLowerCase().includes('không ăn') ||
        i.name.toLowerCase().includes('về nhà')
    );

    const bVal = bInd ? formValues[bInd.id] : null;
    const bTotal = bVal ? Number(bVal.total) || 0 : 0;
    const bPresent = bVal ? Number(bVal.present) || 0 : 0;
    const bAbsent = bVal ? Number(bVal.absent) || 0 : 0;

    const ntVal = ntInd ? formValues[ntInd.id] : null;
    const ntTotal = ntVal ? Number(ntVal.total) || 0 : 0;
    const ntPresent = ntVal ? Number(ntVal.present) || 0 : 0;
    const ntAbsent = ntVal ? Number(ntVal.absent) || 0 : 0;

    const listBoardingCount = absentStudents.filter((s) => isStudentBoarding(s)).length;
    const listNgoaiTruCount = absentStudents.filter((s) => !isStudentBoarding(s)).length;

    // RÀNG BUỘC 1: Khi tổng sĩ số báo CÓ MẶT ĐỦ (mainAbsent === 0)
    if (mainAbsent === 0) {
      if (bAbsent > 0) {
        return {
          isValid: false,
          error: `Tổng sĩ số cả lớp báo có mặt đủ (0 vắng), nên số vắng Bán trú không thể là ${bAbsent} (phải bằng 0).`,
        };
      }
      if (ntAbsent > 0) {
        return {
          isValid: false,
          error: `Tổng sĩ số cả lớp báo có mặt đủ (0 vắng), nên số vắng Ngoại trú không thể là ${ntAbsent} (phải bằng 0).`,
        };
      }
      if (absentStudents.length > 0) {
        return {
          isValid: false,
          error: 'Tổng sĩ số cả lớp báo có mặt đủ (0 vắng), danh sách học sinh vắng phải để trống.',
        };
      }
    }

    // RÀNG BUỘC 2: Khi tổng sĩ số CÓ HỌC SINH VẮNG (mainAbsent > 0, ví dụ vắng 1, 2, 3...)
    if (mainAbsent > 0) {
      // 2.1 Số lượng trong danh sách vắng phải khớp chính xác với số vắng báo cáo
      if (absentStudents.length !== mainAbsent) {
        return {
          isValid: false,
          error: `Số lượng học sinh vắng báo cáo (${mainAbsent}) chưa khớp với danh sách học sinh vắng (${absentStudents.length} em).`,
        };
      }

      // 2.2 Tất cả học sinh trong danh sách vắng phải có họ tên
      const emptyIdx = absentStudents.findIndex((s) => !(s.full_name || '').trim());
      if (emptyIdx !== -1) {
        return {
          isValid: false,
          error: `Vui lòng nhập hoặc chọn họ tên cho học sinh vắng thứ ${emptyIdx + 1}.`,
        };
      }

      // 2.3 Ràng buộc số vắng bán trú không vượt quá tổng vắng cả lớp
      if (bInd && bAbsent > mainAbsent) {
        return {
          isValid: false,
          error: `Số học sinh vắng Bán trú (${bAbsent}) không được lớn hơn tổng số học sinh vắng cả lớp (${mainAbsent}).`,
        };
      }

      // 2.4 Ràng buộc số liệu bán trú phải cân
      if (bInd) {
        if (bTotal > mainTotal) {
          return {
            isValid: false,
            error: `Sĩ số bán trú (${bTotal}) không được vượt quá tổng sĩ số cả lớp (${mainTotal}).`,
          };
        }
        if (inputMode !== 'MODE_3_ALL_THREE' && bPresent + bAbsent !== bTotal) {
          return {
            isValid: false,
            error: `Số liệu bán trú chưa khớp: Có mặt (${bPresent}) + Vắng (${bAbsent}) phải bằng Tổng bán trú (${bTotal}).`,
          };
        }
        if (bAbsent !== listBoardingCount) {
          return {
            isValid: false,
            error: `Số vắng bán trú ở chỉ tiêu (${bAbsent}) chưa khớp với số học sinh bán trú trong danh sách vắng (${listBoardingCount} em).`,
          };
        }
      }

      // 2.5 Ràng buộc nếu có nhóm Ngoại trú
      if (ntInd && bInd) {
        if (bAbsent === 0 && ntAbsent === 0) {
          return {
            isValid: false,
            error: `Lớp đang có ${mainAbsent} học sinh vắng, bắt buộc phải phân bổ cụ thể số học sinh vắng Bán trú hoặc Ngoại trú tương ứng (không được để cả 2 bằng 0).`,
          };
        }
      }

      if (ntInd) {
        if (ntTotal > mainTotal) {
          return {
            isValid: false,
            error: `Sĩ số ngoại trú (${ntTotal}) không được vượt quá tổng sĩ số cả lớp (${mainTotal}).`,
          };
        }
        if (inputMode !== 'MODE_3_ALL_THREE' && ntPresent + ntAbsent !== ntTotal) {
          return {
            isValid: false,
            error: `Số liệu ngoại trú chưa khớp: Có mặt (${ntPresent}) + Vắng (${ntAbsent}) phải bằng Tổng ngoại trú (${ntTotal}).`,
          };
        }
        if (bAbsent + ntAbsent !== mainAbsent) {
          return {
            isValid: false,
            error: `Tổng vắng cả lớp (${mainAbsent}) phải bằng Số vắng Bán trú (${bAbsent}) + Số vắng Ngoại trú (${ntAbsent}).`,
          };
        }
        if (ntAbsent !== listNgoaiTruCount) {
          return {
            isValid: false,
            error: `Số vắng ngoại trú ở chỉ tiêu (${ntAbsent}) chưa khớp với số học sinh ngoại trú trong danh sách vắng (${listNgoaiTruCount} em).`,
          };
        }
      }
    }

    return { isValid: true, error: null };
  }, [selectedClassId, enabledIndicators, formValues, inputMode, absentStudents]);

  const isValid = validationResult.isValid;
  const canSubmit = formScope === currentScope && !isSaving && !isLoadingReport && !loadError && !saveConflict;

  // Save report
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!canSubmit || isLocked || !currentUser || !selectedClassId) return;

    if (!validationResult.isValid && validationResult.error) {
      setToastMessage({
        text: validationResult.error,
        type: 'error',
      });
      return;
    }

    if (!isValid) return;

    setIsSaving(true);
    try {
      const cleanedValues: Record<string, { total: number; present: number; absent: number }> = {};
      Object.entries(formValues).forEach(([k, v]) => {
        cleanedValues[k] = {
          total: Number(v.total) || 0,
          present: Number(v.present) || 0,
          absent: Number(v.absent) || 0,
        };
      });

      const resolvedAbsentStudents = absentStudents.map((st) => {
        let addr = cleanStudentAddress(st.address);
        const match = st.id
          ? classStudents.find((s) => s.id === st.id) || students.find((s) => s.id === st.id)
          : classStudents.find((s) => (s.full_name || '').trim().toLowerCase() === (st.full_name || '').trim().toLowerCase())
            || students.find((s) => (s.full_name || '').trim().toLowerCase() === (st.full_name || '').trim().toLowerCase());

        if (!addr) {
          if (match && isValidStudentAddress(match.address || match.village)) {
            addr = cleanStudentAddress(match.address || match.village);
          }
        }

        // Tự động cập nhật địa chỉ vào hồ sơ học sinh nếu GVCN nhập địa chỉ mới cho học sinh
        if (match && addr && isValidStudentAddress(addr) && addr !== cleanStudentAddress(match.address || match.village)) {
          updateStudent(match.id, { address: addr, village: addr }).catch(console.warn);
        }

        return {
          ...st,
          id: st.id || match?.id,
          address: addr,
        };
      });

      const targetClassId = selectedClass?.id || selectedClassId;
      const fingerprint = JSON.stringify([targetClassId, selectedDate, cleanedValues, notes, resolvedAbsentStudents, expectedVersion]);
      if (pendingSendRef.current?.fingerprint !== fingerprint) pendingSendRef.current = { fingerprint, token: crypto.randomUUID() };
      // Persist retry token before sending: a timeout must not create a duplicate.
      try { await writeDraft({ ...draft, values: cleanedValues, absentStudents: resolvedAbsentStudents, requestId: pendingSendRef.current.token }); } catch { /* online save can proceed */ }
      const savedReport = await StorageService.saveDailyReport(
        targetClassId,
        selectedDate,
        currentUser,
        cleanedValues,
        notes,
        resolvedAbsentStudents,
        expectedVersion,
        pendingSendRef.current.token
      );
      setExpectedVersion(savedReport.report.updated_at);
      setExistingReport(savedReport.report);
      setDirty(false); setSaveConflict(false);
      await removeDraft(draft.key).catch(() => {});
      setDraftEpoch(x => x + 1);

      let boardingSyncFailed = false;
      // Tự động đồng bộ báo ăn sang Sổ chấm cơm bán trú (biểu xử lý) ngay lập tức
      try {
        const validClassKeys = [selectedClassId, selectedClass?.id, selectedClass?.class_name, (selectedClass as any)?.code]
          .filter(Boolean)
          .flatMap((k) => [
            String(k).trim().toLowerCase(),
            String(k).replace(/^c_/, '').trim().toLowerCase(),
            String(k).replace(/^lớp\s*/i, '').trim().toLowerCase(),
          ]);
        const validClassSet = new Set(validClassKeys);

        // Lấy đúng học sinh BÁN TRÚ của lớp (chỉ những em có isBoarding === true, loại bỏ tuyệt đối học sinh ngoại trú)
        const rawBoardingStudents = students.filter((s) => {
          const isBoarding = isStudentBoarding(s);
          if (!isBoarding) return false;
          const sCls = String(s.class_id || '').trim().toLowerCase();
          const sClsClean = sCls.replace(/^c_/, '').replace(/^lớp\s*/i, '');
          return validClassSet.has(sCls) || validClassSet.has(sClsClean);
        });

        // Khử trùng lặp học sinh theo ID và Tên
        const seenIds = new Set<string>();
        const seenNames = new Set<string>();
        let classBoardingStudents: typeof students = [];
        for (const s of rawBoardingStudents) {
          if (!s || !s.full_name) continue;
          const sId = String(s.id || '').trim();
          const normName = (s.full_name || '').trim().toLowerCase();
          if (sId && seenIds.has(sId)) continue;
          if (normName && seenNames.has(normName)) continue;
          if (sId) seenIds.add(sId);
          if (normName) seenNames.add(normName);
          classBoardingStudents.push(s);
        }

        // Lấy chỉ tiêu Bán trú mà GVCN vừa nhập trong bảng báo cáo sĩ số
        const bInd = enabledIndicators.find(
          (i) =>
            i.id === 'ig_boarding' ||
            i.id === 'ig_boarding_half' ||
            i.code.includes('BOARDING') ||
            i.name.toLowerCase().includes('bán trú') ||
            i.name.toLowerCase().includes('ăn trưa')
        );
        const enteredBoardingTotal =
          bInd && formValues[bInd.id]?.total !== undefined && formValues[bInd.id]?.total !== ''
            ? Number(formValues[bInd.id]?.total)
            : undefined;

        // Sĩ số bán trú chuẩn hóa theo đúng số liệu GVCN đã báo cáo (ví dụ: lớp 6A9 là 30)
        const finalBoardingCount =
          enteredBoardingTotal !== undefined && enteredBoardingTotal >= 0
            ? enteredBoardingTotal
            : classBoardingStudents.length;

        if (classBoardingStudents.length > 0 || finalBoardingCount > 0) {
          const absentMap = new Map<string, { reason?: string }>();
          if (absentStudents) {
            absentStudents.forEach((ab) => {
              if (ab.id) {
                absentMap.set(ab.id, { reason: ab.reason });
              }
              if (ab.full_name) {
                const norm = (ab.full_name || '').trim().toLowerCase();
                const noAcc = removeVietnameseAccents(ab.full_name);
                absentMap.set(norm, { reason: ab.reason });
                absentMap.set(noAcc, { reason: ab.reason });
              }
            });
          }
          const synthRecords = buildDefaultMealRecords(classBoardingStudents, selectedDate, selectedClassId, absentMap, settings);
          let bCount = 0;
          let lCount = 0;
          let dCount = 0;
          let abCount = 0;
          synthRecords.forEach((r) => {
            if (r.breakfast) bCount++;
            if (r.lunch) lCount++;
            if (r.dinner) dCount++;
            if (r.is_absent) abCount++;
          });

          // Nếu có số lượng sĩ số bán trú chính thức, đảm bảo các bữa ăn không vượt quá số này
          bCount = Math.min(bCount, finalBoardingCount);
          lCount = Math.min(lCount, finalBoardingCount);
          dCount = Math.min(dCount, finalBoardingCount);

          const synthReport: BoardingDailyReport = {
            id: `boarding_rep_${selectedClassId}_${selectedDate}`,
            class_id: selectedClassId,
            date: selectedDate,
            status: 'SUBMITTED',
            total_boarding_students: finalBoardingCount,
            breakfast_count: bCount,
            lunch_count: lCount,
            dinner_count: dCount,
            absent_count: abCount,
            total_meals: bCount + lCount + dCount,
            notes: notes || 'Tự động đồng bộ từ Báo cáo sĩ số ngày',
            records: synthRecords,
            submitted_by: currentUser.id,
            submitted_by_name: currentUser.full_name || 'GVCN',
            submitted_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };

          await StorageService.saveBoardingReport(synthReport, currentUser);
        }
      } catch (syncErr) {
        boardingSyncFailed = true;
        console.warn('Auto sync boarding report error:', syncErr);
      }

      setToastMessage({
        text: boardingSyncFailed ? 'Đã lưu sĩ số. Báo ăn chưa đồng bộ; kiểm tra lại mục Báo ăn.' : 'Máy chủ đã xác nhận lưu đủ báo cáo sĩ số.',
        type: 'success',
      });

      // Keep the form visible if the separate boarding sync needs attention.
      if (isGVCN && !boardingSyncFailed) {
        setShowPostSubmitModal(true);
      }

      // Reload fresh state
      await loadClassReport();

      if (onSavedSuccess) {
        onSavedSuccess();
      }
    } catch (err: any) {
      console.error('Error saving report:', err);
      if (err instanceof AttendanceSaveError && err.kind === 'conflict') setSaveConflict(true);
      setToastMessage({
        text: isStorageQuotaError(err)
          ? 'Bộ nhớ lưu trữ của ứng dụng đã đầy hoặc bị giới hạn. Báo cáo chưa được xác nhận. Hãy giữ màn hình này mở và thử lại.'
          : err?.message || 'Có lỗi xảy ra khi lưu báo cáo!',
        type: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Reset report
  const handleResetReport = async () => {
    if (isLocked || !currentUser || !selectedClassId || !existingReport) return;

    setIsSaving(true);
    try {
      const ok = await StorageService.deleteDailyReport(selectedClassId, selectedDate, currentUser);
      if (ok) {
        setToastMessage({ text: 'Đã xóa và reset báo cáo về trạng thái chưa nộp!', type: 'success' });
        setShowResetConfirm(false);
        await loadClassReport();
      } else {
        setToastMessage({ text: 'Không tìm thấy báo cáo để reset!', type: 'error' });
      }
    } catch (err: any) {
      console.error('Error deleting report:', err);
      setToastMessage({ text: err?.message || 'Lỗi khi reset báo cáo!', type: 'error' });
    } finally {
      setIsSaving(false);
      setShowResetConfirm(false);
    }
  };

  // Xuất file Excel Báo ăn bán trú trong tháng (Sổ chấm cơm theo định mức)
  const handleExportBoardingMonthlyFromAttendance = async (monthOverride?: string) => {
    if (!selectedClass) {
      setToastMessage({ text: 'Vui lòng chọn lớp học!', type: 'error' });
      return;
    }
    const targetMonth = monthOverride || selectedDate.substring(0, 7); // 'YYYY-MM'
    setIsExportingBoarding(true);
    try {
      await exportMonthlyBoardingExcel({
        classId: selectedClassId,
        className: selectedClass.class_name,
        campusName: selectedCampus?.name || 'Suối Lư',
        schoolName: settings?.school_name || 'TRƯỜNG PTDTBT THCS XA DUNG',
        monthStr: targetMonth,
        students: students,
        teacherName: currentUser?.full_name || 'GVCN Lớp ' + selectedClass.class_name,
        principalName: settings?.principal_name || 'Hiệu trưởng',
      });
      const [y, m] = targetMonth.split('-');
      setToastMessage({
        text: `Đã xuất thành công biểu tổng hợp ăn bán trú Tháng ${m}/${y} lớp ${selectedClass.class_name}!`,
        type: 'success',
      });
    } catch (e: any) {
      console.error(e);
      setToastMessage({ text: e?.message || 'Có lỗi xảy ra khi xuất biểu mẫu ăn bán trú!', type: 'error' });
    } finally {
      setIsExportingBoarding(false);
    }
  };

  // Main stats for mobile bar & header summary
  const mainVal = enabledIndicators[0] ? formValues[enabledIndicators[0].id] || { total: 0, present: 0, absent: 0 } : { total: 0, present: 0, absent: 0 };
  const mainTotal = mainVal.total || 0;
  const mainPresent = mainVal.present || 0;
  const mainAbsent = mainVal.absent || 0;

  // Boarding stats
  const boardingVal = useMemo(() => {
    const bInd = enabledIndicators.find(
      (i) => i.code.includes('BOARDING') || i.name.toLowerCase().includes('bán trú') || i.name.toLowerCase().includes('ăn trưa')
    );
    if (!bInd) return null;
    return formValues[bInd.id] || null;
  }, [enabledIndicators, formValues]);

  // Students not currently marked absent for quick-click tagging
  const availableStudentsForAbsent = useMemo(() => {
    const markedIds = new Set(absentStudents.filter((s) => s.id).map((s) => s.id!));
    const markedNamesCount: Record<string, number> = {};
    absentStudents.forEach((s) => {
      if (s.full_name && (s.full_name || '').trim()) {
        const norm = (s.full_name || '').trim().toLowerCase();
        markedNamesCount[norm] = (markedNamesCount[norm] || 0) + 1;
      }
    });

    return classStudents.filter((st) => {
      if (st.id && markedIds.has(st.id)) return false;
      const norm = (st.full_name || '').trim().toLowerCase();
      const sameNameTotal = classStudents.filter((s) => (s.full_name || '').trim().toLowerCase() === norm).length;
      if (sameNameTotal === 1 && (markedNamesCount[norm] || 0) > 0) return false;
      return true;
    });
  }, [classStudents, absentStudents]);

  const boardingAbsentCount = useMemo(() => {
    return absentStudents.filter((s) => isStudentBoarding(s)).length;
  }, [absentStudents]);

  const nonBoardingAbsentCount = useMemo(() => {
    return absentStudents.filter((s) => !isStudentBoarding(s)).length;
  }, [absentStudents]);

  const allAbsentNamed = useMemo(() => {
    return absentStudents.length > 0 && absentStudents.every((s) => (s.full_name || '').trim().length > 0);
  }, [absentStudents]);

  return (
    <div className="attendance-workspace min-h-screen w-full min-w-0 max-w-full overflow-x-hidden bg-slate-50 text-slate-800 pb-36 sm:pb-28">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-16 right-4 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium transition-all ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 shadow-emerald-900/10'
              : toastMessage.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-200 shadow-rose-900/10'
              : 'bg-blue-50 text-blue-800 border-blue-200 shadow-blue-900/10'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
          ) : toastMessage.type === 'error' ? (
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
          ) : (
            <Info className="w-5 h-5 text-blue-600 flex-shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* 1. HÀNG 1: STICKY HEADER (Tên lớp bên trái, Trạng thái bên phải trên cùng 1 dòng) */}
      <header className="attendance-header bg-blue-900 text-white px-3 sm:px-4 py-2 sticky top-0 z-30 shadow-md">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          {/* Trái: Nút Thoát + Tên Lớp */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleExit}
              disabled={isSaving}
              className="p-1.5 rounded-lg bg-blue-800/80 hover:bg-blue-700 active:scale-95 text-blue-100 hover:text-white transition-all cursor-pointer shrink-0"
              title={isGVCN ? "Thoát về cửa sổ đăng nhập" : "Thoát quay về Bảng điều khiển"}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            {/* Tên lớp / Bộ chọn lớp */}
            {isGVCN && (myAssignedClass || currentUser?.assigned_class_id) ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-base sm:text-lg font-black text-white tracking-tight truncate">
                  Lớp {selectedClass?.class_name || myAssignedClass?.class_name || '...'}
                </span>
                <span className="text-[10px] font-bold text-blue-200 bg-blue-800/70 px-1.5 py-0.5 rounded border border-blue-700/60 shrink-0">
                  GVCN
                </span>
              </div>
            ) : (
              <div className="relative flex items-center">
                <span className="text-xs sm:text-sm font-bold text-blue-200 mr-1.5 hidden xs:inline">Lớp:</span>
                <select
                  value={selectedClassId}
                  disabled={isSaving}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="bg-blue-800 text-white font-black text-xs sm:text-sm rounded-lg px-2 py-1 pr-6 border border-blue-700 focus:outline-none appearance-none cursor-pointer max-w-[150px] sm:max-w-xs truncate"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id} className="text-slate-800 bg-white">
                      {cls.class_name} {cls.campus_id ? `(${campuses.find((c) => c.id === cls.campus_id)?.name || ''})` : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-blue-200 absolute right-1.5 pointer-events-none" />
              </div>
            )}
          </div>

          {/* Phải: Trạng thái & Chuông thử */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                setIsPlayingSoundTest(true);
                await testSound();
                setTimeout(() => setIsPlayingSoundTest(false), 1200);
              }}
              title="Thử chuông báo và rung điện thoại"
              className={`p-1.5 rounded-lg text-xs transition-all border shrink-0 ${
                isPlayingSoundTest
                  ? 'bg-emerald-500 text-white border-emerald-400'
                  : isAudioBlocked
                  ? 'bg-amber-500 text-white border-amber-400 animate-pulse'
                  : 'bg-blue-800 text-blue-200 hover:text-white border-blue-700'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>

            {isLoadingReport ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-800 text-blue-200 border border-blue-700">
                <div className="w-2.5 h-2.5 border-2 border-white border-t-transparent rounded-full animate-spin mr-1" />
                <span>Tải...</span>
              </span>
            ) : isLocked ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-slate-700 text-white shadow-xs gap-1 border border-slate-600">
                <Lock className="w-3 h-3" />
                <span>Đã khóa</span>
              </span>
            ) : existingReport ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-600 text-white shadow-xs gap-1 border border-emerald-500">
                <CheckCircle2 className="w-3 h-3 stroke-[3]" />
                <span>{dirty ? 'Chưa lưu thay đổi' : 'Đã nộp'}{!dirty && existingReport.reported_time ? ` (${existingReport.reported_time})` : ''}</span>
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500 text-white shadow-xs gap-1 border border-amber-400">
                <span>⚠️ Chưa nộp</span>
              </span>
            )}
          </div>
        </div>
      </header>

      {/* 2. HÀNG 2: COMPACT TOOLBAR (Cụm chọn ngày + Thanh chuyển tab dạng Slider nhỏ gọn) */}
      <div className="attendance-toolbar bg-white border-b border-slate-200 px-3 py-2 sm:px-4 shadow-2xs">
        <div className="max-w-5xl mx-auto space-y-1.5">
          {/* Cụm chọn ngày siêu gọn gàng */}
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedDate(addDaysToDateStr(selectedDate, -1))}
              disabled={isSaving}
              className="px-2.5 py-1 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 rounded-lg shrink-0 transition-colors cursor-pointer border border-slate-200"
              title="Xem ngày trước"
            >
              ◀ Ngày trước
            </button>

            <div className="relative flex-1 text-center cursor-pointer py-0.5 px-2 rounded-lg hover:bg-blue-50/50 transition-colors group">
              <input
                type="date"
                value={selectedDate}
                disabled={isSaving}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10"
                title="Chạm để mở lịch chọn ngày"
              />
              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                <Calendar className="w-3.5 h-3.5 text-blue-900 group-hover:scale-110 transition-transform" />
                <span className="text-xs sm:text-sm font-black text-blue-900 tracking-tight">
                  {formatDateVN(selectedDate)}
                </span>
                {currentMealSchedule && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full hidden xs:inline-block ${currentMealSchedule.isMealDay ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600'}`}>
                    {currentMealSchedule.note}
                  </span>
                )}
                {selectedDate !== getTodayDateStr() && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedDate(getTodayDateStr());
                    }}
                    className="relative z-20 text-[10px] font-bold text-blue-700 bg-blue-100 hover:bg-blue-200 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                    title="Về ngày hôm nay"
                    disabled={isSaving}
                  >
                    Hôm nay
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSelectedDate(addDaysToDateStr(selectedDate, 1))}
              disabled={isSaving}
              className="px-2.5 py-1 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 rounded-lg shrink-0 transition-colors cursor-pointer border border-slate-200"
              title="Xem ngày sau"
            >
              Ngày sau ▶
            </button>
          </div>

          {/* Thanh chuyển tab dạng Slider nhỏ gọn & Menu tiện ích rút gọn */}
          <div className="flex items-center gap-1.5 pt-0.5">
            {/* Segmented Control trượt nhỏ gọn */}
            <div className="flex-1 bg-slate-200/80 p-0.5 rounded-lg flex gap-0.5 shadow-inner">
              <button
                type="button"
                className="flex-1 py-1 text-[11px] sm:text-xs font-bold rounded-md bg-white text-blue-900 shadow-2xs text-center flex items-center justify-center gap-1 cursor-default transition-all"
              >
                <ClipboardList className="w-3 h-3 text-blue-900 shrink-0" />
                <span className="truncate">1. Điểm danh</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('/boarding')}
                className="flex-1 py-1 text-[11px] sm:text-xs font-bold rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-center flex items-center justify-center gap-1 cursor-pointer transition-all"
              >
                <Utensils className="w-3 h-3 text-slate-600 shrink-0" />
                <span className="truncate">2. Báo ăn</span>
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('/ai-teacher-assistant')}
                  className="py-1 px-2 text-[11px] sm:text-xs font-bold rounded-md text-purple-700 hover:text-purple-900 hover:bg-purple-100 text-center flex items-center justify-center gap-1 cursor-pointer transition-all shrink-0"
                  title="Mở Trợ lý AI tổng hợp báo cáo và gợi ý nhận xét"
                >
                  <Sparkles className="w-3 h-3 text-purple-600 shrink-0 animate-pulse" />
                  <span className="hidden xs:inline">Trợ lý AI</span>
                </button>
              )}
            </div>

            {/* Menu tiện ích rút gọn (Trang TTĐT, Tra cứu KQHT, Sổ cơm) */}
            <div className="flex items-center gap-1 shrink-0 overflow-x-auto text-[10px]">
              <a
                href={settings?.website || 'https://thcsxadung.db.edu.vn/'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-1.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold inline-flex items-center gap-0.5 border border-slate-200 cursor-pointer"
                title="Trang thông tin điện tử trường"
              >
                <Globe className="w-3 h-3 text-blue-700" />
                <span className="hidden sm:inline">TTĐT</span>
              </a>
              <a
                href={settings?.student_results_url || 'https://kqht.db.edu.vn/'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-1.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold inline-flex items-center gap-0.5 border border-slate-200 cursor-pointer"
                title="Tra cứu kết quả học tập"
              >
                <GraduationCap className="w-3 h-3 text-emerald-700" />
                <span className="hidden sm:inline">KQHT</span>
              </a>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('/reports/boarding-monthly')}
                  className="px-1.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold inline-flex items-center gap-0.5 border border-slate-200 cursor-pointer"
                  title="Sổ chấm cơm tháng"
                >
                  <FileSpreadsheet className="w-3 h-3 text-amber-700" />
                  <span className="hidden sm:inline">Sổ cơm</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <AttendanceDraftPanel key={`${draft.key}:${draftEpoch}`} draft={draft} dirty={dirty} ready={formScope === currentScope && !isLoadingReport && !isSaving}
        conflict={saveConflict}
        onReload={() => { setDirty(false); void loadClassReport(); }}
        onRestore={d => {
          markEdited(); setFormValues(d.values); setNotes(d.notes); setAbsentStudents(d.absentStudents);
          setExpectedVersion(d.baseVersion);
          if(d.requestId) pendingSendRef.current = {
            token:d.requestId, fingerprint:JSON.stringify([selectedClass?.id || selectedClassId, selectedDate, d.values, d.notes, d.absentStudents, d.baseVersion]),
          };
        }} />
      {loadError && <button type="button" onClick={()=>void loadClassReport()} className="m-3 rounded-lg bg-white px-4 py-2 font-bold text-blue-800 ring-1">Thử tải lại dữ liệu máy chủ</button>}

      {/* 3. KHU VỰC NỘI DUNG CHÍNH (ĐƯA SỐ LIỆU LÊN TRÊN CÙNG) */}
      <main inert={isSaving || formScope !== currentScope || isLoadingReport || loadError} className="attendance-main w-full max-w-5xl min-w-0 mx-auto px-3 sm:px-4 pt-3 space-y-3.5">
        {/* Banner thông báo khi báo cáo bị khóa */}
        {isLocked && (
          <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-300 flex items-center gap-2.5 text-xs text-slate-700">
            <Lock className="w-4 h-4 text-slate-500 shrink-0" />
            <div className="flex-1">
              <span className="font-bold text-slate-900">Báo cáo lớp này đã khóa.</span> Không thể chỉnh sửa dữ liệu.
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/dashboard')}
                className="text-xs font-bold text-blue-900 hover:underline whitespace-nowrap"
              >
                Về bảng điều khiển
              </button>
            )}
          </div>
        )}

      {/* Main Indicators Form Cards - PHÂN BIỆT MÀU SẮC RÕ RÀNG TỪNG KHU VỰC */}
      <section className="attendance-guide" aria-label="Hướng dẫn báo cáo">
        <div><p className="attendance-kicker">BÁO CÁO HẰNG NGÀY</p><h1>Điểm danh lớp {selectedClass?.class_name || '…'}</h1><p>Kiểm tra ngày, đối chiếu sĩ số và ghi đủ lý do vắng trước khi gửi.</p></div>
        <nav aria-label="Các bước báo cáo"><button type="button" onClick={() => document.getElementById('attendance-counts')?.scrollIntoView({ block: 'start' })}>1. Sĩ số</button><button type="button" onClick={() => document.getElementById('attendance-absences')?.scrollIntoView({ block: 'start' })}>2. Học sinh vắng</button><button type="button" onClick={() => document.getElementById('attendance-notes')?.scrollIntoView({ block: 'start' })}>3. Ghi chú</button></nav>
      </section>
      <div id="attendance-counts" className="attendance-indicators space-y-4 mb-5">
        {enabledIndicators.map((indicator, idx) => {
          const isPrimary = idx === 0;
          const meta = getIndicatorMeta(indicator, isPrimary);
          const IndicatorIcon = meta.Icon;
          const vals = formValues[indicator.id] || { total: 0, present: 0, absent: 0 };
          const totalNum = Number(vals.total) || 0;
          const presentNum = Number(vals.present) || 0;
          const absentNum = Number(vals.absent) || 0;
          const presentRate = totalNum > 0 ? Math.round((presentNum / totalNum) * 100) : 0;

          // Distinct Color Theme per Category
          const isBoarding = meta.isBoarding || indicator.code.includes('BOARDING') || indicator.name.toLowerCase().includes('bán trú');
          const isNgoaiTru = meta.isNgoaiTru || indicator.code.includes('NON_BOARDING') || indicator.code.includes('DAY') || indicator.name.toLowerCase().includes('ngoại trú');

          const cardThemeClass = isPrimary
            ? 'border-2 border-blue-300 bg-gradient-to-b from-blue-50/40 via-white to-white shadow-xs ring-1 ring-blue-500/10'
            : isBoarding
            ? 'border-2 border-emerald-300 bg-gradient-to-b from-emerald-50/50 via-white to-white shadow-xs ring-1 ring-emerald-500/15'
            : isNgoaiTru
            ? 'border-2 border-amber-300 bg-gradient-to-b from-amber-50/50 via-white to-white shadow-xs ring-1 ring-amber-500/15'
            : 'border-2 border-slate-200 bg-white shadow-xs';

          const headerIconBadgeClass = isPrimary
            ? 'bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-sm'
            : isBoarding
            ? 'bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-sm'
            : isNgoaiTru
            ? 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm'
            : 'bg-slate-700 text-white';

          const tagBadgeClass = isPrimary
            ? 'bg-blue-100 text-blue-900 border border-blue-300'
            : isBoarding
            ? 'bg-emerald-100 text-emerald-950 border border-emerald-300 font-extrabold'
            : isNgoaiTru
            ? 'bg-amber-100 text-amber-950 border border-amber-300 font-extrabold'
            : 'bg-slate-100 text-slate-800 border border-slate-300';

          const tagLabel = isPrimary
            ? 'TOÀN LỚP'
            : isBoarding
            ? 'BÁN TRÚ'
            : isNgoaiTru
            ? 'NGOẠI TRÚ'
            : 'CHỈ TIÊU BÁO CÁO';

          return (
            <div
              key={indicator.id}
              className={`attendance-indicator rounded-2xl transition-all ${cardThemeClass} p-3.5 sm:p-5 relative overflow-hidden`}
            >
              {/* Top Accent Strip */}
              <div
                className={`absolute top-0 left-0 right-0 h-1 ${
                  isPrimary
                    ? 'bg-blue-600'
                    : isBoarding
                    ? 'bg-emerald-600'
                    : isNgoaiTru
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
                }`}
              />

              {/* Card Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5 pb-3 border-b border-slate-200/80">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${headerIconBadgeClass}`}>
                    <IndicatorIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base sm:text-lg font-black text-slate-900">
                        {indicator.name}
                      </h2>
                      <span className={`text-[10px] sm:text-[11px] px-2.5 py-0.5 rounded-full ${tagBadgeClass}`}>
                        {tagLabel}
                      </span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                      {meta.description}
                    </p>
                  </div>
                </div>

                {/* Quick Percentage Progress */}
                {totalNum > 0 && (
                  <div className="flex items-center gap-1.5 self-start sm:self-auto bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="text-[11px] font-bold text-slate-500">Có mặt / sĩ số:</span>
                    <span
                      className={`text-xs sm:text-sm font-black ${
                        presentRate >= 95
                          ? 'text-emerald-700'
                          : presentRate >= 90
                          ? 'text-blue-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {presentRate}%
                    </span>
                  </div>
                )}
              </div>

              {/* Number Inputs Grid - 3 Columns: Sĩ số (Tổng), Có mặt, Vắng */}
              <div className="attendance-counts grid grid-cols-3 gap-2 sm:gap-3.5">
                {/* 1. Tổng số (Sĩ số) */}
                <div className="bg-slate-50/90 p-2.5 sm:p-3 rounded-xl border border-slate-200 flex flex-col shadow-2xs">
                  <div className="flex items-center justify-between h-5 sm:h-6 mb-1.5">
                    <span className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-bold text-slate-700 uppercase tracking-tight truncate">
                      <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="sm:hidden">Sĩ số</span>
                      <span className="hidden sm:inline">Tổng số (Sĩ số)</span>
                    </span>
                  </div>

                  {/* Number Input */}
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    disabled={isLocked}
                    placeholder="0"
                    aria-label={`${indicator.name} · Sĩ số`}
                    value={vals.total === '' ? '' : vals.total}
                    onFocus={() => {
                      if (vals.total === 0) {
                        handleValueChange(indicator.id, 'total', '');
                      }
                    }}
                    onBlur={() => {
                      if (vals.total === '') {
                        handleValueChange(indicator.id, 'total', 0);
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, '');
                      if (val === '') {
                        handleValueChange(indicator.id, 'total', '');
                      } else {
                        const parsed = parseInt(val, 10);
                        handleValueChange(indicator.id, 'total', isNaN(parsed) ? '' : parsed);
                      }
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg sm:rounded-xl h-10 sm:h-11 text-center text-lg sm:text-xl font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-inner"
                  />
                </div>

                {/* 2. Có mặt */}
                <div className="bg-emerald-50/80 p-2.5 sm:p-3 rounded-xl border border-emerald-200 flex flex-col shadow-2xs">
                  <div className="flex items-center justify-between h-5 sm:h-6 mb-1.5">
                    <span className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-bold text-emerald-800 uppercase tracking-tight truncate">
                      <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Có mặt</span>
                    </span>
                    {inputMode === 'MODE_2_TOTAL_ABSENT' && (
                      <span className="text-[10px] text-emerald-600 font-bold lowercase shrink-0 bg-emerald-100/70 px-1 rounded">
                        tự tính
                      </span>
                    )}
                  </div>

                  {/* Number Input */}
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    disabled={isLocked || inputMode === 'MODE_2_TOTAL_ABSENT'}
                    placeholder="0"
                    aria-label={`${indicator.name} · Có mặt`}
                    value={vals.present === '' ? '' : vals.present}
                    onFocus={() => {
                      if (vals.present === 0) {
                        handleValueChange(indicator.id, 'present', '');
                      }
                    }}
                    onBlur={() => {
                      if (vals.present === '') {
                        handleValueChange(indicator.id, 'present', 0);
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, '');
                      if (val === '') {
                        handleValueChange(indicator.id, 'present', '');
                      } else {
                        const parsed = parseInt(val, 10);
                        handleValueChange(indicator.id, 'present', isNaN(parsed) ? '' : parsed);
                      }
                    }}
                    className={`w-full bg-white border border-emerald-300 rounded-lg sm:rounded-xl h-10 sm:h-11 text-center text-lg sm:text-xl font-black text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-inner ${
                      inputMode === 'MODE_2_TOTAL_ABSENT' ? 'bg-emerald-100/50 cursor-not-allowed text-emerald-800' : ''
                    }`}
                  />
                </div>

                {/* 3. Vắng mặt */}
                <div className="bg-rose-50/80 p-2.5 sm:p-3 rounded-xl border border-rose-200 flex flex-col shadow-2xs">
                  <div className="flex items-center justify-between h-5 sm:h-6 mb-1.5">
                    <span className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-bold text-rose-800 uppercase tracking-tight truncate">
                      <UserX className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>Vắng</span>
                    </span>
                    {inputMode === 'MODE_1_TOTAL_PRESENT' && (
                      <span className="text-[10px] text-rose-600 font-bold lowercase shrink-0 bg-rose-100/70 px-1 rounded">
                        tự tính
                      </span>
                    )}
                  </div>

                  {/* Number Input */}
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    disabled={isLocked || inputMode === 'MODE_1_TOTAL_PRESENT'}
                    placeholder="0"
                    aria-label={`${indicator.name} · Vắng`}
                    value={vals.absent === '' ? '' : vals.absent}
                    onFocus={() => {
                      if (vals.absent === 0) {
                        handleValueChange(indicator.id, 'absent', '');
                      }
                    }}
                    onBlur={() => {
                      if (vals.absent === '') {
                        handleValueChange(indicator.id, 'absent', 0);
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, '');
                      if (val === '') {
                        handleValueChange(indicator.id, 'absent', '');
                      } else {
                        const parsed = parseInt(val, 10);
                        handleValueChange(indicator.id, 'absent', isNaN(parsed) ? '' : parsed);
                      }
                    }}
                    className={`w-full bg-white border border-rose-300 rounded-lg sm:rounded-xl h-10 sm:h-11 text-center text-lg sm:text-xl font-black text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-inner ${
                      inputMode === 'MODE_1_TOTAL_PRESENT' ? 'bg-rose-100/50 cursor-not-allowed text-rose-800' : ''
                    }`}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* PHẦN BÁO ĂN BÁN TRÚ CỦA LỚP & ĐỐI CHIẾU PHÂN LOẠI SĨ SỐ (Luôn hiển thị đầy đủ trên điện thoại và máy tính) */}
      {(() => {
        const primaryInd = enabledIndicators[0];
        const boardingInd = enabledIndicators.find(
          (i) =>
            i.id === 'ig_boarding' ||
            i.id === 'ig_boarding_half' ||
            i.code.includes('BOARDING') ||
            i.name.toLowerCase().includes('bán trú') ||
            i.name.toLowerCase().includes('ăn trưa')
        );

        const expBoarding = classStudents.filter((s) => isStudentBoarding(s));
        const rosterBoardingCount = expBoarding.length;
        const rosterAbsentBoarding = absentStudents.filter((s) => isStudentBoarding(s)).length;

        const pTotal = classStudents.length > 0 ? classStudents.length : (primaryInd ? Number(formValues[primaryInd.id]?.total) || 0 : 0);
        const pAbsent = primaryInd ? Number(formValues[primaryInd.id]?.absent) || absentStudents.length : absentStudents.length;

        // Luôn đồng bộ chuẩn xác với sĩ số học sinh bán trú thực tế của lớp (ví dụ 19 HS)
        const bTotal = rosterBoardingCount > 0
          ? rosterBoardingCount
          : (boardingInd ? Number(formValues[boardingInd.id]?.total) || 0 : 0);
        const bAbsent = boardingInd ? (Number(formValues[boardingInd.id]?.absent) || rosterAbsentBoarding) : rosterAbsentBoarding;

        const baoAn = Math.max(0, bTotal - bAbsent);
        const ngoaiTruTotal = Math.max(0, pTotal - bTotal);
        const ngoaiTruAbsent = Math.max(0, pAbsent - bAbsent);
        const ngoaiTruPresent = Math.max(0, ngoaiTruTotal - ngoaiTruAbsent);

        return (
          <div className="bg-white rounded-2xl border-2 border-slate-200 shadow-sm p-4 sm:p-5 mb-5 overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 mb-3.5 border-b border-slate-100 gap-2">
              <span className="text-xs font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                <Utensils className="w-4 h-4 text-emerald-600" />
                PHẦN BÁO ĂN CỦA LỚP & ĐỐI CHIẾU SĨ SỐ NHÀ BẾP
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  Lớp {selectedClass?.class_name} • {formatDateVN(selectedDate)}
                </span>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/boarding')}
                    className="text-[11px] font-black text-amber-950 bg-amber-400 hover:bg-amber-300 px-3 py-1 rounded-xl shadow-2xs transition-all active:scale-95 flex items-center gap-1 cursor-pointer"
                  >
                    <Utensils className="w-3 h-3 text-slate-900" />
                    <span>Chấm báo ăn ngày</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* CỘT 1: Học sinh bán trú (Báo ăn) - MÀU XANH EMERALD ĐẶC TRƯNG */}
              <div className="bg-gradient-to-br from-emerald-50/90 to-teal-50/50 p-4 rounded-xl border-2 border-emerald-300 shadow-2xs flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
                    <Utensils className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-emerald-950 uppercase flex items-center gap-1.5">
                      <span>Học sinh Bán trú</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-200 text-emerald-900">Báo ăn</span>
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-800 mt-0.5">
                      Tổng: <strong>{bTotal}</strong> • Ăn cơm: <strong className="text-emerald-950 font-black">{baoAn}</strong> • Nghỉ: <strong>{bAbsent}</strong>
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xl sm:text-2xl font-black text-emerald-700">{baoAn} suất</div>
                  <div className="text-[10px] font-extrabold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-300 inline-block mt-0.5 whitespace-nowrap">
                    BÁO ĂN NHÀ BẾP
                  </div>
                </div>
              </div>

              {/* CỘT 2: Học sinh ngoại trú (Không ăn) - MÀU VÀNG CAM AMBER ĐẶC TRƯNG */}
              <div className="bg-gradient-to-br from-amber-50/90 to-orange-50/50 p-4 rounded-xl border-2 border-amber-300 shadow-2xs flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
                    <Home className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-amber-950 uppercase flex items-center gap-1.5">
                      <span>Học sinh Ngoại trú</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-200 text-amber-900">Về nhà</span>
                    </div>
                    <div className="text-[11px] font-semibold text-amber-800 mt-0.5">
                      Tổng: <strong>{ngoaiTruTotal}</strong> • Có mặt: <strong>{ngoaiTruPresent}</strong> • Vắng: <strong>{ngoaiTruAbsent}</strong>
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xl sm:text-2xl font-black text-amber-800">{ngoaiTruTotal} em</div>
                  <div className="text-[10px] font-extrabold text-amber-800 bg-amber-100 px-2 py-0.5 rounded border border-amber-300 inline-block mt-0.5 whitespace-nowrap">
                    KHÔNG ĂN TẠI TRƯỜNG
                  </div>
                </div>
              </div>
            </div>

            {/* Thanh công cụ Xuất Excel Báo ăn bán trú trong tháng dành cho GVCN */}
            <div className="mt-3.5 pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-50/90 p-3 rounded-xl border border-slate-200/80">
              <div className="text-xs text-slate-700 font-semibold flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Biểu tổng hợp các ngày ăn trong tháng (Sổ chấm cơm theo định mức S - T - T)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/boarding')}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-black text-amber-950 bg-amber-400 hover:bg-amber-300 shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Utensils className="w-3.5 h-3.5 text-slate-900" />
                    <span>Chấm báo ăn ngày</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportBoardingMonthlyFromAttendance()}
                  disabled={isExportingBoarding}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 shadow-xs flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                  title="Tải về file Excel biểu tổng hợp các ngày ăn bán trú trong tháng của học sinh theo mẫu quy định"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExportingBoarding ? 'Đang xuất Excel...' : `Xuất Excel Sổ Cơm Tháng ${Number(selectedDate.substring(5, 7))}`}</span>
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/reports/boarding-monthly')}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors flex items-center gap-1 cursor-pointer"
                    title="Xem biểu mẫu trực quan và điều chỉnh bữa ăn bán trú"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                    <span>Xem Sổ chấm cơm</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Absent Students Card - MÀU ĐỎ HỒNG ROSE RÕ NÉT */}
      <div id="attendance-absences" className="attendance-absences bg-white rounded-2xl border-2 border-rose-200 shadow-xs p-4 sm:p-6 mb-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-rose-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-red-600 text-white flex items-center justify-center font-bold text-sm shadow-xs">
              <UserX className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2 flex-wrap">
                <span>Danh sách học sinh vắng mặt</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-100 text-rose-800 border border-rose-300">
                  {absentStudents.length} HS vắng
                </span>
                {absentStudents.length > 0 && (
                  <span className="text-[11px] font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                    <strong className="text-emerald-700">{boardingAbsentCount} Bán trú</strong> • <strong className="text-amber-700">{nonBoardingAbsentCount} Ngoại trú</strong>
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tự động đồng bộ số lượng khi nhập sĩ số vắng. Ghi rõ lý do và địa chỉ gửi BGH
              </p>
            </div>
          </div>

          {!isLocked && (
            <button
              type="button"
              onClick={() => {
                setAbsentStudents((prev) => {
                  const nextList = [
                    ...prev,
                    {
                      full_name: '',
                      address: '',
                      reason: 'Ốm',
                      isBoarding: false,
                    },
                  ];
                  syncIndicatorsWithAbsentStudents(nextList);
                  return nextList;
                });
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-extrabold text-xs transition-all active:scale-95 self-start sm:self-auto cursor-pointer shadow-2xs"
            >
              <Plus className="w-4 h-4" />
              Thêm học sinh vắng
            </button>
          )}
        </div>

        {/* Sync Status Banner */}
        {absentStudents.length > 0 && (
          <div
            className={`p-3 rounded-xl border mb-4 text-xs font-semibold flex items-center justify-between gap-2 shadow-2xs ${
              allAbsentNamed
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {allAbsentNamed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 stroke-[2.5]" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 animate-bounce" />
              )}
              <span>
                {allAbsentNamed
                  ? `Đã điền đầy đủ thông tin ${absentStudents.length} học sinh vắng (${boardingAbsentCount} Bán trú, ${nonBoardingAbsentCount} Ngoại trú). Sẵn sàng gửi BGH!`
                  : `Đang có ${absentStudents.length} học sinh vắng. Vui lòng nhập hoặc chọn tên cho học sinh còn trống bên dưới.`}
              </span>
            </div>
            <div className="text-[11px] font-black shrink-0 bg-white px-2 py-0.5 rounded border border-current/30 shadow-2xs">
              {absentStudents.filter((s) => (s.full_name || '').trim()).length}/{absentStudents.length} đã điền
            </div>
          </div>
        )}

        {/* Quick Tagging Chips of Enrolled Students */}
        {!isLocked && classStudents.length > 0 && (
          <div className="mb-4 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-700 mb-2 flex items-center justify-between flex-wrap gap-1">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                <span>Bấm nhanh để chọn học sinh vắng trong danh sách lớp:</span>
              </span>
              <span className="text-[11px] text-slate-500 font-normal">
                ({availableStudentsForAbsent.length}/{classStudents.length} em chưa chọn)
              </span>
            </div>
            <label className="student-search">
              <span>Tìm học sinh trong lớp</span>
              <input type="search" value={studentSearch} onChange={e => setStudentSearch(e.target.value)} placeholder="Nhập tên học sinh…" autoComplete="off" />
            </label>
            <div className="attendance-roster flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {classStudents.filter(st => normalizeStudentSearch(st.full_name || '').includes(normalizeStudentSearch(studentSearch).trim())).map((st) => {
                const normName = (st.full_name || '').trim().toLowerCase();
                const sameNameStudents = classStudents.filter(
                  (s) => (s.full_name || '').trim().toLowerCase() === normName
                );
                const isDuplicateName = sameNameStudents.length > 1;
                const duplicateIndex = isDuplicateName
                  ? sameNameStudents.findIndex((s) => s.id === st.id) + 1
                  : 0;

                // Check if THIS specific student is marked absent
                const isMarked = absentStudents.some((s) => {
                  if (s.id && st.id) return s.id === st.id;
                  if (isDuplicateName) return false;
                  return (s.full_name || '').trim().toLowerCase() === normName;
                });

                const addressSuffix = st.address || st.village;

                return (
                  <button
                    key={st.id}
                    type="button"
                    disabled={isMarked}
                    onClick={() => handleAddAbsentStudent(st.full_name, addressSuffix || '', 'Ốm', isStudentBoarding(st), st.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all shadow-2xs ${
                      isMarked
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 opacity-70 cursor-default'
                        : 'bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-200 hover:border-rose-300 cursor-pointer active:scale-95'
                    }`}
                    title={
                      isMarked
                        ? 'Đã có trong danh sách vắng'
                        : `Bấm để ghi nhận vắng: ${st.full_name}${addressSuffix ? ` (${addressSuffix})` : ''} (${isStudentBoarding(st) ? 'Bán trú' : 'Ngoại trú'})`
                    }
                  >
                    {isMarked ? (
                      <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                    ) : (
                      <Plus className="w-3 h-3 text-slate-400 shrink-0" />
                    )}
                    <span>{st.full_name}</span>
                    {isDuplicateName && (
                      <span className="text-[10px] text-slate-500 font-normal">
                        ({addressSuffix || `#${duplicateIndex}`})
                      </span>
                    )}
                    {isStudentBoarding(st) ? (
                      <span className="text-[10px] text-emerald-700 font-black bg-emerald-50 px-1 rounded border border-emerald-200">BT</span>
                    ) : (
                      <span className="text-[10px] text-amber-700 font-black bg-amber-50 px-1 rounded border border-amber-200">NT</span>
                    )}
                  </button>
                );
              })}
            </div>
            {studentSearch.trim() && !classStudents.some(st => normalizeStudentSearch(st.full_name || '').includes(normalizeStudentSearch(studentSearch).trim())) && <p role="status" className="mt-3 text-sm text-slate-600">Không tìm thấy học sinh. Thử tìm bằng tên ngắn hơn.</p>}
          </div>
        )}

        {/* Absent Students List / Table */}
        {absentStudents.length === 0 ? (
          <div className="text-center py-8 px-4 rounded-xl border-2 border-dashed border-emerald-200 bg-emerald-50/30">
            <UserCheck className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
            <h3 className="text-sm font-black text-emerald-900">{existingReport && !dirty ? 'Báo cáo đã lưu: danh sách vắng đang trống' : 'Chưa chọn học sinh vắng'}</h3>
            <p className="text-xs text-emerald-700 mt-1 max-w-sm mx-auto">
              Danh sách trống chưa xác nhận lớp đi học đủ. Kiểm tra sĩ số, nhập học sinh vắng và lý do rồi gửi để máy chủ xác nhận.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {absentStudents.map((st, index) => (
              <div
                key={index}
                className="min-w-0 max-w-full p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs hover:border-blue-300 transition-all space-y-3"
              >
                {/* Card Header: Index badge + Quick Class Select + Delete Button */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2.5 border-b border-slate-100 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center text-xs font-black shrink-0 shadow-2xs">
                      {index + 1}
                    </span>
                    <span className="text-xs font-black text-slate-900">
                      Học sinh vắng #{index + 1}
                    </span>
                    {isStudentBoarding(st) ? (
                      <span className="text-[10px] font-black text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full">
                        🍽️ Bán trú
                      </span>
                    ) : (
                      <span className="text-[10px] font-black text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full">
                        🏡 Ngoại trú
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
                    {/* Quick Select from Class Dropdown */}
                    {!isLocked && classStudents.length > 0 && (
                      <div className="relative flex-1 min-w-0 max-w-full sm:flex-none">
                        <select
                          value=""
                          onChange={(e) => {
                            const selectedSt = classStudents.find((s) => s.id === e.target.value);
                            if (selectedSt) {
                              handleUpdateAbsentStudent(index, {
                                id: selectedSt.id,
                                full_name: selectedSt.full_name,
                                address: cleanStudentAddress(selectedSt.address || selectedSt.village),
                                isBoarding: isStudentBoarding(selectedSt),
                              });
                            }
                          }}
                          className="text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg px-2.5 py-1 pr-6 cursor-pointer focus:outline-none focus:ring-1 focus:ring-blue-500 appearance-none block w-full min-w-0 max-w-full sm:max-w-[260px] truncate shadow-2xs"
                          title="Chọn nhanh từ danh sách học sinh của lớp"
                        >
                          <option value="">+ Chọn từ DS lớp ({classStudents.length} HS)...</option>
                          {classStudents.map((cs) => (
                            <option key={cs.id} value={cs.id}>
                              {cs.full_name} {isStudentBoarding(cs) ? '• [Bán trú]' : '• [Ngoại trú]'} {cs.address ? `- ${cs.address}` : cs.village ? `- ${cs.village}` : ''}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-3 h-3 text-blue-600 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    )}

                    {/* Delete / Remove Button */}
                    {!isLocked && (
                      <button
                        type="button"
                        title="Xóa học sinh này khỏi danh sách vắng"
                        onClick={() => handleRemoveAbsentStudent(index)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 active:scale-95 transition-all shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 1: Họ và tên học sinh */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-tight mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      Họ và tên học sinh <span className="text-rose-500">*</span>
                    </span>
                    {!(st.full_name || '').trim() && (
                      <span className="text-[10px] text-rose-600 font-bold animate-pulse">
                        ⚠️ Cần điền họ tên
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={st.full_name}
                      list={`students-list-${index}`}
                      placeholder="Nhập họ tên hoặc chọn từ danh sách lớp ở trên..."
                      onChange={(e) => handleUpdateAbsentStudent(index, { full_name: e.target.value })}
                      className="w-full bg-slate-50/70 focus:bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all placeholder:font-normal placeholder:text-slate-400 shadow-inner"
                    />
                    <datalist id={`students-list-${index}`}>
                      {classStudents.map((cs) => (
                        <option key={cs.id} value={cs.full_name}>
                          {cs.isBoarding ? 'Học sinh Bán trú' : 'Học sinh Ngoại trú'} {cleanStudentAddress(cs.address || cs.village) ? `- ${cleanStudentAddress(cs.address || cs.village)}` : ''}
                        </option>
                      ))}
                    </datalist>
                  </div>
                </div>

                {/* Row 2: Bản / Thôn / Địa chỉ cư trú */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-tight mb-1 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    Bản / Thôn / Địa chỉ cư trú
                  </label>
                  <input
                    type="text"
                    disabled={isLocked}
                    value={st.address || ''}
                    placeholder="Ví dụ: Bản Tào La- Tia Dình, Bản Pú Nhi..."
                    onChange={(e) => handleUpdateAbsentStudent(index, { address: e.target.value })}
                    className="w-full bg-slate-50/70 focus:bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all placeholder:text-slate-400 shadow-inner"
                  />
                </div>

                {/* Row 3: Lý do vắng & Toggle Bán trú / Ngoài bán trú */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                  {/* Lý do vắng */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-tight mb-1 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      Lý do vắng mặt
                    </label>
                    <select
                      disabled={isLocked}
                      value={st.reason || 'Ốm'}
                      onChange={(e) => handleUpdateAbsentStudent(index, { reason: e.target.value })}
                      className="w-full bg-slate-50/70 focus:bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all shadow-inner"
                    >
                      <option value="Ốm">Ốm</option>
                      <option value="Có phép">Có phép</option>
                      <option value="Không phép">Không phép</option>
                      <option value="Gia đình">Gia đình có việc</option>
                      <option value="Thời tiết/Mưa rét">Mưa rét/Đường xa</option>
                      <option value="Khác">Lý do khác</option>
                    </select>
                  </div>

                  {/* Phân loại Bán trú hay Ngoại trú dạng tích chọn MÀU SẮC RÕ RÀNG */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-tight mb-1 flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <Utensils className="w-3.5 h-3.5 text-slate-400" />
                        Hình thức ăn nghỉ (Tích chọn)
                      </span>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {/* Tích chọn HS bán trú - MÀU XANH EMERALD */}
                      <div
                        onClick={() => {
                          if (!isLocked) {
                            handleUpdateAbsentStudent(index, { isBoarding: true });
                          }
                        }}
                        className={`flex items-center gap-2 px-2.5 sm:px-3 py-2 rounded-xl border-2 cursor-pointer select-none transition-all ${
                          isStudentBoarding(st)
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-950 shadow-xs ring-2 ring-emerald-500/20'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all ${
                            isStudentBoarding(st)
                              ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs'
                              : 'bg-white border-slate-300'
                          }`}
                        >
                          {isStudentBoarding(st) && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs sm:text-sm font-black whitespace-normal leading-tight text-emerald-950">
                            HS bán trú
                          </span>
                          <span
                            className={`text-[10px] truncate font-bold ${
                              isStudentBoarding(st) ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            Báo ăn
                          </span>
                        </div>
                      </div>

                      {/* Tích chọn HS ngoại trú - MÀU VÀNG CAM AMBER */}
                      <div
                        onClick={() => {
                          if (!isLocked) {
                            handleUpdateAbsentStudent(index, { isBoarding: false });
                          }
                        }}
                        className={`flex items-center gap-2 px-2.5 sm:px-3 py-2 rounded-xl border-2 cursor-pointer select-none transition-all ${
                          !isStudentBoarding(st)
                            ? 'bg-amber-50 border-amber-500 text-amber-950 shadow-xs ring-2 ring-amber-500/20'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all ${
                            !isStudentBoarding(st)
                              ? 'bg-amber-600 border-amber-600 text-white shadow-2xs'
                              : 'bg-white border-slate-300'
                          }`}
                        >
                          {!isStudentBoarding(st) && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <div className="flex items-center min-w-0">
                          <span className="text-xs sm:text-sm font-black whitespace-normal leading-tight text-amber-950">
                            HS ngoại trú
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Notes / Ghi chú của GVCN */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3.5 sm:p-6 mb-5">
        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
          Ghi chú báo cáo tới Ban Giám Hiệu
        </label>
        <textarea
          rows={3}
          disabled={isLocked}
          value={notes}
          onChange={(e) => { markEdited(); setNotes(e.target.value); }}
          id="attendance-notes"
          aria-label="Ghi chú báo cáo sĩ số"
          placeholder="Ghi chú thêm về tình hình lớp, học sinh đi viện, hoàn cảnh đặc biệt..."
          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all placeholder:text-slate-400"
        />
      </div>

      {/* Footer attribution card - Thông tin nhà phát triển */}
      <div className="my-5 p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0 shadow-2xs">
            <Code2 className="w-5 h-5" />
          </div>
          <div>
            <div className="font-black text-slate-900 text-sm">
              Ứng dụng được phát triển bởi: <span className="text-blue-700">Vũ Văn Hùng</span>
            </div>
            <div className="text-[11px] text-slate-500 font-medium flex items-center gap-1.5 mt-0.5">
              <span>Hỗ trợ kỹ thuật:</span>
              <a href="tel:0984246993" className="font-bold text-blue-700 hover:underline inline-flex items-center gap-1">
                <Phone className="w-3 h-3 text-blue-600" />
                SĐT: 0984246993
              </a>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="tel:0984246993"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-all active:scale-95"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Gọi hỗ trợ: 0984246993</span>
          </a>
        </div>
      </div>

      </main>

      {/* 4. Sticky Footer Action (Cố định nút Gửi báo cáo ở đáy màn hình di động) */}
      <div className="attendance-savebar fixed bottom-0 left-0 right-0 w-full max-w-full box-border overflow-hidden bg-white border-t border-slate-200 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:p-4 shadow-lg z-40">
        <div className="w-full max-w-5xl min-w-0 mx-auto flex flex-col gap-2">
          {/* Validation Error Notice if invalid */}
          {!isLocked && !isValid && validationResult.error && (
            <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center gap-2 animate-in fade-in duration-150">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="leading-snug">{validationResult.error}</span>
            </div>
          )}

          <div className="flex items-center gap-2 sm:gap-3 min-w-0 w-full max-w-full">
            {/* Status display on desktop/tablet */}
            <div className="text-xs text-slate-500 hidden sm:flex items-center gap-1.5 shrink-0">
              <span>Trạng thái:</span>
              {isLocked ? (
                <strong className="text-slate-600 font-bold">Đã khóa sổ</strong>
              ) : existingReport ? (
                <strong className={dirty ? "text-amber-800 font-bold" : "text-emerald-700 font-bold"}>{dirty ? "Có thay đổi chưa lưu" : `Đã nộp (${existingReport.reported_time || formatDateVN(existingReport.updated_at.split('T')[0])})`}</strong>
              ) : (
                <strong className="text-amber-600 font-bold">Chưa nộp báo cáo</strong>
              )}
            </div>

            {/* Reset nhầm button if submitted & not locked */}
            {existingReport && !isLocked && (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                disabled={isSaving}
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold text-xs hover:bg-rose-100 transition-colors disabled:opacity-50 active:scale-95 cursor-pointer shadow-2xs shrink-0"
                title="Bấm nếu trước đó báo nhầm để đưa về trạng thái chưa báo"
              >
                <RotateCcw className="w-3.5 h-3.5 text-rose-600 stroke-[2.5]" />
                <span className="hidden xs:inline">Báo nhầm</span>
              </button>
            )}

            {/* Nút gửi báo cáo chính - Xanh ngọc lục bảo Emerald-600 Mobile First */}
            {isLocked ? (
              <div className="w-full h-11 sm:h-12 flex items-center justify-center gap-2 rounded-xl bg-slate-100 text-slate-500 font-bold text-sm sm:text-base border border-slate-200 select-none">
                <Lock className="w-4 h-4" />
                <span>Báo cáo đã khóa</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!isValid || !canSubmit}
                className={`min-w-0 flex-1 w-0 max-w-full bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold py-3 px-4 rounded-xl shadow-md transition-all flex items-center justify-center gap-2 text-base ${
                  isValid && !isSaving
                    ? 'cursor-pointer shadow-emerald-700/25 active:scale-[0.99]'
                    : 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                }`}
              >
                {isSaving ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>ĐANG LƯU BÁO CÁO...</span>
                  </>
                ) : (
                  <>
                    <span className="block min-w-0 text-center text-[11px] sm:text-base leading-tight whitespace-normal break-words">🚀 {existingReport ? 'CẬP NHẬT BÁO CÁO NGAY' : 'GỬI BÁO CÁO NGAY'}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Subtitle - Thông tin nhà phát triển */}
          <div className="text-center text-[11px] text-slate-400 font-medium">
            <span>Ứng dụng phát triển bởi: <strong className="text-slate-600 font-bold">Vũ Văn Hùng</strong> - <a href="tel:0984246993" className="font-bold text-blue-900 hover:underline">0984246993</a></span>
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Reset Nhầm */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-black text-slate-900 mb-1">
              Xác nhận xóa báo cáo nhầm?
            </h3>
            <p className="text-sm text-slate-600 mb-5 leading-relaxed">
              Bạn có chắc chắn muốn xóa báo cáo sĩ số của lớp{' '}
              <strong className="text-slate-900">{selectedClass?.class_name}</strong> ngày{' '}
              <strong className="text-slate-900">{formatDateVN(selectedDate)}</strong> về trạng thái{' '}
              <span className="text-rose-600 font-bold">Chưa nộp báo cáo</span>? Dữ liệu đã nhập sẽ được đặt lại.
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                disabled={isSaving}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-50 transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleResetReport}
                disabled={isSaving}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/20 transition-all flex items-center gap-1.5"
              >
                {isSaving ? 'Đang xóa...' : 'Đồng ý xóa / Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Modal */}
      {showQuickAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <UserX className="w-5 h-5 text-rose-600" />
                Thêm học sinh vắng mặt
              </h3>
              <button
                type="button"
                onClick={() => setShowQuickAddModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if ((newAbsentName || '').trim()) {
                  handleAddAbsentStudent(newAbsentName, newAbsentAddress, newAbsentReason, newAbsentIsBoarding);
                }
              }}
              className="space-y-3.5"
            >
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Họ và tên học sinh <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ví dụ: Vàng A Sinh"
                  value={newAbsentName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewAbsentName(val);
                    const match = classStudents.find(
                      (s) => (s.full_name || '').trim().toLowerCase() === (val || '').trim().toLowerCase()
                    );
                    if (match) {
                      setNewAbsentAddress(cleanStudentAddress(match.address || match.village));
                      if (match.isBoarding !== undefined) {
                        setNewAbsentIsBoarding(!!match.isBoarding);
                      }
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Bản / Thôn / Địa chỉ cư trú
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: Bản Nà Sản A"
                  value={newAbsentAddress}
                  onChange={(e) => setNewAbsentAddress(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Lý do vắng
                  </label>
                  <select
                    value={newAbsentReason}
                    onChange={(e) => setNewAbsentReason(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Ốm">Ốm</option>
                    <option value="Có phép">Có phép</option>
                    <option value="Không phép">Không phép</option>
                    <option value="Gia đình">Gia đình có việc</option>
                    <option value="Thời tiết/Mưa rét">Mưa rét/Đường xa</option>
                    <option value="Khác">Lý do khác</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Hình thức ăn nghỉ (Tích chọn)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <div
                      onClick={() => setNewAbsentIsBoarding(true)}
                      className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer select-none transition-all ${
                        newAbsentIsBoarding
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold ring-1 ring-emerald-500/20'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          newAbsentIsBoarding
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        {newAbsentIsBoarding && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs font-bold whitespace-normal leading-tight">HS bán trú</span>
                        <span className={`text-[10px] leading-tight ${newAbsentIsBoarding ? 'text-emerald-700 font-semibold' : 'text-slate-400 font-normal'}`}>
                          Báo ăn
                        </span>
                      </div>
                    </div>

                    <div
                      onClick={() => setNewAbsentIsBoarding(false)}
                      className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer select-none transition-all ${
                        !newAbsentIsBoarding
                          ? 'bg-amber-50 border-amber-400 text-amber-950 font-bold ring-1 ring-amber-500/20'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          !newAbsentIsBoarding
                            ? 'bg-amber-600 border-amber-600 text-white'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        {!newAbsentIsBoarding && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <div className="flex items-center min-w-0">
                        <span className="text-xs font-bold whitespace-normal leading-tight">HS ngoại trú</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickAddModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={!(newAbsentName || '').trim()}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-blue-600/20 cursor-pointer"
                >
                  Thêm vào danh sách
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal xác nhận sau khi nộp báo cáo thành công (dành cho GVCN) */}
      {showPostSubmitModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 text-center animate-in zoom-in-95">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-3 shadow-inner">
              <CheckCircle2 className="w-8 h-8 stroke-[2.5]" />
            </div>

            <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
              ĐÃ GỬI BÁO CÁO THÀNH CÔNG!
            </h3>
            
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Báo cáo sĩ số lớp <strong>{selectedClass?.class_name || ''}</strong> ngày <strong>{formatDateVN(selectedDate)}</strong> đã được ghi nhận vào hệ thống.
            </p>

            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowPostSubmitModal(false);
                  logout();
                }}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#003B5C] via-[#005B82] to-[#00897B] hover:opacity-95 text-white font-black text-xs sm:text-sm uppercase tracking-wider shadow-md shadow-teal-900/20 active:scale-[0.99] transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Thoát về cửa sổ đăng nhập</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPostSubmitModal(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Ở lại xem chi tiết báo cáo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
