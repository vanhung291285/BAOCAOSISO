import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useSchool } from '../contexts/SchoolContext';
import { Profile, UserRole } from '../types';
import { chatRequest } from '../services/staffChat';
import { StorageService } from '../services/storage';
import {
  Users,
  ShieldCheck,
  Award,
  GraduationCap,
  Plus,
  Edit2,
  Trash2,
  Save,
  X,
  Search,
  CheckCircle2,
  AlertCircle,
  Phone,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';

export const UsersManagementPage: React.FC = () => {
  const { allUsers, currentUser, isAdmin, isBGH, reloadUsers } = useAuth();
  const { classes, activeYear, updateClass, refreshAll } = useSchool();

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');

  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Form states
  const [formEmail, setFormEmail] = useState('');
  const [formFullName, setFormFullName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('GVCN');
  const [formClassId, setFormClassId] = useState<string>('');
  const [formActive, setFormActive] = useState<boolean>(true);
  const [formError, setFormError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [passwordTarget,setPasswordTarget]=useState<Profile|null>(null);
  const [newPassword,setNewPassword]=useState('');
  const [passwordConfirm,setPasswordConfirm]=useState('');
  const [showNewPassword,setShowNewPassword]=useState(false);
  const [passwordError,setPasswordError]=useState('');
  const [passwordBusy,setPasswordBusy]=useState(false);
  const [issuedUsername,setIssuedUsername]=useState('');
  const [bulkOpen,setBulkOpen]=useState(false);
  const [bulkPassword,setBulkPassword]=useState('');
  const [bulkConfirm,setBulkConfirm]=useState('');
  const [bulkBusy,setBulkBusy]=useState(false);
  const [bulkResult,setBulkResult]=useState<{label:string;status:string;ok:boolean}[]>([]);
  const [bulkError,setBulkError]=useState('');
  const [bulkFinished,setBulkFinished]=useState(false);
  const currentClasses=classes.filter(c=>c.active!==false&&c.school_year_id===activeYear?.id);
  const batchTargets=currentClasses.map(cls=>{
    const matching=allUsers.filter(u=>u.role==='GVCN'&&u.active!==false&&u.assigned_class_id===cls.id);
    const explicit=allUsers.find(u=>u.role==='GVCN'&&u.active!==false&&u.id===cls.homeroom_teacher_id&&(!u.assigned_class_id||u.assigned_class_id===cls.id));
    return {cls,user:explicit||(matching.length===1?matching[0]:undefined)};
  });
  const openBulk=()=>{setBulkOpen(true);setBulkPassword('');setBulkConfirm('');setBulkResult([]);setBulkError('');setBulkFinished(false);};
  const closeBulk=()=>{if(!bulkBusy){setBulkOpen(false);setBulkPassword('');setBulkConfirm('');}};
  const issueBulk=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(!isAdmin||!currentUser||bulkBusy)return;
    if(bulkPassword.length<10||bulkPassword.length>128||bulkPassword!==bulkConfirm){setBulkError('Mật khẩu từ 10–128 ký tự và hai lần nhập phải giống nhau.');return;}
    if(!batchTargets.length){setBulkError('Chưa có lớp trong năm học đang hoạt động.');return;}
    setBulkBusy(true);setBulkError('');setBulkResult([]);
    for(const {cls,user} of batchTargets){
      let item={label:cls.class_name,status:'',ok:false};
      if(!user)item.status='Chưa phân công GVCN';
      else{
        try{
          const r=await chatRequest<{ok:boolean;username:string;skipped?:boolean}>({action:'provision',profileId:currentUser.id,targetProfileId:user.id,password:bulkPassword,onlyUnprovisioned:true});
          item={label:cls.class_name,status:r.skipped?'Đã có mật khẩu, giữ nguyên':'Đã cấp, bắt buộc đổi lần đầu',ok:Boolean(r.ok)};
        }catch(e){item.status=e instanceof Error?e.message:'Chưa cấp được';}
      }
      setBulkResult(prev=>[...prev,item]);
    }
    setBulkBusy(false);setBulkFinished(true);
  };
  const openPassword=(user:Profile)=>{
    setPasswordTarget(user);setNewPassword('');setPasswordConfirm('');setShowNewPassword(false);setPasswordError('');setIssuedUsername('');
  };
  const closePassword=()=>{
    if(passwordBusy)return;
    setPasswordTarget(null);setNewPassword('');setPasswordConfirm('');setIssuedUsername('');
  };
  const generatePassword=()=>{
    const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%';
    const bytes=crypto.getRandomValues(new Uint8Array(20));
    const next=Array.from(bytes,b=>chars[b%chars.length]).join('');
    setNewPassword(next);setPasswordConfirm(next);setShowNewPassword(true);
  };
  const issuePassword=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(!isAdmin||!currentUser||!passwordTarget||passwordBusy)return;
    if(newPassword.length<10||newPassword.length>128||newPassword!==passwordConfirm){
      setPasswordError('Mật khẩu từ 10–128 ký tự và hai lần nhập phải giống nhau.');return;
    }
    setPasswordBusy(true);setPasswordError('');
    try{
      const result=await chatRequest<{ok:boolean;username:string}>({action:'provision',profileId:currentUser.id,targetProfileId:passwordTarget.id,password:newPassword});
      if(!result.ok||!result.username)throw new Error('Máy chủ chưa xác nhận cấp mật khẩu.');
      setIssuedUsername(result.username);
      setShowNewPassword(true);
      setSuccessMsg('Đã cấp mật khẩu khởi tạo. GVCN phải đổi khi đăng nhập lần đầu.');
    }catch(e){
      setPasswordError(e instanceof Error?e.message:'Chưa cấp được mật khẩu. Vui lòng kiểm tra đăng nhập quản trị.');
    }finally{setPasswordBusy(false);}
  };

  const canManage = isAdmin || isBGH;

  const handleOpenEdit = (user: Profile) => {
    setEditingUser(user);
    setFormEmail(user.email ?? '');
    setFormFullName(user.full_name ?? '');
    setFormPhone(user.phone || '');
    setFormRole(user.role);
    setFormClassId(user.assigned_class_id || '');
    setFormActive(user.active);
    setIsCreating(false);
    setFormError('');
  };

  const handleOpenCreate = () => {
    setEditingUser(null);
    setFormEmail('');
    setFormFullName('');
    setFormPhone('');
    setFormRole('GVCN');
    setFormClassId('');
    setFormActive(true);
    setIsCreating(true);
    setFormError('');
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formFullName.trim()) {
      setFormError('Vui lòng nhập họ và tên.');
      return;
    }
    if (!formEmail.trim()) {
      setFormError('Vui lòng nhập email đăng nhập.');
      return;
    }

    try {
      let targetUserId = editingUser?.id;

      if (isCreating) {
        targetUserId = `u_${Date.now()}`;
        const newProfile: Profile = {
          id: targetUserId,
          full_name: formFullName.trim(),
          email: formEmail.trim().toLowerCase(),
          phone: formPhone.trim() || undefined,
          role: formRole,
          assigned_class_id: formRole === 'GVCN' && formClassId ? formClassId : undefined,
          active: formActive,
          created_at: new Date().toISOString(),
        };
        await StorageService.saveProfile(newProfile);
      } else if (editingUser) {
        const updatedProfile: Profile = {
          ...editingUser,
          full_name: formFullName.trim(),
          email: formEmail.trim().toLowerCase(),
          phone: formPhone.trim() || undefined,
          role: formRole,
          assigned_class_id: formRole === 'GVCN' && formClassId ? formClassId : undefined,
          active: formActive,
        };
        await StorageService.saveProfile(updatedProfile);
      }

      // Sync with class
      if (targetUserId) {
        if (formRole === 'GVCN' && formClassId) {
          // Assign this user as homeroom teacher to target class
          const targetClass = classes.find((c) => c.id === formClassId);
          if (targetClass) {
            await updateClass(targetClass.id, { homeroom_teacher_id: targetUserId });
          }
        } else if (editingUser?.assigned_class_id && editingUser.assigned_class_id !== formClassId) {
          // If previous class was unlinked
          const prevClass = classes.find((c) => c.id === editingUser.assigned_class_id);
          if (prevClass && prevClass.homeroom_teacher_id === targetUserId) {
            await updateClass(prevClass.id, { homeroom_teacher_id: undefined });
          }
        }
      }

      await reloadUsers();
      await refreshAll();

      setIsCreating(false);
      setEditingUser(null);
      setSuccessMsg('Đã lưu thông tin tài khoản thành công!');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err) {
      setFormError('Có lỗi xảy ra khi lưu thông tin người dùng.');
    }
  };

  const handleDeleteUser = async (user: Profile) => {
    if (user.id === currentUser?.id) {
      alert('Không thể xóa tài khoản bạn đang sử dụng.');
      return;
    }
    if (window.confirm(`Bạn có chắc chắn muốn xóa tài khoản ${user.full_name} (${user.email})?`)) {
      await StorageService.deleteProfile(user.id);
      // Unlink class if was assigned
      if (user.assigned_class_id) {
        const cls = classes.find((c) => c.id === user.assigned_class_id);
        if (cls && cls.homeroom_teacher_id === user.id) {
          await updateClass(cls.id, { homeroom_teacher_id: undefined });
        }
      }
      await reloadUsers();
      await refreshAll();
    }
  };

  // Filtered user list
  const filteredUsers = allUsers.filter((u) => {
    if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = u.full_name.toLowerCase().includes(q);
      const matchEmail = u.email.toLowerCase().includes(q);
      const matchPhone = u.phone ? u.phone.includes(q) : false;
      const assignedClass = classes.find((c) => c.id === u.assigned_class_id)||classes.find(c=>c.homeroom_teacher_id===u.id);
      const matchClass = assignedClass ? assignedClass.class_name.toLowerCase().includes(q) : false;
      if (!matchName && !matchEmail && !matchPhone && !matchClass) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shadow-xs">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900 tracking-tight">
                QUẢN LÝ TÀI KHOẢN VÀ PHÂN QUYỀN
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Danh sách cán bộ quản lý, giáo viên chủ nhiệm và gán lớp phụ trách
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
        {isAdmin&&<button type="button" onClick={openBulk} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-teal-700 text-white hover:bg-teal-800"><KeyRound className="w-4 h-4"/> Cấp mật khẩu mặc định toàn trường</button>}
        {canManage && (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo tài khoản mới</span>
          </button>
        )}
        </div>
      </div>

      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Role Tabs */}
        <div className="flex items-center gap-1.5">
          {(['ALL', 'GVCN', 'BGH', 'ADMIN'] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRoleFilter(r)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                roleFilter === r
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {r === 'ALL' ? `Tất cả (${allUsers.length})` : `${r} (${allUsers.filter((u) => u.role === r).length})`}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative sm:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Tìm theo tên, email, lớp..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500 bg-slate-50"
          />
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100/75 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <th className="py-3 px-4">Họ và tên</th>
                <th className="py-3 px-4">Tên đăng nhập</th>
                <th className="py-3 px-4">Vai trò (Role)</th>
                <th className="py-3 px-4">Lớp chủ nhiệm</th>
                <th className="py-3 px-4">Số điện thoại</th>
                <th className="py-3 px-4 text-center">Trạng thái</th>
                <th className="py-3 px-4 text-center">Mật khẩu GVCN</th>
                <th className="py-3 px-4 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.map((u) => {
                const assignedClass = classes.find((c) => c.id === u.assigned_class_id)||classes.find(c=>c.homeroom_teacher_id===u.id);
                const isCurrent = currentUser?.id === u.id;

                return (
                  <tr key={u.id} className={`hover:bg-slate-50 ${isCurrent ? 'bg-blue-50/40 font-medium' : ''}`}>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 font-black text-xs flex items-center justify-center">
                          {u.full_name.charAt(0)}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900">{u.full_name}</div>
                          {isCurrent && <span className="text-[10px] text-blue-600 font-bold">(Bạn)</span>}
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-4 font-mono text-slate-600">{u.role==='GVCN'?(assignedClass?.class_name||'Chưa phân công'):u.email}</td>

                    <td className="py-3 px-4">
                      {u.role === 'ADMIN' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 bg-red-100 px-2 py-0.5 rounded">
                          <ShieldCheck className="w-3 h-3" /> ADMIN
                        </span>
                      )}
                      {u.role === 'BGH' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded">
                          <Award className="w-3 h-3" /> BAN GIÁM HIỆU
                        </span>
                      )}
                      {u.role === 'GVCN' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                          <GraduationCap className="w-3 h-3" /> GVCN
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {assignedClass ? (
                        <span className="font-bold text-blue-900 bg-blue-100 px-2 py-0.5 rounded">
                          Lớp {assignedClass.class_name}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">-</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-slate-500">{u.phone || '-'}</td>

                    <td className="py-3 px-4 text-center">
                      {u.active ? (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                          Đang hoạt động
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                          Tạm ngưng
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-center">
                      {isAdmin&&u.role==='GVCN'&&u.active&&assignedClass ? (
                        <button type="button" onClick={()=>openPassword(u)} className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100">
                          <KeyRound className="w-3.5 h-3.5"/> Cấp / đặt lại
                        </button>
                      ):<span className="text-slate-400">—</span>}
                    </td>

                    <td className="py-3 px-4 text-center">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(u)}
                          className="p-1.5 text-slate-600 hover:text-blue-600 rounded-lg hover:bg-slate-100"
                          title="Sửa thông tin"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        {canManage && u.id !== currentUser?.id && (
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                            title="Xóa tài khoản"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {bulkOpen&&(
        <div role="dialog" aria-modal="true" aria-labelledby="bulk-password-title" className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm grid place-items-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex justify-between items-center mb-4"><h2 id="bulk-password-title" className="font-bold text-lg">Cấp mật khẩu mặc định toàn trường</h2><button type="button" aria-label="Đóng" disabled={bulkBusy} onClick={closeBulk}><X className="w-5 h-5"/></button></div>
            <p className="text-sm text-slate-700 mb-3">Năm học {activeYear?.name} · {batchTargets.length} lớp, {batchTargets.filter(t=>t.user).length} lớp có GVCN. Tên đăng nhập chính là tên lớp.</p>
            <p className="text-xs rounded-xl p-3 mb-4 bg-amber-50 text-amber-900">Mật khẩu chung chỉ dùng lần đầu. Sau khi cấp, mỗi GVCN bắt buộc đổi mật khẩu cá nhân trước khi báo cáo. Tài khoản đã có mật khẩu được giữ nguyên.</p>
            {bulkFinished?<div className="space-y-3">
              <p className="text-sm font-bold text-teal-800">Đã xử lý {bulkResult.length}/{batchTargets.length} lớp; {bulkResult.filter(r=>r.ok).length} thành công.</p>
              <label className="text-xs font-bold block">Mật khẩu khởi tạo vừa dùng<input readOnly value={bulkPassword} className="block w-full mt-1 rounded-xl border p-3 font-mono text-sm"/></label>
              <p className="text-xs text-slate-600">Thông báo riêng cho các GVCN; không đăng mật khẩu công khai.</p>
              <button type="button" onClick={closeBulk} className="rounded-xl bg-teal-700 py-3 w-full text-white font-bold">Đóng</button>
            </div>:<form onSubmit={issueBulk} className="space-y-3">
              <label className="block text-xs font-bold">Mật khẩu chung<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required disabled={bulkBusy} value={bulkPassword} onChange={e=>setBulkPassword(e.target.value)} className="mt-1 block w-full rounded-xl border p-3 text-base"/></label>
              <label className="block text-xs font-bold">Nhập lại mật khẩu chung<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required disabled={bulkBusy} value={bulkConfirm} onChange={e=>setBulkConfirm(e.target.value)} className="mt-1 block w-full rounded-xl border p-3 text-base"/></label>
              {bulkError&&<p role="alert" className="p-2 bg-red-50 text-red-800 text-xs rounded-xl">{bulkError}</p>}
              <button disabled={bulkBusy} type="submit" className="rounded-xl bg-teal-700 py-3 w-full text-white font-bold disabled:opacity-50">{bulkBusy?'Đang cấp '+bulkResult.length+'/'+batchTargets.length+'…':'Cấp mật khẩu cho các lớp chưa được cấp'}</button>
            </form>}
            {bulkResult.length>0&&<ul role="status" className="mt-3 divide-y text-xs rounded-xl border">{bulkResult.map((r,i)=><li key={i} className="flex justify-between gap-2 p-2"><strong>{r.label}</strong><span className={r.ok?'text-emerald-800':'text-red-700'}>{r.status}</span></li>)}</ul>}
          </div>
        </div>
      )}

      {passwordTarget&&(
        <div role="dialog" aria-modal="true" aria-labelledby="teacher-password-title" className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="rounded-2xl bg-white w-full max-w-md p-5 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 id="teacher-password-title" className="font-black text-slate-900">Cấp / đặt lại mật khẩu GVCN</h2>
              <button type="button" aria-label="Đóng" disabled={passwordBusy} onClick={closePassword}><X className="w-5 h-5 text-slate-500"/></button>
            </div>
            <p className="mt-3 text-sm font-bold">{passwordTarget.full_name} · Lớp {classes.find(c=>c.id===passwordTarget.assigned_class_id)?.class_name}</p>
            <p className="mt-1 text-xs text-slate-600">Tên đăng nhập: <strong>{issuedUsername||classes.find(c=>c.id===passwordTarget.assigned_class_id||c.homeroom_teacher_id===passwordTarget.id)?.class_name||'Chưa phân công'}</strong></p>
            {issuedUsername ? (
              <div className="space-y-3 mt-4">
                <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 font-semibold">Đã cấp mật khẩu. GVCN này phải đổi mật khẩu ở lần đăng nhập tiếp theo và không thể chọn lớp trực tiếp.</p>
                <label className="block text-xs font-bold">Mật khẩu vừa cấp<input readOnly value={newPassword} className="mt-1 block w-full rounded-xl border border-slate-300 p-3 font-mono text-sm"/></label>
                <p className="text-xs text-slate-600">Gửi riêng cho đúng giáo viên. Mật khẩu không được lưu trong trang; khi đóng phải đặt lại nếu quên.</p>
                <button type="button" onClick={closePassword} className="w-full rounded-xl bg-teal-700 py-3 text-sm font-bold text-white">Đã ghi nhận &amp; đóng</button>
              </div>
            ):<form className="space-y-3 mt-4" onSubmit={issuePassword}>
              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Sau khi cấp mật khẩu, hình thức chọn lớp cũ của giáo viên này sẽ bị vô hiệu. Chỉ thực hiện khi có thể chuyển thông tin đăng nhập riêng cho giáo viên.</p>
              <label className="block text-xs font-bold">Mật khẩu mới
                <div className="flex gap-2 mt-1"><input required minLength={10} maxLength={128} autoComplete="new-password" type={showNewPassword?'text':'password'} value={newPassword} onChange={e=>setNewPassword(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-slate-300 p-3 text-sm"/><button type="button" aria-label={showNewPassword?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setShowNewPassword(x=>!x)} className="px-2">{showNewPassword?<EyeOff className="w-4 h-4"/>:<Eye className="w-4 h-4"/>}</button></div>
              </label>
              <button type="button" className="text-xs font-bold text-teal-700 hover:underline" onClick={generatePassword}>Tạo mật khẩu mạnh ngẫu nhiên</button>
              <label className="block text-xs font-bold">Nhập lại mật khẩu<input required minLength={10} maxLength={128} autoComplete="new-password" type={showNewPassword?'text':'password'} value={passwordConfirm} onChange={e=>setPasswordConfirm(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-sm"/></label>
              {passwordError&&<p role="alert" className="p-3 rounded-xl bg-red-50 text-xs text-red-800">{passwordError}</p>}
              <button type="submit" disabled={passwordBusy} className="w-full rounded-xl bg-teal-700 py-3 text-sm font-bold text-white disabled:opacity-50">{passwordBusy?'Đang cấp…':'Xác nhận cấp mật khẩu'}</button>
            </form>}
          </div>
        </div>
      )}

      {/* Modal Edit / Create User */}
      {(isCreating || editingUser) && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h3 className="text-base font-black text-slate-900">
                {isCreating ? 'TẠO TÀI KHOẢN MỚI' : `SỬA TÀI KHOẢN: ${editingUser?.full_name}`}
              </h3>
              <button
                onClick={() => {
                  setIsCreating(false);
                  setEditingUser(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-4 mt-4">
              {formError && (
                <div className="p-3 bg-red-50 text-red-700 text-xs font-bold rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Họ và tên
                </label>
                <input
                  type="text"
                  required
                  value={formFullName}
                  onChange={(e) => setFormFullName(e.target.value)}
                  placeholder="Thầy/Cô Nguyễn Văn A"
                  className="w-full px-3 py-2 text-sm font-bold border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Email đăng nhập
                </label>
                <input
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="teacher@db.edu.vn"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Số điện thoại
                  </label>
                  <input
                    type="text"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="0912 345 678"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Vai trò (Role)
                  </label>
                  <select
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm font-semibold border border-slate-300 rounded-xl focus:outline-hidden"
                  >
                    <option value="GVCN">GVCN (Giáo viên chủ nhiệm)</option>
                    <option value="BGH">BGH (Ban Giám Hiệu)</option>
                    <option value="ADMIN">ADMIN (Quản trị hệ thống)</option>
                  </select>
                </div>
              </div>

              {formRole === 'GVCN' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Lớp chủ nhiệm phụ trách
                  </label>
                  <select
                    value={formClassId}
                    onChange={(e) => setFormClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-hidden font-semibold"
                  >
                    <option value="">-- Chưa phân công lớp --</option>
                    {classes.map((c) => {
                      const currentTeacher = allUsers.find(
                        (u) => u.id === c.homeroom_teacher_id && u.id !== editingUser?.id
                      );
                      return (
                        <option key={c.id} value={c.id}>
                          Lớp {c.class_name} (Khối {c.grade}) {currentTeacher ? `[Hiện tại: ${currentTeacher.full_name}]` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="activeCheck"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <label htmlFor="activeCheck" className="text-xs font-semibold text-slate-700 cursor-pointer">
                  Tài khoản đang hoạt động (Cho phép đăng nhập)
                </label>
              </div>

              <div className="pt-3 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <Save className="w-4 h-4" />
                  <span>{isCreating ? 'Tạo tài khoản' : 'Lưu thay đổi'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreating(false);
                    setEditingUser(null);
                  }}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200"
                >
                  Hủy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
