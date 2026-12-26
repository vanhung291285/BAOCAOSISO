import {RECALLED_MESSAGE,RECALLED_LABEL,publicChatMessage} from '../src/services/chatMessageState.js';
import {chatTopics,notifyChatChange} from '../server/chat/realtime.js';
import {teacherToken,verifyTeacherToken,teacherPasswordProof,matchesTeacherPasswordProof} from '../server/chat/teacherSession.js';
import {getTeacherIdentity,ensureTeacherAccount,getTeacherAuthUser,getTeacherLoginProfile,normalizeTeacherLogin,publicTeacherProfile,teacherCredentialVersion,teacherSessionVersionMatches,teacherMustChangePassword} from '../server/chat/teacherAccounts.js';
import { createClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'node:crypto';
import {readSessionToken,sessionCookie,chatCookieName} from '../server/chat/session.js';
import { messagePayload, validUuid } from '../server/chat/permissions.js';
export default async function handler(req:any,res:any) {
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Chỉ hỗ trợ POST.'});
 try{if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return res.status(403).json({error:'Nguồn yêu cầu không hợp lệ.'});}catch{return res.status(403).json({error:'Nguồn yêu cầu không hợp lệ.'});}
 const body=req.body||{};
 const secure=!/^localhost(?::|$)|^127\.0\.0\.1(?::|$)/.test(String(req.headers.host||''));
 if(body.action==='logout'){res.setHeader('Set-Cookie',[sessionCookie('',0,secure),...(typeof body.profileId==='string'?[sessionCookie('',0,secure,body.profileId)]:[])]);return res.status(200).json({ok:true});}
 if(JSON.stringify(body).length>12000)return res.status(400).json({error:'Yêu cầu quá lớn.'});
 const url=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return res.status(503).json({error:'Chat chưa được cấu hình trên máy chủ.'});
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(15000)})}});
 const authBusy=(error:any)=>error?.status===429||error?.status>=500||error?.name==='AuthRetryableFetchError';
 // This response is emitted only before any password update, so retrying is safe.
 const retryAuth=()=>{res.setHeader('Retry-After','5');return res.status(429).json({error:'Hệ thống xác thực đang bận, đang chờ lượt. Vui lòng đợi.',retryable:true});};
 const check=(r:any)=>{if(r.error)throw r.error;return r.data;};
 try{
  const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0];
  const bucket=body.action==='teacher-login'?'teacher-login-ip':body.action==='login'?'login':'api';
  const allowed=check(await db.rpc('staff_chat_allow_request',{p_key:createHash('sha256').update(`${bucket}:${ip}`).digest('hex'),p_limit:bucket==='teacher-login-ip'?180:bucket==='login'?60:3000,p_window:60}));
  if(!allowed)return res.status(429).json({error:'Thao tác quá nhanh. Vui lòng đợi một phút.'});
  if(body.action==='status'){
   const ready=check(await db.from('staff_chat_accounts').select('id').eq('is_admin',true).eq('enabled',true).limit(1));
   return res.status(200).json({ready:ready.length>0});
  }
  if(body.action==='teacher-session'){
   if(typeof body.profileId!=='string'||!body.profileId||body.profileId.length>128||typeof body.classId!=='string'||!body.classId||body.classId.length>128)return res.status(400).json({error:'Chưa xác định được lớp và GVCN.'});
   const {profile,cls}=await getTeacherIdentity(db,body.profileId,body.classId);
   const account=await ensureTeacherAccount(db,profile);
   const authUser=await getTeacherAuthUser(db,account.id);
   if(teacherCredentialVersion(authUser))return res.status(403).json({error:'Tài khoản đã được cấp mật khẩu. Vui lòng đăng nhập bằng tên đăng nhập và mật khẩu.'});
   res.setHeader('Set-Cookie',sessionCookie(teacherToken({accountId:account.id,profileId:profile.id,classId:cls.id},key),3600,secure,profile.id));
   return res.status(200).json({account,profile:publicTeacherProfile(profile,cls),realtime:chatTopics(account.id,key),identityMode:'CLASS_SELECTION'});
  }
  if(body.action==='teacher-login'){
   const username=normalizeTeacherLogin(body.username);
   const invalid=()=>res.status(401).json({error:'Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản chưa được cấp.'});
   if(!username||typeof body.password!=='string'||!body.password||body.password.length>128)return invalid();
   const loginAllowed=check(await db.rpc('staff_chat_allow_request',{p_key:createHash('sha256').update('teacher-login:'+username).digest('hex'),p_limit:6,p_window:60}));
   if(!loginAllowed)return res.status(429).json({error:'Thử đăng nhập quá nhiều lần. Vui lòng đợi một phút.'});
   const matched=await getTeacherLoginProfile(db,username);
   if(!matched)return invalid();
   const accountLimit=check(await db.rpc('staff_chat_allow_request',{p_key:createHash('sha256').update('teacher-account-login:'+matched.id).digest('hex'),p_limit:6,p_window:60}));
   if(!accountLimit)return res.status(429).json({error:'Thử đăng nhập quá nhiều lần. Vui lòng đợi một phút.'});
   const account=check(await db.from('staff_chat_accounts').select('*').eq('profile_id',matched.id).eq('enabled',true).maybeSingle());
   if(!account||account.is_admin||account.role_label!=='GVCN')return invalid();
   const authUser=await getTeacherAuthUser(db,account.id);
   const version=teacherCredentialVersion(authUser);
   if(!version)return invalid();
   const {profile,cls}=await getTeacherIdentity(db,matched.id,matched.classId);
   const auth=await db.auth.signInWithPassword({email:authUser.email,password:body.password});
   if(authBusy(auth.error))return retryAuth();
   if(auth.error||!auth.data.session||auth.data.user?.id!==account.id)return invalid();
   const mustChange=teacherMustChangePassword(authUser);
   const proof=mustChange?{passwordProof:teacherPasswordProof(account.id,version,body.password,key),passwordProofExpires:Math.floor(Date.now()/1000)+600}:{};
   res.setHeader('Set-Cookie',sessionCookie(teacherToken({accountId:account.id,profileId:profile.id,classId:cls.id,credentialVersion:version,...proof},key),3600,secure,profile.id));
   return res.status(200).json({account,profile:publicTeacherProfile(profile,cls),username:matched.username,mustChangePassword:teacherMustChangePassword(authUser),identityMode:'PASSWORD'});
  }
  if(body.action==='login'){
   const loginAllowed=check(await db.rpc('staff_chat_allow_request',{p_key:createHash('sha256').update(`account-login:${String(body.profileId).slice(0,128)}`).digest('hex'),p_limit:6,p_window:60}));
   if(!loginAllowed)return res.status(429).json({error:'Tài khoản thử đăng nhập quá nhiều lần. Vui lòng đợi một phút.'});
   if(typeof body.profileId!=='string'||body.profileId.length>128||typeof body.password!=='string'||body.password.length>128)return res.status(400).json({error:'Thông tin đăng nhập không hợp lệ.'});
   const account=check(await db.from('staff_chat_accounts').select('*').eq('profile_id',body.profileId).eq('enabled',true).maybeSingle());
   if(!account||account.role_label==='GVCN')return res.status(401).json({error:'Tài khoản chưa được cấp quyền hoặc mật khẩu không đúng.'});
   const user=check(await db.auth.admin.getUserById(account.id))?.user;
   if(!user?.email)throw new Error('CHAT_ACCOUNT_INCOMPLETE');
   const auth=await db.auth.signInWithPassword({email:user.email,password:body.password});
   if(auth.error||!auth.data.session)return res.status(401).json({error:'Tài khoản chưa được cấp quyền chat hoặc mật khẩu không đúng.'});
   res.setHeader('Set-Cookie',sessionCookie(auth.data.session.access_token,Math.min(auth.data.session.expires_in||3600,3600),secure,account.profile_id));
   return res.status(200).json({account,realtime:chatTopics(account.id,key)});
  }
  const token=readSessionToken(req.headers,typeof body.profileId==='string'?body.profileId:undefined);
  if(!token||token.length>6000)return res.status(401).json({error:'Vui lòng đăng nhập tài khoản ở trang chính.'});
  let account:any;
  let teacherProfile:any;
  let teacherAuthUser:any;
  let passwordProof:string|undefined;
  if(token.startsWith('gvcn.')){
   const teacher=verifyTeacherToken(token,key);
   if(!teacher)return res.status(401).json({error:'Phiên GVCN hết hạn. Đang kết nối lại.'});
   passwordProof=teacher.passwordProof;
   const {profile,cls}=await getTeacherIdentity(db,teacher.profileId,teacher.classId);
   account=check(await db.from('staff_chat_accounts').select('*').eq('id',teacher.accountId).eq('enabled',true).maybeSingle());
   if(!account||account.is_admin||account.role_label!=='GVCN'||account.profile_id!==teacher.profileId)return res.status(403).json({error:'Tài khoản GVCN không được cấp quyền này.'});
   teacherAuthUser=await getTeacherAuthUser(db,account.id);
   if(!teacherSessionVersionMatches(teacherAuthUser,teacher.credentialVersion))return res.status(401).json({error:'Thông tin đăng nhập đã thay đổi. Vui lòng đăng nhập lại.'});
   teacherProfile=publicTeacherProfile(profile,cls);
  }else{
   const verified=await db.auth.getUser(token);
   if(verified.error||!verified.data.user)return res.status(401).json({error:'Phiên tài khoản hết hạn. Vui lòng đăng nhập lại ở trang chính.'});
   account=check(await db.from('staff_chat_accounts').select('*').eq('id',verified.data.user.id).eq('enabled',true).maybeSingle());
   if(!account||account.role_label==='GVCN')return res.status(403).json({error:'Tài khoản chưa được cấp quyền hoặc đã bị tạm khóa.'});
  }
  if(body.profileId!==account.profile_id)return res.status(409).json({error:'Phiên đăng nhập không khớp tài khoản đang chọn. Vui lòng đăng nhập lại.'});
  // Upgrade an existing single-account cookie without disturbing other signed-in tabs.
  if(!String(req.headers.cookie||'').split(';').some((c:string)=>c.trim().startsWith(`${chatCookieName(account.profile_id)}=`)))res.setHeader('Set-Cookie',sessionCookie(token,3600,secure,account.profile_id));
  const accountAllowed=check(await db.rpc('staff_chat_allow_request',{p_key:`api:${account.id}`,p_limit:180,p_window:60}));
  if(!accountAllowed)return res.status(429).json({error:'Tài khoản thao tác quá nhanh. Vui lòng đợi một phút.'});
  if(body.action==='teacher-change-password'){
   if(!teacherProfile||!teacherAuthUser||!teacherCredentialVersion(teacherAuthUser))return res.status(403).json({error:'Vui lòng đăng nhập bằng mật khẩu GVCN.'});
   if(typeof body.currentPassword!=='string'||typeof body.newPassword!=='string'||body.newPassword.length<10||body.newPassword.length>128||body.currentPassword.length>128||body.currentPassword===body.newPassword)return res.status(400).json({error:'Mật khẩu mới phải khác mật khẩu hiện tại và có ít nhất 10 ký tự.'});
   const changeAllowed=check(await db.rpc('staff_chat_allow_request',{p_key:`teacher-change:${account.id}`,p_limit:6,p_window:60}));
   if(!changeAllowed)return res.status(429).json({error:'Thao tác đổi mật khẩu quá nhiều lần. Vui lòng đợi một phút.'});
   // First login already verified this exact password. Keep the current-password check
   // without a second token grant during the school-wide rollout.
   if(passwordProof&&teacherMustChangePassword(teacherAuthUser)){
    if(!matchesTeacherPasswordProof(passwordProof,account.id,teacherCredentialVersion(teacherAuthUser)!,body.currentPassword,key))
     return res.status(401).json({error:'Mật khẩu hiện tại không đúng.'});
   }else{
    const authClient=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(15000)})}});
    const auth=await authClient.auth.signInWithPassword({email:teacherAuthUser.email,password:body.currentPassword});
    if(authBusy(auth.error))return retryAuth();
    if(auth.error||auth.data.user?.id!==account.id||!auth.data.session)return res.status(401).json({error:'Mật khẩu hiện tại không đúng.'});
   }
   const version=randomUUID();
   const update=await db.auth.admin.updateUserById(account.id,{password:body.newPassword,app_metadata:{...teacherAuthUser.app_metadata,school_teacher_credential_version:version,school_teacher_must_change_password:false}});
   if(update.error){
    // A response can be lost after Auth commits. Confirm this exact update by its
    // unique credential version, rather than replaying an uncertain write.
    const latest=await getTeacherAuthUser(db,account.id);
    if(teacherCredentialVersion(latest)!==version||teacherMustChangePassword(latest)){
     if(update.error.status===429&&teacherCredentialVersion(latest)===teacherCredentialVersion(teacherAuthUser))return retryAuth();
     throw update.error;
    }
   }
   res.setHeader('Set-Cookie',sessionCookie(teacherToken({accountId:account.id,profileId:teacherProfile.id,classId:teacherProfile.assigned_class_id,credentialVersion:version},key),3600,secure,teacherProfile.id));
   return res.status(200).json({ok:true,profile:teacherProfile,mustChangePassword:false});
  }
  if(teacherAuthUser&&teacherMustChangePassword(teacherAuthUser))return res.status(403).json({error:'Vui lòng đổi mật khẩu khởi tạo trước khi sử dụng hệ thống.'});
  if(body.action==='session'){
   if(body.profileId!==account.profile_id)return res.status(409).json({error:'Vui lòng đăng nhập đúng tài khoản để sử dụng tin nhắn.'});
   return res.status(200).json({account,...(teacherProfile?{profile:teacherProfile}:{}),realtime:chatTopics(account.id,key)});
  }
  if(body.action==='inbox'){
   const contacts=check(await db.from('staff_chat_accounts').select('id,profile_id,display_name,role_label').eq('enabled',true).neq('id',account.id).order('display_name'));
   const threads=check(await db.rpc('staff_chat_inbox',{p_account:account.id}));
   return res.status(200).json({account,contacts,threads:threads.map((t:any)=>({...t,last_body:t.last_body===RECALLED_MESSAGE?RECALLED_LABEL:t.last_body}))});
  }
  if(body.action==='recall'){
   if(!validUuid(body.messageId))return res.status(400).json({error:'Tin nhắn không hợp lệ.'});
   const message=check(await db.from('staff_chat_messages').update({body:RECALLED_MESSAGE})
    .eq('id',body.messageId).eq('sender_id',account.id)
    .select('id,sender_id,recipient_id,body,created_at').maybeSingle());
   if(!message)return res.status(404).json({error:'Chỉ có thể thu hồi tin nhắn do chính tài khoản gửi.'});
   await notifyChatChange(url,key,message);
   return res.status(200).json({message:publicChatMessage(message)});
  }
  if(['history','read','send'].includes(body.action)){
   if(body.thread!=='school'&&(!validUuid(body.thread)||body.thread===account.id))return res.status(400).json({error:'Người nhận không hợp lệ.'});
   if(body.thread!=='school'){
    const target=check(await db.from('staff_chat_accounts').select('id').eq('id',body.thread).eq('enabled',true).maybeSingle());
    if(!target)return res.status(404).json({error:'Tài khoản người nhận chưa được kích hoạt.'});
   }
   if(body.action==='send'){
    let payload;try{payload=messagePayload(body,account);}catch(e:any){return res.status(e.message==='BROADCAST_FORBIDDEN'?403:400).json({error:e.message==='BROADCAST_FORBIDDEN'?'Chỉ quản trị được gửi thông báo toàn trường.':'Nhập tin nhắn từ 1 đến 2.000 ký tự.'});}
    const rate=check(await db.rpc('staff_chat_allow_request',{p_key:`send:${account.id}`,p_limit:30,p_window:60}));if(!rate)return res.status(429).json({error:'Vui lòng đợi một phút trước khi gửi tiếp.'});
    // A stable nonce makes a retry after a network interruption safe.
    const inserted=await db.from('staff_chat_messages').insert(payload).select('id,sender_id,recipient_id,body,created_at').single();
    if(inserted.error?.code==='23505'){
     const previous=check(await db.from('staff_chat_messages').select('id,sender_id,recipient_id,body,created_at').eq('sender_id',account.id).eq('client_nonce',payload.client_nonce).single());
     if(previous.recipient_id!==payload.recipient_id||previous.body!==payload.body)return res.status(409).json({error:'Mã gửi đã dùng cho nội dung khác. Vui lòng đóng và mở lại cuộc trò chuyện.'});
     await notifyChatChange(url,key,previous);
     return res.status(200).json({message:previous});
    }
    const message=check(inserted);
    await notifyChatChange(url,key,message);
    return res.status(200).json({message});
   }
   if(body.action==='read'){
    // Bound by the newest message the client actually displayed; do not mark unseen incoming messages.
    if(typeof body.seenAt!=='string'||!Number.isFinite(Date.parse(body.seenAt))||Date.parse(body.seenAt)>Date.now()+5000)return res.status(400).json({error:'Mốc đọc không hợp lệ.'});
    check(await db.rpc('staff_chat_mark_read',{p_account:account.id,p_thread:body.thread,p_seen:body.seenAt}));return res.status(200).json({ok:true});
   }
   let q=db.from('staff_chat_messages').select('id,sender_id,recipient_id,body,created_at');
   q=body.thread==='school'?q.is('recipient_id',null):q.or(`and(sender_id.eq.${account.id},recipient_id.eq.${body.thread}),and(sender_id.eq.${body.thread},recipient_id.eq.${account.id})`);
   const messages=check(await q.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100));
   return res.status(200).json({messages:messages.reverse().map(publicChatMessage)});
  }
  if(body.action==='accounts'){
   if(!account.is_admin)return res.status(403).json({error:'Chỉ quản trị chat được quản lý tài khoản.'});
   const profiles=check(await db.from('profiles').select('id,full_name,role,assigned_class_id').eq('active',true).order('full_name'));
   const accounts=check(await db.from('staff_chat_accounts').select('id,profile_id,display_name,role_label,enabled,is_admin'));
   return res.status(200).json({profiles,accounts});
  }
  if(body.action==='enable-teacher'){
   if(!account.is_admin)return res.status(403).json({error:'Chỉ quản trị được kích hoạt người nhận.'});
   if(typeof body.targetProfileId!=='string'||body.targetProfileId.length>128)return res.status(400).json({error:'Tài khoản không hợp lệ.'});
   const {profile}=await getTeacherIdentity(db,body.targetProfileId);
   const target=await ensureTeacherAccount(db,profile);
   return res.status(200).json({ok:true,account:target});
  }
  if(body.action==='provision'){
   if(!account.is_admin)return res.status(403).json({error:'Chỉ quản trị chat được cấp tài khoản.'});
   if(typeof body.targetProfileId!=='string'||typeof body.password!=='string'||body.password.length<10||body.password.length>128)return res.status(400).json({error:'Mật khẩu tài khoản cần từ 10 đến 128 ký tự.'});
   const profile=check(await db.from('profiles').select('id,full_name,role').eq('id',body.targetProfileId).eq('active',true).maybeSingle());
   if(!profile)return res.status(404).json({error:'Không tìm thấy tài khoản đang hoạt động.'});
   if(profile.role==='GVCN'){
    const {profile:teacher,cls}=await getTeacherIdentity(db,profile.id);
    const username=normalizeTeacherLogin(cls.class_name);
    const loginProfile=username?await getTeacherLoginProfile(db,username):null;
    if(!username||loginProfile?.id!==teacher.id||loginProfile?.classId!==cls.id)return res.status(400).json({error:'Tên đăng nhập GVCN chưa hợp lệ hoặc trùng. Hãy kiểm tra thông tin tài khoản.'});
    const target=await ensureTeacherAccount(db,teacher);
    const authUser=await getTeacherAuthUser(db,target.id);
    if(body.onlyUnprovisioned===true&&teacherCredentialVersion(authUser))return res.status(200).json({ok:true,username,classId:cls.id,skipped:true});
    const credentialVersion=randomUUID();
    check(await db.auth.admin.updateUserById(target.id,{password:body.password,app_metadata:{...authUser.app_metadata,school_teacher_credential_version:credentialVersion,school_teacher_must_change_password:true}}));
    return res.status(200).json({ok:true,username,classId:cls.id});
   }
   const existing=check(await db.from('staff_chat_accounts').select('*').eq('profile_id',profile.id).maybeSingle());
   if(existing){check(await db.auth.admin.updateUserById(existing.id,{password:body.password}));return res.status(200).json({ok:true});}
   const created=check(await db.auth.admin.createUser({email:`chat-${randomUUID()}@chat.db.edu.vn`,password:body.password,email_confirm:true})).user;
   if(!created)throw new Error('CREATE_ACCOUNT_FAILED');
   const mapped=await db.from('staff_chat_accounts').insert({id:created.id,profile_id:profile.id,display_name:profile.full_name,role_label:profile.role,is_admin:false});
   if(mapped.error){await db.auth.admin.deleteUser(created.id);throw mapped.error;}
   return res.status(200).json({ok:true});
  }
  return res.status(400).json({error:'Thao tác không hợp lệ.'});
 }catch(e:any){
  if(['NOT_ASSIGNED_TEACHER','TEACHER_CHAT_DISABLED'].includes(e?.message))return res.status(403).json({error:e.message==='NOT_ASSIGNED_TEACHER'?'Lớp chưa có hồ sơ GVCN đang hoạt động. Quản trị kiểm tra phân công lớp.':'Tài khoản chat GVCN đã bị tạm khóa hoặc không hợp lệ.'});
  if(body.action==='teacher-change-password')return res.status(503).json({error:'Chưa xác nhận được kết quả đổi mật khẩu. Nếu mất kết nối, quay lại đăng nhập bằng mật khẩu mới; nếu chưa đổi, dùng mật khẩu cũ.'});
  const missing=['42P01','42883','PGRST202','PGRST205'].includes(e?.code);
  return res.status(503).json({error:missing?'Chat chưa được khởi tạo trong Supabase. Quản trị cần chạy bản SQL thiết lập chat.':'Không kết nối được máy chủ chat. Vui lòng thử lại; tin chưa được xác nhận gửi.'});
 }
}
