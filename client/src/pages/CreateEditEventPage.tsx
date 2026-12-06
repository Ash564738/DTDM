import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ArrowLeft, Save, Loader2, UploadCloud, Paperclip, X, FileText, Plus, Trash2, Palette } from 'lucide-react';
import type { EventAttachment, EventCategory, LocationType, ScheduleItem, Speaker } from '../types';
import { eventService, getApiErrorMessage } from '../services/api';

function toTimeInput(value:string){const match=value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);if(!match)return value.match(/^\d{2}:\d{2}$/)?value:'';let hour=Number(match[1])%12;if(match[3].toUpperCase()==='PM')hour+=12;return `${String(hour).padStart(2,'0')}:${match[2]}`;}
function toLocalDateTimeInput(value: Date) { return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); }
function getDefaultEventDates() {
  const start = new Date();
  start.setDate(start.getDate() + 7);
  start.setHours(9, 0, 0, 0);
  const end = new Date(start);
  end.setHours(17, 0, 0, 0);
  return { start: toLocalDateTimeInput(start), end: toLocalDateTimeInput(end) };
}
function escapeSvgText(value: string) { return value.replace(/[<>&"']/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]!); }
function personalizeBanner(url: string, title: string, category: string) {
  if (!url.startsWith('data:image/svg+xml')) return url;
  const comma = url.indexOf(',');
  let svg = decodeURIComponent(url.slice(comma + 1));
  svg = svg.replace(/(<text\b[^>]*>)[\s\S]*?(<\/text>)/, (_, open, close) => `${open}${escapeSvgText(title.trim() || 'Event title')}${close}`);
  svg = svg.replace(/(<text\b[^>]*>)[\s\S]*?(<\/text>)/, (_, open, close) => `${open}${escapeSvgText(category)}${close}`);
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
const bannerTemplates = [
  { name: 'Indigo Focus', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><defs><linearGradient id="g" x2="1"><stop stop-color="#312e81"/><stop offset="1" stop-color="#6366f1"/></linearGradient></defs><rect width="1200" height="500" fill="url(#g)"/><circle cx="1000" cy="80" r="220" fill="white" opacity=".14"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Your Event</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">EventFlow</text></svg>') },
  { name: 'Emerald Workshop', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><rect width="1200" height="500" fill="#047857"/><circle cx="1040" cy="100" r="230" fill="#6ee7b7" opacity=".35"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Workshop</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">Learn · Connect · Grow</text></svg>') },
  { name: 'Sunset Social', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><defs><linearGradient id="g" x2="1"><stop stop-color="#9f1239"/><stop offset="1" stop-color="#f97316"/></linearGradient></defs><rect width="1200" height="500" fill="url(#g)"/><circle cx="1000" cy="100" r="180" fill="#fde68a" opacity=".55"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Meet &amp; Connect</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">A memorable EventFlow experience</text></svg>') },
  { name: 'Ocean Summit', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><defs><linearGradient id="g" x2="1"><stop stop-color="#0c4a6e"/><stop offset="1" stop-color="#06b6d4"/></linearGradient></defs><rect width="1200" height="500" fill="url(#g)"/><path d="M0 400 Q300 260 600 400 T1200 400 V500 H0Z" fill="#fff" opacity=".12"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Ocean Summit</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">Ideas that move forward</text></svg>') },
  { name: 'Violet Conference', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><rect width="1200" height="500" fill="#581c87"/><circle cx="980" cy="120" r="250" fill="#e879f9" opacity=".28"/><circle cx="1080" cy="340" r="150" fill="#c084fc" opacity=".2"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Conference</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">Meet the next big idea</text></svg>') },
  { name: 'Coral Festival', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><defs><linearGradient id="g" x2="1"><stop stop-color="#9f1239"/><stop offset="1" stop-color="#fb7185"/></linearGradient></defs><rect width="1200" height="500" fill="url(#g)"/><circle cx="980" cy="120" r="170" fill="#fed7aa" opacity=".5"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Festival</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">Celebrate together</text></svg>') },
  { name: 'Golden Business', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><rect width="1200" height="500" fill="#713f12"/><path d="M0 80 L1200 0 V500 H0Z" fill="#f59e0b" opacity=".32"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Business Forum</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">Connect with purpose</text></svg>') },
  { name: 'Forest Wellness', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><rect width="1200" height="500" fill="#14532d"/><circle cx="970" cy="100" r="230" fill="#86efac" opacity=".25"/><path d="M0 500 L260 220 L520 500Z" fill="#166534" opacity=".65"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Wellness Day</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">Pause, breathe, reconnect</text></svg>') },
  { name: 'Midnight Tech', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><rect width="1200" height="500" fill="#111827"/><circle cx="980" cy="100" r="210" fill="#22d3ee" opacity=".2"/><path d="M0 420 L1200 120" stroke="#38bdf8" stroke-width="8" opacity=".6"/><text x="70" y="270" fill="white" font-family="Arial" font-size="56" font-weight="700">Tech Night</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial" font-size="24">Build what is next</text></svg>') },
  { name: 'Minimal White', value: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><rect width="1200" height="500" fill="#f8fafc"/><rect x="70" y="80" width="18" height="340" fill="#4f46e5"/><text x="130" y="270" fill="#0f172a" font-family="Arial" font-size="56" font-weight="700">Your Event</text><text x="132" y="330" fill="#64748b" font-family="Arial" font-size="24">Simple. Clear. Memorable.</text></svg>') },
];

export const CreateEditEventPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEditing = Boolean(id);
  const [defaultDates] = useState(getDefaultEventDates);

  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(isEditing);
  const [formError, setFormError] = useState('');
  const [eventLoadError, setEventLoadError] = useState('');
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [attachments, setAttachments] = useState<EventAttachment[]>([]);
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [scheduleItems, setScheduleItems] = useState<ScheduleItem[]>([]);

  // Form fields
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<EventCategory>('Technology');
  const [bannerUrl, setBannerUrl] = useState('');
  const [locationType, setLocationType] = useState<LocationType>('venue');
  const [venueName, setVenueName] = useState('');
  const [address, setAddress] = useState('');
  const [onlineLink, setOnlineLink] = useState('');
  const [startDate, setStartDate] = useState(defaultDates.start);
  const [endDate, setEndDate] = useState(defaultDates.end);
  const [ticketPrice, setTicketPrice] = useState<number>(0);
  const [totalSeats, setTotalSeats] = useState<number>(100);
  const [status, setStatus] = useState<'published' | 'draft'>('draft');
  const [tagsInput, setTagsInput] = useState('');

  const loadEvent = useCallback(async () => {
    if (!isEditing || !id) return;
    setInitialLoading(true);
    setEventLoadError('');
    try {
      const event = await eventService.getEventById(id);
      if (!event) {
        setEventLoadError('This event could not be found or you do not have permission to edit it.');
        return;
      }
      setTitle(event.title);
      setShortDescription(event.shortDescription);
      setDescription(event.description);
      setCategory(event.category);
      setBannerUrl(event.bannerUrl);
      setAttachments(event.attachments || []);
      setLocationType(event.locationType);
      setVenueName(event.venueName || '');
      setAddress(event.address || '');
      setOnlineLink(event.onlineLink || '');
      setStartDate(event.startDate.substring(0, 16));
      setEndDate(event.endDate.substring(0, 16));
      setTicketPrice(event.ticketPrice);
      setTotalSeats(event.totalSeats);
      setStatus(event.status === 'draft' ? 'draft' : 'published');
      setTagsInput(event.tags.join(', '));
      setSpeakers((event.speakers || []).map(speaker => ({id:speaker.id||crypto.randomUUID(),name:speaker.name||'',role:speaker.role||'',company:speaker.company||'',avatar:speaker.avatar||''})));
      setScheduleItems((event.schedule || []).map(item => ({time:toTimeInput(item.time||''),title:item.title||'',description:item.description||''})));
    } catch (error) {
      setEventLoadError(getApiErrorMessage(error, 'Could not load this event.'));
    } finally {
      setInitialLoading(false);
    }
  }, [id, isEditing]);

  useEffect(() => {
    void loadEvent();
  }, [loadEvent]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFormError('');

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const eventSpeakers = speakers.filter(speaker=>speaker.name.trim()).map(speaker=>({...speaker,avatar:''}));
    const schedule = scheduleItems.filter(item=>item.title.trim());
    const eventPayload = {
      title,
      shortDescription,
      description,
      category,
      bannerUrl: bannerUrl ? personalizeBanner(bannerUrl, title, category) : undefined,
      locationType,
      venueName: locationType === 'venue' ? venueName : undefined,
      address: locationType === 'venue' ? address : undefined,
      onlineLink: locationType === 'online' ? onlineLink : undefined,
      startDate: new Date(startDate).toISOString(),
      endDate: new Date(endDate).toISOString(),
      ticketPrice: Number(ticketPrice),
      currency: 'USD',
      totalSeats: Number(totalSeats),
      status,
      tags,
      speakers:eventSpeakers,
      schedule,
      attachments,
    };

    try {
      if (isEditing && id) {
        await eventService.updateEvent(id, eventPayload);
      } else {
        await eventService.createEvent(eventPayload);
      }
      navigate('/organizer');
    } catch (err) {
      console.error(err);
      setFormError(getApiErrorMessage(err, 'Failed to save event.'));
    } finally {
      setLoading(false);
    }
  };

  if (initialLoading) {
    return (
      <div className="page-shell page-shell--wide text-center">
        <Loader2 className="w-8 h-8 animate-spin mx-auto text-indigo-600 mb-2" />
        <p className="text-xs text-slate-500">Loading event data...</p>
      </div>
    );
  }

  if (isEditing && eventLoadError) {
    return (
      <div className="page-shell page-shell--wide">
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
          <h1 className="text-xl font-bold text-slate-900">Unable to load event</h1>
          <p className="mt-2 text-sm text-rose-700">{eventLoadError}</p>
          <div className="mt-4 flex justify-center gap-3">
            <button type="button" onClick={() => void loadEvent()} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700">Try again</button>
            <Link to="/organizer" className="rounded-xl border border-slate-300 px-5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-white">Back to dashboard</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-shell page-shell--wide space-y-8">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <div>
          <Link
            to="/organizer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-indigo-600 transition-colors mb-1"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Dashboard
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            {isEditing ? 'Edit Event' : 'Host a New Event'}
          </h1>
        </div>
      </div>

      {/* Main Form */}
      <form onSubmit={handleSubmit} className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
        {formError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">{formError}</div>}
        {/* Section 1: Basic Information */}
        <div className="space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-600 border-b border-slate-100 pb-2">
            1. Event Overview
          </h3>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Event Title *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Vietnam Cloud & DevOps Summit 2026"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Technology">Technology</option>
                <option value="Music & Concerts">Music & Concerts</option>
                <option value="Business & Networking">Business & Networking</option>
                <option value="Workshops & Education">Workshops & Education</option>
                <option value="Sports & Fitness">Sports & Fitness</option>
                <option value="Arts & Culture">Arts & Culture</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'published' | 'draft')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="published">Published (Public)</option>
                <option value="draft">Draft (Hidden)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Short Description (Catchphrase) *</label>
            <input
              type="text"
              required
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              placeholder="A brief 1-sentence teaser for cards and previews"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Description & Agenda</label>
            <textarea
              rows={5}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detailed description, bullet points, workshop prerequisites..."
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Section 2: Banner Image */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-600 border-b border-slate-100 pb-2">
            2. Banner Image
          </h3>

          <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 px-4 py-5 text-center hover:bg-indigo-50">
            <UploadCloud className="h-6 w-6 text-indigo-600" />
            <span className="text-xs font-semibold text-indigo-700">{uploadingBanner ? 'Uploading image…' : 'Upload event banner'}</span>
            <span className="text-[11px] text-slate-500">JPG, PNG, WEBP or AVIF · up to 8 MB</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" disabled={uploadingBanner} onChange={async e => {
              const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(!file)return;setUploadingBanner(true);setFormError('');
              try{const uploaded=await eventService.uploadBanner(file);setBannerUrl(uploaded.url);}
              catch(error){setFormError(getApiErrorMessage(error,'Image upload failed.'));}
              finally{setUploadingBanner(false);}
            }} />
          </label>
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700"><Palette className="h-4 w-4 text-indigo-600" /> Or choose a banner style</div>
            {title.trim() ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {bannerTemplates.map(template => <button type="button" key={template.name} onClick={() => setBannerUrl(template.value)} className={`overflow-hidden rounded-lg border text-left ${bannerUrl === template.value ? 'border-indigo-600 ring-1 ring-indigo-600' : 'border-slate-200'}`}><img src={personalizeBanner(template.value, title, category)} alt="" className="aspect-[21/9] w-full object-cover" /><span className="block px-2 py-1.5 text-[11px] font-medium text-slate-700">{template.name}</span></button>)}
              </div>
            ) : <p className="text-[11px] text-slate-500">Enter an event title to preview banner styles.</p>}
          </div>
          {!bannerUrl && <p className="text-[11px] text-slate-500">If you skip this, a banner will be generated from the event title and category.</p>}

          {bannerUrl && (
            <div className="aspect-[21/9] max-h-48 rounded-2xl overflow-hidden border border-slate-200 mt-2 w-full">
              <img src={personalizeBanner(bannerUrl, title, category)} alt="Event banner preview" className="w-full h-full object-cover" />
            </div>
          )}
        </div>

        {/* Section 3: Date, Time & Venue */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-600 border-b border-slate-100 pb-2">
            3. Date, Time & Location
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date & Time</label>
              <input
                type="datetime-local"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">End Date & Time</label>
              <input
                type="datetime-local"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Event Format</label>
            <div className="flex gap-4">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="locationType"
                  value="venue"
                  checked={locationType === 'venue'}
                  onChange={() => setLocationType('venue')}
                  className="text-indigo-600 focus:ring-indigo-500"
                />
                In-Person Venue
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="locationType"
                  value="online"
                  checked={locationType === 'online'}
                  onChange={() => setLocationType('online')}
                  className="text-indigo-600 focus:ring-indigo-500"
                />
                Online Stream (Meet / Zoom / YouTube)
              </label>
            </div>
          </div>

          {locationType === 'venue' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Venue Name</label>
                <input
                  type="text"
                  required
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                  placeholder="e.g. Saigon Innovation Hub"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Street Address</label>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. 273 An Duong Vuong, Ward 3, District 5"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Meeting room URL</label>
              <p className="mb-1 text-[11px] text-slate-500">Paste the direct Google Meet, Zoom, or streaming room link. Attendees can open it from the event page.</p>
              <input
                type="url"
                required
                value={onlineLink}
                onChange={(e) => setOnlineLink(e.target.value)}
                placeholder="https://meet.google.com/abc-defg-hij"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}
        </div>

        {/* Section 4: Tickets & Capacity */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-600 border-b border-slate-100 pb-2">
            4. Ticketing & Capacity
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ticket Price (USD) <span className="text-slate-400 font-normal">(0 = Free)</span>
              </label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={ticketPrice}
                onChange={(e) => setTicketPrice(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Total Capacity / Seats</label>
              <input
                type="number"
                min="1"
                required
                value={totalSeats}
                onChange={(e) => setTotalSeats(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tags (Comma separated)</label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="Docker, Render, React, NodeJS, PostgreSQL"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Section 5: Program and speakers */}
        <div className="space-y-6 pt-4 border-t border-slate-100">
          <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-600 border-b border-slate-100 pb-2">5. Agenda and speakers</h3>
          <section className="space-y-3">
            <div className="flex items-center justify-between"><div><h4 className="text-xs font-bold text-slate-800">Agenda</h4><p className="text-[11px] text-slate-500">Add the schedule in the same order attendees will follow.</p></div><button type="button" onClick={()=>setScheduleItems(items=>[...items,{time:'',title:'',description:''}])} className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"><Plus className="h-3.5 w-3.5"/>Add session</button></div>
            {scheduleItems.map((item,index)=><div key={index} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[9rem_1fr_auto]">
              <div><label className="mb-1 block text-[10px] font-semibold text-slate-500">Time</label><input type="time" value={item.time} onChange={e=>setScheduleItems(items=>items.map((current,i)=>i===index?{...current,time:e.target.value}:current))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"/></div>
              <div><label className="mb-1 block text-[10px] font-semibold text-slate-500">Session title</label><input value={item.title} onChange={e=>setScheduleItems(items=>items.map((current,i)=>i===index?{...current,title:e.target.value}:current))} placeholder="Welcome and opening" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"/><label className="mb-1 mt-2 block text-[10px] font-semibold text-slate-500">What attendees will do</label><input value={item.description} onChange={e=>setScheduleItems(items=>items.map((current,i)=>i===index?{...current,description:e.target.value}:current))} placeholder="Introductions, announcements, and event overview" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"/></div>
              <button type="button" aria-label="Remove agenda session" onClick={()=>setScheduleItems(items=>items.filter((_,i)=>i!==index))} className="self-start rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4"/></button>
            </div>)}
          </section>
          <section className="space-y-3">
            <div className="flex items-center justify-between"><div><h4 className="text-xs font-bold text-slate-800">Speakers</h4><p className="text-[11px] text-slate-500">Speaker photos are optional; initials appear when no photo is set.</p></div><button type="button" onClick={()=>setSpeakers(items=>[...items,{id:crypto.randomUUID(),name:'',role:'',company:'',avatar:''}])} className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"><Plus className="h-3.5 w-3.5"/>Add speaker</button></div>
            {speakers.map((speaker,index)=><div key={speaker.id} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <div><label className="mb-1 block text-[10px] font-semibold text-slate-500">Name</label><input value={speaker.name} onChange={e=>setSpeakers(items=>items.map((current,i)=>i===index?{...current,name:e.target.value}:current))} placeholder="Speaker name" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"/></div>
              <div><label className="mb-1 block text-[10px] font-semibold text-slate-500">Role</label><input value={speaker.role} onChange={e=>setSpeakers(items=>items.map((current,i)=>i===index?{...current,role:e.target.value}:current))} placeholder="Product Designer" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"/></div>
              <div><label className="mb-1 block text-[10px] font-semibold text-slate-500">Organization</label><input value={speaker.company} onChange={e=>setSpeakers(items=>items.map((current,i)=>i===index?{...current,company:e.target.value}:current))} placeholder="Company or community" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"/></div>
              <button type="button" aria-label={`Remove ${speaker.name||'speaker'}`} onClick={()=>setSpeakers(items=>items.filter((_,i)=>i!==index))} className="self-start rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4"/></button>
            </div>)}
          </section>
        </div>

        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-600 border-b border-slate-100 pb-2">6. Event materials</h3>
          <p className="text-xs text-slate-500">Attach a schedule, speaker brief, venue guide, or other attendee document. PDF, DOCX, PPTX, XLSX, or ZIP · up to 20 MB each.</p>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-4 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">
            <Paperclip className="h-4 w-4" />{uploadingAttachments ? 'Uploading materials…' : 'Add event materials'}
            <input type="file" multiple accept=".pdf,.docx,.pptx,.xlsx,.zip" className="sr-only" disabled={uploadingAttachments} onChange={async e => {
              const files=Array.from(e.currentTarget.files||[]);e.currentTarget.value='';if(!files.length)return;setUploadingAttachments(true);setFormError('');
              try{for(const file of files){const uploaded=await eventService.uploadAttachment(file);setAttachments(previous=>[...previous,uploaded]);}}
              catch(error){setFormError(getApiErrorMessage(error,'Could not upload event material.'));}
              finally{setUploadingAttachments(false);}
            }} />
          </label>
          {attachments.length>0&&<ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {attachments.map((attachment,index)=><li key={attachment.key} className="flex items-center gap-3 px-3 py-2.5">
              <FileText className="h-4 w-4 shrink-0 text-indigo-600" />
              <a href={attachment.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-xs font-medium text-slate-700 hover:text-indigo-700">{attachment.name}</a>
              <span className="text-[10px] text-slate-400">{(attachment.size/1024/1024).toFixed(1)} MB</span>
              <button type="button" aria-label={`Remove ${attachment.name}`} onClick={()=>setAttachments(previous=>previous.filter((_,i)=>i!==index))} className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><X className="h-4 w-4" /></button>
            </li>)}
          </ul>}
        </div>

        {/* Submit Actions */}
        <div className="pt-6 border-t border-slate-100 flex items-center justify-end gap-3">
          <Link
            to="/organizer"
            className="px-4 py-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-xl"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={loading || uploadingBanner || uploadingAttachments}
            className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition-colors flex items-center gap-2 shadow-md shadow-indigo-200 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving Event...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                {isEditing ? 'Save changes' : status === 'draft' ? 'Save draft' : 'Publish event'}
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
