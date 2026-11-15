import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { eventService } from '../services/api';

export const PaymentSuccessPage: React.FC = () => {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<'loading'|'paid'|'pending'|'failed'>('loading');
  useEffect(() => {
    const sessionId = params.get('session_id');
    if (!sessionId) { setStatus('failed'); return; }
    let active = true;
    let attempts = 0;
    const poll = async () => {
      try {
        const payment = await eventService.getPaymentSession(sessionId);
        if (!active) return;
        if (payment.status === 'paid') { setStatus('paid'); return; }
        if (payment.status === 'failed' || payment.status === 'expired') { setStatus('failed'); return; }
        attempts += 1;
        if (attempts < 5) window.setTimeout(poll, 1200);
        else setStatus('pending');
      } catch { if (active) setStatus('pending'); }
    };
    void poll();
    return () => { active = false; };
  }, [params]);

  return <div className="min-h-[70vh] flex items-center justify-center px-4"><div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl">
    {status === 'loading' && <><Loader2 className="mx-auto h-12 w-12 animate-spin text-indigo-600" /><h1 className="mt-4 text-2xl font-extrabold text-slate-900">Confirming your payment</h1><p className="mt-2 text-sm text-slate-500">Stripe has returned your payment. We are waiting for the secure webhook confirmation.</p></>}
    {status === 'paid' && <><CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" /><h1 className="mt-4 text-2xl font-extrabold text-slate-900">Booking confirmed</h1><p className="mt-2 text-sm text-slate-500">Your payment was verified and your ticket has been created.</p></>}
    {status === 'pending' && <><Loader2 className="mx-auto h-12 w-12 animate-spin text-amber-500" /><h1 className="mt-4 text-2xl font-extrabold text-slate-900">Payment is processing</h1><p className="mt-2 text-sm text-slate-500">Refresh My Tickets shortly. Do not pay again unless the payment is marked failed.</p></>}
    {status === 'failed' && <><XCircle className="mx-auto h-12 w-12 text-rose-600" /><h1 className="mt-4 text-2xl font-extrabold text-slate-900">Payment was not completed</h1><p className="mt-2 text-sm text-slate-500">No ticket was created. You can return to the event and try again.</p></>}
    <div className="mt-6 flex justify-center gap-3"><Link to="/my-tickets" className="rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white">My Tickets</Link><Link to="/events" className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700">Explore Events</Link></div>
  </div></div>;
};
