import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { eventService } from '../services/api';

export const PaymentSuccessPage: React.FC = () => {
  const [params] = useSearchParams();
  const sessionId = params.get('session_id');
  const [status, setStatus] = useState<'loading'|'paid'|'pending'|'failed'|'unavailable'>(sessionId ? 'loading' : 'failed');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    let attempts = 0;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const payment = await eventService.getPaymentSession(sessionId);
        if (!active) return;
        if (payment.status === 'paid') { setStatus('paid'); return; }
        if (payment.status === 'failed' || payment.status === 'expired') { setStatus('failed'); return; }
        attempts += 1;
        if (attempts < 5) timer = window.setTimeout(poll, 1200);
        else setStatus('pending');
      } catch { if (active) setStatus('unavailable'); }
    };
    void poll();
    return () => { active = false; if (timer !== undefined) window.clearTimeout(timer); };
  }, [sessionId, retry]);

  return <div className="page-centered"><div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
    {status === 'loading' && <><Loader2 className="mx-auto h-12 w-12 animate-spin text-indigo-600" /><h1 className="mt-4 text-2xl font-extrabold text-slate-900">Confirming your payment</h1><p className="mt-2 text-sm text-slate-500">Stripe has returned your payment. We are waiting for the secure webhook confirmation.</p></>}
    {status === 'paid' && <><CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" /><h1 className="mt-4 text-2xl font-extrabold text-slate-900">Booking confirmed</h1><p className="mt-2 text-sm text-slate-500">Your payment was verified and your ticket has been created.</p></>}
    {status === 'pending' && <><Loader2 className="mx-auto h-12 w-12 animate-spin text-amber-500" /><h1 className="mt-4 text-2xl font-extrabold text-slate-900">Payment is processing</h1><p className="mt-2 text-sm text-slate-500">Refresh My Tickets shortly. Do not pay again unless the payment is marked failed.</p></>}
    {status === 'failed' && <><XCircle className="mx-auto h-12 w-12 text-rose-600" /><h1 className="mt-4 text-2xl font-extrabold text-slate-900">Payment was not completed</h1><p className="mt-2 text-sm text-slate-500">No ticket was created. You can return to the event and try again.</p></>}
    {status === 'unavailable' && <><XCircle className="mx-auto h-12 w-12 text-amber-600" /><h1 className="mt-4 text-2xl font-semibold text-slate-900">Payment status unavailable</h1><p className="mt-2 text-sm text-slate-500">We could not verify the payment with the server. Check My Tickets or try again later. Do not pay again while the status is unknown.</p><button type="button" onClick={() => { setStatus('loading'); setRetry(value => value + 1); }} className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Check again</button></>}
    <div className="mt-6 flex justify-center gap-3"><Link to="/my-tickets" className="rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-semibold text-white">My Tickets</Link><Link to="/events" className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700">Explore Events</Link></div>
  </div></div>;
};
