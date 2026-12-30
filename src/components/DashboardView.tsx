import { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  LayoutGrid,
  List,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  Video,
} from 'lucide-react';
import { IcsFileIcon, MeetleEmptyCalendarSvg } from './MeetleIcons.tsx';
import type {
  Booking,
  EventType,
  PlatformId,
  PublicPlatformSettings,
  Settings,
} from '../types/meetle.ts';
import { formatLongDate, formatTime12h, toDateKey } from '../lib/dates.ts';
import { buildCalendarLinks, downloadBookingIcs } from '../lib/calendar.ts';
import { getPlatformMeta, isHttpUrl, PLATFORM_LIST } from '../lib/platforms.ts';
import { PlatformBadge, PlatformMonogram } from './PlatformBadge.tsx';
import { Toggle } from './Toggle.tsx';

type SectionTab = 'meetings' | 'events' | 'platforms' | 'insights';
type RangeFilter = 'upcoming' | 'today' | 'week' | 'past' | 'all';
type ViewMode = 'cards' | 'table';

const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-[.98]';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 active:scale-[.98]';

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatTotalHours(minutes: number): string {
  if (minutes <= 0) return '0h scheduled';
  const hrs = minutes / 60;
  return hrs < 1 ? `${minutes}m scheduled` : `${hrs % 1 === 0 ? hrs : hrs.toFixed(1)}h scheduled`;
}

