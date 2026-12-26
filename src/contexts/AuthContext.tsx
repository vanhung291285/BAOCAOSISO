import { teacherAuthRequest, chatRequest, ChatError } from '../services/staffChat';
import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { Profile } from '../types';
import { readCachedProfiles, StorageService, subscribeRealtime } from '../services/storage';

interface AuthContextType {
  currentUser: Profile | null;
  loading: boolean;
  login: (email: string, password?: string) => Promise<boolean>;
  loginTeacher: (username: string, password: string) => Promise<{mustChangePassword:boolean;profileId?:string}>;
  changeTeacherPassword: (profileId:string,currentPassword:string,newPassword:string) => Promise<void>;
  cancelTeacherPasswordChange: (profileId:string) => Promise<void>;
  loginLegacyTeacher: (profileId: string, classId: string) => Promise<void>;
  logout: () => void;
  switchUser: (userId: string, fallbackProfile?: Profile, password?: string) => Promise<void>;
  updateCurrentProfile: (data: Partial<Profile>) => Promise<void>;
  allUsers: Profile[];
  reloadUsers: () => Promise<void>;
  isAdmin: boolean;
  isBGH: boolean;
  isGVCN: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const CURRENT_USER_KEY = 'sso_active_auth_user_id_v2';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pendingLogout=useRef<Promise<unknown>|null>(null);
  // Never restore a teacher solely from a client-stored profile ID.
  const verifiedTeacher=useRef<Profile|null>(null);
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [allUsers, setAllUsers] = useState<Profile[]>(readCachedProfiles);

  // Set default loading to true to prevent rendering the admin dashboard during session restore validation
  const [loading, setLoading] = useState(true);

  const reloadUsers = async () => {
    try {
      const users = await StorageService.getProfiles();
      setAllUsers(users);

      const sessionId = sessionStorage.getItem(CURRENT_USER_KEY);
      const savedId = sessionId || localStorage.getItem(CURRENT_USER_KEY);
      if (!savedId) return;

      if (verifiedTeacher.current?.id === savedId) {
        try {
          const result = await chatRequest<{profile?:Profile}>({action:'session',profileId:savedId});
          if (verifiedTeacher.current?.id !== savedId) return;
          if (!result.profile || result.profile.role !== 'GVCN' || result.profile.id!==savedId || !result.profile.active || !result.profile.assigned_class_id) {
            logout();
            return;
          }
          verifiedTeacher.current=result.profile;
          setCurrentUser(result.profile);
        } catch (err) {
          if (verifiedTeacher.current?.id===savedId && err instanceof ChatError && [401,403,409].includes(err.status)) logout();
          // Preserve a validated session on a transient network error. Server checks resume on focus.
        }
        return;
      }
      const match = users.find((user) => user.id === savedId);
      if (!match || match.active === false) {
        logout();
        return;
      }

      if (match.role === 'ADMIN' || match.role === 'BGH') {
        const isRemembered = localStorage.getItem('sso_admin_remember_login') !== 'false';
        if (sessionId || isRemembered) {
          sessionStorage.setItem(CURRENT_USER_KEY, match.id);
          setCurrentUser(match);
          return;
        }
      }
      logout();
    } catch (err) {
      console.error('Error in reloadUsers:', err);
    }
  };

