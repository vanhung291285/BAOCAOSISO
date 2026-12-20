import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readSessionToken, sessionCookie } from './session.js';
import type { Profile } from '../../src/types/index.js';

const cookieSlot = 'teacher-login';
const sessionSeconds = 3600;
export const teacherLoginEnabled = () => process.env.VITE_GVCN_AUTH_ENABLED === 'true';
const gmail = (value: unknown) => typeof value === 'string' && /^[^\s@]+@gmail\.com$/i.test(value.trim());
const password = (value: unknown): value is string => typeof value === 'string' && value.length >= 12 && value.length <= 128;
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;

class TeacherLoginError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

type TeacherAccount = {
  profile_id: string;
  auth_user_id: string;
  must_change_password: boolean;
  credential_version: number;
};

function checked<T>(result: {data: T; error: unknown}): T {
  if (result.error) throw result.error;
  return result.data;
}

async function accountFor(db: SupabaseClient, key: 'auth_user_id' | 'profile_id', value: string) {
  return checked(await db.from('teacher_login_accounts').select('profile_id,auth_user_id,must_change_password,credential_version').eq(key, value).maybeSingle<TeacherAccount>());
}

async function assignedTeacher(db: SupabaseClient, profileId: string, classId?: string) {
  const profile = checked(await db.from('profiles')
    .select('id,full_name,email,role,active,assigned_class_id,created_at')
    .eq('id', profileId).eq('role', 'GVCN').eq('active', true).maybeSingle<Profile>());
  if (!profile?.assigned_class_id || (classId && profile.assigned_class_id !== classId)) {
    throw new TeacherLoginError(403, 'Tài khoản chưa được phân công lớp này.');
  }
  const cls = checked(await db.from('classes').select('id,homeroom_teacher_id')
    .eq('id', profile.assigned_class_id).eq('active', true).maybeSingle());
  if (!cls || (cls.homeroom_teacher_id && cls.homeroom_teacher_id !== profile.id)) {
    throw new TeacherLoginError(403, 'Phân công lớp chưa được xác nhận.');
  }
  return profile;
}

function credentialVersionFromToken(token: string): unknown {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return claims.app_metadata?.teacher_credential_version;
  } catch {
    return undefined;
  }
}

function passwordAuth() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('TEACHER_AUTH_NOT_CONFIGURED');
  return createClient(url, key, {
    auth: {persistSession:false, autoRefreshToken:false, detectSessionInUrl:false},
    global: {fetch: (input, init) => fetch(input, {...init, signal:AbortSignal.timeout(12000)})},
  }).auth;
}

export async function currentTeacherLogin(db: SupabaseClient, headers: Record<string, unknown>) {
  const token = readSessionToken({...headers, authorization: undefined}, cookieSlot);
  if (!token || token.length > 6000) throw new TeacherLoginError(401, 'Phiên GVCN đã hết hạn.');
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new TeacherLoginError(401, 'Phiên GVCN đã hết hạn.');
  const account = await accountFor(db, 'auth_user_id', data.user.id);
  if (!account || account.credential_version !== credentialVersionFromToken(token)) {
    throw new TeacherLoginError(401, 'Vui lòng đăng nhập lại bằng mật khẩu hiện tại.');
  }
  return { account, user: data.user, profile: await assignedTeacher(db, account.profile_id) };
}

