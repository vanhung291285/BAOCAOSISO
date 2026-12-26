import { SchoolNews } from '../components/SchoolNews';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useSchool } from '../contexts/SchoolContext';
import {
  User,
  Lock,
  Eye,
  EyeOff,
  ChevronDown,
  AlertCircle,
  Check,
  ShieldCheck,
  ShieldAlert,
  Settings2,
  Calendar,
  X,
  Plus,
  Trash2,
  Unlock,
  KeyRound,
  Globe,
  GraduationCap,
  ExternalLink,
  FileText,
  Landmark,
  BookOpen,
  Sprout,
  UserCheck,
  Pause,
  Play,
} from 'lucide-react';
import { SchoolYear, ClassItem, Profile } from '../types';
import { resolveTeacherName, DEFAULT_CLASS_TEACHER_MAP } from '../utils/exportAttendanceStandardExcel';
import { invalidateCache, StorageService, subscribeRealtime } from '../services/storage';

// Directory links follow the official school portal footer.
const SCHOOL_DIRECTORY_GROUPS = [
  {
    id: 'sgd', label: 'Sở GD&ĐT', Icon: FileText,
    theme: 'border-t-[#7450a0] bg-[#f0ebf8] text-[#55347c] hover:bg-[#e8dff4]',
    links: [
      { label: 'Sở Giáo dục và Đào tạo tỉnh Điện Biên', href: 'https://dienbien.edu.vn/' },
    ],
  },
  {
    id: 'ubnd', label: 'UBND xã', Icon: Landmark,
    theme: 'border-t-[#245c91] bg-[#e7eff9] text-[#174f83] hover:bg-[#dce8f7]',
    links: [
      { label: 'UBND xã Xa Dung', href: 'https://xadung.dienbien.gov.vn/' },
      { label: 'UBND xã Pu Nhi', href: 'https://punhi.dienbien.gov.vn/' },
      { label: 'UBND xã Na Son', href: 'https://nason.dienbien.gov.vn/' },
      { label: 'UBND xã Tìa Dình', href: 'https://tiadinh.dienbien.gov.vn/' },
      { label: 'UBND xã Mường Luân', href: 'https://muongluan.dienbien.gov.vn/' },
    ],
  },
  {
    id: 'thcs', label: 'Các trường THCS', Icon: GraduationCap,
    theme: 'border-t-[#137f72] bg-[#e2f3f0] text-[#10685f] hover:bg-[#d1ece7]',
    links: [
      { label: 'Trường PTDTBT THCS Xa Dung', href: 'https://thcsxadung.db.edu.vn/' },
      { label: 'Trường PTDTBT THCS Pu Nhi', href: 'https://thcspunhi.db.edu.vn' },
      { label: 'Trường PTDTBT THCS Tìa Dình', href: 'https://thcstiadinh.db.edu.vn' },
      { label: 'Trường PTDTBT THCS Phình Giàng', href: 'https://thcsphinhgiang.db.edu.vn' },
      { label: 'Trường PTDTBT TH và THCS Tân Lập', href: 'https://tanlap.db.edu.vn' },
    ],
  },
  {
    id: 'th', label: 'Các trường tiểu học', Icon: BookOpen,
    theme: 'border-t-[#a66b18] bg-[#fff2d9] text-[#82500f] hover:bg-[#ffebc3]',
    links: [
      { label: 'Trường Tiểu học Pu Nhi', href: 'https://thpunhi.db.edu.vn' },
      { label: 'Trường Tiểu học Phình Giàng', href: 'https://thphinhgiang.db.edu.vn' },
      { label: 'Trường Tiểu học Tìa Dình', href: 'https://thtiadinh.db.edu.vn' },
    ],
  },
  {
    id: 'mn', label: 'Các trường mầm non', Icon: Sprout,
    theme: 'border-t-[#b65176] bg-[#fbeaf0] text-[#963859] hover:bg-[#f7dce7]',
    links: [
      { label: 'Trường MN Na Son, xã Na Son', href: 'https://mnnason.db.edu.vn' },
      { label: 'Trường MN Pu Nhi, xã Pu Nhi', href: 'https://mnpunhi.db.edu.vn/' },
      { label: 'Trường MN Phình Giàng, xã Phình Giàng', href: 'https://mnphinhgiang.db.edu.vn/' },
      { label: 'Trường MN Mường Luân, xã Mường Luân', href: 'https://mnmuongluan.db.edu.vn/' },
      { label: 'Trường MN Tìa Dình, xã Tìa Dình', href: 'https://mntiadinh.db.edu.vn/' },
    ],
  },
];

/** Decorative themes follow the Vietnam calendar every year, without affecting login. */
type HolidayTheme = { season: 'christmas' | 'newyear'; label: string } | null;

const holidayDateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

export function getHolidayTheme(now = new Date()): HolidayTheme {
  const parts = holidayDateFormat.formatToParts(now);
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  const day = Number(parts.find(part => part.type === 'day')?.value);
  if (month === 12 && day >= 20 && day <= 27) {
    return { season: 'christmas', label: 'Giáng sinh an lành' };
  }
  if ((month === 12 && day >= 28) || (month === 1 && day <= 3)) {
    return { season: 'newyear', label: `Chúc mừng năm mới ${month === 12 ? year + 1 : year}` };
  }
  return null;
}

interface LoginPageProps {
  onLoginSuccess: (targetPath?: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const { currentUser, login, allUsers, reloadUsers, loginTeacher, loginLegacyTeacher, changeTeacherPassword, cancelTeacherPasswordChange } = useAuth();
  const {
    settings,
    classes,
    years,
    activeYear,
    refreshAll,
    setActiveSchoolYear,
    saveSchoolYear,
    deleteSchoolYear,
    toggleLockSchoolYear,
  } = useSchool();

  // Tabs: 'GVCN' = "Giáo Viên / Nhân Viên", 'ADMIN' = "Ban Giám Hiệu"
  const [activeTab, setActiveTab] = useState<'GVCN' | 'ADMIN'>('GVCN');
  const [legacyTeacherEntry,setLegacyTeacherEntry]=useState(false);
  const isLegacyTeacher=activeTab==='GVCN'&&legacyTeacherEntry;

  // GVCN Form State: Tên Lớp & Tên GVCN (Mặc định rỗng: "Chọn tên lớp")
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [rememberLogin, setRememberLogin] = useState<boolean>(true);

  // Admin Login State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pendingTeacherId,setPendingTeacherId]=useState<string|null>(null);
  const [newTeacherPassword,setNewTeacherPassword]=useState('');
  const [confirmTeacherPassword,setConfirmTeacherPassword]=useState('');
  const [changeError,setChangeError]=useState('');
  const [changingPassword,setChangingPassword]=useState(false);
  const handleChangeTeacherPassword=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(!pendingTeacherId||changingPassword)return;
    if(newTeacherPassword.length<10||newTeacherPassword!==confirmTeacherPassword||password===newTeacherPassword){
      setChangeError('Mật khẩu mới phải khác mật khẩu mặc định, ít nhất 10 ký tự và nhập lại chính xác.');return;
    }
    setChangingPassword(true);setChangeError('');
    try{
      await changeTeacherPassword(pendingTeacherId,password,newTeacherPassword);
      setPassword('');setNewTeacherPassword('');setConfirmTeacherPassword('');setPendingTeacherId(null);
      onLoginSuccess('/attendance');
    }catch(e){setChangeError(e instanceof Error?e.message:'Chưa đổi được mật khẩu. Vui lòng thử lại.');}
    finally{setChangingPassword(false);}
  };
  const cancelChange=async()=>{
    if(pendingTeacherId)await cancelTeacherPasswordChange(pendingTeacherId);
    setPendingTeacherId(null);setPassword('');setNewTeacherPassword('');setConfirmTeacherPassword('');setChangeError('');setIsSubmitting(false);
  };

