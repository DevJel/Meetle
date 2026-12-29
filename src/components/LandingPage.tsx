import { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Calendar,
  Check,
  Code2,
  Globe,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  Users,
  Video,
} from 'lucide-react';
import heroBookingShot from '../assets/images/meetle_hero_booking_1798573029069.jpg';
import dashboardShot from '../assets/images/meetle_dashboard_shot_1798573028757.jpg';
import rbacShot from '../assets/images/meetle_rbac_shot_1798573029153.jpg';
import otpShot from '../assets/images/meetle_otp_shot_1798573029589.jpg';
import { PLATFORM_LIST } from '../lib/platforms.ts';
import {
  EmbedSpotSvg,
  GoogleCalendarIcon,
  IcsFileIcon,
  InviteSpotSvg,
  MeetleLogoMark,
  OutlookIcon,
  PlatformSvgIcon,
  ProfileSpotSvg,
  ShareSpotSvg,
  YahooIcon,
} from './MeetleIcons.tsx';

interface ShowcaseSlide {
  id: 'booking' | 'dashboard' | 'teams' | 'security';
  label: string;
  title: string;
  description: string;
  image: string;
  alt: string;
  highlights: string[];
}

const SHOWCASE_SLIDES: ShowcaseSlide[] = [
  {
    id: 'booking',
    label: 'Booking Page',
    title: 'Let guests pick the time and meeting platform that fits them',
    description:
      'Share a clean personal or team booking page. Attendees view live availability in their local timezone and choose Microsoft Teams, Zoom, Google Meet, or Webex right as they confirm.',
    image: heroBookingShot,
    alt: 'MEETLE booking page showing calendar, time slots, and meeting platform options',
    highlights: [
      'Instant meeting links with join ID and passcode included',
      'Automatic timezone conversion across global guests',
      'One-click invites for Google, Outlook 365, Yahoo, and .ics',
    ],
  },
  {
    id: 'dashboard',
    label: 'Meetings Hub',
    title: 'Keep every upcoming conversation organized in one place',
    description:
      'Search and filter scheduled meetings by date or platform, join calls directly from the list, invite extra guests by email, reschedule smoothly, or download calendar invites.',
    image: dashboardShot,
    alt: 'MEETLE meetings dashboard showing upcoming schedule and quick actions',
    highlights: [
      'Filter upcoming meetings by today, this week, or platform',
      'Share guest join links and QR codes straight from any booking',
      'Automatic updates when a meeting is moved or cancelled',
    ],
  },
  {
    id: 'teams',
    label: 'Team Access',
    title: 'Separate workspaces and clear permissions for growing teams',
    description:
      'Organize departments, offices, or client accounts into dedicated workspaces with tailored roles so everyone sees and manages only what they need.',
    image: rbacShot,
    alt: 'MEETLE workspace roles and team management console',
    highlights: [
      'Dedicated workspaces for each brand, team, or client',
      'Five built-in permission levels from Owner to Viewer',
      'Email invitations tied directly to the invited teammate',
    ],
  },
  {
    id: 'security',
    label: 'Sign-In Protection',
    title: 'Verified access that keeps customer schedules private',
    description:
      'Protect bookings, contact details, and team controls with optional one-time email verification codes, attempt protection, and a clear history of workspace activity.',
    image: otpShot,
    alt: 'MEETLE one-time email verification sign-in screen',
    highlights: [
      'Short-lived single-use email verification codes',
      'Activity history for sign-ins, invites, and schedule edits',
      'Guest booking pages never expose private attendee lists',
    ],
  },
];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Set your profile & hours',
    description:
      'Upload your photo, define meeting types and durations, set working hours, buffers, and daily limits, and choose which video platforms guests can pick.',
    spot: <ProfileSpotSvg size={44} />,
  },
  {
    step: '02',
    title: 'Share, invite, or embed',
    description:
      'Send your personal link or QR code, email an invitation straight to a client, or drop an inline calendar, pop-up widget, or button onto your website.',
    spot: <ShareSpotSvg size={44} />,
  },
  {
    step: '03',
    title: 'Meet in a single click',
    description:
      'Guests book without creating an account. Everyone receives confirmation details, calendar invites, and a ready-to-join link for their chosen platform.',
    spot: <InviteSpotSvg size={44} />,
  },
];

