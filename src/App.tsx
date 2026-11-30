import {ResearchPage} from './pages/ResearchPage';
import {StaffChatUIProvider} from './contexts/StaffChatUIContext';
const OperationsCenterPage = lazy(() => import('./pages/OperationsCenterPage').then(m => ({default:m.OperationsCenterPage})));
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SchoolProvider, useSchool } from './contexts/SchoolContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { GVCNUnreportedAlertBanner } from './components/GVCNUnreportedAlertBanner';
import { LoginPage } from './pages/LoginPage';
const DashboardPage = lazy(() => import('./pages/DashboardPage').then(m => ({default:m.DashboardPage})));
const AttendanceInputPage = lazy(() => import('./pages/AttendanceInputPage').then(m => ({default:m.AttendanceInputPage})));
const DailyReportPage = lazy(() => import('./pages/DailyReportPage').then(m => ({default:m.DailyReportPage})));
const WeeklyReportPage = lazy(() => import('./pages/WeeklyReportPage').then(m => ({default:m.WeeklyReportPage})));
const MonthlyReportPage = lazy(() => import('./pages/MonthlyReportPage').then(m => ({default:m.MonthlyReportPage})));
const AttendanceRankingPage = lazy(() => import('./pages/AttendanceRankingPage').then(m => ({default:m.AttendanceRankingPage})));
const ChartsPage = lazy(() => import('./pages/ChartsPage').then(m => ({default:m.ChartsPage})));
const ClassesManagementPage = lazy(() => import('./pages/ClassesManagementPage').then(m => ({default:m.ClassesManagementPage})));
const UsersManagementPage = lazy(() => import('./pages/UsersManagementPage').then(m => ({default:m.UsersManagementPage})));
const SettingsSchoolPage = lazy(() => import('./pages/SettingsSchoolPage').then(m => ({default:m.SettingsSchoolPage})));
const SettingsCampusesPage = lazy(() => import('./pages/SettingsCampusesPage').then(m => ({default:m.SettingsCampusesPage})));
const SettingsIndicatorsPage = lazy(() => import('./pages/SettingsIndicatorsPage').then(m => ({default:m.SettingsIndicatorsPage})));
const SettingsReportTemplatePage = lazy(() => import('./pages/SettingsReportTemplatePage').then(m => ({default:m.SettingsReportTemplatePage})));
const SettingsSupabasePage = lazy(() => import('./pages/SettingsSupabasePage').then(m => ({default:m.SettingsSupabasePage})));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(m => ({default:m.ProfilePage})));
const BoardingManagementPage = lazy(() => import('./pages/BoardingManagementPage').then(m => ({default:m.BoardingManagementPage})));
const AIPredictiveDropoutPage = lazy(() => import('./pages/AIPredictiveDropoutPage').then(m => ({default:m.AIPredictiveDropoutPage})));
const AITeacherAssistantPage = lazy(() => import('./pages/AITeacherAssistantPage').then(m => ({default:m.AITeacherAssistantPage})));
import { StaffChat } from './components/StaffChat';
import { TeacherAIAssistant } from './components/TeacherAIAssistant';
import { AIAssistantModal } from './components/AIAssistantModal';
import {
  School,
  LayoutDashboard,
  ClipboardList,
  Calendar,
  User,
  Code2,
  Utensils,
  FileSpreadsheet,
  Bot,
  Mic,
  Sparkles,
} from 'lucide-react';

