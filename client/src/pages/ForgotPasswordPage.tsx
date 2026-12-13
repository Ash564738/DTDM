import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { authService, getApiErrorMessage } from '../services/api';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  return <div className="page-centered">
    <form className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 space-y-5" onSubmit={async event => { event.preventDefault(); setLoading(true); setError(''); try { await authService.requestPasswordReset(email); setMessage('If an account exists for this email, reset instructions will be sent shortly. Check your inbox and spam folder.'); } catch (err) { setError(getApiErrorMessage(err, 'Unable to request a password reset.')); } finally { setLoading(false); } }}>
      <h1 className="text-2xl font-extrabold text-slate-900">Reset password</h1>
      <p className="text-sm text-slate-500">Enter your account email and we will send a secure reset link.</p>{(message || error) && 
      <p role="alert" className={`rounded-xl px-3 py-2 text-xs ${error ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{error || message}</p>}
      <input type="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
      <button disabled={loading} className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{loading ? 'Sending…' : 'Send reset link'}</button>
      <Link to="/login" className="block text-center text-xs font-semibold text-indigo-600">Back to sign in</Link>
    </form>
  </div>;
};
