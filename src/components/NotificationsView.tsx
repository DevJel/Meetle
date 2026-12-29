import { useEffect, useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCheck,
  Mail,
  Shield,
  Users,
} from 'lucide-react';
import type { NotificationCategory, NotificationItem } from '../types/meetle.ts';
import { api } from '../lib/api.ts';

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

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await api.adminNotifications();
        if (!active) return;
        setItems(res.notifications);
        onUnreadChange(res.unreadCount);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Could not load notifications');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function markRead(id: string) {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      const res = await api.adminMarkNotificationRead(id);
      onUnreadChange(res.unreadCount);
    } catch {
      // ignore
    }
  }

  async function markAllRead() {
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await api.adminMarkAllNotificationsRead();
      onUnreadChange(0);
      onToast('All notifications marked read');
    } catch {
      // ignore
    }
  }

  const visible = items.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'unread') return !item.read;
    return item.category === filter;
  });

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
        <button
          type="button"
          onClick={() => void markAllRead()}
          className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs font-bold transition hover:border-[var(--accent)] sm:w-auto"
        >
          <CheckCheck size={14} /> Mark all read
        </button>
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
          <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--muted)]">
            Loading notifications…
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-[22px] border border-dashed border-[var(--line)] bg-[var(--surface)] p-10 text-center">
            <Bell className="mx-auto text-[var(--muted)]" size={28} />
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
                className={`flex cursor-pointer items-start gap-3.5 rounded-[22px] border p-4 transition ${
                  item.read
                    ? 'border-[var(--line)] bg-[var(--surface)] opacity-80'
                    : 'border-[var(--accent)]/40 bg-[var(--accent-soft)]/50'
                }`}
              >
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--accent)] shadow-sm">
                  <Icon size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold">{item.title}</h3>
                    <span className="text-[11px] font-semibold text-[var(--muted)]">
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
