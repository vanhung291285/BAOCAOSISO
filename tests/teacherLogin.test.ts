import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { currentTeacherLogin, handleTeacherLogin } from '../server/chat/teacherLogin';
import { sessionCookie } from '../server/chat/session';

test('teacher authentication is disabled until explicitly enabled', async () => {
  const previous = process.env.VITE_GVCN_AUTH_ENABLED;
  delete process.env.VITE_GVCN_AUTH_ENABLED;
  try {
    const db = {} as SupabaseClient;
    assert.equal((await handleTeacherLogin(db, {action:'teacher-auth-login'}, {}, true)).status, 404);
    process.env.VITE_GVCN_AUTH_ENABLED = 'true';
    const invalid = await handleTeacherLogin(db, {action:'teacher-auth-login', email:'teacher@example.org', password:'valid-long-example', classId:'6A1'}, {}, true);
    assert.equal(invalid.status, 400);
    const logout = await handleTeacherLogin(db, {action:'teacher-auth-logout'}, {}, true);
    assert.match(logout.cookie ?? '', /HttpOnly; SameSite=Strict; Max-Age=0; Secure/);
  } finally {
    if (previous === undefined) delete process.env.VITE_GVCN_AUTH_ENABLED;
    else process.env.VITE_GVCN_AUTH_ENABLED = previous;
  }
});

test('teacher session rejects tokens issued before a password reset', async () => {
  const claims = Buffer.from(JSON.stringify({app_metadata:{teacher_credential_version:1}})).toString('base64url');
  const token = 'fixture.' + claims + '.fixture';
  const cookie = sessionCookie(token, 3600, true, 'teacher-login').split(';')[0];
  const db = {
    auth: {getUser: async () => ({data:{user:{id:'id', app_metadata:{teacher_credential_version:2}}},error:null})},
    from: () => ({
      select: () => ({eq: () => ({maybeSingle: async () => ({
        data:{profile_id:'teacher1',auth_user_id:'id',credential_version:2,must_change_password:true},error:null,
      })})}),
    }),
  } as unknown as SupabaseClient;
  await assert.rejects(currentTeacherLogin(db, {cookie}), {status:401});
});