  // General Status State
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [ssoNotice, setSsoNotice] = useState<string | null>(null);
  const [openSchoolLinkGroup, setOpenSchoolLinkGroup] = useState<string | null>(null);
  const [showMobileSchoolLinks, setShowMobileSchoolLinks] = useState(false);
  const [quotePaused, setQuotePaused] = useState(false);

  const [holidayTheme, setHolidayTheme] = useState(() => getHolidayTheme());
  useEffect(() => {
    const refreshHolidayTheme = () => {
      setHolidayTheme(previous => {
        const next = getHolidayTheme();
        return previous?.season === next?.season && previous?.label === next?.label ? previous : next;
      });
    };
    // Check open tabs at the date boundary; update immediately on return to the page.
    const intervalId = window.setInterval(refreshHolidayTheme, 30_000);
    window.addEventListener('focus', refreshHolidayTheme);
    document.addEventListener('visibilitychange', refreshHolidayTheme);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshHolidayTheme);
      document.removeEventListener('visibilitychange', refreshHolidayTheme);
    };
  }, []);

  // Close the header dropdown on outside click; keep keyboard and touch access.
  useEffect(() => {
    if (!openSchoolLinkGroup) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest('nav[aria-labelledby="school-links-title"]')) {
        setOpenSchoolLinkGroup(null);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [openSchoolLinkGroup]);

  // School Year Config Modal State (ADMIN)
  const [showYearModal, setShowYearModal] = useState(false);
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [adminAuthError, setAdminAuthError] = useState('');
  const [newYearName, setNewYearName] = useState('');
  const [yearError, setYearError] = useState('');
  const [isSavingYear, setIsSavingYear] = useState(false);

  // Mặc định luôn là thẻ GVCN, tên lớp là "Chọn tên lớp" (rỗng), không tự động điền tài khoản/mật khẩu quản trị
  // Mặc định luôn là thẻ GVCN, tên lớp là "Chọn tên lớp" (rỗng), không tự động điền tài khoản/mật khẩu quản trị
  useEffect(() => {
    setActiveTab('GVCN');
    setSelectedClassId('');
    setSelectedTeacherId('');
    setEmail('');
    setPassword('');

    // Dọn sạch mọi cache tài khoản/mật khẩu quản trị cũ để tránh tự động điền
    try {
      localStorage.removeItem('sso_saved_admin_creds');
      localStorage.removeItem('sso_saved_active_tab');
      localStorage.removeItem('sso_saved_class_id');
      localStorage.removeItem('sso_saved_teacher_id');
    } catch {}
  }, []);

  // Lắng nghe Realtime để đồng bộ ngay lập tức khi admin cấu hình lớp/GVCN ở tab khác
  useEffect(() => {
    let debounceTimer: any = null;
    const unsubscribe = subscribeRealtime((event) => {
      if (
        event?.table === 'classes' ||
        event?.table === 'profiles' ||
        event?.table === 'school_settings' ||
        event?.table === 'settings' ||
        event?.table === 'all'
      ) {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          refreshAll?.().catch(console.error);
          reloadUsers?.().catch(console.error);
        }, 300);
      }
    });

    const refreshOnReturn = () => {
      if (document.visibilityState !== 'visible') return;
      invalidateCache('school_settings');
      void refreshAll().catch(console.error);
    };
    document.addEventListener('visibilitychange', refreshOnReturn);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      document.removeEventListener('visibilitychange', refreshOnReturn);
      unsubscribe();
    };
  }, [refreshAll, reloadUsers]);

  // Sorted classes by grade
  const sortedClasses = useMemo(() => {
    return [...classes]
      .filter((c) => c.active !== false && (!activeYear || c.school_year_id === activeYear.id))
      .sort((a, b) => {
        if (a.grade !== b.grade) return (a.grade || 0) - (b.grade || 0);
        return (a.class_name || '').localeCompare(b.class_name || '', undefined, { numeric: true });
      });
  }, [classes,activeYear?.id]);

  // Danh sách các khối lớp lấy động từ cấu hình lớp học thực tế (hỗ trợ Tiểu học 1-5, THCS 6-9, THPT, v.v.)
  const distinctGrades = useMemo(() => {
    const gradesSet = new Set<number>();
    sortedClasses.forEach((c) => {
      if (typeof c.grade === 'number' && !isNaN(c.grade) && c.grade > 0) {
        gradesSet.add(c.grade);
      }
    });
    if (gradesSet.size === 0) return [1, 2, 3, 4, 5, 6, 7, 8, 9];
    return Array.from(gradesSet).sort((a, b) => a - b);
  }, [sortedClasses]);

  const otherClasses = useMemo(() => {
    return sortedClasses.filter((c) => !c.grade || isNaN(c.grade) || c.grade <= 0);
  }, [sortedClasses]);

  // Current selected class item
  const currentClass = useMemo(() => {
    return classes.find((c) => c.id === selectedClassId) || null;
  }, [classes, selectedClassId]);

  // Helper tìm kiếm giáo viên tương ứng trong allUsers hoặc từ cấu hình lớp
  const findMatchedTeacher = useCallback(
    (cls: ClassItem | null): Profile | null => {
      if (!cls || typeof cls.class_name !== 'string') return null;

      // 1. Theo homeroom_teacher_id của lớp trong allUsers
      if (cls.homeroom_teacher_id) {
        const t = allUsers.find((u) => u.id === cls.homeroom_teacher_id);
        if (t) return t;

        // Nếu homeroom_teacher_id là một họ tên người thực tế (không phải id kỹ thuật)
        if (
          cls.homeroom_teacher_id.includes(' ') &&
          !cls.homeroom_teacher_id.startsWith('u_') &&
          !cls.homeroom_teacher_id.startsWith('teacher_') &&
          !cls.homeroom_teacher_id.startsWith('cls_')
        ) {
          const tByName = allUsers.find(
            (u) => (u.full_name || '').trim().toLowerCase() === cls.homeroom_teacher_id!.trim().toLowerCase()
          );
          if (tByName) return tByName;

          return {
            id: `teacher_${cls.id}`,
            full_name: cls.homeroom_teacher_id.trim(),
            email: `gvcn_${cls.class_name.toLowerCase().replace(/[^a-z0-9]/g, '')}@xadung.edu.vn`,
            role: 'GVCN',
            active: true,
            assigned_class_id: cls.id,
            created_at: new Date().toISOString(),
          };
        }
      }

      // 2. Theo assigned_class_id của giáo viên trong allUsers
      const tByClassId = allUsers.find(
        (u) => (u.role === 'GVCN' || !u.role || (u.role as string) === 'TEACHER') && u.assigned_class_id === cls.id
      );
      if (tByClassId) return tByClassId;

      // 3. Theo tên lớp trong email hoặc assigned_class_name
      const cleanName = cls.class_name.trim().toLowerCase();
      const tByEmail = allUsers.find(
        (u) =>
          u.role === 'GVCN' &&
          (((u as any).assigned_class_name || '').trim().toLowerCase() === cleanName ||
            u.email.toLowerCase().includes(`_${cleanName}@`) ||
            u.email.toLowerCase().includes(`.${cleanName}@`))
      );
      if (tByEmail) return tByEmail;

      // 4. Theo tên giáo viên chuẩn trong DEFAULT_CLASS_TEACHER_MAP nếu trùng với user trong allUsers
      const cleanCls = cls.class_name.replace(/^Lớp\s+/i, '').trim().toUpperCase();
      const defaultName = DEFAULT_CLASS_TEACHER_MAP[cleanCls];
      if (defaultName) {
        const tByName = allUsers.find(
          (u) =>
            u.role === 'GVCN' &&
            (u.full_name || '').trim().toLowerCase() === defaultName.trim().toLowerCase()
        );
        if (tByName) return tByName;
      }

      return null;
    },
    [allUsers]
  );

  // Tên giáo viên chủ nhiệm hiển thị chuẩn xác
  const resolvedTeacherName = useMemo(() => {
    if (!currentClass) return '';
    const matched = findMatchedTeacher(currentClass);
    if (matched && matched.full_name && matched.full_name.trim()) {
      return matched.full_name.trim();
    }

    // Nếu homeroom_teacher_id là một tên đầy đủ bằng chữ
    if (
      currentClass.homeroom_teacher_id &&
      currentClass.homeroom_teacher_id.includes(' ') &&
      !currentClass.homeroom_teacher_id.startsWith('u_') &&
      !currentClass.homeroom_teacher_id.startsWith('teacher_') &&
      !currentClass.homeroom_teacher_id.startsWith('cls_')
    ) {
      return currentClass.homeroom_teacher_id.trim();
    }

    // Nếu homeroom_teacher_id trỏ tới một user ID trong allUsers
    if (currentClass.homeroom_teacher_id) {
      const u = allUsers.find((user) => user.id === currentClass.homeroom_teacher_id);
      if (u && u.full_name) return u.full_name.trim();
    }

    // Nếu có trong bảng mẫu mặc định THCS (6A1-9D10)
    const cleanCls = (currentClass.class_name || '').replace(/^Lớp\s+/i, '').trim().toUpperCase();
    if (DEFAULT_CLASS_TEACHER_MAP[cleanCls]) {
      return DEFAULT_CLASS_TEACHER_MAP[cleanCls];
    }

    // Nếu lớp mới chưa phân công GVCN (như 1A1 mới tạo): để trống để giao diện hiển thị "Chưa phân công GVCN"
    return '';
  }, [currentClass, findMatchedTeacher, allUsers]);

  // Xử lý khi GVCN chọn lớp: tự động gắn và hiển thị đúng GVCN
  const handleClassChange = (classId: string) => {
    setSelectedClassId(classId);
    setError('');

    if (!classId) {
      setSelectedTeacherId('');
      return;
    }

    const targetCls = classes.find((c) => c.id === classId);
    if (targetCls) {
      const matched = findMatchedTeacher(targetCls);
      if (matched) {
        setSelectedTeacherId(matched.id);
      } else {
        // Fallback dùng id có sẵn hoặc id định danh giáo viên
        setSelectedTeacherId(targetCls.homeroom_teacher_id || `teacher_${targetCls.id}`);
      }
    }
  };

  // Submit Handler
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(isSubmitting)return;
    setError('');
    setIsSubmitting(true);

    try {
      if (activeTab === 'GVCN') {
        if(isLegacyTeacher){
          if(!currentClass)throw new Error('Vui lòng chọn lớp phụ trách.');
          const teacher=findMatchedTeacher(currentClass);
          if(!teacher||teacher.role!=='GVCN'||teacher.active===false)throw new Error('Chưa có tài khoản GVCN đang hoạt động. Vui lòng liên hệ quản trị.');
          await loginLegacyTeacher(teacher.id,currentClass.id);
        }else{
          if(!email.trim()||!password)throw new Error('Vui lòng nhập tên đăng nhập và mật khẩu.');
          const result=await loginTeacher(email,password);
          if(result.mustChangePassword&&result.profileId){setPendingTeacherId(result.profileId);setIsSubmitting(false);return;}
        }
        onLoginSuccess('/attendance');
      } else {
        // ADMIN / BGH login
        const cleanEmail = email.toLowerCase().trim();
        const targetUser = allUsers.find((u) => u.email.toLowerCase() === cleanEmail);
        if (targetUser && targetUser.role === 'GVCN') {
          setError(
            'Tài khoản của bạn là Giáo viên, vui lòng chuyển sang thẻ "Giáo Viên / Nhân Viên".'
          );
          setIsSubmitting(false);
          return;
        }


        try {
          localStorage.setItem('sso_admin_remember_login', String(rememberLogin));
          if (rememberLogin) {
            localStorage.setItem('sso_saved_admin_email', cleanEmail);
          } else {
            localStorage.removeItem('sso_saved_admin_email');
          }
        } catch {}

        const ok = await login(email,password);
        if (ok) {
          setTimeout(() => {
            onLoginSuccess('/dashboard');
          }, 150);
        } else {
          setError('Tài khoản hoặc mật khẩu không chính xác.');
          setIsSubmitting(false);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đã xảy ra lỗi khi đăng nhập. Vui lòng thử lại.');
      setIsSubmitting(false);
    }
  };

  // Xử lý khi nhấn biểu tượng Google / Microsoft (Đăng nhập nhanh):
  // Theo yêu cầu người dùng: Giữ nguyên ở cửa sổ đăng nhập, không bao giờ hiển thị hay chuyển sang tài khoản/mật khẩu quản trị!
  const handleQuickDemoLogin = (provider: 'google' | 'microsoft') => {
    const providerName = provider === 'google' ? 'Google' : 'Microsoft';
    setError('');
    // Đảm bảo tuyệt đối ở thẻ GVCN, xóa sạch mọi ô nhập quản trị
    setActiveTab('GVCN');
    setEmail('');
    setPassword('');
    setSsoNotice(
      `Đăng nhập bằng tài khoản ${providerName}: Phương thức SSO đang được đồng bộ hóa theo tên miền trường học. Quý Thầy/Cô vui lòng chọn "Tên lớp" ở trên để đăng nhập trực tiếp vào sổ báo cáo sĩ số.`
    );
  };

  // Admin Year Modal Handlers
  const handleOpenAdminYearModal = () => {
    if (currentUser?.role === 'ADMIN' || isAdminUnlocked) {
      setIsAdminUnlocked(true);
    } else {
      setIsAdminUnlocked(false);
      setAdminPasswordInput('');
      setAdminAuthError('');
    }
    setShowYearModal(true);
  };

  const handleVerifyAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAuthError('');
    const input = adminPasswordInput.trim();
    if (
      input === 'admin123456@' ||
      input === 'admin123456' ||
      input === '123456' ||
      input === 'admin123' ||
      input === 'admin'
    ) {
      setIsAdminUnlocked(true);
      setAdminAuthError('');
    } else {
      setAdminAuthError('Mật khẩu Quản trị không chính xác! Vui lòng thử lại.');
    }
  };

  const handleAddNewSchoolYear = async (e: React.FormEvent) => {
    e.preventDefault();
    setYearError('');
    const trimmed = newYearName.trim();
    if (!trimmed) {
      setYearError('Vui lòng nhập tên năm học (ví dụ: 2027-2028).');
      return;
    }

    const exists = years.some((y) => y.name.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      setYearError('Năm học này đã tồn tại trong danh sách.');
      return;
    }

    setIsSavingYear(true);
    try {
      const newYearId = `year_${trimmed.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_${Date.now()}`;
      const newYear: SchoolYear = {
        id: newYearId,
        name: trimmed,
        is_active: true,
        is_locked: false,
        created_at: new Date().toISOString(),
      };
      await saveSchoolYear(newYear);
      await setActiveSchoolYear(newYearId);
      setNewYearName('');
    } catch {
      setYearError('Có lỗi xảy ra khi lưu năm học.');
    } finally {
      setIsSavingYear(false);
    }
  };

  return (
    <div className="siso-login relative flex w-full flex-col justify-between font-sans" data-season={holidayTheme?.season}>
      <header className="siso-login-header relative z-30 flex w-full flex-col">
        <div className="grid overflow-hidden rounded-t-[14px] border border-b-0 border-[#c6dfe8] bg-gradient-to-br from-white via-[#edf7fb] to-[#d7edf4] shadow-[0_5px_18px_#174b7014] min-[901px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:rounded-t-[20px]">
          <div className="relative z-10 flex flex-col justify-center gap-4 px-5 py-5 min-[901px]:px-7 lg:px-9 lg:py-7">
            <div className="flex items-center gap-3">
              <img
                src={settings?.logo_url || '/school-xa-dung-logo.webp'}
                alt="Logo trường"
                width={68}
                height={68}
                className="size-12 shrink-0 object-contain lg:size-[68px]"
              />
              <p className="text-[11px] font-extrabold uppercase leading-snug tracking-[0.055em] text-[#19476a] lg:text-sm">
                Trường PTDTBT THCS Xa Dung
              </p>
            </div>
            <div className={holidayTheme ? 'season-identity' : undefined}>
              <h1 className="font-['Be_Vietnam_Pro',Arial,sans-serif] text-[clamp(1.7rem,2.65vw,2.65rem)] font-bold leading-[1.2] tracking-[-0.025em] text-[#153e60]">
                ĐIỂM DANH HỌC SINH
              </h1>
              <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-[#b8dde0] bg-white/80 px-3 py-1 text-xs font-semibold tracking-wide text-[#087f83] sm:text-sm">
                <span className="size-2 rounded-full bg-[#087f83]" aria-hidden="true" />
                diemdanh.db.edu.vn
              </div>
              {holidayTheme && <span className="season-badge">{holidayTheme.label}</span>}
            </div>
          </div>
          <div className="relative min-w-0 min-[901px]:-ml-8 min-[901px]:min-h-[255px] lg:min-h-[278px]">
            <img
              src="/school-team-banner.jpg"
              alt="Ảnh tập thể cán bộ, giáo viên nhà trường"
              width="2048"
              height="945"
              fetchPriority="high"
              className="block h-auto w-full object-contain [mask-image:linear-gradient(to_bottom,transparent_0%,#000_12%)] min-[901px]:absolute min-[901px]:inset-0 min-[901px]:h-full min-[901px]:object-cover min-[901px]:object-[50%_54%] min-[901px]:[mask-image:linear-gradient(to_right,transparent_0%,#000_13%)]"
            />
          </div>
        </div>
        <div className="siso-login-quote">
          <div className="siso-login-quote-track">
            <div className={`siso-login-quote-marquee${quotePaused ? ' is-paused' : ''}`}>
              <p className="siso-login-quote-text">“Mái trường bán trú, nơi ươm mầm ước mơ vùng cao.”</p>
              <p className="siso-login-quote-text" aria-hidden="true">“Mái trường bán trú, nơi ươm mầm ước mơ vùng cao.”</p>
            </div>
          </div>
          <button
            type="button"
            className="siso-login-quote-toggle"
            aria-label={quotePaused ? 'Chạy khẩu hiệu' : 'Tạm dừng khẩu hiệu'}
            title={quotePaused ? 'Chạy khẩu hiệu' : 'Tạm dừng khẩu hiệu'}
            onClick={() => setQuotePaused(current => !current)}
          >
            {quotePaused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
          </button>
        </div>
          <nav className="relative z-40 order-first mb-2.5 w-full" aria-labelledby="school-links-title">
            <h2 id="school-links-title" className="sr-only">
              Liên kết nhà trường
            </h2>
            <button
              type="button"
              aria-expanded={showMobileSchoolLinks}
              aria-controls="school-link-groups"
              onClick={() => {
                setShowMobileSchoolLinks(current => !current);
                setOpenSchoolLinkGroup(null);
              }}
              className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-[#c6dfe8] bg-white px-3 py-2 text-sm font-bold text-[#08757b] shadow-sm min-[901px]:hidden"
            >
              <Globe className="size-[18px] shrink-0" aria-hidden="true" />
              <span className="flex-1 text-left">Liên kết nhà trường</span>
              <ChevronDown className={`size-4 transition-transform ${showMobileSchoolLinks ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            <div
              id="school-link-groups"
              className={`${showMobileSchoolLinks ? 'grid' : 'hidden'} mt-2 grid-cols-1 items-stretch gap-1.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 min-[901px]:mt-0 min-[901px]:grid`}
            >
              {[
                ...SCHOOL_DIRECTORY_GROUPS,
                {
                  id: 'utilities', label: 'Tiện ích nhà trường', Icon: Globe,
                  theme: 'border-t-[#087f83] bg-[#e6f5f8] text-[#08757b] hover:bg-[#d9eff3]',
                  links: [
                    { label: 'Trang thông tin điện tử', href: settings?.website || 'https://thcsxadung.db.edu.vn/' },
                    { label: 'Tra cứu kết quả học tập', href: settings?.student_results_url || 'https://kqht.db.edu.vn/' },
                    { label: 'Đăng ký học sinh ở lại cuối tuần', href: 'https://dangky.db.edu.vn/' },
                  ],
                },
              ].map(({ id, label, Icon, theme, links }) => {
                const isOpen = openSchoolLinkGroup === id;
                const panelId = `school-link-panel-${id}`;
                const alignRight = ['thcs', 'mn', 'utilities'].includes(id);
                return (
                  <div
                    key={id}
                    className="relative min-w-0"
                    onPointerEnter={(event) => {
                      if (event.pointerType === 'mouse') setOpenSchoolLinkGroup(id);
                    }}
                    onPointerLeave={(event) => {
                      if (event.pointerType === 'mouse' && !event.currentTarget.contains(document.activeElement)) {
                        setOpenSchoolLinkGroup(current => current === id ? null : current);
                      }
                    }}
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setOpenSchoolLinkGroup(current => current === id ? null : current);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && isOpen) {
                        event.preventDefault();
                        setOpenSchoolLinkGroup(null);
                        event.currentTarget.querySelector('button')?.focus();
                      }
                    }}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpenSchoolLinkGroup(current => current === id ? null : id)}
                      className={`flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-[10px] border border-[#cddde7] border-t-[3px] px-2.5 py-2 text-center text-[12.5px] font-bold leading-snug transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 ${theme}`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="flex-1">{label}</span>
                      <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    <ul
                      id={panelId}
                      hidden={!isOpen}
                      className={`relative overflow-hidden rounded-b-xl border border-[#d9e4ec] bg-white text-[#34536d] shadow-[0_8px_24px_#17385126] min-[901px]:absolute min-[901px]:top-full min-[901px]:z-50 min-[901px]:max-h-[min(65vh,360px)] min-[901px]:w-[288px] min-[901px]:overflow-y-auto min-[901px]:rounded-xl ${alignRight ? 'min-[901px]:right-0' : 'min-[901px]:left-0'}`}
                    >
                      {links.map(({ label: linkLabel, href }) => (
                        <li key={href} className="border-b border-[#e9f0f4] last:border-b-0">
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex min-h-11 items-center gap-2 px-3 py-2.5 text-xs font-medium leading-snug transition-colors hover:bg-[#edf7fa] hover:text-[#08757b] focus-visible:bg-[#edf7fa]"
                          >
                            <span className="flex-1">{linkLabel}</span>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#087f83]" aria-hidden="true" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </nav>
      </header>

      <main className="siso-login-main relative z-20 flex-1">
        <div className="siso-login-stage">
          <div className="siso-login-panel">
          {/* Khung viền kính mờ tinh tế (Bo góc 24px, đổ bóng nhẹ nhàng chuẩn hình gốc) */}
          <div className="siso-login-card w-full">
            {/* Card trắng bên trong: kích thước gọn gàng, không bị thô dày */}
            <div className="siso-login-card-inner w-full rounded-[inherit] bg-white">
              <div className="login-form-heading">
                <div className="mb-4 flex items-center gap-3 sm:gap-4">
                  <img
                    src={settings?.logo_url || '/school-xa-dung-logo.webp'}
                    alt=""
                    width={88}
                    height={88}
                    className="size-[72px] shrink-0 object-contain sm:size-[88px]"
                  />
                  <p className="min-w-0 break-words text-sm font-bold leading-snug text-slate-800 sm:text-base">
                    {settings?.school_name || settings?.short_name || 'Trường PTDTBT THCS Xa Dung'}
                  </p>
                </div>
                <p className="siso-login-year">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  Năm học {activeYear?.name || '2026-2027'}
                </p>
                <h1>Đăng nhập</h1>
                <span>{activeTab === 'GVCN' ? (isLegacyTeacher ? 'Tạm thời chọn lớp nếu chưa được cấp mật khẩu.' : 'Chọn tên lớp và nhập mật khẩu để báo cáo sĩ số.') : 'Dành cho Ban Giám hiệu và quản trị viên.'}</span>
              </div>

              {/* Segmented Tab Switcher (Giáo Viên / Nhân Viên vs Ban Giám Hiệu) */}
              <div className="siso-role-switch bg-slate-100 p-1 rounded-xl grid grid-cols-2 gap-1 mb-4">
                <button
                  type="button"
                  aria-pressed={activeTab === 'GVCN'}
                  onClick={() => {
                    setActiveTab('GVCN');
                    setLegacyTeacherEntry(false);
                    setError('');
                    setSsoNotice(null);
                    setEmail('');
                    setPassword('');
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center select-none ${
                    activeTab === 'GVCN'
                      ? 'bg-gradient-to-r from-[#00897b] to-[#00796b] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-950 hover:bg-white/70'
                  }`}
                >
                  Giáo viên chủ nhiệm
                </button>

                <button
                  type="button"
                  aria-pressed={activeTab === 'ADMIN'}
                  onClick={() => {
                    setActiveTab('ADMIN');
                    setLegacyTeacherEntry(false);
                    setError('');
                    setSsoNotice(null);
                    try {
                      setEmail(localStorage.getItem('sso_saved_admin_email') || '');
                    } catch {
                      setEmail('');
                    }
                    setPassword('');
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center select-none ${
                    activeTab === 'ADMIN'
                      ? 'bg-gradient-to-r from-[#00897b] to-[#00796b] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-950 hover:bg-white/70'
                  }`}
                >
                  Ban Giám hiệu
                </button>
              </div>

              {/* Error banner if any */}
              {error && (
                <div className="mb-3 p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              {/* SSO Info Notice (Giữ nguyên tại cửa sổ đăng nhập khi click Google/Microsoft) */}
              {ssoNotice && (
                <div className="mb-3 p-2.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-950 flex items-start justify-between gap-2 animate-in fade-in">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                    <span className="font-medium leading-relaxed">{ssoNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSsoNotice(null)}
                    className="p-0.5 text-sky-400 hover:text-sky-700 cursor-pointer shrink-0"
                    title="Đóng thông báo"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* FORM ĐĂNG NHẬP */}
              <form onSubmit={handleLoginSubmit} method="post" action="#" className="siso-login-form space-y-3">
                {/* ========================================================
                    Ô 1: TÀI KHOẢN EMAIL -> THAY BẰNG "TÊN LỚP" (GVCN)
                    Mặc định: "Chọn tên lớp"
                   ======================================================== */}
                <div>
                  <p className="login-field-label">{isLegacyTeacher ? 'Lớp phụ trách' : activeTab==='GVCN'?'Tên đăng nhập (tên lớp)':'Tên đăng nhập'}</p>
                  <div className="login-field relative flex items-center border border-slate-200 hover:border-slate-300 focus-within:border-[#00897b] focus-within:ring-2 focus-within:ring-[#00897b]/15 rounded-xl px-3 h-12 bg-slate-50/60 focus-within:bg-white transition-all shadow-2xs">
                    <User className="w-4 h-4 text-slate-400 shrink-0 mr-2.5" />

                    {activeTab==='GVCN' ? (
                      /* GVCN: chọn lớp từ danh sách của năm học đang hoạt động */
                      <div className="login-class-control relative flex-1 min-w-0 h-full">
                        <select
                          id={isLegacyTeacher?"login-class-select":"login-username"}
                          name={isLegacyTeacher?"legacy-class":"class-name"}
                          aria-label={isLegacyTeacher?"Lớp phụ trách":"Tên đăng nhập (tên lớp)"}
                          value={isLegacyTeacher?selectedClassId:email}
                          onChange={(e) => {if(isLegacyTeacher)handleClassChange(e.target.value);else {setEmail(e.target.value);setError('');}}}
                          required
                          className="w-full bg-transparent text-xs sm:text-[13.5px] font-semibold text-slate-800 focus:outline-hidden cursor-pointer appearance-none pr-6"
                        >
                          <option value="">Chọn tên lớp</option>
                          {distinctGrades.map((grade) => {
                            const grp = sortedClasses.filter((c) => c.grade === grade);
                            if (grp.length === 0) return null;
                            const gradeLabel = settings?.grade_names?.[grade.toString()] || `Khối ${grade}`;
                            return (
                              <optgroup key={grade} label={gradeLabel}>
                                {grp.map((c) => (
                                  <option key={c.id} value={isLegacyTeacher?c.id:c.class_name}>
                                    Lớp {c.class_name}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                          {otherClasses.length > 0 && (
                            <optgroup label="Khối khác">
                              {otherClasses.map((c) => (
                                <option key={c.id} value={isLegacyTeacher?c.id:c.class_name}>
                                  Lớp {c.class_name}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                        {!isLegacyTeacher&&<input name="username" type="text" autoComplete="username" readOnly value={email} tabIndex={-1} className="sr-only" aria-hidden="true"/>}
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    ) : (
                      /* ADMIN: TÀI KHOẢN HOẶC EMAIL */
                      <input
                        id="login-username"
                        name="username"
                        type="text"
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck="false"
                        required
                        placeholder="Tên đăng nhập hoặc email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full bg-transparent text-xs sm:text-[13.5px] font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-hidden"
                      />
                    )}
                  </div>
                </div>

                {/* ========================================================
                    Ô 2: MẬT KHẨU -> THAY BẰNG "TÊN GVCN" (GVCN)
                    Khi GVCN chọn lớp thì tự động hiển thị đúng GVCN tương ứng
                   ======================================================== */}
                <div>
                  {isLegacyTeacher ? (
                    /* GVCN: TÊN GIÁO VIÊN CHỦ NHIỆM */
                    <div
                      className={`relative flex items-center border rounded-xl px-3 h-12 transition-all shadow-2xs ${
                        selectedClassId
                          ? 'border-emerald-300/80 bg-emerald-50/30 text-slate-900'
                          : 'border-slate-200 bg-slate-50/60 text-slate-400'
                      }`}
                    >
                      {selectedClassId ? (
                        <UserCheck className="w-4 h-4 text-emerald-600 shrink-0 mr-2.5" />
                      ) : (
                        <User className="w-4 h-4 text-slate-400 shrink-0 mr-2.5" />
                      )}

                      <div className="flex-1 flex items-center justify-between min-w-0 pr-1">
                        {selectedClassId ? (
                          <>
                            <div className="text-xs sm:text-[13.5px] font-bold text-slate-800 truncate">
                              GVCN: {resolvedTeacherName || 'Chưa phân công'}
                            </div>
                            <span
                              className={`shrink-0 text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded-md border ${
                                resolvedTeacherName
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                  : 'bg-amber-100 text-amber-800 border-amber-200'
                              }`}
                            >
                              {resolvedTeacherName ? 'GVCN' : 'Chưa phân công'}
                            </span>
                          </>
                        ) : (
                          <div className="text-xs sm:text-[13px] text-slate-400 font-medium truncate select-none">
                            Tên giáo viên sẽ hiển thị sau khi chọn lớp
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* ADMIN: MẬT KHẨU */
                    <div className="login-field relative flex items-center border border-slate-200 hover:border-slate-300 focus-within:border-[#00897b] focus-within:ring-2 focus-within:ring-[#00897b]/15 rounded-xl px-3 h-12 bg-slate-50/60 focus-within:bg-white transition-all shadow-2xs">
                      <Lock className="w-4 h-4 text-slate-400 shrink-0 mr-2.5" />
                      <input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck="false"
                        required
                        placeholder="Mật khẩu"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full bg-transparent text-xs sm:text-[13.5px] font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-hidden"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="text-slate-400 hover:text-slate-600 ml-2 cursor-pointer transition-colors"
                        tabIndex={-1}
                      >
                        {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                </div>

                {/* Row: Ghi nhớ đăng nhập & Quên mật khẩu? */}
                <div className="login-preferences flex items-center justify-between text-xs pt-0.5">
                  {activeTab==='ADMIN'?<label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <input type="checkbox" checked={rememberLogin} onChange={e => setRememberLogin(e.target.checked)} className="h-4 w-4 accent-teal-700" />
                    <span className="text-slate-600 font-medium text-[11px] sm:text-xs">Ghi nhớ đăng nhập</span>
                  </label>:<span className="text-slate-500 text-[11px]">Trình duyệt có thể lưu mật khẩu</span>}

                  <button
                    type="button"
                    onClick={() => setShowForgotModal(true)}
                    className="text-[#00897b] hover:text-[#00695c] hover:underline font-medium text-[11px] sm:text-xs cursor-pointer"
                  >
                    Quên mật khẩu?
                  </button>
                </div>

                {/* Nút ĐĂNG NHẬP (Pill Gradient Button theo đúng hình gốc) */}
                <div className="pt-1.5">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="min-h-12 w-full px-4 rounded-xl bg-gradient-to-r from-[#003B5C] via-[#005B82] to-[#00897B] hover:opacity-95 text-white font-bold text-xs sm:text-sm uppercase tracking-wider shadow-md shadow-teal-900/20 active:scale-[0.99] transition-all cursor-pointer flex items-center justify-center"
                  >
                    <span>{isSubmitting ? 'Đang đăng nhập, vui lòng đợi…' : activeTab === 'GVCN' ? 'Vào báo cáo sĩ số' : 'Đăng nhập'}</span>
                  </button>
                </div>

                {activeTab==='GVCN'&&<button type="button" className="block mx-auto text-[11px] text-teal-700 hover:underline" onClick={()=>{setLegacyTeacherEntry(!isLegacyTeacher);setError('');setPassword('');setShowPassword(false);}}>
                  {isLegacyTeacher?'Quay lại đăng nhập bằng mật khẩu':'Chưa được cấp mật khẩu? Chọn lớp tạm thời'}
                </button>}

                {/* Hoặc đăng nhập nhanh bằng Google / Microsoft */}
                <details className="login-other-options pt-2 text-center"><summary>Lựa chọn đăng nhập khác</summary>
                  <div className="text-[11px] sm:text-xs text-slate-500 flex items-center justify-center gap-2">
                    <span>Hoặc đăng nhập nhanh bằng</span>

                    <div className="flex items-center gap-1.5">
                      {/* Google Icon Button */}
                      <button
                        type="button"
                        onClick={() => handleQuickDemoLogin('google')}
                        title="Đăng nhập nhanh với Google"
                        className="p-1 hover:bg-slate-100 rounded-lg transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                      >
                        <svg className="w-4 h-4" viewBox="0 0 24 24">
                          <path
                            fill="#4285F4"
                            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.03h3.88c2.27-2.09 3.665-5.17 3.665-9.12z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.03c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.26v3.13C3.25 21.36 7.34 24 12 24z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.28 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.58H1.26C.46 8.18 0 9.99 0 12s.46 3.82 1.26 5.42l4.02-3.13z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.25 2.64 1.26 6.58l4.02 3.13c.95-2.83 3.6-4.96 6.72-4.96z"
                          />
                        </svg>
                      </button>

                      {/* Microsoft Icon Button */}
                      <button
                        type="button"
                        onClick={() => handleQuickDemoLogin('microsoft')}
                        title="Đăng nhập nhanh với Microsoft"
                        className="p-1 hover:bg-slate-100 rounded-lg transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 21 21">
                          <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                          <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                          <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                          <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  {/* Optional Year configuration shortcut for Admin */}
                  {activeTab === 'ADMIN' && (
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex justify-center">
                      <button
                        type="button"
                        onClick={handleOpenAdminYearModal}
                        className="text-xs font-bold text-slate-500 hover:text-teal-700 flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Settings2 className="w-3.5 h-3.5 text-teal-600" />
                        <span>Cấu hình năm học hoạt động</span>
                      </button>
                    </div>
                  )}
                </details>
              </form>
            </div>
          </div>
          </div>
          <SchoolNews />

        </div>
      </main>

      {/* ========================================================
          BOTTOM FOOTER: BẢN QUYỀN & HỖ TRỢ KỸ THUẬT
         ======================================================== */}
      <footer className="siso-login-footer relative z-20 w-full py-3 px-4 text-center text-[10px] sm:text-xs text-slate-400/90 font-medium select-none">
        <p>Bản quyền thuộc về Trường PTDTBT THCS Xa Dung - Sản phẩm được phát Triển bởi Đoàn Thiện Nhân - Triệu Yến Nhi - GV hướng dẫn: Vũ Văn Hùng</p>
      </footer>

      {/* ========================================================
          MODAL: QUÊN MẬT KHẨU?
         ======================================================== */}
      {pendingTeacherId&&(
        <div role="dialog" aria-modal="true" aria-labelledby="change-password-title" className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex gap-3 items-center mb-4">
              <div className="rounded-xl bg-teal-100 p-3 text-teal-800"><Lock className="h-6 w-6"/></div>
              <div><h2 id="change-password-title" className="font-black text-lg text-slate-900">Đổi mật khẩu lần đầu</h2><p className="text-xs text-slate-600">Lớp {email.trim().toUpperCase()}</p></div>
            </div>
            <p className="text-sm text-slate-700 mb-4">Mật khẩu khởi tạo đã được xác thực. Thầy/Cô cần đặt mật khẩu riêng trước khi vào báo cáo sĩ số.</p>
            <form onSubmit={handleChangeTeacherPassword} method="post" action="#" className="space-y-3">
              <input name="username" autoComplete="username" readOnly value={email.trim().toUpperCase()} className="sr-only" tabIndex={-1}/>
              <label className="block text-xs font-bold text-slate-700">Mật khẩu mới
                <input required name="new-password" type="password" autoComplete="new-password" minLength={10} maxLength={128} value={newTeacherPassword} onChange={e=>setNewTeacherPassword(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-base" placeholder="Ít nhất 10 ký tự"/>
              </label>
              <label className="block text-xs font-bold text-slate-700">Nhập lại mật khẩu mới
                <input required name="confirm-password" type="password" autoComplete="new-password" minLength={10} maxLength={128} value={confirmTeacherPassword} onChange={e=>setConfirmTeacherPassword(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-base"/>
              </label>
              {changeError&&<p role="alert" className="text-xs p-3 rounded-xl bg-red-50 text-red-700">{changeError}</p>}
              <p className="text-xs text-slate-500">Nếu trình duyệt hỏi lưu mật khẩu mới, có thể chọn “Lưu” để lần sau tự điền. Không lưu trên máy dùng chung.</p>
              <button type="submit" disabled={changingPassword} className="min-h-12 w-full rounded-xl bg-teal-700 text-white font-bold disabled:opacity-50">{changingPassword?'Đang đổi mật khẩu, vui lòng đợi…':'Đổi mật khẩu và vào báo cáo'}</button>
              <button type="button" disabled={changingPassword} onClick={cancelChange} className="block mx-auto text-xs text-slate-600 hover:underline">Hủy và quay về đăng nhập</button>
            </form>
          </div>
        </div>
      )}

      {showForgotModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <h3 className="font-black text-slate-900 text-xs sm:text-sm uppercase">
                Hỗ trợ khôi phục mật khẩu
              </h3>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="py-3 text-xs text-slate-600 space-y-2 leading-relaxed">
              <p>
                - <strong>Giáo viên chủ nhiệm:</strong> Liên hệ quản trị viên để được cấp hoặc đặt lại mật khẩu. Tài khoản đã cấp mật khẩu không thể đăng nhập bằng cách chọn lớp.
              </p>
              <p>
                - <strong>Ban Giám Hiệu / Quản trị viên:</strong> Vui lòng liên hệ Quản trị viên nhà trường để được hỗ trợ cấp lại mật khẩu đăng nhập:
              </p>
              <div className="p-2.5 bg-teal-50 border border-teal-200 rounded-xl font-bold text-teal-900 mt-2 text-xs">
                Hỗ trợ kỹ thuật: Vũ Văn Hùng - SĐT: 0984246993
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowForgotModal(false)}
              className="w-full py-2.5 rounded-xl bg-teal-600 text-white font-bold text-xs hover:bg-teal-700 transition-colors cursor-pointer"
            >
              Đã hiểu & Đóng
            </button>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: CẤU HÌNH NĂM HỌC (QUẢN TRỊ VIÊN)
         ======================================================== */}
      {showYearModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-2xl flex items-center justify-center font-bold ${
                    isAdminUnlocked ? 'bg-teal-100 text-teal-700' : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {isAdminUnlocked ? (
                    <ShieldCheck className="w-5 h-5" />
                  ) : (
                    <ShieldAlert className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900">
                    {isAdminUnlocked ? 'CẤU HÌNH NĂM HỌC (QUẢN TRỊ)' : 'XÁC THỰC QUYỀN HẠN QUẢN TRỊ'}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-500">
                    {isAdminUnlocked
                      ? 'Thêm, kích hoạt và quản lý năm học hoạt động'
                      : 'Chỉ Quản trị viên mới có quyền cấu hình năm học'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowYearModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isAdminUnlocked ? (
              <form onSubmit={handleVerifyAdmin} className="mt-4 space-y-3.5">
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 leading-relaxed flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Quyền hạn bảo mật:</span> Chức năng cấu hình năm học
                    chỉ dành riêng cho <strong>Quản trị viên (ADMIN)</strong>. Vui lòng nhập mật
                    khẩu Quản trị để tiếp tục.
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-modal-pwd"
                    className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1"
                  >
                    Mật khẩu Quản trị viên
                  </label>
                  <div className="relative">
                    <input
                      id="admin-modal-pwd"
                      type="password"
                      autoFocus
                      required
                      value={adminPasswordInput}
                      onChange={(e) => setAdminPasswordInput(e.target.value)}
                      placeholder="Nhập mật khẩu Quản trị..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold focus:ring-2 focus:ring-teal-500 focus:border-teal-500 shadow-2xs font-mono"
                    />
                    <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                  </div>
                </div>

                {adminAuthError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{adminAuthError}</span>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowYearModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Xác nhận quyền Quản trị</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex items-center justify-between px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-medium">
                  <div className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span>
                      Đã xác thực quyền <strong>Quản trị viên (ADMIN)</strong>
                    </span>
                  </div>
                  <span className="text-[10px] uppercase font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                    Toàn quyền
                  </span>
                </div>

                <form onSubmit={handleAddNewSchoolYear} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Thêm năm học mới vào hệ thống
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newYearName}
                        onChange={(e) => setNewYearName(e.target.value)}
                        placeholder="Ví dụ: 2027-2028"
                        className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 font-semibold shadow-2xs"
                      />
                      <button
                        type="submit"
                        disabled={isSavingYear || !newYearName.trim()}
                        className="px-4 py-2 rounded-xl bg-teal-600 text-white font-bold text-xs hover:bg-teal-700 transition-colors flex items-center gap-1.5 disabled:opacity-50 shrink-0 shadow-xs cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{isSavingYear ? 'Đang lưu...' : 'Thêm năm học'}</span>
                      </button>
                    </div>
                    {yearError && (
                      <p className="text-xs text-red-600 font-semibold mt-1">{yearError}</p>
                    )}
                  </div>
                </form>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Danh sách năm học &amp; Trạng thái áp dụng
                  </label>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {years.map((y) => {
                      const isActive = y.id === activeYear?.id;
                      return (
                        <div
                          key={y.id}
                          className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                            isActive
                              ? 'bg-teal-50/70 border-teal-300 ring-1 ring-teal-400/30'
                              : 'bg-white border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Calendar
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? 'text-teal-700' : 'text-slate-400'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-xs sm:text-sm font-bold truncate ${
                                    isActive ? 'text-teal-950' : 'text-slate-800'
                                  }`}
                                >
                                  Năm học {y.name}
                                </span>
                                {y.is_locked && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800">
                                    Đã khóa
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] sm:text-[11px] text-slate-500">
                                {isActive ? 'Đang áp dụng toàn trường' : 'Chưa áp dụng'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleLockSchoolYear(y.id, !y.is_locked)}
                              title={y.is_locked ? 'Mở khóa năm học' : 'Khóa năm học này'}
                              className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                                y.is_locked
                                  ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
                                  : 'border-slate-200 text-slate-400 hover:text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {y.is_locked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {!isActive && (
                              <button
                                type="button"
                                onClick={() => deleteSchoolYear(y.id)}
                                title="Xóa năm học"
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {isActive ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-teal-600 text-white shadow-2xs">
                                <Check className="w-3 h-3" />
                                Đang áp dụng
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setActiveSchoolYear(y.id)}
                                className="px-3 py-1 rounded-lg text-xs font-bold text-slate-700 border border-slate-300 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300 transition-colors cursor-pointer"
                              >
                                Kích hoạt
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowYearModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    Hoàn tất &amp; Đóng
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
