import type { Profile } from '../types';
import { chatRequest } from './staffChat';

export const teacherLoginEnabled = import.meta.env.VITE_GVCN_AUTH_ENABLED === 'true';
export const teacherGmailKey = 'siso_teacher_gmail';
export const teacherSessionKey = 'siso_teacher_session';

export interface TeacherLoginResult {
  profile: Profile | null;
  mustChangePassword: boolean;
}

export function rememberTeacherLogin(gmail: string, remember: boolean) {
  sessionStorage.setItem(teacherSessionKey, 'true');
  if (remember) localStorage.setItem(teacherGmailKey, gmail);
  else localStorage.removeItem(teacherGmailKey);
}

export function getTeacherLoginSession() {
  return chatRequest<TeacherLoginResult>({action: 'teacher-auth-session'});
}
