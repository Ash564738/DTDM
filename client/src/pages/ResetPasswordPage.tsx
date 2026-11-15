import React, { useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { authService, getApiErrorMessage } from '../services/api';

export const ResetPasswordPage: React.FC = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  return <div className="min-h-[70vh] flex items-center justify-center px-4"><form className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl space-y-5" onSubmit={async event => { event.preventDefault(); setError(''); try { await authService.resetPassword(params.get('token') || '', password); setDone(true); setTimeout(() => navigate('/login'), 1200); } catch (err) { setError(getApiErrorMessage(err, 'This reset link is invalid or expired.')); } }}><h1 className="text-2xl font-extrabold text-slate-900">Choose a new password</h1>{done ? <p className="text-sm text-emerald-700">Password updated. Redirecting to sign in…</p> : <><input type="password" required minLength={8} value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />{error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}<button className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white">Update password</button></>}<Link to="/login" className="block text-center text-xs font-semibold text-indigo-600">Back to sign in</Link></form></div>;
};
