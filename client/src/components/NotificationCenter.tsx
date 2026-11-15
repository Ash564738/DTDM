import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { notificationService } from '../services/api';
import type { NotificationItem } from '../types';
import { useAuth } from '../context/AuthContext';

export const NotificationCenter:React.FC=()=>{
  const {isAuthenticated,user}=useAuth();
  const navigate=useNavigate();
  const [items,setItems]=useState<NotificationItem[]>([]);
  const [unreadCount,setUnreadCount]=useState(0);
  const [isOpen,setIsOpen]=useState(false);
  const [error,setError]=useState('');
  const refresh=useCallback(async()=>{if(!isAuthenticated)return;try{const data=await notificationService.list();setItems(data.items);setUnreadCount(data.unreadCount);setError('');}catch{setError('Notifications could not be loaded.');}},[isAuthenticated]);
  useEffect(()=>{if(!isAuthenticated){setItems([]);setUnreadCount(0);return;}void refresh();const timer=window.setInterval(()=>void refresh(),60000);return()=>window.clearInterval(timer);},[isAuthenticated,refresh]);
  if(!isAuthenticated)return null;
  const markAll=async()=>{try{await notificationService.markAllRead();setItems(previous=>previous.map(item=>({...item,readAt:item.readAt||new Date().toISOString()})));setUnreadCount(0);}catch{setError('Could not mark notifications as read.');}};
  const openNotification=async(item:NotificationItem)=>{if(!item.readAt){try{await notificationService.markRead(item.id);setItems(previous=>previous.map(current=>current.id===item.id?{...current,readAt:new Date().toISOString()}:current));setUnreadCount(value=>Math.max(0,value-1));}catch{setError('Could not update this notification.');}}setIsOpen(false);if(item.entityType==='registration')navigate('/my-tickets');else if(item.entityType==='event'&&item.entityId){if(user?.role==='organizer'&&['new_registration','registration_cancelled'].includes(item.type))navigate(`/organizer/events/${item.entityId}/attendees`);else if(item.type==='event_cancelled'||item.type==='registration_cancelled')navigate('/my-tickets');else navigate(`/events/${item.entityId}`);}};
  return <div className="relative">
    <button type="button" aria-label={`Notifications${unreadCount?`, ${unreadCount} unread`:''}`} onClick={()=>{setIsOpen(value=>!value);void refresh();}} className="relative flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-indigo-50 hover:text-indigo-700" aria-expanded={isOpen}>
      <Bell className="h-5 w-5" />{unreadCount>0&&<span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{unreadCount>99?'99+':unreadCount}</span>}
    </button>
    {isOpen&&<div className="absolute right-0 top-12 z-50 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div><h2 className="text-sm font-bold text-slate-900">Notifications</h2><p className="text-[11px] text-slate-500">{unreadCount} unread</p></div><button type="button" onClick={markAll} disabled={!unreadCount} className="flex items-center gap-1 text-[11px] font-semibold text-indigo-700 disabled:text-slate-300"><CheckCheck className="h-3.5 w-3.5"/>Mark all read</button></div>
      {error&&<p role="alert" className="px-4 py-2 text-xs text-rose-700">{error}</p>}
      <div className="max-h-[min(26rem,65vh)] overflow-y-auto">{items.length?items.map(item=><button type="button" key={item.id} onClick={()=>void openNotification(item)} className={`block w-full border-b border-slate-50 px-4 py-3 text-left hover:bg-slate-50 ${item.readAt?'bg-white':'bg-indigo-50/60'}`}><span className="flex items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.readAt?'bg-transparent':'bg-indigo-600'}`}/><span className="min-w-0"><span className="block text-xs font-semibold text-slate-800">{item.title}</span><span className="mt-0.5 block text-xs text-slate-600">{item.message}</span><span className="mt-1 block text-[10px] text-slate-400">{new Date(item.createdAt).toLocaleString()}</span></span></span></button>):<p className="px-4 py-8 text-center text-xs text-slate-500">No notifications yet.</p>}</div>
    </div>}
  </div>;
};
