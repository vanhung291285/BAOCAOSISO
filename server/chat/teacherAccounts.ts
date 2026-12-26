import {randomUUID} from 'node:crypto';
import {teacherMatchesClass} from './teacherSession.js';
const check=(r:any)=>{if(r.error)throw r.error;return r.data;};
export async function getTeacherIdentity(db:any,profileId:string,classId?:string){
 const profile=check(await db.from('profiles').select('id,full_name,email,role,active,assigned_class_id,created_at').eq('id',profileId).eq('role','GVCN').eq('active',true).maybeSingle());
 if(!profile)throw new Error('NOT_ASSIGNED_TEACHER');
 let cls;
 if(classId)cls=check(await db.from('classes').select('id,class_name,active,homeroom_teacher_id').eq('id',classId).eq('active',true).maybeSingle());
 else if(profile.assigned_class_id)cls=check(await db.from('classes').select('id,class_name,active,homeroom_teacher_id').eq('id',profile.assigned_class_id).eq('active',true).maybeSingle());
 else cls=check(await db.from('classes').select('id,class_name,active,homeroom_teacher_id').eq('homeroom_teacher_id',profile.id).eq('active',true).limit(1).maybeSingle());
 if((profile.assigned_class_id&&cls?.id!==profile.assigned_class_id)||!teacherMatchesClass(profile,cls))throw new Error('NOT_ASSIGNED_TEACHER');
 return {profile,cls};
}
export async function ensureTeacherAccount(db:any,profile:any){
 const existing=check(await db.from('staff_chat_accounts').select('*').eq('profile_id',profile.id).maybeSingle());
 const accept=(a:any)=>{if(!a||a.is_admin||a.enabled===false||a.role_label!=='GVCN')throw new Error('TEACHER_CHAT_DISABLED');return a;};
 if(existing)return accept(existing);
 // Creates a mapping in Auth for the existing FK, with no password and no outgoing email.
 const created=check(await db.auth.admin.createUser({email:`chat-${randomUUID()}@chat.db.edu.vn`,email_confirm:true,app_metadata:{school_chat_teacher:true}})).user;
 if(!created)throw new Error('TEACHER_CHAT_CREATE_FAILED');
 const result=await db.from('staff_chat_accounts').insert({id:created.id,profile_id:profile.id,display_name:profile.full_name,role_label:'GVCN',is_admin:false,enabled:true}).select('*').single();
 if(result.error){await db.auth.admin.deleteUser(created.id);if(result.error.code==='23505')return accept(check(await db.from('staff_chat_accounts').select('*').eq('profile_id',profile.id).maybeSingle()));throw result.error;}
 return accept(result.data);
}

// Passwords are managed by Supabase Auth, never by public profiles or browser storage.
// Server-only app_metadata distinguishes migrated credentials and invalidates old sessions on reset.
export const teacherCredentialVersion=(user:any):string|undefined=>{
 const value=user?.app_metadata?.school_teacher_credential_version;
 return typeof value==='string'&&value.length>0?value:undefined;
};
export async function getTeacherAuthUser(db:any,accountId:string){
 const user=check(await db.auth.admin.getUserById(accountId))?.user;
 if(!user?.email)throw new Error('TEACHER_CHAT_DISABLED');
 return user;
}
export function normalizeTeacherLogin(value:unknown):string{
 if(typeof value!=='string')return '';
 const clean=value.trim().toUpperCase();
 return /^[A-Z0-9._ -]{1,64}$/.test(clean)?clean:'';
}
export function findClassLogin(classes:any[],value:unknown){
 const login=normalizeTeacherLogin(value);
 if(!login)return null;
 const matches=classes.filter(c=>c.active!==false&&normalizeTeacherLogin(c.class_name)===login);
 return matches.length===1?matches[0]:null;
}
export async function getCurrentTeacherClasses(db:any){
 const year=check(await db.from('school_years').select('id').eq('is_active',true).maybeSingle());
 if(!year)return [];
 return check(await db.from('classes').select('id,class_name,active,homeroom_teacher_id,school_year_id').eq('active',true).eq('school_year_id',year.id))||[];
}
export async function getTeacherLoginProfile(db:any,value:unknown){
 const cls=findClassLogin(await getCurrentTeacherClasses(db),value);
 if(!cls)return null;
 const profiles=check(await db.from('profiles').select('id,role,active,assigned_class_id').eq('role','GVCN').eq('active',true))||[];
 const byAssigned=profiles.filter((p:any)=>p.assigned_class_id===cls.id);
 const explicit=profiles.find((p:any)=>p.id===cls.homeroom_teacher_id&&(!p.assigned_class_id||p.assigned_class_id===cls.id));
 const matched=explicit|| (byAssigned.length===1?byAssigned[0]:null);
 return matched?{id:matched.id,classId:cls.id,username:cls.class_name}:null;
}
export const teacherMustChangePassword=(user:any)=>user?.app_metadata?.school_teacher_must_change_password===true;
export function publicTeacherProfile(profile:any,cls:any){
 return {id:profile.id,full_name:profile.full_name,email:profile.email,role:'GVCN',active:true,assigned_class_id:cls.id,created_at:profile.created_at};
}
export function teacherSessionVersionMatches(user:any,version?:string){
 return teacherCredentialVersion(user)===version;
}
