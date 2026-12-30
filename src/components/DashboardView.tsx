import { useMemo, useState } from 'react';
import {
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
  Users,
  Video,
} from 'lucide-react';
import { IcsFileIcon, MeetleEmptyCalendarSvg } from './MeetleIcons.tsx';
import type { Booking, EventType, PlatformId, Settings } from '../types/meetle.ts';
import { formatLongDate, formatTime12h, toDateKey } from '../lib/dates.ts';
import { buildCalendarLinks, downloadBookingIcs } from '../lib/calendar.ts';
import { getPlatformMeta, isHttpUrl, PLATFORM_LIST } from '../lib/platforms.ts';
import { PlatformBadge, PlatformMonogram } from './PlatformBadge.tsx';
import { Toggle } from './Toggle.tsx';

type SectionTab = 'meetings' | 'events' | 'platforms';
type RangeFilter = 'upcoming' | 'today' | 'week' | 'past' | 'all';
type ViewMode = 'cards' | 'table';

const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold transition hover:border-[var(--accent)] active:scale-[.98]';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] transition hover:opacity-90 active:scale-[.98]';

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function DashboardView({
  bookings,
  eventTypes,
  settings,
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
  const [section, setSection] = useState<SectionTab>('meetings');
  const [range, setRange] = useState<RangeFilter>('upcoming');
  const [viewMode, setViewMode] = useState<ViewMode>('cards');
  const [platformFilter, setPlatformFilter] = useState<'all' | PlatformId>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const todayKey = toDateKey(new Date());
  const weekAheadKey = toDateKey(new Date(Date.now() + 7 * 86_400_000));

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

  const nextMeeting = upcomingBookings[0] ?? null;

  const stats = [
    { label: 'Upcoming', value: upcomingBookings.length, hint: `${bookings.length} total` },
    { label: 'Today', value: todayBookings.length, hint: todayKey },
    { label: 'Next 7 days', value: weekBookings.length, hint: 'Scheduled' },
    { label: 'Active events', value: activeEventCount, hint: `of ${eventTypes.length}` },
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
  }, [range, upcomingBookings, todayBookings, weekBookings, pastBookings, bookings, platformFilter, query]);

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

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://meetle.app';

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
          <h1 className="text-[clamp(1.6rem,3vw,2.15rem)] font-extrabold tracking-tight">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Manage meetings, event types, and guest scheduling links from one place.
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
          {canManageEvents && (
            <button type="button" className={primaryBtn} onClick={onNewEvent}>
              <Plus size={14} /> New event
            </button>
          )}
          <button
            type="button"
            className={secondaryBtn}
            onClick={() => onShareSchedule('email')}
          >
            <Mail size={13} /> Invite
          </button>
          <button
            type="button"
            className={secondaryBtn}
            onClick={() => onShareSchedule('link')}
          >
            <Share2 size={13} /> Share link
          </button>
          <button
            type="button"
            className={secondaryBtn}
            onClick={() => onShareSchedule('embed')}
          >
            <Code2 size={13} /> Embed
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((item) => (
          <div
            key={item.label}
            className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
          >
            <p className="text-xs font-semibold text-[var(--muted)]">{item.label}</p>
            <p className="mt-1.5 text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">
              {item.value}
            </p>
            <p className="mt-1 text-[11px] font-medium text-[var(--muted)] tabular-nums">
              {item.hint}
            </p>
          </div>
        ))}
      </div>

      {/* Next Meeting Callout */}
      {nextMeeting && (
        <div className="flex flex-col gap-4 rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/55 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
              Next up · {formatLongDate(nextMeeting.date)}
            </p>
            <h2 className="mt-1 truncate text-base font-extrabold sm:text-lg">
              {nextMeeting.eventTitle}{' '}
              <span className="font-medium text-[var(--muted)]">with {nextMeeting.name}</span>
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[var(--muted)]">
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock size={12} /> {formatTime12h(nextMeeting.time)} · {nextMeeting.duration} min
              </span>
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
              <Copy size={13} /> Copy link
            </button>
          </div>
        </div>
      )}

      {/* Section tabs (single-line scrollable, zero overlap) */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)]">
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Dashboard sections">
          {([
            ['meetings', `Meetings (${upcomingBookings.length})`, Calendar],
            ['events', `Event Types (${eventTypes.length})`, LayoutGrid],
            ['platforms', 'Platforms', Video],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => setSection(key)}
              className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-3 text-xs font-bold transition sm:px-4 sm:text-sm ${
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
            className="mb-1.5 hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold transition hover:border-[var(--accent)] disabled:opacity-40 sm:inline-flex"
          >
            <Download size={13} /> Export CSV
          </button>
        )}
      </div>

      {/* TAB 1: MEETINGS */}
      {section === 'meetings' && (
        <div className="min-w-0 space-y-4">
          {/* Controls bar */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search guest, email, event, or platform..."
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] py-2.5 pl-10 pr-4 text-sm outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex max-w-full gap-0.5 overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1">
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
                    className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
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
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold outline-none focus:border-[var(--accent)]"
              >
                <option value="all">All platforms</option>
                {PLATFORM_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <div className="hidden items-center gap-0.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1 md:flex">
                <button
                  type="button"
                  aria-label="Card view"
                  onClick={() => setViewMode('cards')}
                  className={`rounded-lg p-1.5 transition ${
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
                  className={`rounded-lg p-1.5 transition ${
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

          {/* Mobile CSV export button */}
          {filtered.length > 0 && (
            <div className="flex justify-end sm:hidden">
              <button type="button" onClick={exportBookingsCsv} className={secondaryBtn}>
                <Download size={13} /> Export CSV
              </button>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)] p-8 text-center sm:p-12">
              <MeetleEmptyCalendarSvg size={76} />
              <h3 className="mt-3 text-base font-extrabold sm:text-lg">
                No meetings match your filter
              </h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--muted)]">
                Try switching the date range, clearing the search query, or creating a new booking.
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
            <div className="hidden overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)] md:block">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--surface2)]/60 text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                    <th className="px-4 py-3">Date &amp; Time</th>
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
                      <tr key={booking.id} className="transition hover:bg-[var(--surface2)]/40">
                        <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">
                          <div>{booking.date}</div>
                          <div className="text-[11px] font-normal text-[var(--muted)]">
                            {formatTime12h(booking.time)} · {booking.duration}m
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 font-bold">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: booking.color }}
                            />
                            <span className="truncate">{booking.eventTitle}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{booking.name}</div>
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
                            <button
                              type="button"
                              onClick={() => onShareBooking(booking, 'email')}
                              className="rounded-lg border border-[var(--line)] p-1.5 hover:border-[var(--accent)]"
                              aria-label="Invite guest"
                            >
                              <Share2 size={13} />
                            </button>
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
                                className="rounded-lg bg-[var(--danger)] px-2 py-1.5 text-[11px] font-bold text-white"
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

          {/* Card view (always shown on mobile, and on desktop when cards mode selected) */}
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
                    className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 transition hover:border-[var(--accent)]/40 sm:p-5"
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: booking.color }}
                          />
                          <h3 className="font-extrabold">{booking.eventTitle}</h3>
                          <PlatformBadge platform={booking.location} compact />
                          {booking.meetingSource === 'live_api' && (
                            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                              Verified Link
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 break-words text-sm font-semibold">
                          {booking.name}{' '}
                          <span className="font-normal text-[var(--muted)]">
                            · {booking.email}
                            {booking.company ? ` · ${booking.company}` : ''}
                          </span>
                        </p>
                        <p className="mt-1 text-xs font-semibold text-[var(--muted)] tabular-nums">
                          {formatLongDate(booking.date)} · {formatTime12h(booking.time)} ·{' '}
                          {booking.duration} min ({booking.timezone})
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
                        <button
                          type="button"
                          className={secondaryBtn}
                          onClick={() => onShareBooking(booking, 'email')}
                        >
                          <Share2 size={12} /> Invite
                        </button>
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

                    {/* In-flow expandable details (zero overlays on any screen) */}
                    {isExpanded && (
                      <div className="mt-4 space-y-4 border-t border-[var(--line)] pt-4 text-xs">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div>
                            <p className="font-bold uppercase tracking-wider text-[var(--muted)]">
                              Meeting ID
                            </p>
                            <p className="mt-0.5 font-mono font-semibold">{booking.meetingId}</p>
                          </div>
                          <div>
                            <p className="font-bold uppercase tracking-wider text-[var(--muted)]">
                              Passcode
                            </p>
                            <p className="mt-0.5 font-mono font-semibold">{booking.passcode}</p>
                          </div>
                          <div>
                            <p className="font-bold uppercase tracking-wider text-[var(--muted)]">
                              Phone
                            </p>
                            <p className="mt-0.5 font-mono font-semibold">
                              {booking.phone || '—'}
                            </p>
                          </div>
                          <div>
                            <p className="font-bold uppercase tracking-wider text-[var(--muted)]">
                              Guests
                            </p>
                            <p className="mt-0.5 font-semibold">
                              {booking.guests.length > 0 ? booking.guests.join(', ') : 'None added'}
                            </p>
                          </div>
                        </div>

                        {booking.notes && (
                          <div className="rounded-xl bg-[var(--surface2)] px-3.5 py-2.5 text-xs text-[var(--muted)]">
                            <span className="font-bold text-[var(--ink)]">Notes: </span>
                            {booking.notes}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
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
                              <IcsFileIcon size={13} /> .ics
                            </button>
                            <a
                              href={calLinks.google}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={secondaryBtn}
                            >
                              Google Cal <ExternalLink size={11} />
                            </a>
                            <a
                              href={calLinks.outlook365}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={secondaryBtn}
                            >
                              Outlook <ExternalLink size={11} />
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
                                  className="rounded-lg bg-[var(--danger)] px-3 py-2 text-xs font-bold text-white"
                                >
                                  Confirm cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelId(null)}
                                  className={secondaryBtn}
                                >
                                  Keep
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmCancelId(booking.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--danger)] transition hover:border-[var(--danger)]"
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
              Create, pause, share, or embed your booking types directly.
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
                  className={`flex flex-col rounded-2xl border bg-[var(--surface)] p-5 transition ${
                    ev.active ? 'border-[var(--line)]' : 'border-dashed border-[var(--line)] opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: ev.color }}
                        />
                        <h3 className="truncate font-extrabold">{ev.title}</h3>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-[var(--muted)] tabular-nums">
                        {ev.duration} min · {ev.price || 'Free'} · {evBookings} booked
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

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <PlatformBadge platform={ev.location} compact />
                    {ev.allowedPlatforms.length > 1 && (
                      <span className="text-[11px] font-semibold text-[var(--muted)]">
                        +{ev.allowedPlatforms.length - 1} choices
                      </span>
                    )}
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
                    <button
                      type="button"
                      className={secondaryBtn}
                      onClick={() => onShareSchedule('embed', ev)}
                    >
                      <Code2 size={12} /> Embed
                    </button>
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
            See which conferencing platforms guests pick most across your workspace.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {platformBreakdown.map(({ meta, count, connected, eventCount }) => (
              <div
                key={meta.id}
                className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
              >
                <div className="flex items-start gap-3">
                  <PlatformMonogram platform={meta.id} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-extrabold">{meta.label}</h3>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          connected
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'bg-[var(--surface2)] text-[var(--muted)]'
                        }`}
                      >
                        {connected ? 'Active' : 'Off'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)] tabular-nums">
                      <Users size={11} className="mr-1 inline" />
                      {count} booking{count === 1 ? '' : 's'} · {eventCount} event
                      {eventCount === 1 ? '' : 's'}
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
                    className="mt-3 w-full rounded-lg border border-[var(--line)] py-1.5 text-xs font-semibold transition hover:border-[var(--accent)]"
                  >
                    Filter meetings
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
