import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/staff-chat';
import { findClassLogin, teacherSessionVersionMatches } from '../server/chat/teacherAccounts';
import { teacherToken, verifyTeacherToken } from '../server/chat/teacherSession';
import { confirmTeacherReportScope } from '../src/services/staffChat';
const teacherId='11111111-1111-4111-8111-111111111111',version='22222222-2222-4222-8222-222222222222';
const profile={id:'teacher-1',email:'gvcn_6a1@school.test',full_name:'Synthetic teacher',role:'GVCN',active:true,assigned_class_id:'class-1',created_at:'2026-01-01'};
const cls={id:'class-1',class_name:'6A1',active:true,homeroom_teacher_id:profile.id};
const account={id:teacherId,profile_id:profile.id,display_name:profile.full_name,role_label:'GVCN',enabled:true,is_admin:false};
test('class username normalizes case and rejects duplicate or inactive classes',()=>{
 assert.equal(findClassLogin([cls],' 6a1 ').id,cls.id);
 assert.equal(findClassLogin([cls,{...cls,id:'other'}],'6A1'),null);
 assert.equal(findClassLogin([{...cls,active:false}],'6A1'),null);
 assert.equal(findClassLogin([cls],'6%'),null);
});
test('migration and password reset reject old teacher session credentials',()=>{
 const authUser={app_metadata:{school_teacher_credential_version:version}};
 assert.equal(teacherSessionVersionMatches(authUser,version),true);
 assert.equal(teacherSessionVersionMatches(authUser),false);
 assert.equal(teacherSessionVersionMatches(authUser,'33333333-3333-4333-8333-333333333333'),false);
 const token=teacherToken({accountId:teacherId,profileId:profile.id,classId:cls.id,credentialVersion:version},'test');
 assert.equal(verifyTeacherToken(token,'test')?.credentialVersion,version);
});
test('assigned teacher password login uses server class, rejects wrong password and forbids legacy entry',async()=>{
 const oldFetch=globalThis.fetch,oldUrl=process.env.SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 process.env.SUPABASE_URL='https://supabase.test';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-key';
 let credentialVersion=version,authCalls=0,mustChange=true,currentPassword='synthetic-valid-password';
 const authUser=()=>({id:teacherId,email:'teacher-internal@chat.test',app_metadata:{school_teacher_credential_version:credentialVersion,school_teacher_must_change_password:mustChange},aud:'authenticated'});
 globalThis.fetch=async(input:any,init?:RequestInit)=>{
  const url=String(input);
  if(url.includes('staff_chat_allow_request'))return Response.json(true);
  if(url.includes('/auth/v1/admin/users/')){
    if(init?.method==='PUT'){const b=JSON.parse(String(init.body));credentialVersion=b.app_metadata.school_teacher_credential_version;mustChange=b.app_metadata.school_teacher_must_change_password;currentPassword=b.password;}
    return Response.json(authUser());
  }
  if(url.includes('/auth/v1/token')){
   authCalls++;
   const body=JSON.parse(String(init?.body||'{}'));
   if(body.password!==currentPassword)return Response.json({error:'invalid_grant',error_description:'Invalid login credentials'},{status:400});
   return Response.json({access_token:'test.jwt',refresh_token:'refresh',token_type:'bearer',expires_in:3600,user:authUser()});
  }
  if(url.includes('/rest/v1/profiles'))return Response.json(url.includes('id=eq.')?profile:[profile]);
  if(url.includes('/rest/v1/school_years'))return Response.json({id:'year'});
  if(url.includes('/rest/v1/classes'))return Response.json(url.includes('id=eq.class-1')?cls:[cls]);
  if(url.includes('staff_chat_accounts'))return Response.json(account);
  throw new Error('Unexpected request '+url);
 };
 const run=async(body:any,cookie?:string)=>{
  const res:any={code:0,body:null,headers:{},setHeader(k:string,v:any){this.headers[k]=v;},status(n:number){this.code=n;return this;},json(x:any){this.body=x;return x;}};
  await handler({method:'POST',headers:{host:'school.test',...(cookie?{cookie}:{})},body},res);return res;
 };
 try{
  const wrong=await run({action:'teacher-login',username:'6A1',password:'wrong'});
  assert.equal(wrong.code,401);assert.equal(wrong.headers['Set-Cookie'],undefined);
  const correct=await run({action:'teacher-login',username:'6A1',password:'synthetic-valid-password',profileId:'spoofed',classId:'other'});
  assert.equal(correct.code,200,JSON.stringify(correct.body));
  assert.equal(correct.body.profile.assigned_class_id,cls.id);
  assert.equal(correct.body.profile.id,profile.id);
  assert.equal(correct.body.identityMode,'PASSWORD');assert.equal(correct.body.mustChangePassword,true);
  assert.match(correct.headers['Set-Cookie'],/HttpOnly/);
  assert.equal(correct.body.token,undefined);
  const legacy=await run({action:'teacher-session',profileId:profile.id,classId:cls.id});
  assert.equal(legacy.code,403);assert.equal(authCalls,2);
  const cookie=correct.headers['Set-Cookie'].split(';')[0];
  assert.equal((await run({action:'session',profileId:profile.id},cookie)).code,403);
  assert.equal((await run({action:'teacher-change-password',profileId:profile.id,currentPassword,newPassword:currentPassword},cookie)).code,400);
  const changed=await run({action:'teacher-change-password',profileId:profile.id,currentPassword,newPassword:'new-synthetic-pass'},cookie);
  assert.equal(changed.code,200,JSON.stringify(changed.body));assert.equal(changed.body.mustChangePassword,false);
  const newCookie=changed.headers['Set-Cookie'].split(';')[0];
  assert.equal((await run({action:'session',profileId:profile.id},cookie)).code,401);
  const session=await run({action:'session',profileId:profile.id},newCookie);
  assert.equal(session.code,200,JSON.stringify(session.body));
  assert.equal(session.body.profile.assigned_class_id,cls.id);
  assert.equal((await run({action:'teacher-login',username:'6A1',password:'synthetic-valid-password'})).code,401);
  const second=await run({action:'teacher-login',username:'6a1',password:'new-synthetic-pass'});
  assert.equal(second.code,200);assert.equal(second.body.mustChangePassword,false);
 }finally{globalThis.fetch=oldFetch;if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;}
});
test('report scope validates server class and rejects wrong class without sending',async()=>{
 const oldFetch=globalThis.fetch;
 let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({profile});};
 try{
  await confirmTeacherReportScope(profile,cls.id);
  assert.equal(calls,1);
  await assert.rejects(confirmTeacherReportScope(profile,'other-class'),/chỉ được báo cáo/);
  assert.equal(calls,1);
  globalThis.fetch=async()=>Response.json({profile:{...profile,assigned_class_id:'other-class'}});
  await assert.rejects(confirmTeacherReportScope(profile,cls.id),/phân công lớp/);
 }finally{globalThis.fetch=oldFetch;}
});

