import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Bell,
  Bot,
  Building2,
  Calendar,
  Check,
  Clock,
  GitBranch,
  Kanban,
  LayoutList,
  LogOut,
  Mail,
  Moon,
  PlugZap,
  Plus,
  Settings as SettingsIcon,
  Share2,
  Shield,
  Sliders,
  Sun,
  Target,
  User,
  Users,
} from 'lucide-react';
import type {
  AuthSessionResponse,
  Booking,
  DayAvailability,
  EventType,
  MembershipWithTenant,
  PlatformConfig,
  PlatformId,
  PublicPlatformSettings,
  Role,
  SafeUser,
  Settings,
  SmtpStatus,
  Tenant,
} from './types/meetle.ts';
import {
  createDefaultSettingsPayload,
  DEFAULT_EVENT_TYPES,
} from './lib/defaults.ts';
import { api, copyText, setAuthToken, setUnauthorizedHandler } from './lib/api.ts';
import { makeId, toDateKey, toSlug } from './lib/dates.ts';
import { getPlatformMeta } from './lib/platforms.ts';
import { hasPermission, ROLE_META } from './lib/rbac.ts';
import { LandingPage } from './components/LandingPage.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { BookingFlow, type BookingStep } from './components/BookingFlow.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ProjectsView } from './components/ProjectsView.tsx';
import { LeadsView } from './components/LeadsView.tsx';
import { AssistantMcpView } from './components/AssistantMcpView.tsx';
import { EmailPlatformView } from './components/EmailPlatformView.tsx';
import { AvailabilityView } from './components/AvailabilityView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { AdminConsole } from './components/AdminConsole.tsx';
import { PlatformAdminView, type PlatformTab } from './components/PlatformAdminView.tsx';
import { EventTypeModal } from './components/EventTypeModal.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { ShareEmbedModal } from './components/ShareEmbedModal.tsx';
import { Avatar } from './components/Avatar.tsx';
import {
  MeetleAnimatedLoader,
  MeetleErrorShieldSvg,
  MeetleLogoMark,
} from './components/MeetleIcons.tsx';

type AppRoute =
  | 'landing'
  | 'login'
  | 'book'
  | 'dashboard'
  | 'projects'
  | 'leads'
  | 'email'
  | 'assistant'
  | 'availability'
  | 'profile'
  | 'settings'
  | 'notifications'
  | 'admin'
  | 'platform_admin';

const PROTECTED_ROUTES: Set<AppRoute> = new Set([
  'dashboard',
  'projects',
  'leads',
  'email',
  'assistant',
  'availability',
  'profile',
  'settings',
  'notifications',
  'admin',
  'platform_admin',
]);

function parsePlatformTab(pathname: string): PlatformTab {
  const clean = pathname.replace(/\/+$/, '');
  switch (clean) {
    case '/platform-admin/users':
      return 'users';
    case '/platform-admin/workspaces':
      return 'tenants';
    case '/platform-admin/health':
      return 'health';
    case '/platform-admin/bindings':
      return 'bindings';
    case '/platform-admin/settings':
      return 'settings';
    case '/platform-admin/audit':
      return 'audit';
    default:
      return 'overview';
  }
}

function platformTabPath(tab: PlatformTab): string {
  switch (tab) {
    case 'users':
      return '/platform-admin/users';
    case 'tenants':
      return '/platform-admin/workspaces';
    case 'health':
      return '/platform-admin/health';
    case 'bindings':
      return '/platform-admin/bindings';
    case 'settings':
      return '/platform-admin/settings';
    case 'audit':
      return '/platform-admin/audit';
    default:
      return '/platform-admin';
  }
}

function parseRoute(pathname: string, search: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  if (clean === '/' && (params.has('host') || params.has('event'))) return 'book';
  if (clean === '/' && params.has('invite')) return 'login';
  if (clean === '/platform-admin' || clean.startsWith('/platform-admin/') || clean === '/super-admin') {
    return 'platform_admin';
  }
  switch (clean) {
    case '/login':
    case '/signin':
    case '/signup':
      return 'login';
    case '/book':
      return 'book';
    case '/dashboard':
    case '/bookings':
      return 'dashboard';
    case '/projects':
      return 'projects';
    case '/leads':
      return 'leads';
    case '/email':
    case '/mail':
    case '/campaigns':
      return 'email';
    case '/assistant':
    case '/ai':
    case '/mcp':
      return 'assistant';
    case '/availability':
      return 'availability';
    case '/profile':
      return 'profile';
    case '/settings':
      return 'settings';
    case '/notifications':
      return 'notifications';
    case '/admin':
      return 'admin';
    default:
      return 'landing';
  }
}

interface ToastItem {
  id: string;
  msg: string;
}