export async function handleTeacherLogin(
  db: SupabaseClient,
  body: Record<string, unknown>,
  headers: Record<string, unknown>,
  secure: boolean,
) {
  try {
    if (!teacherLoginEnabled()) throw new TeacherLoginError(404, 'Đăng nhập GVCN mới chưa được kích hoạt.');
    if (body.action === 'teacher-auth-logout') return { cookie: sessionCookie('', 0, secure, cookieSlot), data: { ok: true } };
    if (body.action === 'teacher-auth-login') {
      if (!gmail(body.email) || !password(body.password) || !id(body.classId)) {
        throw new TeacherLoginError(400, 'Nhập Gmail, mật khẩu và lớp chủ nhiệm hợp lệ.');
      }
      const { data, error } = await passwordAuth().signInWithPassword({email: String(body.email).trim().toLowerCase(), password: body.password});
      if (error || !data.session || !data.user) throw new TeacherLoginError(401, 'Gmail hoặc mật khẩu không đúng.');
      const account = await accountFor(db, 'auth_user_id', data.user.id);
      if (!account || account.credential_version !== credentialVersionFromToken(data.session.access_token)) {
        throw new TeacherLoginError(401, 'Tài khoản GVCN chưa được kích hoạt hoặc cần cấp lại mật khẩu.');
      }
      const profile = await assignedTeacher(db, account.profile_id, body.classId);
      const cookie = sessionCookie(data.session.access_token, Math.min(data.session.expires_in, sessionSeconds), secure, cookieSlot);
      return {
        cookie: body.remember === true && !account.must_change_password ? cookie : cookie.replace(/; Max-Age=\d+/, ''),
        data: { profile: account.must_change_password ? null : profile, mustChangePassword: account.must_change_password },
      };
    }
    const {account, user, profile} = await currentTeacherLogin(db, headers);
    if (body.action === 'teacher-auth-change-password') {
      if (!account.must_change_password || !password(body.password) || !password(body.currentPassword) ||
          body.password === body.currentPassword || !user.email) {
        throw new TeacherLoginError(400, 'Nhập mật khẩu hiện tại và mật khẩu mới khác, tối thiểu 12 ký tự.');
      }
      const verified = await passwordAuth().signInWithPassword({email: user.email, password: body.currentPassword});
      if (verified.error || !verified.data.user) throw new TeacherLoginError(401, 'Mật khẩu hiện tại không đúng.');
      const credentialVersion = account.credential_version + 1;
      checked(await db.auth.admin.updateUserById(user.id, {
        password: body.password,
        app_metadata: {teacher_credential_version: credentialVersion},
      }));
      checked(await db.from('teacher_login_accounts').update({
        must_change_password: false, credential_version: credentialVersion,
      }).eq('auth_user_id', user.id).eq('credential_version', account.credential_version).select('auth_user_id').single());
      return {cookie: sessionCookie('', 0, secure, cookieSlot), data: {ok: true}};
    }
    return {data: {profile: account.must_change_password ? null : profile, mustChangePassword: account.must_change_password}};
  } catch (error) {
    if (error instanceof TeacherLoginError) return {status: error.status, data: {error: error.message}};
    return {status: 503, data: {error: 'Chưa xử lý được tài khoản GVCN. Vui lòng thử lại hoặc liên hệ quản trị.'}};
  }
}

export async function provisionTeacherLogin(db: SupabaseClient, targetProfileId: unknown, email: unknown) {
  if (!teacherLoginEnabled() || !id(targetProfileId) || !gmail(email)) {
    throw new TeacherLoginError(400, 'Cần hồ sơ GVCN và Gmail đã xác nhận.');
  }
  const profile = await assignedTeacher(db, targetProfileId);
  const existing = await accountFor(db, 'profile_id', profile.id);
  const temporaryPassword = randomBytes(18).toString('base64url') + 'Aa1!';
  const credentialVersion = (existing?.credential_version ?? 0) + 1;
  const attributes = {
    email: String(email).trim().toLowerCase(),
    password: temporaryPassword,
    email_confirm: true,
    app_metadata: { teacher_credential_version: credentialVersion },
  };
  if (existing) {
    checked(await db.auth.admin.updateUserById(existing.auth_user_id, attributes));
    checked(await db.from('teacher_login_accounts').update({must_change_password: true, credential_version: credentialVersion})
      .eq('profile_id', profile.id).eq('credential_version', existing.credential_version).select('profile_id').single());
  } else {
    const {user} = checked(await db.auth.admin.createUser(attributes));
    if (!user) throw new Error('TEACHER_AUTH_CREATE_FAILED');
    const result = await db.from('teacher_login_accounts').insert({
      profile_id: profile.id, auth_user_id: user.id, must_change_password: true, credential_version: credentialVersion,
    });
    if (result.error) {
      await db.auth.admin.deleteUser(user.id);
      throw result.error;
    }
  }
  return {email: attributes.email, temporaryPassword};
}
