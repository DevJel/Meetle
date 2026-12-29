import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Mail,
  Pause,
  Pencil,
  Play,
  Plus,
  Share2,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import type {
  Booking,
  DayAvailability,
  EventType,
  PlatformId,
  Settings,
} from '../types/meetle.ts';
import { DEFAULT_TIMEZONES } from '../lib/defaults.ts';
import {
  buildTimeSlots,
  formatLongDate,
  formatShortDate,
  formatTime12h,
  isDateBookable,
  parseDateKey,
  toDateKey,
} from '../lib/dates.ts';
import { buildCalendarLinks, downloadBookingIcs } from '../lib/calendar.ts';
import { getPlatformMeta, isHttpUrl, PLATFORM_LIST } from '../lib/platforms.ts';
import { PlatformBadge, PlatformIcon } from './PlatformBadge.tsx';
import { Avatar } from './Avatar.tsx';
import {
  GoogleCalendarIcon,
  IcsFileIcon,
  OutlookIcon,
  YahooIcon,
} from './MeetleIcons.tsx';

const labelClass = 'mb-1.5 block text-xs font-bold uppercase tracking-wider text-[var(--muted)]';
const inputClass =
  'w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-[var(--accent-ink)] transition hover:opacity-90 active:scale-[.98] disabled:opacity-50';
const secondaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold transition hover:border-[var(--accent)] active:scale-[.98]';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export type BookingStep = 'events' | 'calendar' | 'form' | 'success';

