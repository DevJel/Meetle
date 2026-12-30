import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Calendar,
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

  const visible = items.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'unread') return !item.read;
    return item.category === filter;
  });

  const hasUnread = items.some((n) => !n.read);

  return (
    <section className="rise min-w-0 max-w-4xl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[clamp(1.6rem,3vw,2.15rem)] font-extrabold tracking-tight">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Live booking alerts, team invitations, and workspace security events.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadNotifications(true)}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-bold transition hover:border-[var(--accent)] disabled:opacity-50"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
          <button
            type="button"
            disabled={markingAll || !hasUnread}
            onClick={() => void markAllRead()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs font-bold transition hover:border-[var(--accent)] disabled:opacity-50"
          >
            <CheckCheck size={14} /> {markingAll ? 'Updating…' : 'Mark all read'}
          </button>
        </div>
      </div>

      <div className="mt-5 flex max-w-full gap-1.5 overflow-x-auto pb-1">
        {([
          ['all', 'All'],
          ['unread', 'Unread'],
          ['booking', 'Bookings'],
          ['team', 'Team'],
          ['auth', 'Security'],
          ['system', 'System'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              filter === key
                ? 'bg-[var(--ink)] text-[var(--bg)]'
                : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-2.5">
        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] py-12">
            <MeetleAnimatedLoader size={52} label="Loading notifications…" />
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
            <MeetleErrorShieldSvg size={50} />
            <p className="mt-3 font-extrabold">Could not load notifications</p>
            <p className="mt-1 text-sm text-[var(--muted)]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadNotifications(false)}
              className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--accent-ink)]"
            >
              Try again
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)] p-10 text-center">
            <MeetleEmptyCalendarSvg size={70} />
            <p className="mt-3 font-extrabold">You&apos;re all caught up</p>
            <p className="mt-1 text-sm text-[var(--muted)]">
              No notifications match this filter.
            </p>
          </div>
        ) : (
          visible.map((item) => {
            const Icon = ICON_BY_CATEGORY[item.category] ?? Bell;
            return (
              <article
                key={item.id}
                onClick={() => !item.read && void markRead(item.id)}
                className={`flex items-start gap-3.5 rounded-2xl border p-4 transition ${
                  item.read
                    ? 'border-[var(--line)] bg-[var(--surface)] opacity-85'
                    : 'cursor-pointer border-[var(--accent)]/40 bg-[var(--accent-soft)]/50 hover:border-[var(--accent)]'
                }`}
              >
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--accent)] shadow-sm">
                  <Icon size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold">{item.title}</h3>
                    <span className="text-[11px] font-semibold text-[var(--muted)] tabular-nums">
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-[var(--muted)]">{item.message}</p>
                </div>
                {!item.read && (
                  <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent)]" />
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
