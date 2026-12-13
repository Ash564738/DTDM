import axios from 'axios';
import type { DashboardStats, EventItem, NotificationItem, Registration, User, UserRole } from '../types';

const API_BASE_URL = import.meta.env.DEV ? '/api' : (import.meta.env.VITE_API_BASE_URL || '/api');
export const apiClient = axios.create({ baseURL: API_BASE_URL, headers: { 'Content-Type': 'application/json' }, timeout: 15000 });
apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('ems_auth_token');
  if (token && config.headers) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { error?: string; details?: { field: string; message: string }[]; requestId?: string } | undefined;
    const validation = data?.details?.map(item => `${item.field}: ${item.message}`).join('; ');
    return [data?.error || error.message || fallback, validation, data?.requestId && `Request ID: ${data.requestId}`].filter(Boolean).join(' ');
  }
  return error instanceof Error ? error.message : fallback;
}
export type EventWrite = Omit<EventItem, 'id' | 'createdAt' | 'organizerId' | 'organizerName' | 'organizerEmail' | 'availableSeats' | 'slug' | 'bannerUrl'> & { slug?: string; bannerUrl?: string };
export const authService = {
  async login(email: string, password: string): Promise<{user:User; token:string}> { return (await apiClient.post('/auth/login',{email,password})).data; },
  async register(name:string,email:string,password:string,role:UserRole):Promise<{user:User;token:string}> { return (await apiClient.post('/auth/register',{name,email,password,role})).data; },
  async me():Promise<User> { return (await apiClient.get<User>('/auth/me')).data; },
  async updateProfile(data:{name?:string;organization?:string|null}):Promise<User> { return (await apiClient.patch<User>('/auth/me',data)).data; },
  async changePassword(currentPassword:string,newPassword:string):Promise<void> { await apiClient.patch('/auth/me/password',{currentPassword,newPassword}); },
  async uploadAvatar(file:File):Promise<User> { const form=new FormData();form.append('file',file);await apiClient.post('/uploads/avatar',form,{headers:{'Content-Type':'multipart/form-data'}});return this.me(); },
  async removeAvatar():Promise<void> { await apiClient.delete('/auth/me/avatar'); },
  async requestPasswordReset(email: string): Promise<void> { await apiClient.post('/auth/forgot-password',{email},{timeout:35000}); },
  async resetPassword(token:string,newPassword:string):Promise<void> { await apiClient.post('/auth/reset-password',{token,newPassword}); },
};
export const notificationService = {
  async list(): Promise<{items:NotificationItem[];unreadCount:number}> { return (await apiClient.get('/notifications')).data; },
  async markRead(id:string):Promise<void> { await apiClient.patch(`/notifications/${id}/read`); },
  async markAllRead():Promise<void> { await apiClient.patch('/notifications/read-all'); },
};
export const eventService = {
  async uploadBanner(file: File): Promise<{ url: string; key: string; size: number; mimeType: string }> { const form=new FormData();form.append('file',file);return (await apiClient.post('/uploads',form,{headers:{'Content-Type':'multipart/form-data'}})).data; },
  async uploadAttachment(file: File): Promise<import('../types').EventAttachment> { const form=new FormData();form.append('file',file);return (await apiClient.post('/uploads/attachments',form,{headers:{'Content-Type':'multipart/form-data'}})).data; },
  async getEvents(params?: {category?:string;search?:string;status?:string;mine?:boolean}):Promise<EventItem[]> { return (await apiClient.get<EventItem[]>('/events',{params})).data; },
  async getEventById(id:string):Promise<EventItem|null> { try{return (await apiClient.get<EventItem>(`/events/${id}`)).data;}catch(error){if(axios.isAxiosError(error)&&error.response?.status===404)return null;throw error;} },
  async createEvent(data:EventWrite):Promise<EventItem> { return (await apiClient.post<EventItem>('/events',data)).data; },
  async updateEvent(id:string,updates:Partial<EventWrite>):Promise<EventItem> { return (await apiClient.put<EventItem>(`/events/${id}`,updates)).data; },
  async deleteEvent(id:string):Promise<void> { await apiClient.delete(`/events/${id}`); },
  async cancelEvent(id:string):Promise<void> { await apiClient.post(`/events/${id}/cancel`); },
  async registerForEvent(payload:{eventId:string;attendeeName:string;attendeeEmail:string;attendeePhone:string;ticketCount:number;notes?:string}):Promise<Registration | { checkoutUrl:string; paymentSessionId:string }> { const {eventId,...body}=payload;return (await apiClient.post<Registration | { checkoutUrl:string; paymentSessionId:string }>(`/events/${eventId}/register`,body)).data; },
  async getPaymentSession(id:string):Promise<{id:string;status:'pending'|'paid'|'expired'|'failed';registration_id?:string|null}> { return (await apiClient.get(`/payments/${id}`)).data; },
  async getMyRegistrations(_userId:string):Promise<Registration[]> { return (await apiClient.get<Registration[]>('/registrations/my')).data; },
  async cancelRegistration(regId:string):Promise<void> { await apiClient.delete(`/registrations/${regId}`); },
  async getTicketQr(regId:string):Promise<string> { return (await apiClient.get<{qrDataUrl:string}>(`/registrations/${regId}/qr`)).data.qrDataUrl; },
  async getEventAttendees(eventId:string):Promise<Registration[]> { return (await apiClient.get<Registration[]>(`/events/${eventId}/registrations`)).data; },
  async exportEventAttendees(eventId:string):Promise<void> { const response=await apiClient.get(`/events/${eventId}/registrations`,{params:{format:'csv'},responseType:'blob'});const url=URL.createObjectURL(response.data);const a=document.createElement('a');a.href=url;a.download=`event-${eventId}-attendees.csv`;a.click();URL.revokeObjectURL(url); },
  async toggleAttendeeCheckIn(regId:string):Promise<Registration> { return (await apiClient.patch<Registration>(`/registrations/${regId}/check-in`)).data; },
  async getDashboardStats(_organizerId:string):Promise<DashboardStats> { return (await apiClient.get<DashboardStats>('/organizer/stats')).data; },
};