test('43 simultaneous classes on one school IP complete first password change despite Auth burst limit',async()=>{
 const oldFetch=globalThis.fetch,oldUrl=process.env.SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 process.env.SUPABASE_URL='https://supabase.test';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-key';
 const total=43;
 const records=Array.from({length:total},(_,i)=>{
  const id='11111111-1111-4111-8111-'+String(i+1).padStart(12,'0');
  const p={...profile,id:'synthetic-teacher-'+i,assigned_class_id:'synthetic-class-'+i};
  const c={id:p.assigned_class_id,class_name:'6A'+(i+1),active:true,homeroom_teacher_id:p.id};
  return {p,c,account:{...account,id,profile_id:p.id},email:'teacher-'+i+'@synthetic.test',version,password:'shared-synthetic-initial',mustChange:true};
 });
 const authUser=(r:typeof records[number])=>({id:r.account.id,email:r.email,app_metadata:{school_teacher_credential_version:r.version,school_teacher_must_change_password:r.mustChange},aud:'authenticated'});
 let availableTokens=30,grants=0,rejected=0,updates=0;
 const counts=new Map<string,number>();
 globalThis.fetch=async(input:any,init?:RequestInit)=>{
  const u=new URL(String(input)),path=u.pathname;
  const filter=(k:string)=>u.searchParams.get(k)?.replace(/^eq\./,'');
  if(path.endsWith('staff_chat_allow_request')){
   const b=JSON.parse(String(init?.body)),count=(counts.get(b.p_key)||0)+1;counts.set(b.p_key,count);
   return Response.json(count<=b.p_limit);
  }
  if(path.includes('/auth/v1/admin/users/')){
   const r=records.find(x=>x.account.id===path.split('/').pop())!;
   if(init?.method==='PUT'){
    const b=JSON.parse(String(init.body));r.version=b.app_metadata.school_teacher_credential_version;r.mustChange=b.app_metadata.school_teacher_must_change_password;r.password=b.password;updates++;
   }
   return Response.json(authUser(r));
  }
  if(path.includes('/auth/v1/token')){
   if(availableTokens<=0){rejected++;return Response.json({code:'over_request_rate_limit',msg:'Rate limited'},{status:429});}
   availableTokens--;grants++;
   const b=JSON.parse(String(init?.body)),r=records.find(x=>x.email===b.email);
   if(!r||b.password!==r.password)return Response.json({error:'invalid_grant',error_description:'Invalid login credentials'},{status:400});
   return Response.json({access_token:'test.jwt',refresh_token:'synthetic',token_type:'bearer',expires_in:3600,user:authUser(r)});
  }
  if(path.endsWith('/profiles'))return Response.json(filter('id')?records.find(x=>x.p.id===filter('id'))?.p:records.map(x=>x.p));
  if(path.endsWith('/school_years'))return Response.json({id:'year'});
  if(path.endsWith('/classes'))return Response.json(filter('id')?records.find(x=>x.c.id===filter('id'))?.c:records.map(x=>x.c));
  if(path.endsWith('/staff_chat_accounts'))return Response.json(records.find(x=>x.account.id===filter('id')||x.p.id===filter('profile_id'))?.account??null);
  throw new Error('Unexpected mock path '+path);
 };
 const run=async(body:any,cookie?:string)=>{
  const result:any={code:0,body:null,headers:{},setHeader(k:string,v:any){this.headers[k]=v;},status(n:number){this.code=n;return this;},json(x:any){this.body=x;return x;}};
  await handler({method:'POST',headers:{host:'school.test','x-forwarded-for':'192.0.2.10',...(cookie?{cookie}:{})},body},result);return result;
 };
 const login=(i:number,password:string)=>run({action:'teacher-login',username:records[i].c.class_name,password});
 try{
  const results=await Promise.all(records.map((r,i)=>login(i,r.password)));
  assert.equal(results.filter(x=>x.code===200).length,30);
  assert.equal(results.filter(x=>x.code===429&&x.body.retryable===true).length,13);
  assert.equal(rejected,13);
  // Emulate refill after backoff, with the same public IP and per-account counters.
  availableTokens=15;
  await Promise.all(results.map(async(r,i)=>{if(r.code===429)results[i]=await login(i,records[i].password);}));
  assert.equal(results.filter(x=>x.code===200).length,total);
  assert.equal(grants,total);
  const cookies=results.map(x=>x.headers['Set-Cookie'].split(';')[0]);
  assert.equal(new Set(cookies).size,total);
  const wrong=await run({action:'teacher-change-password',profileId:records[0].p.id,currentPassword:'wrong',newPassword:'unique-synthetic-next'},cookies[0]);
  assert.equal(wrong.code,401);assert.equal(updates,0);
  const changed=await Promise.all(records.map((r,i)=>run({action:'teacher-change-password',profileId:r.p.id,currentPassword:r.password,newPassword:'unique-synthetic-next-'+i},cookies[i])));
  assert.equal(changed.filter(x=>x.code===200&&x.body.mustChangePassword===false).length,total,JSON.stringify(changed.filter(x=>x.code!==200).map(x=>x.body)));
  assert.equal(updates,total);assert.equal(grants,total,'password change must not request a second token grant');
  const sessions=await Promise.all(records.map((r,i)=>run({action:'session',profileId:r.p.id},changed[i].headers['Set-Cookie'].split(';')[0])));
  assert.ok(sessions.every((x,i)=>x.code===200&&x.body.profile.assigned_class_id===records[i].c.id));
  assert.equal((await run({action:'session',profileId:records[0].p.id},cookies[0])).code,401);
  // All accounts can re-login in the next refilled windows with their own new password.
  for(let start=0;start<total;start+=30){
   availableTokens=30;
   const relogins=await Promise.all(records.slice(start,start+30).map((r,i)=>login(start+i,r.password)));
   assert.ok(relogins.every(x=>x.code===200&&x.body.mustChangePassword===false));
  }
  assert.equal(grants,total*2);
 }finally{globalThis.fetch=oldFetch;if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;}
});