  useEffect(() => {
    let mounted = true;
    // Teachers sign in again when the app opens, as in the existing workflow.
    try {
      sessionStorage.removeItem('sso_session_active');
      localStorage.removeItem('sso_saved_admin_password');
      localStorage.removeItem('sso_saved_admin_creds');
    } catch {}
    reloadUsers().finally(() => {
      if (mounted) setLoading(false);
    });

    const unsubscribe = subscribeRealtime((event) => {
      if (
        event?.table === 'profiles' ||
        event?.table === 'classes' ||
        event?.table === 'all_reset' ||
        event?.table === 'all'
      ) {
        if (mounted) {
          reloadUsers();
        }
      }
    });

    const revalidateTeacher=()=>{if(mounted&&verifiedTeacher.current)void reloadUsers();};
    const timer=window.setInterval(revalidateTeacher,60000);
    window.addEventListener('focus',revalidateTeacher);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      window.removeEventListener('focus',revalidateTeacher);
      unsubscribe();
    };
  }, []);

  const login = async (email: string, password?: string): Promise<boolean> => {
    await pendingLogout.current;
    const cleanEmail = email.toLowerCase().trim();
    const isAdminAlias = ['admin@db.edu.vn', 'admin', 'admin@xadung.edu.vn'].includes(cleanEmail);
    const findProfile = (users: Profile[]) =>
      users.find((user) => user.email.toLowerCase() === cleanEmail) ||
      (isAdminAlias ? users.find((user) => user.role === 'ADMIN') : undefined);
    let found = findProfile(await StorageService.getProfiles());
    if (!found) {
      found = findProfile(await StorageService.refreshProfiles() ?? []);
    }
    if (found?.role === 'GVCN') return false;

    // Emergency fallback if admin is totally missing from database
    if (!found && isAdminAlias) {
      found = {
        id: 'u_admin_' + Date.now(),
        full_name: 'Quản trị viên Hệ thống',
        email: 'admin@db.edu.vn',
        role: 'ADMIN',
        active: true,
        phone: '',
        created_at: new Date().toISOString()
      };
      await StorageService.saveProfile(found);
    }

    if (found && found.active !== false) {
      let verified=false;
      if(password){try{await chatRequest({action:'login',profileId:found.id,password});verified=true;}catch{}}
      // Retain the existing attendance-only admin access while chat requires server authentication.
      if(!verified){
        const legacyAdmin=isAdminAlias&&['admin123456@','admin123456','123456','admin'].includes(password||'');
        if(!legacyAdmin)return false;
        await chatRequest({action:'logout',profileId:found.id},undefined,AbortSignal.timeout(3000)).catch(()=>{});
      }

      verifiedTeacher.current=null;
      setCurrentUser(found);
      saveSession(found);

      return true;
    }
    return false;
  };

  const saveSession = (profile: Profile) => {
    try {
      sessionStorage.setItem('sso_session_active', 'true');
      sessionStorage.setItem(CURRENT_USER_KEY, profile.id);
    } catch {}
    try {
      const isRemembered = localStorage.getItem('sso_admin_remember_login') !== 'false';
      if ((profile.role === 'ADMIN' || profile.role === 'BGH') && isRemembered) {
        localStorage.setItem(CURRENT_USER_KEY, profile.id);
      } else {
        localStorage.removeItem(CURRENT_USER_KEY);
      }
    } catch {}
  };

  const logout = () => {
    const profileId=verifiedTeacher.current?.id||currentUser?.id||sessionStorage.getItem(CURRENT_USER_KEY)||undefined;
    verifiedTeacher.current=null;
    pendingLogout.current=chatRequest({action:'logout',profileId},undefined,AbortSignal.timeout(3000)).catch(()=>{});
    setCurrentUser(null);
    try { localStorage.removeItem(CURRENT_USER_KEY); } catch {}
    try {
      sessionStorage.removeItem(CURRENT_USER_KEY);
      sessionStorage.removeItem('sso_session_active');
    } catch {}
  };

  const applyVerifiedTeacher=(profile:Profile|undefined)=>{
    if(!profile||profile.role!=='GVCN'||!profile.active||!profile.assigned_class_id)
      throw new Error('Tài khoản chưa được phân công lớp. Vui lòng liên hệ quản trị.');
    verifiedTeacher.current=profile;
    setCurrentUser(profile);
    saveSession(profile);
  };

  const loginTeacher = async (username:string,password:string) => {
    await pendingLogout.current;
    const result=await teacherAuthRequest<{profile?:Profile;mustChangePassword?:boolean}>({action:'teacher-login',username:username.trim(),password});
    if(result.mustChangePassword){
      if(!result.profile||result.profile.role!=='GVCN'||!result.profile.assigned_class_id)throw new Error('Tài khoản chưa được phân công lớp.');
      return {mustChangePassword:true,profileId:result.profile.id};
    }
    applyVerifiedTeacher(result.profile);
    return {mustChangePassword:false};
  };

  const changeTeacherPassword=async(profileId:string,currentPassword:string,newPassword:string)=>{
    const result=await teacherAuthRequest<{profile?:Profile;mustChangePassword?:boolean}>({action:'teacher-change-password',profileId,currentPassword,newPassword});
    if(result.mustChangePassword!==false)throw new Error('Máy chủ chưa xác nhận đổi mật khẩu.');
    applyVerifiedTeacher(result.profile);
  };
  const cancelTeacherPasswordChange=async(profileId:string)=>{
    await chatRequest({action:'logout',profileId},undefined,AbortSignal.timeout(3000)).catch(()=>{});
  };

  // Transitional entry is server-authorized only for accounts not yet provisioned.
  const loginLegacyTeacher = async (profileId:string,classId:string) => {
    await pendingLogout.current;
    const result=await chatRequest<{profile?:Profile}>({action:'teacher-session',profileId,classId});
    applyVerifiedTeacher(result.profile);
  };

  const switchUser = async (userId:string,_fallbackProfile?:Profile,password?:string) => {
    const match=allUsers.find(u=>u.id===userId);
    if(!match||!password)throw new Error('Vui lòng đăng xuất và đăng nhập bằng tài khoản tương ứng.');
    if(match.role==='GVCN')throw new Error('GVCN đăng nhập bằng tên lớp ở màn hình chính.');
    else if(!(await login(match.email,password)))throw new Error('Tài khoản hoặc mật khẩu không chính xác.');
  };

  const updateCurrentProfile = async (data: Partial<Profile>) => {
    if (!currentUser) return;
    const updated = { ...currentUser, ...data };
    await StorageService.saveProfile(updated);
    setCurrentUser(updated);
    await reloadUsers();
  };

  const isAdmin = currentUser?.role === 'ADMIN';
  const isBGH = currentUser?.role === 'BGH' || isAdmin;
  const isGVCN = currentUser?.role === 'GVCN';

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        loading,
        login,
        loginTeacher,
        changeTeacherPassword,
        cancelTeacherPasswordChange,
        loginLegacyTeacher,
        logout,
        switchUser,
        updateCurrentProfile,
        allUsers,
        reloadUsers,
        isAdmin,
        isBGH,
        isGVCN,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