const USE_CASES = [
  {
    title: 'Sales & Discovery',
    description:
      'Embed scheduling on landing pages and qualify prospects before the first call with custom intake questions.',
    icon: Users,
  },
  {
    title: 'Client Consulting',
    description:
      'Offer tiered session lengths, share direct join links with teams, and prevent back-to-back fatigue with buffers.',
    icon: Building2,
  },
  {
    title: 'Recruiting & Interviews',
    description:
      'Coordinate panels across timezones on Microsoft Teams or Zoom while keeping candidate notes inside your workspace.',
    icon: Video,
  },
  {
    title: 'Embedded Booking',
    description:
      'Add a native light or dark scheduler directly into marketing pages, help centers, or member portals.',
    icon: Code2,
  },
];

function ResilientImage({
  src,
  alt,
  className = '',
  fallbackTitle,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[var(--surface2)] px-6 text-center ${className}`}
      >
        <Video size={32} className="text-[var(--accent)]" />
        <p className="mt-3 text-sm font-semibold text-[var(--ink)]">{fallbackTitle}</p>
        <p className="mt-1 text-xs text-[var(--muted)]">Product preview unavailable</p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function LandingPage({
  isAuthenticated,
  dark,
  onToggleDark,
  onNavigate,
}: {
  isAuthenticated: boolean;
  setupRequired?: boolean;
  dark: boolean;
  onToggleDark: () => void;
  onNavigate: (path: string) => void;
}) {
  const [activeSlideId, setActiveSlideId] = useState<ShowcaseSlide['id']>('booking');
  const activeSlide =
    SHOWCASE_SLIDES.find((slide) => slide.id === activeSlideId) ?? SHOWCASE_SLIDES[0];

  const primaryCtaLabel = isAuthenticated ? 'Open Dashboard' : 'Sign In';
  const primaryTarget = isAuthenticated ? '/dashboard' : '/login';

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] transition-colors">
      {/* Top Bar Contract: exactly 3 zones (Wordmark | 4 links | 1 primary action) */}
      <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--bg)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-lg font-extrabold tracking-[0.16em] text-[var(--ink)]"
          >
            <MeetleLogoMark size={24} />
            MEETLE
          </a>

          <nav
            className="hidden items-center gap-7 text-sm font-medium text-[var(--muted)] md:flex"
            aria-label="Primary"
          >
            <a
              href="#features"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--ink)]"
            >
              Features
            </a>
            <a
              href="#screenshots"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--ink)]"
            >
              Product Tour
            </a>
            <a
              href="#platforms"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--ink)]"
            >
              Platforms
            </a>
            <a
              href="#security"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--ink)]"
            >
              Trust
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate(primaryTarget)}
            className="shrink-0 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90"
          >
            {primaryCtaLabel}
          </button>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-14 sm:px-6 sm:pt-20">
          <div className="mx-auto max-w-3xl text-center">
            <h1
              className="font-extrabold tracking-tight text-[var(--ink)]"
              style={{
                fontSize: 'clamp(2.4rem, 4.8vw, 4rem)',
                lineHeight: 1.07,
                textWrap: 'balance',
              }}
            >
              Scheduling built for how your team actually meets.
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[var(--muted)] sm:text-lg">
              Share one booking link, let guests choose Microsoft Teams, Zoom, Google Meet, or
              Webex, embed calendars anywhere, and keep every team workspace protected behind
              verified sign-in.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-5">
              <button
                type="button"
                onClick={() => onNavigate(primaryTarget)}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90"
              >
                {isAuthenticated ? 'Open Dashboard' : 'Get Started Free'}
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/book')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap border-b border-[var(--line)] pb-1 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                Try live booking page
              </button>
            </div>
          </div>

          {/* Dominant 16:9 Product Screenshot */}
          <div className="mt-12 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] sm:mt-14">
            <ResilientImage
              src={heroBookingShot}
              alt="MEETLE scheduling interface with calendar, time slots, and video platform options"
              fallbackTitle="MEETLE Scheduling Page"
              className="aspect-[16/9] w-full object-cover"
            />
          </div>
        </section>

        {/* Quiet Unboxed Supported Platforms Strip */}
        <section
          id="platforms"
          className="border-y border-[var(--line)] bg-[var(--surface)]/60 py-9"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <p className="text-center text-xs font-medium text-[var(--muted)]">
              Works seamlessly with ten meeting channels and major calendar apps
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-7 gap-y-3 text-sm font-semibold text-[var(--ink)]">
              {PLATFORM_LIST.map((platform) => (
                <span
                  key={platform.id}
                  className="inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <span style={{ color: platform.color }} className="inline-flex items-center">
                    <PlatformSvgIcon platform={platform.id} size={17} />
                  </span>
                  <span>{platform.label}</span>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* How It Works — 3 Clear Steps */}
        <section className="mx-auto max-w-6xl px-4 pt-20 pb-8 sm:px-6">
          <div className="max-w-2xl">
            <h2
              className="font-extrabold tracking-tight text-[var(--ink)]"
              style={{ fontSize: 'clamp(1.75rem, 3vw, 2.35rem)', textWrap: 'balance' }}
            >
              From availability to confirmed call in three steps.
            </h2>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {HOW_IT_WORKS.map((item) => (
              <article
                key={item.step}
                className="flex flex-col rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7"
              >
                <div className="flex items-center justify-between">
                  {item.spot}
                  <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
                    {item.step}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-bold tracking-tight">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                  {item.description}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Asymmetric Bento Grid — Core Capabilities */}
        <section id="features" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <h2
              className="font-extrabold tracking-tight text-[var(--ink)]"
              style={{ fontSize: 'clamp(1.75rem, 3vw, 2.4rem)', textWrap: 'balance' }}
            >
              One calm workspace for personal bookings and team scheduling.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[var(--muted)]">
              Eliminate back-and-forth emails without forcing guests to learn a new tool or create
              an account.
            </p>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-3">
            <article className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7 md:col-span-2">
              <div>
                <p className="text-xs font-medium text-[var(--muted)]">01. Multi-Platform Meetings</p>
                <h3 className="mt-2 text-xl font-bold tracking-tight">
                  Let guests choose Teams, Zoom, Meet, Webex, or phone on every call
                </h3>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--muted)]">
                  Decide which platforms you offer for each meeting type. When someone schedules,
                  they select their preferred option and immediately receive the join link, meeting
                  details, and calendar attachment—no manual follow-ups required.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap items-center gap-5 border-t border-[var(--line)] pt-4 text-xs font-semibold text-[var(--muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <GoogleCalendarIcon size={15} /> Google Calendar
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <OutlookIcon size={15} /> Outlook 365 &amp; Live
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <YahooIcon size={15} /> Yahoo Calendar
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <IcsFileIcon size={15} /> Universal .ics
                </span>
              </div>
            </article>

            <article className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7">
              <div>
                <p className="text-xs font-medium text-[var(--muted)]">02. Smart Availability</p>
                <h3 className="mt-2 text-xl font-bold tracking-tight">
                  Timezones, buffers, and daily limits handled automatically
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                  Set weekly hours, block holidays, protect focus blocks with buffer time, and cap
                  daily calls so your calendar always stays balanced.
                </p>
              </div>
              <div className="mt-6 flex items-center gap-4 text-[var(--accent)]">
                <Calendar size={20} aria-hidden="true" />
                <Globe size={20} aria-hidden="true" />
              </div>
            </article>

            <article className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7">
              <div>
                <p className="text-xs font-medium text-[var(--muted)]">03. Profiles &amp; Branding</p>
                <h3 className="mt-2 text-xl font-bold tracking-tight">
                  Personal booking pages with custom photos and bios
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                  Upload a crisp headshot, add your role and short bio, and share a memorable link
                  in light or dark themes tailored to your audience.
                </p>
              </div>
              <div className="mt-6">
                <EmbedSpotSvg size={42} />
              </div>
            </article>

            <article className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7 md:col-span-2">
              <div>
                <p className="text-xs font-medium text-[var(--muted)]">04. Sharing &amp; Website Embeds</p>
                <h3 className="mt-2 text-xl font-bold tracking-tight">
                  Send email invites, share QR codes, or embed right on your site
                </h3>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--muted)]">
                  Invite prospects directly by email, hand out scannable QR codes at events, share
                  one-click join links for existing meetings, or embed MEETLE inline, as a pop-up
                  overlay, or as a branded booking button on any website.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-t border-[var(--line)] pt-4 text-xs font-medium text-[var(--muted)]">
                <span>Inline iframe embed</span>
                <span>·</span>
                <span>Pop-up booking widget</span>
                <span>·</span>
                <span>Scannable QR codes</span>
                <span>·</span>
                <span>Direct email invitations</span>
              </div>
            </article>
          </div>
        </section>

        {/* Interactive Product Tour */}
        <section
          id="screenshots"
          className="border-y border-[var(--line)] bg-[var(--surface)]/60 py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
              <div className="max-w-xl">
                <h2
                  className="font-extrabold tracking-tight text-[var(--ink)]"
                  style={{ fontSize: 'clamp(1.75rem, 3vw, 2.4rem)', textWrap: 'balance' }}
                >
                  See MEETLE in action
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                  Explore how guests book meetings and how teams coordinate schedules, roles, and
                  sign-in protection.
                </p>
              </div>

              <div
                className="flex w-fit flex-wrap gap-1 rounded-lg bg-[var(--surface2)] p-1"
                role="tablist"
                aria-label="Product tour views"
              >
                {SHOWCASE_SLIDES.map((slide) => (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={activeSlideId === slide.id}
                    onClick={() => setActiveSlideId(slide.id)}
                    className={`shrink-0 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                      activeSlideId === slide.id
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {slide.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-8 grid items-stretch gap-8 lg:grid-cols-[1.55fr_1fr]">
              <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
                <ResilientImage
                  src={activeSlide.image}
                  alt={activeSlide.alt}
                  fallbackTitle={activeSlide.title}
                  className="h-full min-h-[260px] w-full object-cover"
                />
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7">
                <div>
                  <p className="text-xs font-medium text-[var(--accent)]">{activeSlide.label}</p>
                  <h3 className="mt-2 text-2xl font-bold tracking-tight">{activeSlide.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
                    {activeSlide.description}
                  </p>

                  <ul className="mt-6 space-y-3 text-sm text-[var(--ink)]">
                    {activeSlide.highlights.map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <Check
                          size={16}
                          className="mt-0.5 shrink-0 text-[var(--accent)]"
                          aria-hidden="true"
                        />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-8 border-t border-[var(--line)] pt-6">
                  <button
                    type="button"
                    onClick={() => onNavigate(primaryTarget)}
                    className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[var(--ink)] px-5 py-2.5 text-sm font-semibold text-[var(--bg)] transition-opacity hover:opacity-90"
                  >
                    {isAuthenticated ? 'Open Dashboard' : 'Start scheduling'}
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Use Cases */}
        <section className="mx-auto max-w-6xl px-4 pt-20 pb-8 sm:px-6">
          <div className="max-w-2xl">
            <h2
              className="font-extrabold tracking-tight text-[var(--ink)]"
              style={{ fontSize: 'clamp(1.65rem, 2.8vw, 2.2rem)', textWrap: 'balance' }}
            >
              Built for every team that runs on conversations
            </h2>
          </div>

          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {USE_CASES.map(({ title, description, icon: Icon }) => (
              <article
                key={title}
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6"
              >
                <Icon size={20} className="text-[var(--accent)]" aria-hidden="true" />
                <h3 className="mt-4 text-base font-bold tracking-tight">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{description}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Trust, Privacy & Team Security (Zero Backend Implementation Leaks) */}
        <section id="security" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <h2
              className="font-extrabold tracking-tight text-[var(--ink)]"
              style={{ fontSize: 'clamp(1.75rem, 3vw, 2.4rem)', textWrap: 'balance' }}
            >
              Privacy and control built into every workspace.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[var(--muted)]">
              Guests enjoy effortless public scheduling while your team&apos;s bookings, attendee
              contacts, profiles, and settings remain private behind verified sign-in.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <article className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
              <div className="aspect-[4/3] overflow-hidden border-b border-[var(--line)]">
                <ResilientImage
                  src={rbacShot}
                  alt="Workspace team roles and access controls"
                  fallbackTitle="Team Access Controls"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="p-6">
                <div className="flex items-center gap-2 text-[var(--accent)]">
                  <ShieldCheck size={18} aria-hidden="true" />
                  <h3 className="text-lg font-bold tracking-tight text-[var(--ink)]">
                    Isolated Workspaces &amp; Team Roles
                  </h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                  Keep every department or client cleanly separated with role-based permissions,
                  verified email invitations, and clear ownership over schedules and settings.
                </p>
              </div>
            </article>

            <article className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
              <div className="aspect-[4/3] overflow-hidden border-b border-[var(--line)]">
                <ResilientImage
                  src={otpShot}
                  alt="One-time email verification and account protection"
                  fallbackTitle="Verified Sign-In"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="p-6">
                <div className="flex items-center gap-2 text-[var(--accent)]">
                  <Lock size={18} aria-hidden="true" />
                  <h3 className="text-lg font-bold tracking-tight text-[var(--ink)]">
                    Optional Two-Step Email Verification
                  </h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                  Add an extra layer of account protection with one-time email sign-in codes,
                  workspace-wide security policies, and an organized record of important changes.
                </p>
              </div>
            </article>
          </div>

          <div className="mt-10 grid gap-5 border-t border-[var(--line)] pt-8 text-sm sm:grid-cols-3">
            <div className="flex items-start gap-3">
              <Lock size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div>
                <p className="font-semibold">Private guest data</p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                  Public booking links show open time slots only—never guest names, emails, or
                  private meeting notes.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mail size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div>
                <p className="font-semibold">Timely email updates</p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                  Automatic confirmations, invitations, reschedules, and cancellations keep every
                  participant aligned.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div>
                <p className="font-semibold">Accountable activity log</p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                  Workspace owners can review sign-ins, team invitations, and setting changes from
                  a central console.
                </p>
              </div>
            </div>
          </div>

          {/* Final Conversion Block */}
          <div className="mt-16 flex flex-col items-start justify-between gap-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8 sm:flex-row sm:items-center sm:p-10">
            <div className="max-w-xl">
              <h3 className="text-2xl font-extrabold tracking-tight">
                {isAuthenticated
                  ? 'Pick up where you left off'
                  : 'Ready to simplify every meeting?'}
              </h3>
              <p className="mt-2 text-sm text-[var(--muted)]">
                {isAuthenticated
                  ? 'Jump back into your dashboard to manage upcoming calls, share links, and update your profile.'
                  : 'Create your MEETLE profile in seconds, share your booking link, and let guests pick the platform they prefer.'}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate(primaryTarget)}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90"
              >
                {isAuthenticated ? 'Open Dashboard' : 'Get Started'}
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Product Footer */}
      <footer className="border-t border-[var(--line)] py-12">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="flex items-center gap-2.5">
                <MeetleLogoMark size={24} />
                <span className="text-base font-extrabold tracking-[0.16em] text-[var(--ink)]">
                  MEETLE
                </span>
              </div>
              <p className="mt-3 max-w-xs text-xs leading-relaxed text-[var(--muted)]">
                Simple, secure multi-platform scheduling for individuals, consultants, and growing
                teams.
              </p>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[var(--ink)]">Product</h4>
              <ul className="mt-3 space-y-2 text-xs text-[var(--muted)]">
                <li>
                  <a href="#features" className="transition-colors hover:text-[var(--ink)]">
                    Features
                  </a>
                </li>
                <li>
                  <a href="#screenshots" className="transition-colors hover:text-[var(--ink)]">
                    Product Tour
                  </a>
                </li>
                <li>
                  <a href="#platforms" className="transition-colors hover:text-[var(--ink)]">
                    Meeting Platforms
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[var(--ink)]">Access</h4>
              <ul className="mt-3 space-y-2 text-xs text-[var(--muted)]">
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('/book')}
                    className="transition-colors hover:text-[var(--ink)]"
                  >
                    Public Booking Page
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="transition-colors hover:text-[var(--ink)]"
                  >
                    Sign In
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('/signup')}
                    className="transition-colors hover:text-[var(--ink)]"
                  >
                    Create Account
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[var(--ink)]">Preferences</h4>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={onToggleDark}
                  aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)]"
                >
                  {dark ? <Sun size={13} /> : <Moon size={13} />}
                  {dark ? 'Light appearance' : 'Dark appearance'}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-6 text-xs text-[var(--muted)]">
            <span>© {new Date().getFullYear()} MEETLE. All rights reserved.</span>
            <div className="flex items-center gap-4">
              <a href="#security" className="transition-colors hover:text-[var(--ink)]">
                Privacy &amp; Security
              </a>
              <span aria-hidden="true">·</span>
              <span>Meet, in a click.</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
