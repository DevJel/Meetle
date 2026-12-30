import type { PlatformId } from '../types/meetle.ts';

interface IconProps {
  size?: number;
  className?: string;
}

/**
 * Unified MEETLE geometric brand mark (24x24 grid, balanced rounding).
 * Represents a calendar frame interlocked with a one-click link spark.
 */
export function MeetleLogoMark({ size = 28, className = '' }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="2" width="28" height="28" rx="9" fill="var(--accent)" />
      <path
        d="M9.5 11.5C9.5 10.3954 10.3954 9.5 11.5 9.5H20.5C21.6046 9.5 22.5 10.3954 22.5 11.5V20.5C22.5 21.6046 21.6046 22.5 20.5 22.5H11.5C10.3954 22.5 9.5 21.6046 9.5 20.5V11.5Z"
        stroke="var(--accent-ink)"
        strokeWidth="1.8"
      />
      <path
        d="M9.5 14H22.5"
        stroke="var(--accent-ink)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M13 8V10.5M19 8V10.5"
        stroke="var(--accent-ink)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M13.5 18.2L15.4 20L19 16.5"
        stroke="var(--gold)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Uniformed 24x24 brand-inspired SVG marks for all 10 scheduling platforms.
 * Set `variant="glyph"` for inline single/brand color icons or `"tile"` for rounded icon badges.
 */
export function PlatformSvgIcon({
  platform,
  size = 18,
  variant = 'glyph',
  className = '',
}: {
  platform: PlatformId | string;
  size?: number;
  variant?: 'glyph' | 'tile';
  className?: string;
}) {
  const id = (typeof platform === 'string' ? platform : 'zoom') as PlatformId;

  const glyph = (() => {
    switch (id) {
      case 'ms_teams':
        return (
          <>
            <circle cx="17.5" cy="7.5" r="2.2" fill="currentColor" opacity="0.82" />
            <path
              d="M16 11.2h3.4c.88 0 1.6.72 1.6 1.6v3.1a2.6 2.6 0 0 1-2.6 2.6H16"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.72"
            />
            <rect x="3" y="6.5" width="11.5" height="11.5" rx="2.6" fill="currentColor" />
            <path
              d="M6.4 10.2h4.7M8.75 10.2v4.9"
              stroke="var(--platform-cutout, #FFFFFF)"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </>
        );
      case 'zoom':
        return (
          <>
            <rect x="2.8" y="6.5" width="13.2" height="11" rx="3" fill="currentColor" />
            <path
              d="M16.8 10.2l4-2.3c.65-.37 1.45.1 1.45.84v6.52c0 .74-.8 1.21-1.45.84l-4-2.3v-3.6z"
              fill="currentColor"
              opacity="0.85"
            />
            <circle cx="8.2" cy="11.5" r="1.4" fill="var(--platform-cutout, #FFFFFF)" opacity="0.9" />
          </>
        );
      case 'google_meet':
        return (
          <>
            <path
              d="M4.2 8.2A2.7 2.7 0 0 1 6.9 5.5H13l2.8 3.2v6.6L13 18.5H6.9a2.7 2.7 0 0 1-2.7-2.7V8.2z"
              fill="currentColor"
            />
            <path
              d="M15.8 9.7l4.3-2.9a1 1 0 0 1 1.55.83v8.74a1 1 0 0 1-1.55.83l-4.3-2.9V9.7z"
              fill="currentColor"
              opacity="0.72"
            />
            <rect x="7.8" y="9.8" width="4.4" height="4.4" rx="1" fill="var(--platform-cutout, #FFFFFF)" opacity="0.92" />
          </>
        );
      case 'webex':
        return (
          <>
            <path
              d="M4.6 15.2c1.1 2.2 3.1 3.3 5.1 3.3 2.7 0 4.5-2.1 4.5-6.5s1.8-6.5 4.5-6.5c1.1 0 2.1.4 2.9 1.1"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M19.4 8.8c-1.1-2.2-3.1-3.3-5.1-3.3-2.7 0-4.5 2.1-4.5 6.5S8 18.5 5.3 18.5c-1.1 0-2.1-.4-2.9-1.1"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              opacity="0.62"
            />
          </>
        );
      case 'jitsi':
        return (
          <>
            <rect x="4" y="4.5" width="16" height="15" rx="4" stroke="currentColor" strokeWidth="1.9" />
            <path
              d="M14 8.5v5.6a2.6 2.6 0 0 1-5.2 0v-.6"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <circle cx="14" cy="7.2" r="0.9" fill="currentColor" />
          </>
        );
      case 'slack':
        return (
          <>
            <path d="M9.5 4.5v15M14.5 4.5v15M4.5 9.5h15M4.5 14.5h15" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="9.5" cy="9.5" r="1.4" fill="var(--platform-cutout, #FFFFFF)" />
            <circle cx="14.5" cy="14.5" r="1.4" fill="var(--platform-cutout, #FFFFFF)" />
          </>
        );
      case 'discord':
        return (
          <>
            <path
              d="M7.2 6.8a11 11 0 0 1 9.6 0l1.9 3.6c.6 1.2.8 2.6.6 4l-.6 2.7a9.4 9.4 0 0 1-4.2 1.8l-.8-1.5a6.8 6.8 0 0 1-3.4 0l-.8 1.5a9.4 9.4 0 0 1-4.2-1.8l-.6-2.7c-.2-1.4 0-2.8.6-4l1.9-3.6z"
              fill="currentColor"
            />
            <circle cx="9.6" cy="12.8" r="1.5" fill="var(--platform-cutout, #FFFFFF)" />
            <circle cx="14.4" cy="12.8" r="1.5" fill="var(--platform-cutout, #FFFFFF)" />
          </>
        );
      case 'phone':
        return (
          <path
            d="M7.4 4.2l2.6 1c.7.27 1.1 1.02.93 1.75l-.55 2.3a1.5 1.5 0 0 1-.82.99l-1.35.65a12.5 12.5 0 0 0 5.05 5.05l.65-1.35a1.5 1.5 0 0 1 .99-.82l2.3-.55c.73-.17 1.48.23 1.75.93l1 2.6c.29.76-.05 1.62-.78 1.98l-1.6.78c-1.4.68-3.05.62-4.43-.14a21.5 21.5 0 0 1-8.57-8.57c-.76-1.38-.82-3.03-.14-4.43l.78-1.6c.36-.73 1.22-1.07 1.98-.78z"
            fill="currentColor"
          />
        );
      case 'in_person':
        return (
          <>
            <path
              d="M12 21c-4.2-3.9-7-7.4-7-10.6A7 7 0 0 1 19 10.4C19 13.6 16.2 17.1 12 21z"
              fill="currentColor"
            />
            <circle cx="12" cy="10.2" r="2.7" fill="var(--platform-cutout, #FFFFFF)" />
          </>
        );
      case 'custom':
      default:
        return (
          <path
            d="M10.4 13.6a3.6 3.6 0 0 0 5.1 0l3.2-3.2a3.6 3.6 0 1 0-5.1-5.1L12.1 6.8M13.6 10.4a3.6 3.6 0 0 0-5.1 0l-3.2 3.2a3.6 3.6 0 0 0 5.1 5.1l1.5-1.5"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
    }
  })();

  if (variant === 'tile') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className={className}
        aria-hidden="true"
      >
        <rect x="0" y="0" width="32" height="32" rx="9" fill="currentColor" />
        <g
          transform="translate(5.5 5.5) scale(0.875)"
          style={{ color: '#FFFFFF', ['--platform-cutout' as string]: 'rgba(16,22,19,0.22)' }}
        >
          {glyph}
        </g>
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {glyph}
    </svg>
  );
}

/** Uniformed Calendar provider SVG marks */
export function GoogleCalendarIcon({ size = 16, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="4" width="18" height="17" rx="3.5" fill="#4285F4" />
      <rect x="3" y="4" width="18" height="5" rx="2.5" fill="#1967D2" />
      <rect x="6" y="10" width="12" height="8" rx="1.5" fill="#FFFFFF" />
      <path d="M9 12.6h6M9 15.4h3.5" stroke="#34A853" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function OutlookIcon({ size = 16, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="8.5" y="4" width="12.5" height="16" rx="2.5" fill="#28A8EA" />
      <path d="M8.5 8.5L14.8 12.6L21 8.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="3" y="6.5" width="10.5" height="11" rx="2.2" fill="#0078D4" />
      <circle cx="8.25" cy="12" r="2.7" stroke="#FFFFFF" strokeWidth="1.8" />
    </svg>
  );
}

export function YahooIcon({ size = 16, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" fill="#6001D2" />
      <path
        d="M7.5 8.2L11 13.4V17.2M14.5 8.2L11 13.4"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16.4" cy="16.3" r="1.3" fill="#FFFFFF" />
    </svg>
  );
}

export function IcsFileIcon({ size = 16, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M6 3h8l4 4v14a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 21V4.5A1.5 1.5 0 0 1 6 3z" stroke="currentColor" strokeWidth="1.7" />
      <path d="M14 3v4h4M12 11v6M9.5 14.5L12 17l2.5-2.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Uniformed feature spot illustrations (Share, Embed, Email Invite, Profile)
 * styled with CSS theme tokens so they adapt seamlessly to light & dark modes.
 */
export function ShareSpotSvg({ size = 44, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="2" width="44" height="44" rx="14" fill="var(--accent-soft)" />
      <circle cx="32" cy="15" r="4" fill="var(--accent)" />
      <circle cx="15" cy="24" r="4" fill="var(--accent)" />
      <circle cx="32" cy="33" r="4" fill="var(--gold)" />
      <path d="M18.6 22.1L28.4 16.9M18.6 25.9L28.4 31.1" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function EmbedSpotSvg({ size = 44, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="2" width="44" height="44" rx="14" fill="var(--surface2)" stroke="var(--line)" strokeWidth="1.5" />
      <path d="M18 18L12 24L18 30" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M30 18L36 24L30 30" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M26.5 14L21.5 34" stroke="var(--gold)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function InviteSpotSvg({ size = 44, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="2" width="44" height="44" rx="14" fill="var(--accent-soft)" />
      <rect x="11" y="15" width="26" height="18" rx="4" stroke="var(--accent)" strokeWidth="2.4" />
      <path d="M12.5 17.5L24 25.5L35.5 17.5" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="35" cy="15" r="4" fill="var(--gold)" />
    </svg>
  );
}

export function ProfileSpotSvg({ size = 44, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="2" width="44" height="44" rx="14" fill="var(--surface2)" stroke="var(--line)" strokeWidth="1.5" />
      <circle cx="24" cy="19" r="6" fill="var(--accent)" />
      <path d="M13 35.5C13 29.8 17.9 26.5 24 26.5C30.1 26.5 35 29.8 35 35.5" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Animated SVG loading indicator combining a subtle orbit arc and brand mark.
 */
export function MeetleAnimatedLoader({
  size = 56,
  label = 'Loading…',
  className = '',
}: IconProps & { label?: string }) {
  return (
    <div className={`inline-flex flex-col items-center gap-3 ${className}`} role="status" aria-live="polite">
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="32" r="27" stroke="var(--line)" strokeWidth="3" />
        <circle cx="32" cy="32" r="27" stroke="var(--accent-soft)" strokeWidth="6" className="meetle-pulse-ring" />
        <path
          d="M32 5a27 27 0 0 1 24.5 15.6"
          stroke="var(--accent)"
          strokeWidth="3.2"
          strokeLinecap="round"
          className="meetle-spin-slow"
        />
        <rect x="20" y="20" width="24" height="24" rx="7" fill="var(--accent)" />
        <path
          d="M26 27h12M26 27v11h12V27"
          stroke="var(--accent-ink)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M29.2 33.4l2 2 3.8-3.8"
          stroke="var(--gold)"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {label && <span className="text-xs font-semibold text-[var(--muted)]">{label}</span>}
    </div>
  );
}

/**
 * Animated SVG success confirmation checkmark with stroke-draw reveal.
 */
export function MeetleSuccessSvg({ size = 56, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <circle cx="32" cy="32" r="28" fill="var(--accent-soft)" className="meetle-pulse-ring" />
      <circle cx="32" cy="32" r="24" fill="var(--accent)" />
      <path
        d="M21 32.5L28.5 40L43.5 24.5"
        stroke="var(--accent-ink)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="meetle-draw-check"
      />
    </svg>
  );
}

/**
 * Animated SVG empty-state illustration for calendars, meetings, and notifications.
 */
export function MeetleEmptyCalendarSvg({ size = 76, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 88 88" fill="none" className={`meetle-float ${className}`} aria-hidden="true">
      <circle cx="44" cy="46" r="34" fill="var(--accent-soft)" opacity="0.65" />
      <rect x="20" y="24" width="48" height="44" rx="10" fill="var(--surface)" stroke="var(--line)" strokeWidth="2" />
      <path d="M20 35h48" stroke="var(--line)" strokeWidth="2" />
      <path d="M32 19v9M56 19v9" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      <rect x="30" y="43" width="8" height="6" rx="2" fill="var(--surface2)" />
      <rect x="42" y="43" width="8" height="6" rx="2" fill="var(--accent-soft)" />
      <rect x="54" y="43" width="4" height="6" rx="2" fill="var(--surface2)" />
      <rect x="30" y="54" width="16" height="5" rx="2.5" fill="var(--surface2)" />
      <circle cx="62" cy="60" r="10" fill="var(--accent)" />
      <path d="M58 60h8M62 56v8" stroke="var(--accent-ink)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Clean error / retry shield SVG illustration.
 */
export function MeetleErrorShieldSvg({ size = 56, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <circle cx="32" cy="32" r="28" fill="var(--danger)" opacity="0.1" />
      <path
        d="M32 10l18 7.2V31c0 11.4-7.4 19.8-18 23.2C21.4 50.8 14 42.4 14 31V17.2L32 10z"
        fill="var(--surface)"
        stroke="var(--danger)"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M32 23v12" stroke="var(--danger)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="41.5" r="2.1" fill="var(--danger)" />
    </svg>
  );
}