export function BookingFlow({
  step,
  eventTypes,
  bookings,
  hours,
  blocked,
  timezone,
  settings,
  liveProviders,
  selectedEvent,
  reschedulingBooking,
  confirmedBooking,
  onStepChange,
  onSelectEvent,
  onChangeTimezone,
  onNewEvent,
  onEditEvent,
  onToggleEventActive,
  onCreateBooking,
  onConfirmReschedule,
  onCancelBooking,
  onStartReschedule,
  onCopy,
  onDone,
  onShareSchedule,
  onShareBooking,
  embedMode = false,
  toast,
}: {
  step: BookingStep;
  eventTypes: EventType[];
  bookings: Booking[];
  hours: DayAvailability[];
  blocked: string[];
  timezone: string;
  settings: Settings;
  liveProviders: Record<string, boolean>;
  selectedEvent: EventType | null;
  reschedulingBooking: Booking | null;
  confirmedBooking: Booking | null;
  onStepChange: (next: BookingStep) => void;
  onSelectEvent: (ev: EventType | null) => void;
  onChangeTimezone: (tz: string) => void;
  onNewEvent: () => void;
  onEditEvent: (ev: EventType) => void;
  onToggleEventActive: (ev: EventType, active: boolean) => void;
  onCreateBooking: (payload: {
    event: EventType;
    date: string;
    time: string;
    platform: PlatformId;
    name: string;
    email: string;
    phone: string;
    company: string;
    notes: string;
    guests: string[];
  }) => Promise<void>;
  onConfirmReschedule: (date: string, time: string, platform: PlatformId) => Promise<void>;
  onCancelBooking: (booking: Booking) => void;
  onStartReschedule: (booking: Booking) => void;
  onCopy: (text: string, message: string) => void;
  onDone: () => void;
  onShareSchedule?: (event?: EventType | null, initialTab?: 'link' | 'email' | 'embed') => void;
  onShareBooking?: (booking: Booking, initialTab?: 'link' | 'email') => void;
  embedMode?: boolean;
  toast: (message: string) => void;
}) {
  const todayKey = toDateKey(new Date());
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformId>(
    selectedEvent?.location ?? settings.defaultProvider,
  );
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    company: '',
    notes: '',
  });
  const [guestInput, setGuestInput] = useState('');
  const [guests, setGuests] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const availablePlatformOptions = useMemo<PlatformId[]>(() => {
    if (!selectedEvent) return [settings.defaultProvider];
    if (!settings.allowGuestPlatformChoice) return [selectedEvent.location];
    const base = selectedEvent.allowedPlatforms?.length
      ? selectedEvent.allowedPlatforms
      : [selectedEvent.location];
    return Array.from(new Set<PlatformId>([selectedEvent.location, ...base]));
  }, [selectedEvent, settings.allowGuestPlatformChoice, settings.defaultProvider]);

  const activePlatform: PlatformId = availablePlatformOptions.includes(selectedPlatform)
    ? selectedPlatform
    : (selectedEvent?.location ?? settings.defaultProvider);

  const platformMeta = getPlatformMeta(activePlatform);
  const publicUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://meetle.app'}/?host=${encodeURIComponent(settings.profile.handle)}`;

  const calendarCells = useMemo(() => {
    const firstWeekdayOffset = (new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1).getDay() + 6) % 7;
    const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate();
    return [
      ...Array.from({ length: firstWeekdayOffset }, () => null),
      ...Array.from({ length: daysInMonth }, (_, i) =>
        toDateKey(new Date(viewMonth.getFullYear(), viewMonth.getMonth(), i + 1)),
      ),
    ];
  }, [viewMonth]);

  const timeSlots = useMemo(() => {
    if (!selectedEvent || !selectedDate) return [];
    return buildTimeSlots({
      dateKey: selectedDate,
      duration: selectedEvent.duration,
      hours,
      bookings,
      settings,
      excludeBookingId: reschedulingBooking?.id,
    });
  }, [selectedEvent, selectedDate, hours, bookings, settings, reschedulingBooking]);

  function openEvent(ev: EventType) {
    onSelectEvent(ev);
    setSelectedPlatform(ev.location);
    setSelectedDate(null);
    setSelectedTime(null);
    onStepChange('calendar');
  }

  function addGuest() {
    const trimmed = guestInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      toast('Enter a valid guest email');
      return;
    }
    if (!guests.includes(trimmed)) {
      setGuests((prev) => [...prev, trimmed]);
    }
    setGuestInput('');
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedEvent || !selectedDate || !selectedTime) return;
    if (!form.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      toast('Add your name and a valid email');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateBooking({
        event: selectedEvent,
        date: selectedDate,
        time: selectedTime,
        platform: activePlatform,
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        company: form.company.trim(),
        notes: form.notes.trim(),
        guests,
      });
      setForm({ name: '', email: '', phone: '', company: '', notes: '' });
      setGuests([]);
      setGuestInput('');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRescheduleClick() {
    if (!selectedDate || !selectedTime) return;
    setSubmitting(true);
    try {
      await onConfirmReschedule(selectedDate, selectedTime, activePlatform);
    } finally {
      setSubmitting(false);
    }
  }

  if (step === 'success' && confirmedBooking) {
    const calLinks = buildCalendarLinks(confirmedBooking, settings.profile.name);
    const joinLink = confirmedBooking.meetingLink || confirmedBooking.zoomLink || '';
    const confirmedMeta = getPlatformMeta(confirmedBooking.location);
    const inviteText = [
      `You're invited: ${confirmedBooking.eventTitle} (${confirmedMeta.label}) with ${settings.profile.name}`,
      `${formatLongDate(confirmedBooking.date)} at ${formatTime12h(confirmedBooking.time)} (${confirmedBooking.timezone})`,
      `Join: ${joinLink}`,
      confirmedBooking.meetingId !== '—' ? `Meeting ID: ${confirmedBooking.meetingId}` : null,
      confirmedBooking.passcode !== '—' ? `Passcode: ${confirmedBooking.passcode}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    return (
      <section className="pop mx-auto max-w-2xl rounded-[28px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)] sm:p-9">
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)]">
            <Check size={28} strokeWidth={3} />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              You&apos;re booked, {confirmedBooking.name.split(' ')[0]}.
            </h2>
            <p className="text-sm text-[var(--muted)]">
              Confirmation ready for {confirmedBooking.email}
              {confirmedBooking.guests.length > 0
                ? ` + ${confirmedBooking.guests.length} guest${confirmedBooking.guests.length > 1 ? 's' : ''}`
                : ''}
              .
            </p>
          </div>
        </div>

        <dl className="mt-6 space-y-3 rounded-2xl bg-[var(--surface2)] p-5 text-sm">
          <div className="flex items-center justify-between gap-4">
            <dt className="font-bold text-[var(--muted)]">Meeting</dt>
            <dd className="text-right font-bold">
              {confirmedBooking.eventTitle} · {confirmedBooking.duration} min
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="font-bold text-[var(--muted)]">Platform</dt>
            <dd className="flex items-center gap-2">
              <PlatformBadge platform={confirmedBooking.location} />
              {confirmedBooking.meetingSource === 'live_api' && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                  Verified Link
                </span>
              )}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="font-bold text-[var(--muted)]">When</dt>
            <dd className="text-right font-bold">
              {formatLongDate(confirmedBooking.date)}
              <br />
              {formatTime12h(confirmedBooking.time)} ({confirmedBooking.timezone})
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="font-bold text-[var(--muted)]">With</dt>
            <dd className="text-right font-bold">{settings.profile.name}</dd>
          </div>
          {confirmedBooking.phone && (
            <div className="flex items-center justify-between gap-4">
              <dt className="font-bold text-[var(--muted)]">Phone</dt>
              <dd className="font-mono font-bold">{confirmedBooking.phone}</dd>
            </div>
          )}
          {confirmedBooking.meetingId !== '—' && (
            <div className="flex items-center justify-between gap-4">
              <dt className="font-bold text-[var(--muted)]">Meeting ID</dt>
              <dd className="font-mono font-bold">{confirmedBooking.meetingId}</dd>
            </div>
          )}
          {confirmedBooking.passcode !== '—' && (
            <div className="flex items-center justify-between gap-4">
              <dt className="font-bold text-[var(--muted)]">Passcode</dt>
              <dd className="font-mono font-bold">{confirmedBooking.passcode}</dd>
            </div>
          )}
        </dl>

        <label className={`${labelClass} mt-5`}>
          {confirmedMeta.label} link
          {confirmedBooking.meetingSource === 'live_api'
            ? ' — ready to join'
            : confirmedBooking.meetingSource === 'instant'
              ? ' — auto-generated'
              : ''}
        </label>
        <div className="flex gap-2">
          <input
            readOnly
            value={joinLink}
            className={`${inputClass} font-mono text-xs`}
            onFocus={(e) => e.target.select()}
            aria-label="Meeting link"
          />
          <button
            type="button"
            className={`${primaryBtn} shrink-0`}
            onClick={() => onCopy(joinLink, 'Meeting link copied')}
          >
            <Copy size={15} /> Copy
          </button>
        </div>

        <label className={`${labelClass} mt-4`}>MEETLE booking link</label>
        <div className="flex gap-2">
          <input
            readOnly
            value={confirmedBooking.meetleLink}
            className={`${inputClass} font-mono text-xs`}
            onFocus={(e) => e.target.select()}
            aria-label="MEETLE booking link"
          />
          <button
            type="button"
            className={`${secondaryBtn} shrink-0`}
            onClick={() => onCopy(confirmedBooking.meetleLink, 'MEETLE link copied')}
          >
            <Copy size={15} /> Copy
          </button>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {isHttpUrl(joinLink) && (
            <a
              className={primaryBtn}
              href={joinLink}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Video size={15} /> Join {confirmedMeta.shortLabel}
            </a>
          )}
          <button
            type="button"
            className={secondaryBtn}
            onClick={() => onCopy(inviteText, 'Invite copied')}
          >
            <Copy size={14} /> Copy invite
          </button>
          <a
            className={secondaryBtn}
            href={calLinks.google}
            target="_blank"
            rel="noopener noreferrer"
          >
            <GoogleCalendarIcon size={15} /> Google Calendar <ExternalLink size={12} />
          </a>
          <a
            className={secondaryBtn}
            href={calLinks.outlook365}
            target="_blank"
            rel="noopener noreferrer"
          >
            <OutlookIcon size={15} /> Outlook 365 / Teams <ExternalLink size={12} />
          </a>
          <a
            className={secondaryBtn}
            href={calLinks.outlookLive}
            target="_blank"
            rel="noopener noreferrer"
          >
            <OutlookIcon size={15} /> Outlook.com <ExternalLink size={12} />
          </a>
          <a
            className={secondaryBtn}
            href={calLinks.yahoo}
            target="_blank"
            rel="noopener noreferrer"
          >
            <YahooIcon size={15} /> Yahoo <ExternalLink size={12} />
          </a>
          <button
            type="button"
            className={secondaryBtn}
            onClick={() => {
              downloadBookingIcs(
                confirmedBooking,
                settings.profile.name,
                settings.profile.email,
              );
              toast('.ics invite downloaded');
            }}
          >
            <IcsFileIcon size={15} /> .ics
          </button>
          {onShareBooking && (
            <button
              type="button"
              className={secondaryBtn}
              onClick={() => onShareBooking(confirmedBooking, 'email')}
            >
              <Mail size={14} /> Share join link
            </button>
          )}
        </div>

        <div className="mt-6 flex flex-wrap gap-2 border-t border-[var(--line)] pt-5">
          <button
            type="button"
            className={secondaryBtn}
            onClick={() => onStartReschedule(confirmedBooking)}
          >
            Reschedule
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] px-4 py-2 text-sm font-semibold text-[var(--danger)] transition hover:border-[var(--danger)]"
            onClick={() => onCancelBooking(confirmedBooking)}
          >
            Cancel booking
          </button>
          <button type="button" className={`${primaryBtn} ml-auto`} onClick={onDone}>
            Done
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_1fr] lg:items-start">
      {/* Host Profile Sidebar */}
      <section className="rise overflow-hidden rounded-[28px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] lg:sticky lg:top-24">
        <div
          className="h-24"
          style={{ background: 'linear-gradient(120deg, var(--accent), #123f31 60%, var(--gold))' }}
        />
        <div className="px-6 pb-6">
          <div className="-mt-10">
            <Avatar
              src={settings.profile.avatarUrl}
              name={settings.profile.name}
              initials={settings.profile.initials}
              size="xl"
              className="border-4 border-[var(--surface)] shadow"
            />
          </div>
          <h2 className="mt-3 text-2xl font-extrabold tracking-tight">
            {settings.profile.name}
          </h2>
          {settings.profile.title && (
            <p className="text-xs font-semibold text-[var(--muted)]">{settings.profile.title}</p>
          )}
          <p className="serif text-lg italic text-[var(--accent)]">{settings.profile.tagline}</p>
          <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{settings.profile.bio}</p>

          <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent)]">
              <Video size={12} /> Auto-link {settings.autoGenerateLinks ? 'on' : 'off'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface2)] px-2.5 py-1">
              <ShieldCheck size={12} /> No account needed
            </span>
          </div>

          <div className="mt-4">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
              Supported platforms
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PLATFORM_LIST.filter((p) => ['ms_teams', 'zoom', 'google_meet', 'webex', 'jitsi', 'slack'].includes(p.id)).map((p) => (
                <PlatformBadge key={p.id} platform={p.id} compact />
              ))}
            </div>
          </div>

          <label className={`${labelClass} mt-5`} htmlFor="tz-select">
            Your timezone
          </label>
          <div className="relative">
            <Globe
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
            />
            <select
              id="tz-select"
              value={timezone}
              onChange={(e) => onChangeTimezone(e.target.value)}
              className={`${inputClass} appearance-none pl-9`}
            >
              {DEFAULT_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              className={`${secondaryBtn} w-full`}
              onClick={() => onCopy(publicUrl, 'Public booking link copied')}
            >
              <Link2 size={15} /> /{settings.profile.handle} <Copy size={13} />
            </button>
            {!embedMode && onShareSchedule && (
              <button
                type="button"
                className={`${secondaryBtn} w-full`}
                onClick={() => onShareSchedule(null, 'link')}
              >
                <Share2 size={14} /> Share, invite &amp; embed
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Main Step Content */}
      <section className="rise min-w-0" style={{ animationDelay: '0.05s' }}>
        {step === 'events' && (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-[clamp(1.6rem,4vw,2.2rem)] font-extrabold tracking-tight">
                  Book with {settings.profile.name.split(' ')[0]}
                </h2>
                <p className="text-sm text-[var(--muted)]">
                  Choose a meeting type, pick your preferred platform, and lock in a time.
                </p>
              </div>
              {!embedMode && (
                <button type="button" className={primaryBtn} onClick={onNewEvent}>
                  <Plus size={16} /> New event type
                </button>
              )}
            </div>

            <div className="space-y-3">
              {eventTypes.map((ev) => {
                const platforms = Array.from(
                  new Set<PlatformId>([ev.location, ...(ev.allowedPlatforms || [])]),
                );
                return (
                  <article
                    key={ev.id}
                    className={`rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm transition hover:shadow-[var(--shadow)] ${
                      ev.active ? '' : 'opacity-60'
                    }`}
                  >
                    <div className="flex items-start gap-4">
                      <span
                        className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full"
                        style={{ backgroundColor: ev.color }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <h3 className="text-lg font-extrabold">{ev.title}</h3>
                          <span
                            className="rounded-full px-2 py-0.5 text-xs font-bold"
                            style={{ backgroundColor: `${ev.color}20`, color: ev.color }}
                          >
                            {ev.price}
                          </span>
                          {!ev.active && (
                            <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-xs font-bold text-[var(--muted)]">
                              Paused
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
                          {ev.description}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--muted)]">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface2)] px-2.5 py-0.5 text-[var(--ink)]">
                            <Clock size={12} /> {ev.duration} min
                          </span>
                          {platforms.slice(0, 4).map((p) => (
                            <PlatformBadge key={p} platform={p} compact />
                          ))}
                          {platforms.length > 4 && (
                            <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-[11px] font-bold">
                              +{platforms.length - 4} more
                            </span>
                          )}
                        </div>

                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={!ev.active}
                            onClick={() => openEvent(ev)}
                            className={primaryBtn}
                          >
                            Book now <ArrowRight size={14} />
                          </button>
                          <button
                            type="button"
                            className={secondaryBtn}
                            onClick={() =>
                              onCopy(
                                `${publicUrl}&event=${encodeURIComponent(ev.slug)}`,
                                'Event link copied',
                              )
                            }
                          >
                            <Copy size={13} /> Copy link
                          </button>
                          {!embedMode && onShareSchedule && (
                            <button
                              type="button"
                              className={secondaryBtn}
                              onClick={() => onShareSchedule(ev, 'email')}
                            >
                              <Mail size={13} /> Invite
                            </button>
                          )}
                          {!embedMode && (
                            <>
                              <button
                                type="button"
                                className={secondaryBtn}
                                onClick={() => onEditEvent(ev)}
                                aria-label={`Edit ${ev.title}`}
                              >
                                <Pencil size={13} /> Edit
                              </button>
                              <button
                                type="button"
                                className={secondaryBtn}
                                onClick={() => onToggleEventActive(ev, !ev.active)}
                              >
                                {ev.active ? <Pause size={13} /> : <Play size={13} />}
                                {ev.active ? 'Pause' : 'Resume'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}

        {step === 'calendar' && selectedEvent && (
          <div className="pop rounded-[28px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:p-7">
            <button
              type="button"
              onClick={() => onStepChange('events')}
              className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-[var(--accent)]"
            >
              <ArrowLeft size={16} /> Back to event types
            </button>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl font-extrabold tracking-tight">
                  {reschedulingBooking ? `Reschedule: ${selectedEvent.title}` : selectedEvent.title}
                </h2>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Clock size={14} /> {selectedEvent.duration} min
                  </span>
                  <span>·</span>
                  <PlatformBadge platform={activePlatform} compact />
                  <span>·</span>
                  <span>{timezone}</span>
                </p>
              </div>
            </div>

            {/* Platform chooser right inside scheduling flow */}
            {availablePlatformOptions.length > 1 && (
              <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface2)]/60 p-4">
                <span className={labelClass}>Choose meeting platform</span>
                <div className="flex flex-wrap gap-2">
                  {availablePlatformOptions.map((pid) => {
                    const meta = getPlatformMeta(pid);
                    const isSelected = activePlatform === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setSelectedPlatform(pid)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] shadow-sm'
                            : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--accent)]'
                        }`}
                      >
                        <PlatformIcon
                          platform={pid}
                          size={13}
                          className={isSelected ? '!text-white' : ''}
                        />
                        {meta.label}
                        {liveProviders[pid] && (
                          <span
                            className={`rounded-full px-1.5 py-0.2 text-[9px] font-bold ${
                              isSelected ? 'bg-white/20 text-white' : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            }`}
                          >
                            LIVE
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-[var(--muted)]">{platformMeta.defaultJoinHint}</p>
              </div>
            )}

            <div className="mt-6 grid gap-6 md:grid-cols-[1fr_230px]">
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    aria-label="Previous month"
                    onClick={() =>
                      setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))
                    }
                    className="rounded-full border border-[var(--line)] p-2 transition hover:border-[var(--accent)]"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <h3 className="font-extrabold">
                    {viewMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                  </h3>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() =>
                      setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))
                    }
                    className="rounded-full border border-[var(--line)] p-2 transition hover:border-[var(--accent)]"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold text-[var(--muted)]">
                  {WEEKDAYS.map((day) => (
                    <div key={day} className="py-1">
                      {day}
                    </div>
                  ))}
                </div>

                <div className="mt-1 grid grid-cols-7 gap-1.5">
                  {calendarCells.map((dateKey, index) => {
                    if (!dateKey) return <div key={`empty-${index}`} />;
                    const dayNum = parseDateKey(dateKey).getDate();
                    const bookable = isDateBookable(
                      dateKey,
                      todayKey,
                      blocked,
                      hours,
                      bookings,
                      settings.maxPerDay,
                      reschedulingBooking?.id,
                    );
                    const isSelected = selectedDate === dateKey;
                    const isToday = dateKey === todayKey;
                    return (
                      <button
                        key={dateKey}
                        type="button"
                        disabled={!bookable}
                        onClick={() => {
                          setSelectedDate(dateKey);
                          setSelectedTime(null);
                        }}
                        className={`relative aspect-square rounded-xl text-sm font-bold transition ${
                          isSelected
                            ? 'bg-[var(--accent)] text-[var(--accent-ink)] shadow'
                            : bookable
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] hover:ring-2 hover:ring-[var(--accent)]'
                              : 'text-[var(--muted)] opacity-35'
                        }`}
                      >
                        {dayNum}
                        {isToday && (
                          <span
                            className={`absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${
                              isSelected ? 'bg-white' : 'bg-[var(--accent)]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-xs text-[var(--muted)]">
                  Highlighted days are available · dot = today
                </p>
              </div>

              <div className="min-w-0">
                <h3 className="mb-3 font-extrabold">
                  {selectedDate ? formatShortDate(selectedDate) : 'Pick a date'}
                </h3>
                {!selectedDate && (
                  <p className="text-sm text-[var(--muted)]">Available times will appear here.</p>
                )}
                {selectedDate && timeSlots.length === 0 && (
                  <p className="text-sm text-[var(--muted)]">No times left on this day.</p>
                )}
                <div className="grid max-h-[360px] grid-cols-2 gap-2 overflow-y-auto pr-1 md:grid-cols-1">
                  {timeSlots.map((slot) => (
                    <button
                      key={slot.time}
                      type="button"
                      disabled={slot.taken}
                      onClick={() => setSelectedTime(slot.time)}
                      className={`rounded-xl border px-3 py-2.5 text-sm font-bold transition active:scale-[.97] ${
                        selectedTime === slot.time
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                          : slot.taken
                            ? 'border-[var(--line)] text-[var(--muted)] line-through opacity-40'
                            : 'border-[var(--line)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                      }`}
                    >
                      {formatTime12h(slot.time)}
                    </button>
                  ))}
                </div>
                {selectedDate && selectedTime && (
                  <button
                    type="button"
                    disabled={submitting}
                    className={`${primaryBtn} mt-4 w-full`}
                    onClick={
                      reschedulingBooking
                        ? () => void handleRescheduleClick()
                        : () => onStepChange('form')
                    }
                  >
                    {reschedulingBooking ? (
                      submitting ? 'Rescheduling…' : 'Confirm reschedule'
                    ) : (
                      <>
                        Continue <ArrowRight size={15} />
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {step === 'form' && selectedEvent && selectedDate && selectedTime && (
          <form
            onSubmit={(e) => void handleFormSubmit(e)}
            className="pop rounded-[28px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:p-7"
          >
            <button
              type="button"
              onClick={() => onStepChange('calendar')}
              className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-[var(--accent)]"
            >
              <ArrowLeft size={16} /> Change time
            </button>
            <h2 className="text-2xl font-extrabold tracking-tight">Almost there</h2>

            <div className="mt-3 rounded-2xl bg-[var(--accent-soft)] px-4 py-3 text-sm font-semibold">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{selectedEvent.title}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Calendar size={13} /> {formatLongDate(selectedDate)} at {formatTime12h(selectedTime)}
                </span>
                <span>({timezone})</span>
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs text-[var(--accent)]">
                <PlatformIcon platform={activePlatform} size={13} />
                <span>
                  {platformMeta.label}
                  {settings.autoGenerateLinks && platformMeta.autoGenerate
                    ? liveProviders[activePlatform]
                      ? ' — live meeting link created via API on confirm'
                      : ' — link auto-generated on confirm'
                    : ''}
                </span>
              </div>
            </div>

            {/* Allow changing platform directly on the final form too */}
            {availablePlatformOptions.length > 1 && (
              <div className="mt-5">
                <label className={labelClass} htmlFor="booking-platform">
                  Meeting platform
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                  {availablePlatformOptions.map((pid) => {
                    const meta = getPlatformMeta(pid);
                    const isSelected = activePlatform === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setSelectedPlatform(pid)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]'
                            : 'border-[var(--line)] hover:border-[var(--accent)]'
                        }`}
                      >
                        <PlatformIcon platform={pid} size={13} />
                        {meta.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="bn">
                  Your name *
                </label>
                <input
                  id="bn"
                  className={inputClass}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Alex Santos"
                  autoComplete="name"
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="be">
                  Email *
                </label>
                <input
                  id="be"
                  type="email"
                  className={inputClass}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="alex@company.com"
                  autoComplete="email"
                />
              </div>

              {activePlatform === 'phone' && (
                <div className="sm:col-span-2">
                  <label className={labelClass} htmlFor="bp">
                    Phone number
                  </label>
                  <input
                    id="bp"
                    type="tel"
                    className={inputClass}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+63 917 000 0000"
                    autoComplete="tel"
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="bc">
                  Company / Team
                </label>
                <input
                  id="bc"
                  className={inputClass}
                  value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })}
                  placeholder="Company or team (optional)"
                />
              </div>

              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="bq">
                  {selectedEvent.question || 'Notes'}
                </label>
                <textarea
                  id="bq"
                  rows={3}
                  className={inputClass}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder={`Anything that helps ${settings.profile.name.split(' ')[0]} prepare…`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="bg">
                  Add guests
                </label>
                <div className="flex gap-2">
                  <input
                    id="bg"
                    type="email"
                    className={inputClass}
                    value={guestInput}
                    onChange={(e) => setGuestInput(e.target.value)}
                    placeholder="guest@email.com"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addGuest();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={`${secondaryBtn} shrink-0`}
                    onClick={addGuest}
                  >
                    <Plus size={15} /> Add
                  </button>
                </div>
                {guests.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {guests.map((guest) => (
                      <span
                        key={guest}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold"
                      >
                        <Mail size={11} />
                        {guest}
                        <button
                          type="button"
                          aria-label={`Remove ${guest}`}
                          onClick={() => setGuests((prev) => prev.filter((g) => g !== guest))}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className={`${primaryBtn} mt-6 w-full py-3.5 text-base`}
            >
              {submitting
                ? `Scheduling on ${platformMeta.shortLabel}…`
                : `Confirm on ${platformMeta.shortLabel}${selectedEvent.price !== 'Free' ? ` · ${selectedEvent.price}` : ''}`}
            </button>
            <p className="mt-3 text-center text-xs text-[var(--muted)]">
              Reminders:{' '}
              {settings.remind24 && settings.remind1
                ? '24h & 1h before'
                : settings.remind24
                  ? '24h before'
                  : settings.remind1
                    ? '1h before'
                    : 'off'}
            </p>
          </form>
        )}
      </section>
    </div>
  );
}