export function DashboardView({
  bookings,
  eventTypes,
  settings,
  features,
  canManageEvents = true,
  isRefreshing = false,
  onRefresh,
  onReschedule,
  onCancel,
  onCopy,
  onToast,
  onGoBook,
  onNewEvent,
  onEditEvent,
  onToggleEventActive,
  onShareSchedule,
  onShareBooking,
}: {
  bookings: Booking[];
  eventTypes: EventType[];
  settings: Settings;
  features?: PublicPlatformSettings['features'];
  canManageEvents?: boolean;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  onReschedule: (booking: Booking) => void;
  onCancel: (booking: Booking) => void;
  onCopy: (text: string, message: string) => void;
  onToast: (message: string) => void;
  onGoBook: () => void;
  onNewEvent: () => void;
  onEditEvent: (event: EventType) => void;
  onToggleEventActive: (event: EventType, active: boolean) => void;
  onShareSchedule: (tab?: 'link' | 'email' | 'embed', event?: EventType | null) => void;
  onShareBooking: (booking: Booking, tab?: 'link' | 'email') => void;
}) {
  const allowGuestInvites = features?.guestInvites !== false;
  const allowCustomEmbeds = features?.customEmbeds !== false;
  const allowCalendarIcs = features?.calendarIcs !== false;

  const [section, setSection] = useState<SectionTab>('meetings');
  const [range, setRange] = useState<RangeFilter>('upcoming');
  const [viewMode, setViewMode] = useState<ViewMode>('cards');
  const [platformFilter, setPlatformFilter] = useState<'all' | PlatformId>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const todayKey = toDateKey(new Date());
  const weekAheadKey = toDateKey(new Date(Date.now() + 7 * 86_400_000));
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://meetle.app';
  const publicBookingUrl = `${origin}/book?host=${encodeURIComponent(settings.profile.handle)}`;

  const upcomingBookings = useMemo(
    () =>
      bookings
        .filter((b) => b.date >= todayKey)
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    [bookings, todayKey],
  );
  const todayBookings = useMemo(
    () => upcomingBookings.filter((b) => b.date === todayKey),
    [upcomingBookings, todayKey],
  );
  const weekBookings = useMemo(
    () => upcomingBookings.filter((b) => b.date <= weekAheadKey),
    [upcomingBookings, weekAheadKey],
  );
  const pastBookings = useMemo(
    () =>
      bookings
        .filter((b) => b.date < todayKey)
        .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)),
    [bookings, todayKey],
  );
  const activeEventCount = useMemo(
    () => eventTypes.filter((ev) => ev.active).length,
    [eventTypes],
  );
  const upcomingMinutes = useMemo(
    () => upcomingBookings.reduce((sum, b) => sum + (b.duration || 0), 0),
    [upcomingBookings],
  );
  const weekMinutes = useMemo(
    () => weekBookings.reduce((sum, b) => sum + (b.duration || 0), 0),
    [weekBookings],
  );

  const nextMeeting = upcomingBookings[0] ?? null;

  const platformBreakdown = useMemo(() => {
    const counts = new Map<PlatformId, number>();
    for (const b of bookings) {
      counts.set(b.location, (counts.get(b.location) ?? 0) + 1);
    }
    return PLATFORM_LIST.map((p) => ({
      meta: p,
      count: counts.get(p.id) ?? 0,
      connected: Boolean(settings.providers[p.id]?.connected),
      eventCount: eventTypes.filter(
        (ev) => ev.location === p.id || ev.allowedPlatforms?.includes(p.id),
      ).length,
    })).sort((a, b) => b.count - a.count || b.eventCount - a.eventCount);
  }, [bookings, settings.providers, eventTypes]);

  const topPlatform = platformBreakdown.find((item) => item.count > 0)?.meta.shortLabel;
  const connectedProviderCount = platformBreakdown.filter((item) => item.connected).length;

  const eventBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bookings) {
      const key = b.eventTitle || 'Untitled meeting';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => b.count - a.count);
  }, [bookings]);

  const totalMinutesAll = useMemo(
    () => bookings.reduce((sum, b) => sum + (b.duration || 0), 0),
    [bookings],
  );
  const avgDuration = bookings.length > 0 ? Math.round(totalMinutesAll / bookings.length) : 0;
  const uniqueGuestCount = useMemo(
    () => new Set(bookings.map((b) => (b.email || '').trim().toLowerCase()).filter(Boolean)).size,
    [bookings],
  );

  const stats = [
    {
      label: 'Upcoming',
      value: upcomingBookings.length,
      detail: formatTotalHours(upcomingMinutes),
    },
    {
      label: 'Today',
      value: todayBookings.length,
      detail: formatLongDate(todayKey),
    },
    {
      label: 'Next 7 days',
      value: weekBookings.length,
      detail: formatTotalHours(weekMinutes),
    },
    {
      label: 'Active event types',
      value: activeEventCount,
      detail: topPlatform ? `Top: ${topPlatform}` : `of ${eventTypes.length} configured`,
    },
  ];

  const filtered = useMemo(() => {
    const base =
      range === 'upcoming'
        ? upcomingBookings
        : range === 'today'
          ? todayBookings
          : range === 'week'
            ? weekBookings
            : range === 'past'
              ? pastBookings
              : [...bookings].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

    const q = query.trim().toLowerCase();
    return base.filter((b) => {
      if (platformFilter !== 'all' && b.location !== platformFilter) return false;
      if (!q) return true;
      return [
        b.name,
        b.email,
        b.eventTitle,
        b.company,
        b.notes,
        getPlatformMeta(b.location).label,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [
    range,
    upcomingBookings,
    todayBookings,
    weekBookings,
    pastBookings,
    bookings,
    platformFilter,
    query,
  ]);

  function exportBookingsCsv() {
    const header = [
      'Date',
      'Time',
      'Timezone',
      'Duration (min)',
      'Event',
      'Platform',
      'Guest Name',
      'Guest Email',
      'Company',
      'Phone',
      'Meeting Link',
      'Notes',
    ];
    const rows = filtered.map((b) => [
      b.date,
      b.time,
      b.timezone,
      String(b.duration),
      b.eventTitle,
      getPlatformMeta(b.location).label,
      b.name,
      b.email,
      b.company || '',
      b.phone || '',
      b.meetingLink || b.zoomLink || '',
      b.notes || '',
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meetle-bookings-${todayKey}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onToast(`Exported ${filtered.length} bookings`);
  }

  return (
    <section className="rise min-w-0 space-y-6">
      {/* Header row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1
            className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {settings.profile.name} · {connectedProviderCount} provider
            {connectedProviderCount === 1 ? '' : 's'} active · {settings.minNotice}h min notice ·{' '}
            {settings.buffer}m buffer · max {settings.maxPerDay}/day
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              disabled={isRefreshing}
              className={`${secondaryBtn} disabled:opacity-60`}
              onClick={onRefresh}
              aria-label="Refresh dashboard"
            >
              <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} /> Refresh
            </button>
          )}
          {allowGuestInvites && (
            <button
              type="button"
              className={secondaryBtn}
              onClick={() => onShareSchedule('email')}
            >
              <Mail size={13} /> Invite
            </button>
          )}
          {allowCustomEmbeds && (
            <button
              type="button"
              className={secondaryBtn}
              onClick={() => onShareSchedule('embed')}
            >
              <Code2 size={13} /> Embed
            </button>
          )}
          {canManageEvents && (
            <button type="button" className={primaryBtn} onClick={onNewEvent}>
              <Plus size={14} /> New event
            </button>
          )}
        </div>
      </div>

      {/* Unified hairline KPI summary strip (single elevation) */}
      <div className="grid grid-cols-2 divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)] sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        {stats.map((item, index) => (
          <div
            key={item.label}
            className={`px-5 py-4 ${
              index % 2 === 1 ? 'border-l border-[var(--line)] lg:border-l-0' : ''
            } ${index >= 2 ? 'border-t border-[var(--line)] lg:border-t-0' : ''}`}
          >
            <p className="text-xs font-medium text-[var(--muted)]">{item.label}</p>
            <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{item.value}</p>
            <p className="mt-1 truncate text-xs text-[var(--muted)] tabular-nums">{item.detail}</p>
          </div>
        ))}
      </div>

      {/* Compact Quick Booking Link Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[var(--muted)]">Your public booking link</p>
          <p className="mt-0.5 truncate font-mono text-xs font-medium text-[var(--ink)] sm:text-sm">
            {publicBookingUrl}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={secondaryBtn}
            onClick={() => onCopy(publicBookingUrl, 'Booking link copied')}
          >
            <Copy size={13} /> Copy link
          </button>
          <button type="button" className={secondaryBtn} onClick={() => onShareSchedule('link')}>
            <Share2 size={13} /> Share options
          </button>
          <button type="button" className={secondaryBtn} onClick={onGoBook}>
            Open page <ExternalLink size={12} />
          </button>
        </div>
      </div>

      {/* Next Meeting Callout */}
      {nextMeeting && (
        <div className="flex flex-col gap-4 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--accent)]">
              Next meeting · {formatLongDate(nextMeeting.date)}
            </p>
            <h2 className="mt-1 truncate text-base font-bold sm:text-lg">
              {nextMeeting.eventTitle}{' '}
              <span className="font-normal text-[var(--muted)]">with {nextMeeting.name}</span>
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--muted)] tabular-nums">
              <span>{formatTime12h(nextMeeting.time)}</span>
              <span aria-hidden="true">·</span>
              <span>{nextMeeting.duration} min</span>
              <span aria-hidden="true">·</span>
              <span>{nextMeeting.timezone}</span>
              <span aria-hidden="true">·</span>
              <PlatformBadge platform={nextMeeting.location} compact />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isHttpUrl(nextMeeting.meetingLink || nextMeeting.zoomLink) && (
              <a
                href={nextMeeting.meetingLink || nextMeeting.zoomLink}
                target="_blank"
                rel="noopener noreferrer"
                className={primaryBtn}
              >
                <Video size={14} /> Join {getPlatformMeta(nextMeeting.location).shortLabel}
              </a>
            )}
            <button
              type="button"
              className={secondaryBtn}
              onClick={() =>
                onCopy(nextMeeting.meetingLink || nextMeeting.zoomLink || '', 'Meeting link copied')
              }
            >
              <Copy size={13} /> Copy join link
            </button>
          </div>
        </div>
      )}

      {/* Section tabs */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)]">
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Dashboard sections">
          {([
            ['meetings', `Meetings (${upcomingBookings.length})`, Calendar],
            ['events', `Event types (${eventTypes.length})`, LayoutGrid],
            ['platforms', `Platforms (${connectedProviderCount})`, Video],
            ['insights', 'Insights', BarChart3],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => setSection(key)}
              className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-3 text-xs font-semibold transition-colors sm:px-4 sm:text-sm ${
                section === key
                  ? 'border-[var(--accent)] text-[var(--ink)]'
                  : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>

        {section === 'meetings' && (
          <button
            type="button"
            onClick={exportBookingsCsv}
            disabled={filtered.length === 0}
            className="mb-1.5 hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold transition-colors hover:border-[var(--accent)] disabled:opacity-40 sm:inline-flex"
          >
            <Download size={13} /> Export CSV
          </button>
        )}
      </div>

      {/* TAB 1: MEETINGS */}
      {section === 'meetings' && (
        <div className="min-w-0 space-y-4">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search guest, email, event, company, or platform..."
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] py-2 pl-10 pr-4 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex max-w-full gap-0.5 overflow-x-auto rounded-lg border border-[var(--line)] bg-[var(--surface)] p-1">
                {([
                  ['upcoming', 'Upcoming'],
                  ['today', 'Today'],
                  ['week', 'Week'],
                  ['past', 'Past'],
                  ['all', 'All'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRange(key)}
                    className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      range === key
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter by platform"
                value={platformFilter}
                onChange={(e) => setPlatformFilter(e.target.value as 'all' | PlatformId)}
                className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold outline-none focus:border-[var(--accent)]"
              >
                <option value="all">All platforms</option>
                {PLATFORM_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <div className="hidden items-center gap-0.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] p-1 md:flex">
                <button
                  type="button"
                  aria-label="Card view"
                  onClick={() => setViewMode('cards')}
                  className={`rounded-md p-1.5 transition-colors ${
                    viewMode === 'cards'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <LayoutGrid size={14} />
                </button>
                <button
                  type="button"
                  aria-label="Table view"
                  onClick={() => setViewMode('table')}
                  className={`rounded-md p-1.5 transition-colors ${
                    viewMode === 'table'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <List size={14} />
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <span className="tabular-nums">
              Showing {filtered.length} meeting{filtered.length === 1 ? '' : 's'}
              {platformFilter !== 'all' ? ` on ${getPlatformMeta(platformFilter).label}` : ''}
              {query.trim() ? ` matching "${query.trim()}"` : ''}
            </span>
            {filtered.length > 0 && (
              <button
                type="button"
                onClick={exportBookingsCsv}
                className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline sm:hidden"
              >
                <Download size={12} /> Export CSV
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface)] p-8 text-center sm:p-12">
              <MeetleEmptyCalendarSvg size={72} />
              <h3 className="mt-3 text-base font-bold">No meetings match your filter</h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--muted)]">
                Switch the time range, clear your search query, or share your booking link to fill
                your calendar.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                {(query || platformFilter !== 'all' || range !== 'upcoming') && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setPlatformFilter('all');
                      setRange('upcoming');
                    }}
                    className={secondaryBtn}
                  >
                    Clear filters
                  </button>
                )}
                <button type="button" onClick={onGoBook} className={primaryBtn}>
                  <Plus size={14} /> Book a meeting
                </button>
              </div>
            </div>
          ) : viewMode === 'table' ? (
            <div className="hidden overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] md:block">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--surface2)]/60 text-xs font-semibold text-[var(--muted)]">
                    <th className="px-4 py-3">Date &amp; time</th>
                    <th className="px-4 py-3">Meeting</th>
                    <th className="px-4 py-3">Guest</th>
                    <th className="px-4 py-3">Platform</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {filtered.map((booking) => {
                    const joinLink = booking.meetingLink || booking.zoomLink || '';
                    const isConfirming = confirmCancelId === booking.id;
                    return (
                      <tr key={booking.id} className="transition-colors hover:bg-[var(--surface2)]/40">
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                          <div className="font-semibold text-[var(--ink)]">{booking.date}</div>
                          <div className="text-[11px] text-[var(--muted)]">
                            {formatTime12h(booking.time)} · {booking.duration}m
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[var(--ink)]">
                            {booking.eventTitle}
                          </div>
                          {booking.company && (
                            <div className="text-[11px] text-[var(--muted)]">{booking.company}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[var(--ink)]">{booking.name}</div>
                          <div className="text-[11px] text-[var(--muted)]">{booking.email}</div>
                        </td>
                        <td className="px-4 py-3">
                          <PlatformBadge platform={booking.location} compact />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {isHttpUrl(joinLink) && (
                              <a
                                href={joinLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-ink)]"
                              >
                                <Video size={12} /> Join
                              </a>
                            )}
                            {allowGuestInvites && (
                              <button
                                type="button"
                                onClick={() => onShareBooking(booking, 'email')}
                                className="rounded-lg border border-[var(--line)] p-1.5 hover:border-[var(--accent)]"
                                aria-label="Invite guest"
                              >
                                <Share2 size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onCopy(joinLink, 'Meeting link copied')}
                              className="rounded-lg border border-[var(--line)] p-1.5 hover:border-[var(--accent)]"
                              aria-label="Copy meeting link"
                            >
                              <Copy size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onReschedule(booking)}
                              className="rounded-lg border border-[var(--line)] px-2 py-1.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                            >
                              Move
                            </button>
                            {isConfirming ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onCancel(booking);
                                  setConfirmCancelId(null);
                                }}
                                className="rounded-lg bg-[var(--danger)] px-2 py-1.5 text-[11px] font-semibold text-white"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmCancelId(booking.id)}
                                className="rounded-lg border border-[var(--line)] p-1.5 text-[var(--danger)] hover:border-[var(--danger)]"
                                aria-label="Cancel booking"
                              >
                                <Trash2 size={13} />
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
          ) : null}

          {filtered.length > 0 && (
            <div className={`space-y-3 ${viewMode === 'table' ? 'md:hidden' : ''}`}>
              {filtered.map((booking) => {
                const joinLink = booking.meetingLink || booking.zoomLink || '';
                const meta = getPlatformMeta(booking.location);
                const isConfirming = confirmCancelId === booking.id;
                const isExpanded = expandedId === booking.id;
                const calLinks = buildCalendarLinks(booking, settings.profile.name);

                return (
                  <article
                    key={booking.id}
                    className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--accent)]/40 sm:p-5"
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <h3 className="text-base font-bold text-[var(--ink)]">
                            {booking.eventTitle}
                          </h3>
                          <span aria-hidden="true" className="text-[var(--muted)]">·</span>
                          <PlatformBadge platform={booking.location} compact />
                          {booking.meetingSource === 'live_api' && (
                            <span className="text-xs font-medium text-[var(--accent)]">
                              · Verified link
                            </span>
                          )}
                        </div>
                        <p className="mt-1 break-words text-sm text-[var(--ink)]">
                          <span className="font-semibold">{booking.name}</span>
                          <span className="text-[var(--muted)]">
                            {' '}· {booking.email}
                            {booking.company ? ` · ${booking.company}` : ''}
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-[var(--muted)] tabular-nums">
                          {formatLongDate(booking.date)} · {formatTime12h(booking.time)} ·{' '}
                          {booking.duration} min · {booking.timezone}
                          {booking.guests.length > 0
                            ? ` · ${booking.guests.length} additional guest${booking.guests.length === 1 ? '' : 's'}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isHttpUrl(joinLink) && (
                          <a
                            href={joinLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={primaryBtn}
                          >
                            <Video size={13} /> Join {meta.shortLabel}
                          </a>
                        )}
                        {allowGuestInvites && (
                          <button
                            type="button"
                            className={secondaryBtn}
                            onClick={() => onShareBooking(booking, 'email')}
                          >
                            <Share2 size={12} /> Invite
                          </button>
                        )}
                        <button
                          type="button"
                          className={secondaryBtn}
                          onClick={() => onCopy(joinLink, 'Meeting link copied')}
                        >
                          <Copy size={12} /> Copy
                        </button>
                        <button
                          type="button"
                          className={secondaryBtn}
                          onClick={() => setExpandedId(isExpanded ? null : booking.id)}
                          aria-expanded={isExpanded}
                        >
                          Details {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-4 space-y-4 border-t border-[var(--line)] pt-4 text-xs">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div>
                            <p className="font-medium text-[var(--muted)]">Meeting ID</p>
                            <p className="mt-0.5 font-mono font-semibold text-[var(--ink)]">
                              {booking.meetingId}
                            </p>
                          </div>
                          <div>
                            <p className="font-medium text-[var(--muted)]">Passcode</p>
                            <p className="mt-0.5 font-mono font-semibold text-[var(--ink)]">
                              {booking.passcode}
                            </p>
                          </div>
                          <div>
                            <p className="font-medium text-[var(--muted)]">Phone</p>
                            <p className="mt-0.5 font-mono font-semibold text-[var(--ink)]">
                              {booking.phone || 'Not provided'}
                            </p>
                          </div>
                          <div>
                            <p className="font-medium text-[var(--muted)]">Additional guests</p>
                            <p className="mt-0.5 font-medium text-[var(--ink)]">
                              {booking.guests.length > 0 ? booking.guests.join(', ') : 'None added'}
                            </p>
                          </div>
                        </div>

                        {booking.notes && (
                          <div className="rounded-lg bg-[var(--surface2)]/70 px-3.5 py-2.5 text-xs text-[var(--muted)]">
                            <span className="font-semibold text-[var(--ink)]">Notes: </span>
                            {booking.notes}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {allowCalendarIcs && (
                              <button
                                type="button"
                                className={secondaryBtn}
                                onClick={() => {
                                  downloadBookingIcs(
                                    booking,
                                    settings.profile.name,
                                    settings.profile.email,
                                  );
                                  onToast('.ics downloaded');
                                }}
                              >
                                <IcsFileIcon size={13} /> Download .ics
                              </button>
                            )}
                            <a
                              href={calLinks.google}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={secondaryBtn}
                            >
                              Google Calendar <ExternalLink size={11} />
                            </a>
                            <a
                              href={calLinks.outlook365}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={secondaryBtn}
                            >
                              Outlook 365 <ExternalLink size={11} />
                            </a>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              className={secondaryBtn}
                              onClick={() => onReschedule(booking)}
                            >
                              Reschedule
                            </button>
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onCancel(booking);
                                    setConfirmCancelId(null);
                                  }}
                                  className="rounded-lg bg-[var(--danger)] px-3 py-2 text-xs font-semibold text-white"
                                >
                                  Confirm cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelId(null)}
                                  className={secondaryBtn}
                                >
                                  Keep meeting
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmCancelId(booking.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--danger)] transition-colors hover:border-[var(--danger)]"
                              >
                                <Trash2 size={12} /> Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: EVENT TYPES */}
      {section === 'events' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--muted)]">
              {activeEventCount} live of {eventTypes.length} event types. Pause any type to hide it
              from your public booking page.
            </p>
            {canManageEvents && (
              <button type="button" className={primaryBtn} onClick={onNewEvent}>
                <Plus size={14} /> New event type
              </button>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {eventTypes.map((ev) => {
              const eventUrl = `${origin}/book?host=${encodeURIComponent(
                settings.profile.handle,
              )}&event=${encodeURIComponent(ev.slug)}`;
              const evBookings = bookings.filter((b) => b.eventId === ev.id).length;

              return (
                <article
                  key={ev.id}
                  className={`flex flex-col rounded-xl border bg-[var(--surface)] p-5 transition-colors ${
                    ev.active
                      ? 'border-[var(--line)] hover:border-[var(--accent)]/40'
                      : 'border-dashed border-[var(--line)] opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-bold text-[var(--ink)]">{ev.title}</h3>
                      <p className="mt-1 text-xs text-[var(--muted)] tabular-nums">
                        {ev.duration} min · {ev.price || 'Free'} · {evBookings} booking
                        {evBookings === 1 ? '' : 's'} · {ev.active ? 'Live' : 'Paused'}
                      </p>
                    </div>
                    {canManageEvents && (
                      <Toggle
                        on={ev.active}
                        label={`Toggle ${ev.title}`}
                        onChange={(active) => onToggleEventActive(ev, active)}
                      />
                    )}
                  </div>

                  {ev.description && (
                    <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
                      {ev.description}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                    <PlatformBadge platform={ev.location} compact />
                    {ev.allowedPlatforms.length > 1 && (
                      <span>· {ev.allowedPlatforms.length} choices for guests</span>
                    )}
                    <span className="font-mono text-[11px]">· /{ev.slug}</span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
                    <button
                      type="button"
                      className={secondaryBtn}
                      onClick={() => onCopy(eventUrl, 'Event link copied')}
                    >
                      <Copy size={12} /> Copy link
                    </button>
                    <button
                      type="button"
                      className={secondaryBtn}
                      onClick={() => onShareSchedule('link', ev)}
                    >
                      <Share2 size={12} /> Share
                    </button>
                    {allowCustomEmbeds && (
                      <button
                        type="button"
                        className={secondaryBtn}
                        onClick={() => onShareSchedule('embed', ev)}
                      >
                        <Code2 size={12} /> Embed
                      </button>
                    )}
                    {canManageEvents && (
                      <button
                        type="button"
                        className={`${secondaryBtn} ml-auto`}
                        onClick={() => onEditEvent(ev)}
                      >
                        <Pencil size={12} /> Edit
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: PLATFORMS OVERVIEW */}
      {section === 'platforms' && (
        <div className="space-y-4">
          <p className="text-sm text-[var(--muted)]">
            Overview of conferencing platforms enabled in your workspace and how often guests choose
            each one.
          </p>
          <div className="divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
            {platformBreakdown.map(({ meta, count, connected, eventCount }) => (
              <div
                key={meta.id}
                className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <PlatformMonogram platform={meta.id} size="md" />
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-[var(--ink)]">{meta.label}</h3>
                    <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
                      {connected ? 'Enabled' : 'Off'} · {count} booking{count === 1 ? '' : 's'} ·{' '}
                      {eventCount} event type{eventCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                {count > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlatformFilter(meta.id);
                      setRange('all');
                      setSection('meetings');
                    }}
                    className={secondaryBtn}
                  >
                    View {count} meeting{count === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: INSIGHTS */}
      {section === 'insights' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-4 py-4 sm:px-5">
              <p className="text-xs font-medium text-[var(--muted)]">Total bookings</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--ink)]">
                {bookings.length}
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
                {upcomingBookings.length} upcoming · {pastBookings.length} past
              </p>
            </div>
            <div className="border-l border-[var(--line)] px-4 py-4 sm:border-l-0 sm:px-5">
              <p className="text-xs font-medium text-[var(--muted)]">Unique guests</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--ink)]">
                {uniqueGuestCount}
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted)]">Distinct attendee emails</p>
            </div>
            <div className="border-t border-[var(--line)] px-4 py-4 sm:border-t-0 sm:px-5">
              <p className="text-xs font-medium text-[var(--muted)]">Average duration</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--ink)]">
                {avgDuration}m
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
                {formatTotalHours(totalMinutesAll)}
              </p>
            </div>
            <div className="border-l border-t border-[var(--line)] px-4 py-4 sm:border-l-0 sm:border-t-0 sm:px-5">
              <p className="text-xs font-medium text-[var(--muted)]">Top channel</p>
              <p className="mt-1 truncate text-xl font-bold text-[var(--ink)]">
                {topPlatform || '—'}
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
                {connectedProviderCount} platform{connectedProviderCount === 1 ? '' : 's'} enabled
              </p>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <h2 className="text-sm font-bold text-[var(--ink)]">Bookings by platform</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Share of scheduled meetings per conferencing channel.
              </p>
              <div className="mt-4 space-y-3">
                {platformBreakdown.filter((p) => p.count > 0).length === 0 ? (
                  <p className="py-4 text-xs text-[var(--muted)]">No bookings recorded yet.</p>
                ) : (
                  platformBreakdown
                    .filter((p) => p.count > 0)
                    .map(({ meta, count }) => {
                      const pct = bookings.length > 0 ? Math.round((count / bookings.length) * 100) : 0;
                      return (
                        <div key={meta.id} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[var(--ink)]">{meta.label}</span>
                            <span className="tabular-nums text-[var(--muted)]">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${pct}%`, backgroundColor: meta.color }}
                            />
                          </div>
                        </div>
                      );
                    })
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <h2 className="text-sm font-bold text-[var(--ink)]">Bookings by event type</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Most popular meeting templates across your workspace.
              </p>
              <div className="mt-4 space-y-3">
                {eventBreakdown.length === 0 ? (
                  <p className="py-4 text-xs text-[var(--muted)]">No bookings recorded yet.</p>
                ) : (
                  eventBreakdown.map((item) => {
                    const pct = bookings.length > 0 ? Math.round((item.count / bookings.length) * 100) : 0;
                    return (
                      <div key={item.title} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="truncate font-semibold text-[var(--ink)]">{item.title}</span>
                          <span className="shrink-0 tabular-nums text-[var(--muted)]">
                            {item.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent)] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
