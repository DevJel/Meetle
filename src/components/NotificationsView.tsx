import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  CheckCheck,
  Mail,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import type { NotificationCategory, NotificationItem } from '../types/meetle.ts';
import { api } from '../lib/api.ts';
import {
  MeetleAnimatedLoader,
  MeetleEmptyCalendarSvg,
  MeetleErrorShieldSvg,
} from './MeetleIcons.tsx';

const ICON_BY_CATEGORY: Record<NotificationCategory, typeof Bell> = {
  booking: Calendar,
  auth: Shield,
  team: Users,
  email: Mail,
  system: Bell,
};

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  booking: 'Booking',
  auth: 'Security',
  team: 'Team',
  email: 'Email',
  system: 'System',
};

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return iso;
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function NotificationsView({
  onUnreadChange,
  onToast,
}: {
  onUnreadChange: (count: number) => void;
  onToast: (msg: string) => void;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread' | NotificationCategory>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const loadNotifications = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      const res = await api.adminNotifications();
      setItems(res.notifications);
      onUnreadChange(res.unreadCount);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load notifications';
      setLoadError(msg);
      if (isRefresh) onToast(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onUnreadChange, onToast]);

  useEffect(() => {
    void loadNotifications(false);
  }, [loadNotifications]);

  async function markRead(id: string) {
    const previous = items;
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      const res = await api.adminMarkNotificationRead(id);
      onUnreadChange(res.unreadCount);
    } catch (err) {
      setItems(previous);
      onToast(err instanceof Error ? err.message : 'Could not mark notification as read');
    }
  }

  async function markAllRead() {
    const previous = items;
    setMarkingAll(true);
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      const res = await api.adminMarkAllNotificationsRead();
      onUnreadChange(res.unreadCount);
      onToast('All notifications marked read');
    } catch (err) {
      setItems(previous);
      onToast(err instanceof Error ? err.message : 'Could not update notifications');
    } finally {
      setMarkingAll(false);
    }
  }

  const counts = useMemo(() => {
    const unread = items.filter((n) => !n.read).length;
    const byCategory: Record<NotificationCategory, number> = {
      booking: 0,
      team: 0,
      auth: 0,
      email: 0,
      system: 0,
    };
    for (const item of items) {
      byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
    }
    return { all: items.length, unread, ...byCategory };
  }, [items]);

  const visible = items.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'unread') return !item.read;
    return item.category === filter;
  });

  const hasUnread = counts.unread > 0;

  return (
    <section className="rise min-w-0 max-w-4xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1
            className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Notifications
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)] tabular-nums">
            {hasUnread
              ? `${counts.unread} unread update${counts.unread === 1 ? '' : 's'} across bookings, team, and security.`
              : 'All caught up. New bookings, invites, and security alerts appear here.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadNotifications(true)}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold transition-colors hover:border-[var(--accent)] disabled:opacity-50"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
          <button
            type="button"
            disabled={markingAll || !hasUnread}
            onClick={() => void markAllRead()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold transition-colors hover:border-[var(--accent)] disabled:opacity-50"
          >
            <CheckCheck size={14} /> {markingAll ? 'Updating…' : 'Mark all read'}
          </button>
        </div>
      </div>

      {/* Clean segmented filter tabs with real counts */}
      <div className="flex max-w-full gap-1 overflow-x-auto rounded-lg border border-[var(--line)] bg-[var(--surface)] p-1 sm:w-fit">
        {([
          ['all', `All (${counts.all})`],
          ['unread', `Unread (${counts.unread})`],
          ['booking', `Bookings (${counts.booking})`],
          ['email', `Email (${counts.email})`],
          ['team', `Team (${counts.team})`],
          ['auth', `Security (${counts.auth})`],
          ['system', `System (${counts.system})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
              filter === key
                ? 'bg-[var(--ink)] text-[var(--bg)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div>
        {loading ? (
          <div className="flex items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] py-12">
            <MeetleAnimatedLoader size={52} label="Loading notifications…" />
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center rounded-xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
            <MeetleErrorShieldSvg size={50} />
            <p className="mt-3 font-bold">Could not load notifications</p>
            <p className="mt-1 text-sm text-[var(--muted)]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadNotifications(false)}
              className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)]"
            >
              Try again
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface)] p-10 text-center">
            <MeetleEmptyCalendarSvg size={68} />
            <p className="mt-3 text-base font-bold">You&apos;re all caught up</p>
            <p className="mt-1 text-sm text-[var(--muted)]">
              No notifications match the selected filter.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
            {visible.map((item) => {
              const Icon = ICON_BY_CATEGORY[item.category] ?? Bell;
              return (
                <article
                  key={item.id}
                  className={`flex items-start gap-3.5 px-4 py-4 transition-colors sm:px-5 ${
                    item.read ? 'bg-[var(--surface)]' : 'bg-[var(--accent-soft)]/35'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] ${
                      item.read ? 'text-[var(--muted)]' : 'text-[var(--accent)]'
                    }`}
                  >
                    <Icon size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className={`text-sm ${item.read ? 'font-semibold' : 'font-bold'} text-[var(--ink)]`}>
                        {item.title}
                      </h3>
                      <span
                        className="text-xs text-[var(--muted)] tabular-nums"
                        title={new Date(item.createdAt).toLocaleString()}
                      >
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm text-[var(--muted)]">{item.message}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[var(--muted)]">
                      <span>{CATEGORY_LABELS[item.category] || 'Update'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.read ? 'Read' : 'Unread'}</span>
                      {!item.read && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => void markRead(item.id)}
                            className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                          >
                            <Check size={12} /> Mark read
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