export default function App() {
  const defaults = createDefaultSettingsPayload();

  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('meetle-theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [search, setSearch] = useState<string>(() => window.location.search);
  const route = parseRoute(pathname, search);

  const [step, setStep] = useState<BookingStep>('events');

  // Enterprise Auth & Multi-Tenant state (Bearer token held strictly in JS memory)
  const [authUser, setAuthUser] = useState<SafeUser | null>(null);
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);
  const [activeRole, setActiveRole] = useState<Role | null>(null);
  const [memberships, setMemberships] = useState<MembershipWithTenant[]>([]);
  const [setupRequired, setSetupRequired] = useState<boolean>(false);
  const [smtpStatus, setSmtpStatus] = useState<SmtpStatus | null>(null);
  const [platformSettings, setPlatformSettings] = useState<PublicPlatformSettings | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);

  // Domain state
  const [eventTypes, setEventTypes] = useState<EventType[]>(DEFAULT_EVENT_TYPES);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [settings, setSettings] = useState<Settings>(defaults.settings);
  const [hours, setHours] = useState<DayAvailability[]>(defaults.hours);
  const [blocked, setBlocked] = useState<string[]>(defaults.blocked);
  const [timezone, setTimezone] = useState<string>(defaults.timezone);
  const [liveProviders, setLiveProviders] = useState<Record<string, boolean>>({});
  const [storageMode, setStorageMode] = useState<'memory' | 'd1' | 'kv'>('memory');
  const [bootLoading, setBootLoading] = useState<boolean>(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);

  const [selectedEvent, setSelectedEvent] = useState<EventType | null>(null);
  const [reschedulingBooking, setReschedulingBooking] = useState<Booking | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<Booking | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventType | null>(null);
  const [shareModal, setShareModal] = useState<{
    mode: 'schedule' | 'booking';
    event?: EventType | null;
    booking?: Booking | null;
    initialTab?: 'link' | 'email' | 'embed';
  } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const searchParams = new URLSearchParams(search);
  const isEmbedMode = route === 'book' && searchParams.get('embed') === '1';
  const embedThemeParam = searchParams.get('theme');
  const activeDark = isEmbedMode && (embedThemeParam === 'dark' || embedThemeParam === 'light')
    ? embedThemeParam === 'dark'
    : dark;

  const navigate = useCallback((to: string, replace = false) => {
    const url = new URL(to, window.location.origin);
    if (replace) {
      window.history.replaceState({}, '', url.pathname + url.search);
    } else {
      window.history.pushState({}, '', url.pathname + url.search);
    }
    setPathname(url.pathname);
    setSearch(url.search);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Auth guard: redirect unauthenticated visitors from protected routes to /login?next=...
  useEffect(() => {
    if (PROTECTED_ROUTES.has(route) && !authUser) {
      navigate(`/login?next=${encodeURIComponent(pathname + search)}`, true);
    }
  }, [route, authUser, pathname, search, navigate]);

  // Redirect signed-in users away from /login based on their resolved role
  useEffect(() => {
    if (route === 'login' && authUser) {
      const next = new URLSearchParams(search).get('next');
      const isSuper = activeRole === 'super_admin' || memberships.some((m) => m.role === 'super_admin' && m.status === 'active');
      let target = isSuper ? '/platform-admin' : '/dashboard';
      if (next && next.startsWith('/') && !next.startsWith('//')) {
        if (next.startsWith('/platform-admin') || next.startsWith('/super-admin')) {
          target = isSuper ? next : '/dashboard';
        } else if (!isSuper) {
          target = next;
        }
      }
      navigate(target, true);
    }
  }, [route, authUser, activeRole, memberships, search, navigate]);

  function toast(msg: string) {
    const id = makeId();
    setToasts((prev) => [...prev, { id, msg }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }

  function handleCopy(text: string, message: string) {
    const ok = copyText(text);
    toast(ok ? message : 'Press Ctrl/Cmd+C to copy');
  }

  function requireSignIn(message: string): boolean {
    if (!authUser) {
      toast(message);
      navigate(`/login?next=${encodeURIComponent(pathname + search)}`);
      return false;
    }
    return true;
  }

  async function refreshBootstrap(hostSlug?: string, isManualRefresh = false) {
    if (isManualRefresh) setRefreshing(true);
    setBootError(null);
    try {
      const data = await api.bootstrap(hostSlug);
      if (data.eventTypes) setEventTypes(data.eventTypes);
      if (data.bookings) setBookings(data.bookings);
      if (data.settingsPayload) {
        setSettings(data.settingsPayload.settings);
        setHours(data.settingsPayload.hours);
        setBlocked(data.settingsPayload.blocked);
        setTimezone(data.settingsPayload.timezone);
      }
      setLiveProviders(data.liveProviders || {});
      setStorageMode(data.storageMode || 'memory');
      if (data.tenant && !activeTenant) setActiveTenant(data.tenant);
      if (typeof data.setupRequired === 'boolean') setSetupRequired(data.setupRequired);
      if (data.smtpStatus) setSmtpStatus(data.smtpStatus);
      if (data.platformSettings) setPlatformSettings(data.platformSettings);
      if (typeof data.unreadNotifications === 'number') {
        setUnreadNotifications(data.unreadNotifications);
      }
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load workspace data.';
      setBootError(msg);
      if (isManualRefresh) toast(msg);
      return null;
    } finally {
      setBootLoading(false);
      if (isManualRefresh) setRefreshing(false);
    }
  }

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setAuthUser(null);
      setActiveRole(null);
      setMemberships([]);
      setUnreadNotifications(0);
      toast('Your session expired. Please sign in again.');
      navigate('/login', true);
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate]);

  useEffect(() => {
    try {
      localStorage.setItem('meetle-theme', dark ? 'dark' : 'light');
    } catch {
      // Ignore storage restrictions
    }
  }, [dark]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hostSlug = params.get('host') || undefined;
    const eventSlug = params.get('event');

    void (async () => {
      const data = await refreshBootstrap(hostSlug);
      if (eventSlug && data?.eventTypes?.length) {
        const matched = data.eventTypes.find((e) => e.slug === eventSlug && e.active);
        if (matched) {
          setSelectedEvent(matched);
          setStep('calendar');
        }
      }
    })();
  }, []);

  async function handleAuthenticated(session: AuthSessionResponse) {
    const params = new URLSearchParams(search);
    const next = params.get('next');
    const isSuper = Boolean(
      session.isPlatformAdmin ||
      session.activeRole === 'super_admin' ||
      session.memberships.some((m) => m.role === 'super_admin' && m.status === 'active'),
    );
    let target: string = session.defaultRoute || (isSuper ? '/platform-admin' : '/dashboard');
    if (next && next.startsWith('/') && !next.startsWith('//')) {
      if (next.startsWith('/platform-admin') || next.startsWith('/super-admin')) {
        target = isSuper ? next : '/dashboard';
      } else if (!isSuper) {
        target = next;
      }
    }

    setAuthToken(session.token);
    setAuthUser(session.user);
    setActiveTenant(session.activeTenant);
    setActiveRole(session.activeRole);
    setMemberships(session.memberships);
    setSetupRequired(false);
    await refreshBootstrap();
    navigate(target, true);
    toast(
      isSuper
        ? `Signed in to Control Plane · ${session.user.name.split(' ')[0]}`
        : `Welcome, ${session.user.name.split(' ')[0]} (${ROLE_META[session.activeRole].label})`,
    );
  }

  async function handleSwitchTenant(tenantId: string) {
    try {
      const session = await api.switchTenant(tenantId);
      setAuthToken(session.token);
      setActiveTenant(session.activeTenant);
      setActiveRole(session.activeRole);
      setMemberships(session.memberships);
      setStep('events');
      setSelectedEvent(null);
      await refreshBootstrap();
      toast(`Switched to ${session.activeTenant.name}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not switch workspace');
    }
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    setAuthUser(null);
    setActiveRole(null);
    setMemberships([]);
    setUnreadNotifications(0);
    setStep('events');
    navigate('/');
    await refreshBootstrap();
    toast('Signed out');
  }

  async function handleToggleUserMfa(enabled: boolean) {
    try {
      const res = await api.setMfa(enabled);
      setAuthUser(res.user);
      toast(enabled ? 'Email OTP 2FA enabled' : 'Email OTP 2FA disabled');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update 2FA');
    }
  }

  async function saveSettingsPayload(
    nextSettings = settings,
    nextHours = hours,
    nextBlocked = blocked,
    nextTz = timezone,
    toastMessage?: string,
  ) {
    if (!requireSignIn('Sign in to save workspace changes')) return;
    setSavingSettings(true);
    try {
      const saved = await api.saveSettings({
        settings: nextSettings,
        hours: nextHours,
        blocked: nextBlocked,
        timezone: nextTz,
      });
      setSettings(saved.settings);
      setHours(saved.hours);
      setBlocked(saved.blocked);
      setTimezone(saved.timezone);
      if (toastMessage) toast(toastMessage);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save settings');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveEventType(ev: EventType) {
    if (!requireSignIn('Sign in to create or edit event types')) return;
    const exists = eventTypes.some((item) => item.id === ev.id);
    setModalOpen(false);
    try {
      const saved = exists ? await api.updateEventType(ev) : await api.createEventType(ev);
      setEventTypes((prev) =>
        exists ? prev.map((item) => (item.id === ev.id ? saved : item)) : [...prev, saved],
      );
      toast(exists ? 'Event type updated' : 'Event type created');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Permission denied');
    }
  }

  async function handleDeleteEventType(ev: EventType) {
    if (!requireSignIn('Sign in to delete event types')) return;
    setModalOpen(false);
    try {
      await api.deleteEventType(ev.id);
      setEventTypes((prev) => prev.filter((item) => item.id !== ev.id));
      toast('Event type deleted');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Permission denied');
    }
  }

  async function handleToggleEventActive(ev: EventType, active: boolean) {
    if (!requireSignIn('Sign in to pause or resume event types')) return;
    const updated = { ...ev, active };
    try {
      await api.updateEventType(updated);
      setEventTypes((prev) => prev.map((item) => (item.id === ev.id ? updated : item)));
      toast(active ? `${ev.title} is live` : `${ev.title} paused`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Permission denied');
    }
  }

  async function handleCreateBooking(payload: {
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
  }) {
    const id = `bk-${makeId()}`;
    const booking = await api.createBooking({
      id,
      hostSlug: activeTenant?.slug,
      eventId: payload.event.id,
      eventTitle: payload.event.title,
      duration: payload.event.duration,
      color: payload.event.color,
      location: payload.platform,
      date: payload.date,
      time: payload.time,
      name: payload.name,
      email: payload.email,
      phone: payload.phone || undefined,
      company: payload.company,
      notes: payload.notes,
      guests: payload.guests,
      timezone,
    });
    setBookings((prev) =>
      [...prev, booking].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    );
    if (authUser) {
      setUnreadNotifications((n) => n + 1);
    }
    setConfirmedBooking(booking);
    setStep('success');
    toast(`Booked on ${getPlatformMeta(payload.platform).shortLabel}`);
  }

  function handleStartReschedule(booking: Booking) {
    if (!requireSignIn('Sign in to reschedule bookings')) return;
    const matched = eventTypes.find((e) => e.id === booking.eventId);
    const fallbackEvent: EventType = matched ?? {
      id: booking.eventId,
      title: booking.eventTitle,
      duration: booking.duration,
      description: '',
      location: booking.location,
      allowedPlatforms: [booking.location, 'ms_teams', 'zoom', 'google_meet'],
      color: booking.color,
      price: 'Free',
      active: true,
      slug: toSlug(booking.eventTitle),
      question: '',
    };
    setReschedulingBooking(booking);
    setSelectedEvent(fallbackEvent);
    setStep('calendar');
    navigate('/book');
    toast('Pick a new date, time, or platform');
  }

  async function handleConfirmReschedule(date: string, time: string, platform: PlatformId) {
    if (!reschedulingBooking) return;
    try {
      const updated = await api.updateBooking(reschedulingBooking.id, {
        date,
        time,
        location: platform,
      });
      setBookings((prev) =>
        prev
          .map((item) => (item.id === updated.id ? updated : item))
          .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
      );
      setConfirmedBooking(updated);
      setReschedulingBooking(null);
      setStep('success');
      toast('Booking rescheduled');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not reschedule booking');
    }
  }

  async function handleCancelBooking(booking: Booking) {
    if (!requireSignIn('Sign in to cancel bookings')) return;
    try {
      await api.deleteBooking(booking.id);
      setBookings((prev) => prev.filter((item) => item.id !== booking.id));
      if (confirmedBooking?.id === booking.id) {
        setConfirmedBooking(null);
        setStep('events');
      }
      toast('Booking cancelled');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not cancel booking');
    }
  }

  const toastPortal = (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex w-full max-w-sm -translate-x-1/2 flex-col items-center gap-2 px-4">
      {toasts.map((item) => (
        <div
          key={item.id}
          className="toast-in flex items-center gap-2 rounded-full bg-[var(--ink)] px-4 py-2.5 text-sm font-bold text-[var(--bg)] shadow-xl"
        >
          <Check size={15} className="shrink-0 text-[var(--accent)]" />
          {item.msg}
        </div>
      ))}
    </div>
  );

  // Route: / (Marketing Landing Page)
  if (route === 'landing') {
    return (
      <div data-theme={dark ? 'dark' : 'light'}>
        <LandingPage
          isAuthenticated={Boolean(authUser)}
          setupRequired={setupRequired}
          dark={dark}
          onToggleDark={() => setDark((prev) => !prev)}
          onNavigate={navigate}
        />
        {toastPortal}
      </div>
    );
  }

  // Route: /login (Dedicated Auth / Setup / Email OTP page)
  if (route === 'login') {
    const params = new URLSearchParams(search);
    const inviteToken = params.get('invite');
    const nextPath = params.get('next');
    const redirectReason =
      nextPath && nextPath !== '/dashboard'
        ? `Sign in to continue to ${nextPath}.`
        : nextPath === '/dashboard'
          ? 'Please sign in to access your dashboard.'
          : null;

    return (
      <div data-theme={dark ? 'dark' : 'light'}>
        <LoginPage
          setupRequired={setupRequired}
          smtpStatus={smtpStatus}
          inviteToken={inviteToken}
          redirectReason={redirectReason}
          platformSettings={platformSettings}
          onNavigate={navigate}
          onAuthenticated={(session) => void handleAuthenticated(session)}
        />
        {toastPortal}
      </div>
    );
  }

  // Authenticated workspace routes (/dashboard, /availability, /profile, /settings, /notifications, /admin) + public /book
  const upcomingCount = bookings.filter((b) => b.date >= toDateKey(new Date())).length;
  const isWorkspaceShell = Boolean(!isEmbedMode && authUser && activeTenant && activeRole);
  const canManageEvents = hasPermission(activeRole, 'event_types:write_own') || hasPermission(activeRole, 'event_types:write_all');

  const routeLabel: Record<AppRoute, string> = {
    landing: 'Home',
    login: 'Sign in',
    book: 'Booking Page',
    dashboard: 'Dashboard',
    projects: 'Projects',
    leads: 'Leads',
    email: 'Email',
    assistant: 'AI & MCP',
    availability: 'Availability',
    profile: 'Profile',
    settings: 'Settings',
    notifications: 'Alerts',
    admin: 'Admin',
    platform_admin: 'Platform Admin',
  };

  const navItems: Array<{ key: AppRoute; path: string; label: string; Icon: typeof Calendar; badge?: number }> = [
    { key: 'dashboard', path: '/dashboard', label: 'Dashboard', Icon: LayoutList, badge: upcomingCount || undefined },
    { key: 'projects', path: '/projects', label: 'Projects', Icon: Kanban },
    { key: 'leads', path: '/leads', label: 'Leads', Icon: Target },
    { key: 'email', path: '/email', label: 'Email', Icon: Mail },
    { key: 'assistant', path: '/assistant', label: 'AI & MCP', Icon: Bot },
    { key: 'book', path: '/book', label: 'Book Page', Icon: Calendar },
    { key: 'availability', path: '/availability', label: 'Availability', Icon: Clock },
    { key: 'notifications', path: '/notifications', label: 'Alerts', Icon: Bell, badge: unreadNotifications || undefined },
    ...(hasPermission(activeRole, 'settings:manage')
      ? [{ key: 'settings' as AppRoute, path: '/settings', label: 'Settings', Icon: SettingsIcon }]
      : []),
    ...(activeRole === 'super_admin'
      ? [{ key: 'platform_admin' as AppRoute, path: '/platform-admin', label: 'Platform Admin', Icon: Activity }]
      : []),
    { key: 'admin', path: '/admin', label: 'Admin', Icon: Shield },
    { key: 'profile', path: '/profile', label: 'Profile', Icon: User },
  ];

  const mainContent = bootLoading && route === 'book' ? (
    <div className="flex min-h-[50vh] items-center justify-center">
      <MeetleAnimatedLoader size={64} label="Loading booking page…" />
    </div>
  ) : bootError && (route === 'dashboard' || route === 'book') ? (
    <div className="mx-auto flex max-w-md flex-col items-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
      <MeetleErrorShieldSvg size={56} />
      <h2 className="mt-4 text-lg font-extrabold">Unable to connect</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">{bootError}</p>
      <button
        type="button"
        onClick={() => void refreshBootstrap(undefined, true)}
        className="mt-5 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
      >
        Retry
      </button>
    </div>
  ) : (
    <>
      {route === 'book' && (
        <BookingFlow
          step={step}
          eventTypes={eventTypes}
          bookings={bookings}
          hours={hours}
          blocked={blocked}
          timezone={timezone}
          settings={settings}
          liveProviders={liveProviders}
          selectedEvent={selectedEvent}
          reschedulingBooking={reschedulingBooking}
          confirmedBooking={confirmedBooking}
          embedMode={isEmbedMode}
          onStepChange={setStep}
          onSelectEvent={setSelectedEvent}
          onChangeTimezone={(tz) => {
            setTimezone(tz);
            if (authUser) {
              void saveSettingsPayload(settings, hours, blocked, tz, `Timezone set to ${tz}`);
            } else {
              toast(`Timezone set to ${tz}`);
            }
          }}
          onNewEvent={() => {
            if (!requireSignIn('Sign in to create event types')) return;
            setEditingEvent(null);
            setModalOpen(true);
          }}
          onEditEvent={(ev) => {
            if (!requireSignIn('Sign in to edit event types')) return;
            setEditingEvent(ev);
            setModalOpen(true);
          }}
          onToggleEventActive={(ev, active) => void handleToggleEventActive(ev, active)}
          onCreateBooking={handleCreateBooking}
          onConfirmReschedule={handleConfirmReschedule}
          onCancelBooking={(b) => void handleCancelBooking(b)}
          onStartReschedule={handleStartReschedule}
          onCopy={handleCopy}
          onShareSchedule={(event, initialTab) =>
            setShareModal({ mode: 'schedule', event: event ?? null, initialTab: initialTab || 'link' })
          }
          onShareBooking={(booking, initialTab) =>
            setShareModal({ mode: 'booking', booking, initialTab: initialTab || 'link' })
          }
          onDone={() => {
            setStep('events');
            setSelectedEvent(null);
            setReschedulingBooking(null);
          }}
          toast={toast}
        />
      )}

      {route === 'dashboard' && authUser && (
        <DashboardView
          bookings={bookings}
          eventTypes={eventTypes}
          settings={settings}
          features={platformSettings?.features}
          canManageEvents={canManageEvents}
          isRefreshing={refreshing}
          onRefresh={() => void refreshBootstrap(undefined, true)}
          onReschedule={handleStartReschedule}
          onCancel={(b) => void handleCancelBooking(b)}
          onCopy={handleCopy}
          onToast={toast}
          onNewEvent={() => {
            setEditingEvent(null);
            setModalOpen(true);
          }}
          onEditEvent={(ev) => {
            setEditingEvent(ev);
            setModalOpen(true);
          }}
          onToggleEventActive={(ev, active) => void handleToggleEventActive(ev, active)}
          onShareSchedule={(tab, event) =>
            setShareModal({ mode: 'schedule', event: event ?? null, initialTab: tab || 'link' })
          }
          onShareBooking={(booking, tab) =>
            setShareModal({ mode: 'booking', booking, initialTab: tab || 'email' })
          }
          onGoBook={() => {
            setStep('events');
            navigate('/book');
          }}
        />
      )}

      {route === 'projects' && authUser && activeRole && (
        <ProjectsView
          bookings={bookings}
          activeRole={activeRole}
          onToast={toast}
        />
      )}

      {route === 'leads' && authUser && activeRole && (
        <LeadsView
          bookings={bookings}
          activeRole={activeRole}
          onToast={toast}
        />
      )}

      {route === 'email' && authUser && activeRole && (
        <EmailPlatformView
          activeRole={activeRole}
          userEmail={authUser.email}
          onToast={toast}
        />
      )}

      {route === 'assistant' && authUser && activeRole && (
        <AssistantMcpView
          activeRole={activeRole}
          onToast={toast}
        />
      )}

      {route === 'availability' && authUser && (
        <AvailabilityView
          hours={hours}
          blocked={blocked}
          timezone={timezone}
          saving={savingSettings}
          onChangeHours={setHours}
          onChangeBlocked={setBlocked}
          onSave={() => saveSettingsPayload(settings, hours, blocked, timezone, 'Availability saved')}
          onToast={toast}
        />
      )}

      {route === 'profile' && authUser && activeRole && (
        <ProfileView
          user={authUser}
          role={activeRole}
          settings={settings}
          onProfileSaved={(updatedUser, updatedSettings) => {
            setAuthUser(updatedUser);
            if (updatedSettings) {
              setSettings(updatedSettings.settings);
              setHours(updatedSettings.hours);
              setBlocked(updatedSettings.blocked);
              setTimezone(updatedSettings.timezone);
            }
          }}
          onToggleMfa={handleToggleUserMfa}
          onOpenShare={(tab) => setShareModal({ mode: 'schedule', initialTab: tab })}
          onCopy={handleCopy}
          onToast={toast}
        />
      )}

      {route === 'settings' && authUser && (
        <SettingsView
          settings={settings}
          eventTypes={eventTypes}
          bookings={bookings}
          hours={hours}
          blocked={blocked}
          timezone={timezone}
          liveProviders={liveProviders}
          storageMode={storageMode}
          features={platformSettings?.features}
          saving={savingSettings}
          onChangeSettings={setSettings}
          onSave={() => saveSettingsPayload(settings, hours, blocked, timezone, 'Settings saved')}
          onCopy={handleCopy}
          onOpenShare={(tab) => setShareModal({ mode: 'schedule', initialTab: tab })}
          onToast={toast}
        />
      )}

      {route === 'notifications' && authUser && (
        <NotificationsView
          onUnreadChange={setUnreadNotifications}
          onToast={toast}
        />
      )}

      {route === 'admin' && authUser && activeTenant && activeRole && (
        <AdminConsole
          activeTenant={activeTenant}
          activeRole={activeRole}
          userEmail={authUser.email}
          mfaEnabled={authUser.mfaEnabled}
          onToggleUserMfa={handleToggleUserMfa}
          onTenantUpdated={(tenant) => {
            setActiveTenant(tenant);
            setMemberships((prev) =>
              prev.map((m) => (m.tenant.id === tenant.id ? { ...m, tenant } : m)),
            );
          }}
          onSwitchTenant={handleSwitchTenant}
          onCopy={handleCopy}
          onToast={toast}
        />
      )}

      {route === 'platform_admin' && authUser && activeTenant && (
        activeRole === 'super_admin' ? (
          <PlatformAdminView
            currentUserId={authUser.id}
            activeTenantId={activeTenant.id}
            activeTab={parsePlatformTab(pathname)}
            onTabChange={(nextTab) => navigate(platformTabPath(nextTab))}
            onSwitchTenant={async (tenantId) => {
              await handleSwitchTenant(tenantId);
              navigate('/dashboard');
            }}
            onConfigUpdated={(cfg: PlatformConfig) => {
              setPlatformSettings({
                platformName: cfg.platformName,
                supportEmail: cfg.supportEmail,
                maintenanceMode: cfg.maintenanceMode,
                maintenanceMessage: cfg.maintenanceMessage,
                allowPublicSignup: cfg.allowPublicSignup,
                features: { ...cfg.features },
              });
            }}
            onToast={toast}
          />
        ) : (
          <div className="mx-auto flex max-w-md flex-col items-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
            <MeetleErrorShieldSvg size={56} />
            <h2 className="mt-4 text-lg font-extrabold">Super Admin access required</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              The Platform Control Plane is restricted to Super Administrators with global privileges.
            </p>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="mt-5 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
            >
              Back to Dashboard
            </button>
          </div>
        )
      )}
    </>
  );

  const isDedicatedPlatformShell = Boolean(
    route === 'platform_admin' && authUser && activeTenant && activeRole === 'super_admin',
  );
  const activePlatformTab = parsePlatformTab(pathname);
  const platformNavItems: Array<{ key: PlatformTab; label: string; Icon: typeof Activity }> = [
    { key: 'overview', label: 'Topology & Overview', Icon: GitBranch },
    { key: 'users', label: 'Users & Admins', Icon: Users },
    { key: 'tenants', label: 'Workspaces', Icon: Building2 },
    { key: 'health', label: 'Health & Flows', Icon: Activity },
    { key: 'bindings', label: 'Bindings', Icon: PlugZap },
    { key: 'settings', label: 'Settings', Icon: Sliders },
    { key: 'audit', label: 'Global Audit', Icon: Shield },
  ];

  // Dedicated Super Admin / Platform Control Plane Shell
  if (isDedicatedPlatformShell && authUser && activeTenant && activeRole) {
    return (
      <div
        data-theme={activeDark ? 'dark' : 'light'}
        className="min-h-screen overflow-x-clip bg-[var(--bg)] text-[var(--ink)] transition-colors"
      >
        <div className="flex min-h-screen flex-col lg:flex-row">
          <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--line)] bg-[var(--surface)] lg:flex">
            <div className="flex h-16 items-center justify-between border-b border-[var(--line)] px-5">
              <a
                href="/platform-admin"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/platform-admin');
                }}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-base font-extrabold tracking-[0.14em] text-[var(--ink)]"
              >
                <MeetleLogoMark size={24} />
                <span>{platformSettings?.platformName || 'MEETLE'}</span>
              </a>
            </div>
            <div className="border-b border-[var(--line)] px-4 py-3">
              <div className="flex items-center gap-2 rounded-xl bg-[#7c3aed]/10 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-[#7c3aed]">
                <Shield size={13} className="shrink-0" />
                Platform Control Plane
              </div>
            </div>
            <nav className="flex-1 space-y-1 p-3" aria-label="Platform Admin navigation">
              {platformNavItems.map(({ key, label, Icon }) => {
                const active = activePlatformTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => navigate(platformTabPath(key))}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-[#7c3aed]/12 text-[#7c3aed]'
                        : 'text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Icon size={17} />
                    {label}
                  </button>
                );
              })}
            </nav>
            <div className="space-y-3 border-t border-[var(--line)] p-4">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs font-semibold transition hover:border-[var(--accent)]"
              >
                <ArrowLeftRight size={13} /> Open Workspace View
              </button>
              <div className="flex items-center gap-2.5 px-1">
                <Avatar src={authUser.avatarUrl} name={authUser.name} initials={authUser.initials} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold">{authUser.name}</p>
                  <p className="truncate text-[11px] text-[#7c3aed] font-semibold">Super Admin</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDark((prev) => !prev)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold transition hover:border-[#7c3aed]"
                >
                  {dark ? <Sun size={13} /> : <Moon size={13} />}
                  {dark ? 'Light' : 'Dark'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold transition hover:border-[var(--danger)] hover:text-[var(--danger)]"
                >
                  <LogOut size={13} /> Sign out
                </button>
              </div>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)] lg:hidden">
              <div className="flex h-14 items-center justify-between gap-2 px-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-2">
                  <MeetleLogoMark size={22} />
                  <span className="truncate text-sm font-extrabold tracking-tight">Control Plane</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigate('/dashboard')}
                    aria-label="Open Workspace View"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 text-[11px] font-semibold"
                  >
                    <ArrowLeftRight size={13} /> Workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => setDark((prev) => !prev)}
                    aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)]"
                  >
                    {dark ? <Sun size={14} /> : <Moon size={14} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    aria-label="Sign out"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--muted)] hover:text-[var(--danger)]"
                  >
                    <LogOut size={14} />
                  </button>
                </div>
              </div>
              <nav className="flex gap-1 overflow-x-auto border-t border-[var(--line)] bg-[var(--bg)] px-3 py-2 sm:px-6" aria-label="Mobile Platform Admin navigation">
                {platformNavItems.map(({ key, label, Icon }) => {
                  const active = activePlatformTab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => navigate(platformTabPath(key))}
                      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        active ? 'bg-[#7c3aed] text-white' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon size={13} />
                      {label}
                    </button>
                  );
                })}
              </nav>
            </header>

            <header className="hidden h-16 items-center justify-between gap-4 border-b border-[var(--line)] bg-[var(--bg)] px-8 lg:flex">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-semibold text-[#7c3aed]">Control Plane</span>
                <span aria-hidden="true" className="text-[var(--line)]">/</span>
                <span className="font-bold text-[var(--ink)]">
                  {platformNavItems.find((i) => i.key === activePlatformTab)?.label || 'Overview'}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <span>Signed in as</span>
                <span className="font-bold text-[var(--ink)]">{authUser.email}</span>
              </div>
            </header>

            <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 pb-16 pt-6 sm:px-6 lg:px-8 lg:pt-8">
              {mainContent}
            </main>
          </div>
        </div>
        {toastPortal}
      </div>
    );
  }

  return (
    <div
      data-theme={activeDark ? 'dark' : 'light'}
      className="min-h-screen overflow-x-clip bg-[var(--bg)] text-[var(--ink)] transition-colors"
    >
      {isWorkspaceShell && authUser && activeTenant && activeRole ? (
        <div className="flex min-h-screen flex-col lg:flex-row">
          {/* Desktop in-flow Sidebar (never overlays content) */}
          <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--line)] bg-[var(--surface)] lg:flex">
            <div className="flex h-16 items-center gap-2 border-b border-[var(--line)] px-5">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/');
                }}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-lg font-extrabold tracking-[0.16em] text-[var(--ink)]"
              >
                <MeetleLogoMark size={24} />
                MEETLE
              </a>
            </div>

            <div className="border-b border-[var(--line)] px-4 py-3">
              <div className="flex items-center gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-xs font-semibold">
                <Building2 size={14} className="shrink-0 text-[var(--accent)]" />
                {memberships.length > 1 ? (
                  <select
                    aria-label="Switch workspace"
                    value={activeTenant.id}
                    onChange={(e) => void handleSwitchTenant(e.target.value)}
                    className="min-w-0 flex-1 truncate bg-transparent font-semibold outline-none"
                  >
                    {memberships.map((m) => (
                      <option key={m.tenant.id} value={m.tenant.id}>
                        {m.tenant.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="truncate">{activeTenant.name}</span>
                )}
              </div>
            </div>

            <nav className="flex-1 space-y-1 p-3" aria-label="Workspace navigation">
              {navItems.map(({ key, path, label, Icon, badge }) => {
                const active = route === key;
                const isPlatform = key === 'platform_admin';
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => navigate(path)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${
                      active
                        ? isPlatform
                          ? 'bg-[#7c3aed]/12 text-[#7c3aed]'
                          : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon size={17} />
                      {label}
                    </span>
                    {badge !== undefined && badge > 0 && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                            : 'bg-[var(--surface2)] text-[var(--ink)]'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="space-y-3 border-t border-[var(--line)] p-4">
              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition hover:bg-[var(--surface2)]"
              >
                <Avatar
                  src={authUser.avatarUrl}
                  name={authUser.name}
                  initials={authUser.initials}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold">{authUser.name}</p>
                  <p className="truncate text-[11px] text-[var(--muted)]">
                    {ROLE_META[activeRole].label}
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDark((prev) => !prev)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold transition hover:border-[var(--accent)]"
                >
                  {dark ? <Sun size={13} /> : <Moon size={13} />}
                  {dark ? 'Light' : 'Dark'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold transition hover:border-[var(--danger)] hover:text-[var(--danger)]"
                >
                  <LogOut size={13} />
                  Sign out
                </button>
              </div>
            </div>
          </aside>

          {/* Main Workspace Column */}
          <div className="flex min-w-0 flex-1 flex-col">
            {/* Solid sticky header for Mobile & Tablet (<lg) — zero overlays */}
            <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)] lg:hidden">
              <div className="flex h-14 items-center justify-between gap-2 px-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-2.5">
                  <a
                    href="/"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/');
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-extrabold tracking-[0.14em] text-[var(--ink)]"
                  >
                    <MeetleLogoMark size={22} />
                    <span className="hidden sm:inline">MEETLE</span>
                  </a>
                  <span aria-hidden="true" className="text-[var(--line)]">/</span>
                  <span className="truncate text-xs font-semibold text-[var(--muted)]">
                    {activeTenant.name}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShareModal({ mode: 'schedule', initialTab: 'link' })}
                    aria-label="Share booking link"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)]"
                  >
                    <Share2 size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDark((prev) => !prev)}
                    aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)]"
                  >
                    {dark ? <Sun size={15} /> : <Moon size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/profile')}
                    aria-label="Open profile"
                    className="shrink-0 rounded-full"
                  >
                    <Avatar
                      src={authUser.avatarUrl}
                      name={authUser.name}
                      initials={authUser.initials}
                      size="xs"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    aria-label="Sign out"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                  >
                    <LogOut size={15} />
                  </button>
                </div>
              </div>

              <nav
                className="flex gap-1 overflow-x-auto border-t border-[var(--line)] bg-[var(--bg)] px-3 py-2 sm:px-6"
                aria-label="Mobile navigation"
              >
                {navItems.map(({ key, path, label, Icon, badge }) => {
                  const active = route === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => navigate(path)}
                      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? key === 'platform_admin'
                            ? 'bg-[#7c3aed] text-white'
                            : 'bg-[var(--ink)] text-[var(--bg)]'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon size={13} />
                      {label}
                      {badge !== undefined && badge > 0 ? ` (${badge})` : ''}
                    </button>
                  );
                })}
              </nav>
            </header>

            {/* Desktop slim top bar (clean 2-zone header) */}
            <header className="hidden h-16 items-center justify-between gap-4 border-b border-[var(--line)] bg-[var(--bg)] px-8 lg:flex">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium text-[var(--muted)]">{activeTenant.name}</span>
                <span aria-hidden="true" className="text-[var(--line)]">/</span>
                <span className="font-bold text-[var(--ink)]">{routeLabel[route]}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShareModal({ mode: 'schedule', initialTab: 'link' })}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold transition hover:border-[var(--accent)]"
                >
                  <Share2 size={13} /> Share link
                </button>
                {canManageEvents && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEvent(null);
                      setModalOpen(true);
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
                  >
                    <Plus size={14} /> New event
                  </button>
                )}
              </div>
            </header>

            <main className={`mx-auto w-full min-w-0 flex-1 px-4 pb-16 pt-6 sm:px-6 lg:px-8 lg:pt-8 ${route === 'projects' || route === 'leads' || route === 'email' ? 'max-w-[1440px]' : 'max-w-6xl'}`}>
              {platformSettings?.maintenanceMode && (
                <div className="mb-5 rounded-xl border border-[#c99a2e]/40 bg-[#c99a2e]/10 px-4 py-3 text-xs font-semibold text-[#9a7215]">
                  {platformSettings.maintenanceMessage || 'Scheduled platform maintenance is in progress.'}
                </div>
              )}
              {mainContent}
            </main>
          </div>
        </div>
      ) : (
        <>
          {/* Clean 3-Zone Header for public /book (hidden in iframe embed mode) */}
          {!isEmbedMode && (
            <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--bg)]">
              <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/');
                  }}
                  className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-lg font-extrabold tracking-[0.16em] text-[var(--ink)]"
                >
                  <MeetleLogoMark size={24} />
                  MEETLE
                </a>

                <nav className="hidden items-center gap-6 text-sm font-medium text-[var(--muted)] md:flex">
                  <button
                    type="button"
                    onClick={() => navigate('/')}
                    className="shrink-0 whitespace-nowrap hover:text-[var(--ink)]"
                  >
                    Home
                  </button>
                  <span className="shrink-0 whitespace-nowrap font-semibold text-[var(--ink)] underline decoration-[var(--accent)] decoration-2 underline-offset-8">
                    Book
                  </span>
                </nav>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDark((prev) => !prev)}
                    aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)]"
                  >
                    {dark ? <Sun size={15} /> : <Moon size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="shrink-0 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90"
                  >
                    Sign In
                  </button>
                </div>
              </div>
            </header>
          )}

          <main className={`mx-auto w-full min-w-0 max-w-6xl px-4 sm:px-6 ${isEmbedMode ? 'py-6' : 'pb-20 pt-8'}`}>
            {mainContent}

            {!isEmbedMode && (
              <footer className="mt-16 flex flex-wrap items-center justify-center gap-3 text-sm text-[var(--muted)]">
                <MeetleLogoMark size={20} />
                <span className="font-extrabold tracking-[0.16em] text-[var(--ink)]">MEETLE</span>
                <span aria-hidden="true">·</span>
                <span>{settings.profile.tagline}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="hover:text-[var(--ink)] hover:underline"
                >
                  Home
                </button>
              </footer>
            )}
          </main>
        </>
      )}

      {modalOpen && (
        <EventTypeModal
          initial={editingEvent}
          handle={activeTenant?.slug || settings.profile.handle}
          onClose={() => setModalOpen(false)}
          onSave={(ev) => void handleSaveEventType(ev)}
          onDelete={editingEvent ? () => void handleDeleteEventType(editingEvent) : undefined}
        />
      )}

      {shareModal && (
        <ShareEmbedModal
          mode={shareModal.mode}
          settings={settings}
          eventTypes={eventTypes}
          selectedEvent={shareModal.event}
          booking={shareModal.booking}
          isAuthenticated={Boolean(authUser)}
          initialTab={shareModal.initialTab}
          onClose={() => setShareModal(null)}
          onCopy={handleCopy}
          onBookingUpdated={(updated) => {
            setBookings((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
            setShareModal((prev) => (prev ? { ...prev, booking: updated } : null));
          }}
          onRequireLogin={() => {
            setShareModal(null);
            requireSignIn('Sign in to send email invitations');
          }}
          onToast={toast}
        />
      )}

      {toastPortal}
    </div>
  );
}
