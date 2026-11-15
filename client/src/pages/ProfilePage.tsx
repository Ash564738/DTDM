import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Lock, Save, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authService, getApiErrorMessage } from '../services/api';

export const ProfilePage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [organization, setOrganization] = useState(user?.organization || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!user) return null;

  const run = async (action: () => Promise<void>, success: string) => {
    setSaving(true);
    setMessage('');
    setError('');
    try { await action(); setMessage(success); } catch (err) { setError(getApiErrorMessage(err, 'Could not update your account.')); } finally { setSaving(false); }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Account</p>
        <h1 className="text-3xl font-extrabold text-slate-900">Profile settings</h1>
        <p className="mt-1 text-sm text-slate-500">Keep your account information and security details up to date.</p>
      </div>
      {(message || error) && <div role="alert" className={`rounded-xl px-4 py-3 text-sm ${error ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{error || message}</div>}

      <section className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-5">
        <div className="flex items-center gap-4">
          {user.avatar ? <img src={user.avatar} alt={user.name} className="w-20 h-20 rounded-2xl object-cover border border-slate-200" /> : <div className="w-20 h-20 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center text-xl font-bold">{user.name.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase()}</div>}
          <div>
            <h2 className="font-bold text-slate-900">Profile information</h2>
            <p className="text-xs text-slate-500">{user.email}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700">
            <Camera className="w-4 h-4" /> Upload avatar
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" onChange={async event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (!file) return; await run(async () => { await authService.uploadAvatar(file); await refreshUser(); }, 'Avatar updated.'); }} />
          </label>
          {user.avatar && <button type="button" onClick={() => void run(async () => { await authService.removeAvatar(); await refreshUser(); }, 'Avatar removed.')} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Remove avatar</button>}
        </div>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); void run(async () => { await authService.updateProfile({ name, organization: organization || null }); await refreshUser(); }, 'Profile saved.'); }}>
          <label className="block text-xs font-semibold text-slate-700">Full name<input value={name} onChange={event => setName(event.target.value)} required minLength={2} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
          <label className="block text-xs font-semibold text-slate-700">Organization<input value={organization} onChange={event => setOrganization(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
          <button disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"><Save className="w-4 h-4" /> Save profile</button>
        </form>
      </section>

      <section className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
        <div className="flex items-center gap-2"><Lock className="w-5 h-5 text-indigo-600" /><h2 className="font-bold text-slate-900">Change password</h2></div>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); void run(async () => { await authService.changePassword(currentPassword, newPassword); setCurrentPassword(''); setNewPassword(''); }, 'Password changed successfully.'); }}>
          <input type="password" required placeholder="Current password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
          <input type="password" required minLength={8} placeholder="New password (at least 8 characters)" value={newPassword} onChange={event => setNewPassword(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
          <button disabled={saving} className="rounded-xl border border-indigo-200 px-4 py-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">Update password</button>
        </form>
        <Link to="/forgot-password" className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600 hover:underline"><UserRound className="w-4 h-4" /> Forgot your password?</Link>
      </section>
    </div>
  );
};