const AppContent: React.FC = () => {
  const { currentUser, isGVCN, isAdmin, isBGH, loading } = useAuth();
  const { settings, activeYear, classes } = useSchool();

  // Navigation state
  const [currentPath, setCurrentPath] = useState<string>(() => {
    return '/dashboard';
  });

  // Desktop sidebar collapsed state
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('app_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('app_sidebar_collapsed', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Selected class & date for direct navigation to attendance
  const [selectedClassForInput, setSelectedClassForInput] = useState<{ classId?: string; date?: string }>({});

  // AI Assistant Modal state
  const [isAIAssistantOpen, setIsAIAssistantOpen] = useState(false);
  const [showAIGreeting,setShowAIGreeting]=useState(false);
  const greetedUsers=React.useRef(new Set<string>());
  useEffect(()=>{setIsAIAssistantOpen(false);setShowAIGreeting(false);},[currentUser?.id]);
  useEffect(()=>{
    if(loading||!currentUser||!isGVCN||currentPath!=='/attendance')return;
    const key=`siso_ai_greeting_${currentUser.id}`;
    if(greetedUsers.current.has(key))return;
    greetedUsers.current.add(key);
    try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,'1');}catch{}
    setShowAIGreeting(true);
  },[loading,currentUser?.id,isGVCN,currentPath]);

  const handleNavigate = (path: string) => {
    if (path === '/attendance') {
      setSelectedClassForInput({});
    }
    setCurrentPath(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectClassForInput = (classId: string, date: string) => {
    setSelectedClassForInput({ classId, date });
    setCurrentPath('/attendance');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Find user's assigned class name if GVCN
  const assignedClass = classes.find(
    (c) => (currentUser?.assigned_class_id && c.id === currentUser.assigned_class_id) || (currentUser?.id && c.homeroom_teacher_id === currentUser.id)
  );

  // Listen to hash changes and app_navigate custom events for sub-settings tabs navigation
  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash.replace(/^#/, '');
      if (hash && hash.startsWith('/')) {
        handleNavigate(hash);
      }
    };
    const handleCustomNav = (e: any) => {
      if (e.detail?.path) {
        handleNavigate(e.detail.path);
      }
    };

    handleHash();
    window.addEventListener('hashchange', handleHash);
    window.addEventListener('app_navigate', handleCustomNav);

    return () => {
      window.removeEventListener('hashchange', handleHash);
      window.removeEventListener('app_navigate', handleCustomNav);
    };
  }, []);

  // Default routing for GVCN on app load
  useEffect(() => {
    if (!loading && currentUser?.role === 'GVCN' && currentPath === '/dashboard') {
      // GVCN can access dashboard, but default to attendance if needed
      // setCurrentPath('/attendance');
    }
  }, [loading, currentUser, currentPath]);

  return (
    <>
      {loading ? (
        <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
          <div className="flex flex-col items-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-blue-700 text-white flex items-center justify-center shadow-lg shadow-blue-700/25 animate-pulse">
              <School className="w-7 h-7" />
            </div>
            <div className="text-center">
              <h1 className="font-extrabold text-slate-900 text-base">
                {settings?.school_name || 'Sổ Báo Cáo Sĩ Số'}
              </h1>
              <p className="text-xs text-slate-500 mt-1">Đang kết nối hệ thống dữ liệu...</p>
            </div>
          </div>
        </div>
      ) : !currentUser ? (
        <LoginPage
          onLoginSuccess={(targetPath?: string) => {
            if (targetPath === '/attendance') {
              setSelectedClassForInput({});
            }
            if (targetPath) {
              setCurrentPath(targetPath);
            } else {
              setCurrentPath('/dashboard');
            }
          }}
        />
      ) : (
        <div className={`siso-shell ${sidebarCollapsed ? 'sidebar-compact' : 'sidebar-expanded'} min-h-[100dvh] bg-slate-100/70 flex flex-col font-sans antialiased text-slate-800 selection:bg-blue-600 selection:text-white`}>
          {/* Top Navbar Header */}
          <Navbar
            currentPath={currentPath}
            onNavigate={handleNavigate}
            onToggleSidebar={handleToggleSidebar}
            onOpenAIAssistant={() => setIsAIAssistantOpen(true)}
          />

          {/* Main Layout Body with Sidebar + Viewport */}
          <div className="flex-1 flex flex-row w-full min-w-0">
            {/* Left Desktop Sidebar */}
            <Sidebar
              currentPath={currentPath}
              onNavigate={handleNavigate}
              collapsed={sidebarCollapsed}
              onToggleCollapse={handleToggleSidebar}
              onOpenAIAssistant={() => setIsAIAssistantOpen(true)}
            />

            {/* Center Main Viewport */}
            <div className="flex-1 flex flex-col min-w-0">
              {/* Automatic Alert Banner for GVCN when class has not reported attendance */}
              <GVCNUnreportedAlertBanner onNavigate={handleNavigate} currentPath={currentPath} />

              <main
                className={`siso-content flex-1 w-full min-w-0 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 ${
                  currentPath === '/attendance'
                    ? 'pt-3.5 pb-0 sm:py-6'
                    : 'py-3.5 sm:py-6 pb-28 sm:pb-8'
                }`}
              >
                <Suspense fallback={<div role="status" className="rounded-2xl bg-white p-8 text-center text-slate-600">Đang tải chức năng…</div>}>
                {currentPath === '/dashboard' && <button type="button" onClick={()=>handleNavigate('/operations')} className="mb-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-left text-sm font-bold text-indigo-900"><span>Trợ lý dữ liệu · Kiểm tra sĩ số, lớp chưa báo và sai lệch</span><Sparkles className="h-5 w-5 shrink-0"/></button>}
                {currentPath === '/operations' && <OperationsCenterPage onSelectClass={handleSelectClassForInput} />}
                {currentPath === '/dashboard' && (
                  <DashboardPage
                    onNavigate={handleNavigate}
                    onSelectClassForInput={handleSelectClassForInput}
                    onOpenAIAssistant={() => setIsAIAssistantOpen(true)}
                  />
                )}

                {currentPath === '/attendance' && (
                  <AttendanceInputPage
                    initialClassId={selectedClassForInput.classId}
                    initialDate={selectedClassForInput.date}
                    onSavedSuccess={() => {
                      // Optional callback
                    }}
                    onNavigate={handleNavigate}
                  />
                )}

                {(currentPath === '/boarding' || currentPath === '/boarding-meals' || currentPath === '/reports/boarding-monthly' || currentPath === '/boarding/ai-forecast') && (
                  <BoardingManagementPage
                    initialTab={
                      currentPath === '/reports/boarding-monthly'
                        ? 'monthly-sheet'
                        : currentPath === '/boarding/ai-forecast'
                        ? 'ai-forecast'
                        : undefined
                    }
                    onNavigate={handleNavigate}
                  />
                )}

                {(currentPath === '/reports/daily' || currentPath === '/daily-report' || currentPath === '/reports') && (
                  <DailyReportPage onNavigate={handleNavigate} />
                )}

                {currentPath === '/research' && <ResearchPage />}
                {currentPath.startsWith('/reports/weekly') && (
                  <WeeklyReportPage
                    initialView={
                      currentPath.includes('view=campus')
                        ? 'campus'
                        : currentPath.includes('view=class')
                        ? 'class'
                        : 'school'
                    }
                    onNavigate={handleNavigate}
                  />
                )}

                {currentPath === '/reports/monthly' && (
                  <MonthlyReportPage onNavigate={handleNavigate} />
                )}

                {currentPath === '/reports/ranking' && (
                  <AttendanceRankingPage onNavigate={handleNavigate} />
                )}

                {currentPath === '/charts' && <ChartsPage />}

                {currentPath === '/ai-dropout-prediction' && (
                  <AIPredictiveDropoutPage onNavigate={handleNavigate} />
                )}

                {(currentPath === '/ai-teacher-assistant' || currentPath === '/ai-assistant-gvcn') && (
                  <AITeacherAssistantPage onNavigate={handleNavigate} />
                )}

                {currentPath === '/classes' && (isAdmin || isBGH ? <ClassesManagementPage /> : <DashboardPage onNavigate={handleNavigate} onSelectClassForInput={handleSelectClassForInput} />)}

                {currentPath === '/users' && (isAdmin || isBGH ? <UsersManagementPage /> : <DashboardPage onNavigate={handleNavigate} onSelectClassForInput={handleSelectClassForInput} />)}

                {currentPath === '/settings/school' && (isAdmin ? <SettingsSchoolPage /> : <DashboardPage onNavigate={handleNavigate} onSelectClassForInput={handleSelectClassForInput} />)}

                {currentPath === '/settings/campuses' && (isAdmin ? <SettingsCampusesPage /> : <DashboardPage onNavigate={handleNavigate} onSelectClassForInput={handleSelectClassForInput} />)}

                {currentPath === '/settings/indicators' && (isAdmin ? <SettingsIndicatorsPage /> : <DashboardPage onNavigate={handleNavigate} onSelectClassForInput={handleSelectClassForInput} />)}

                {currentPath === '/settings/report-template' && (isAdmin ? <SettingsReportTemplatePage /> : <DashboardPage onNavigate={handleNavigate} onSelectClassForInput={handleSelectClassForInput} />)}

                {currentPath === '/settings/supabase' && (isAdmin ? <SettingsSupabasePage /> : <DashboardPage onNavigate={handleNavigate} onSelectClassForInput={handleSelectClassForInput} />)}

                {currentPath === '/profile' && <ProfilePage onNavigate={handleNavigate} />}
                </Suspense>
              </main>

              {/* App Footer */}
              {currentPath !== '/attendance' && (
                <footer className="mt-auto border-t border-slate-200 bg-white py-4 no-print text-xs text-slate-500">
                  <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-2.5 text-center md:text-left">
                    <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
                      <School className="w-4 h-4 text-blue-700 flex-shrink-0" />
                      <span className="font-extrabold text-slate-800">
                        {settings?.school_name || 'Hệ thống Quản lý Báo cáo Sĩ số'}
                      </span>
                      {(settings?.commune || settings?.province) && (
                        <>
                          <span className="text-slate-300 hidden sm:inline">|</span>
                          <span>{[settings.commune, settings.province].filter(Boolean).join(', ')}</span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-center md:justify-end gap-3 text-[11px]">
                      <span>Năm học: <strong className="text-slate-700">{activeYear?.name || '2026-2027'}</strong></span>
                      <span className="text-slate-300">|</span>
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 bg-slate-50 px-2.5 py-1 rounded-full border border-slate-200">
                        <Code2 className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />
                        <span>Ứng dụng phát triển bởi: <strong className="text-slate-900 font-bold">{settings?.developer_name ?? 'Vũ Văn Hùng'}</strong></span>
                        {(settings?.developer_contact ?? 'SĐT: 0984246993') && (
                          <span className="text-slate-600 font-medium">({settings?.developer_contact ?? 'SĐT: 0984246993'})</span>
                        )}
                      </span>
                    </div>
                  </div>
                </footer>
              )}
            </div>
          </div>

          {/* Persistent Mobile Bottom Navigation Bar (Hidden when on /attendance page where docked actions exist) */}
          {currentPath !== '/attendance' && (
            <nav aria-label="Điều hướng nhanh" className="siso-mobile-dock lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 items-center no-print">
              {/* 1. Tổng quan */}
              <button
                type="button"
                onClick={() => handleNavigate('/dashboard')}
                className={`flex flex-col items-center justify-center min-w-0 py-1 transition-all ${
                  currentPath === '/dashboard' ? 'text-blue-600 font-bold' : 'text-slate-500 font-medium'
                }`}
              >
                <LayoutDashboard className="w-4 h-4 mb-0.5" />
                <span className="text-[10px] max-w-full truncate">Tổng quan</span>
              </button>

              {/* 2. Điểm danh sĩ số */}
              <button
                type="button"
                onClick={() => handleNavigate('/attendance')}
                className={`flex flex-col items-center justify-center min-w-0 py-1 transition-all ${
                  currentPath === '/attendance' ? 'text-blue-600 font-bold' : 'text-slate-500 font-medium'
                }`}
              >
                <ClipboardList className="w-4 h-4 mb-0.5" />
                <span className="text-[10px] max-w-full truncate">{isGVCN && assignedClass ? `Lớp ${assignedClass.class_name}` : 'Điểm danh'}</span>
              </button>

              {/* 3. Báo ăn Lớp (Nổi bật) */}
              <button
                type="button"
                onClick={() => handleNavigate('/boarding')}
                className="flex flex-col items-center justify-center min-w-0"
              >
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shadow-lg active:scale-95 transition-transform ${
                  currentPath === '/boarding' || currentPath === '/boarding-meals'
                    ? 'bg-amber-500 text-slate-950 ring-2 ring-amber-300'
                    : 'bg-emerald-600 text-white'
                }`}>
                  <Utensils className="w-5 h-5 stroke-[2.2]" />
                </div>
                <span className="text-[9px] font-black text-emerald-800 mt-0.5 whitespace-nowrap">
                  Báo ăn
                </span>
              </button>

              {/* 4. Sổ chấm cơm tháng */}
              <button
                type="button"
                onClick={() => handleNavigate('/reports/boarding-monthly')}
                className={`flex flex-col items-center justify-center min-w-0 py-1 transition-all ${
                  currentPath === '/reports/boarding-monthly' ? 'text-emerald-700 font-bold' : 'text-slate-500 font-medium'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4 mb-0.5 text-emerald-600" />
                <span className="text-[10px] max-w-full truncate">Sổ cơm</span>
              </button>

              {/* 5. Báo cáo theo ngày */}
              <button
                type="button"
                onClick={() => handleNavigate('/reports/daily')}
                className={`flex flex-col items-center justify-center min-w-0 py-1 transition-all ${
                  currentPath === '/reports/daily' || currentPath === '/daily-report' ? 'text-blue-600 font-bold' : 'text-slate-500 font-medium'
                }`}
              >
                <Calendar className="w-4 h-4 mb-0.5" />
                <span className="text-[10px] max-w-full truncate">Theo ngày</span>
              </button>
            </nav>
          )}

          {showAIGreeting && !isAIAssistantOpen && currentUser?.role==='GVCN' && currentPath==='/attendance' && <aside aria-live="polite" className="fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] md:bottom-24 right-4 z-40 w-[min(320px,calc(100vw-2rem))] rounded-2xl border border-blue-200 bg-white p-4 text-sm text-slate-700 shadow-xl">
            <button type="button" aria-label="Ẩn lời chào trợ lý" onClick={()=>setShowAIGreeting(false)} className="absolute right-2 top-1 text-lg px-2 py-1 text-slate-500">×</button>
            <p className="pr-5 font-bold text-blue-800">Xin chào Thầy/Cô {currentUser.full_name}!</p>
            <p className="mt-2 leading-6">Thầy/Cô có cần tôi hỗ trợ gì khi báo cáo sĩ số không ạ?</p>
            <button type="button" onClick={()=>{setShowAIGreeting(false);setIsAIAssistantOpen(true);}} className="mt-3 rounded-xl bg-blue-50 px-3 py-2 font-bold text-blue-800">Trò chuyện với trợ lý →</button>
          </aside>}
          {!isAIAssistantOpen && <button type="button" aria-label="Mở hộp chat trợ lý AI" aria-expanded={isAIAssistantOpen} onClick={()=>setIsAIAssistantOpen(true)} className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-5 right-4 z-40 flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-700 to-indigo-700 px-4 py-3 text-sm font-bold text-white shadow-xl ring-2 ring-white hover:from-blue-800 hover:to-indigo-800"><Sparkles className="h-5 w-5"/><span>Hỏi trợ lý AI</span></button>}
          <StaffChat hidden={isAIAssistantOpen} onOpen={()=>{setShowAIGreeting(false);setIsAIAssistantOpen(false);}}/>
          {/* Global Teacher AI Assistant (Thầy Vũ Văn Hùng) */}
          <TeacherAIAssistant
            isOpen={isAIAssistantOpen}
            onClose={() => setIsAIAssistantOpen(false)}
            onNavigate={handleNavigate}
          />
        </div>
      )}
    </>
  );
};

export default function App() {
  return (
    <SchoolProvider>
      <AuthProvider>
        <StaffChatUIProvider>
        <NotificationProvider>
          <AppContent />
        </NotificationProvider>
        </StaffChatUIProvider>
      </AuthProvider>
    </SchoolProvider>
  );
}
