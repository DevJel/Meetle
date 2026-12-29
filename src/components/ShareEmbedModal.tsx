import { useEffect, useMemo, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Link2,
  Mail,
  Send,
  X,
} from 'lucide-react';
import type { Booking, EventType, Settings } from '../types/meetle.ts';
import { api } from '../lib/api.ts';
import { formatLongDate, formatTime12h } from '../lib/dates.ts';
import { getPlatformMeta, isHttpUrl } from '../lib/platforms.ts';
import { EmbedSpotSvg, InviteSpotSvg, ShareSpotSvg } from './MeetleIcons.tsx';
import { PlatformBadge } from './PlatformBadge.tsx';

const labelClass = 'mb-1.5 block text-xs font-semibold text-[var(--muted)]';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';
const secondaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold transition-colors hover:border-[var(--accent)]';

type ShareTab = 'link' | 'email' | 'embed';
type EmbedFormat = 'iframe' | 'popup' | 'button';

export function ShareEmbedModal({
  mode,
  settings,
  eventTypes,
  selectedEvent,
  booking,
  isAuthenticated,
  initialTab = 'link',
  onClose,
  onCopy,
  onBookingUpdated,
  onRequireLogin,
  onToast,
}: {
  mode: 'schedule' | 'booking';
  settings: Settings;
  eventTypes: EventType[];
  selectedEvent?: EventType | null;
  booking?: Booking | null;
  isAuthenticated: boolean;
  initialTab?: ShareTab;
  onClose: () => void;
  onCopy: (text: string, message: string) => void;
  onBookingUpdated?: (booking: Booking) => void;
  onRequireLogin?: () => void;
  onToast: (message: string) => void;
}) {
  const [tab, setTab] = useState<ShareTab>(mode === 'booking' && initialTab === 'embed' ? 'link' : initialTab);
  const [activeEventId, setActiveEventId] = useState<string>(selectedEvent?.id || 'all');

  // Email invite state
  const [recipientsInput, setRecipientsInput] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [note, setNote] = useState('');
  const [addAsGuests, setAddAsGuests] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  // Embed customization state
  const [embedFormat, setEmbedFormat] = useState<EmbedFormat>('iframe');
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>('light');
  const [embedHeight, setEmbedHeight] = useState(720);
  const [embedButtonText, setEmbedButtonText] = useState('Book a meeting');

  // QR code data URL (client-side, zero network)
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://meetle.app';
  const handle = settings.profile.handle || 'team';

  const activeEvent = useMemo(
    () => (activeEventId === 'all' ? null : eventTypes.find((e) => e.id === activeEventId) ?? null),
    [activeEventId, eventTypes],
  );

  const shareUrl = useMemo(() => {
    if (mode === 'booking' && booking) {
      return booking.meetingLink || booking.zoomLink || booking.meetleLink || origin;
    }
    if (activeEvent) {
      return `${origin}/book?host=${encodeURIComponent(handle)}&event=${encodeURIComponent(activeEvent.slug)}`;
    }
    return `${origin}/book?host=${encodeURIComponent(handle)}`;
  }, [mode, booking, activeEvent, origin, handle]);

  const inviteText = useMemo(() => {
    if (mode === 'booking' && booking) {
      const meta = getPlatformMeta(booking.location);
      return [
        `Join meeting: ${booking.eventTitle} (${meta.label})`,
        `When: ${formatLongDate(booking.date)} at ${formatTime12h(booking.time)} (${booking.timezone})`,
        `Join link: ${shareUrl}`,
        booking.meetingId !== '—' ? `Meeting ID: ${booking.meetingId}` : null,
        booking.passcode !== '—' ? `Passcode: ${booking.passcode}` : null,
      ]
        .filter(Boolean)
        .join('\n');
    }
    return activeEvent
      ? `Schedule "${activeEvent.title}" (${activeEvent.duration} min) with ${settings.profile.name}:\n${shareUrl}`
      : `Book a time with ${settings.profile.name} on MEETLE:\n${shareUrl}`;
  }, [mode, booking, activeEvent, settings.profile.name, shareUrl]);

  const embedUrl = useMemo(() => {
    const base = activeEvent
      ? `${origin}/book?host=${encodeURIComponent(handle)}&event=${encodeURIComponent(activeEvent.slug)}`
      : `${origin}/book?host=${encodeURIComponent(handle)}`;
    return `${base}&embed=1&theme=${embedTheme}`;
  }, [origin, handle, activeEvent, embedTheme]);

  const embedSnippet = useMemo(() => {
    const safeBtnLabel = embedButtonText.replace(/[<>"]/g, '');
    if (embedFormat === 'iframe') {
      return `<iframe src="${embedUrl}" title="MEETLE Booking" width="100%" height="${embedHeight}" style="border:1px solid #e2e8e0;border-radius:16px;background:${embedTheme === 'dark' ? '#0d120f' : '#ffffff'}" loading="lazy"></iframe>`;
    }
    if (embedFormat === 'popup') {
      const safeEmbedUrl = JSON.stringify(embedUrl).replace(/"/g, '&quot;');
      return `<button type="button" onclick="(function(){var d=document.createElement('div');d.style='position:fixed;inset:0;z-index:9999;background:rgba(16,22,19,.55);display:flex;align-items:center;justify-content:center;padding:16px';d.onclick=function(e){if(e.target===d)d.remove()};var f=document.createElement('iframe');f.src=${safeEmbedUrl};f.title='MEETLE Booking';f.style='width:100%;max-width:960px;height:min(90vh,${embedHeight}px);border:0;border-radius:16px;background:${embedTheme === 'dark' ? '#0d120f' : '#ffffff'}';d.appendChild(f);document.body.appendChild(d)})()" style="background:#0c7a5c;color:#fff;border:0;border-radius:10px;padding:12px 22px;font-weight:700;cursor:pointer">${safeBtnLabel}</button>`;
    }
    return `<a href="${shareUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#0c7a5c;color:#fff;text-decoration:none;border-radius:10px;padding:12px 22px;font-weight:700;font-family:sans-serif">${safeBtnLabel}</a>`;
  }, [embedFormat, embedUrl, embedHeight, embedTheme, embedButtonText, shareUrl]);

  const mailtoHref = useMemo(() => {
    const subject =
      mode === 'booking' && booking
        ? `Join link: ${booking.eventTitle}`
        : `Schedule a meeting with ${settings.profile.name}`;
    const to = recipientsInput
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
      .join(',');
    return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
      note ? `${note}\n\n${inviteText}` : inviteText,
    )}`;
  }, [mode, booking, settings.profile.name, recipientsInput, note, inviteText]);

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(shareUrl, {
      width: 180,
      margin: 1,
      color: { dark: '#101613', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [shareUrl]);

  function parseRecipients(): string[] {
    return Array.from(
      new Set(
        recipientsInput
          .split(/[,;\s]+/)
          .map((s) => s.trim().toLowerCase())
          .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)),
      ),
    );
  }

  async function handleSendEmail(e: FormEvent) {
    e.preventDefault();
    setSendError(null);
    setSendResult(null);

    if (!isAuthenticated) {
      onRequireLogin?.();
      return;
    }

    const recipients = parseRecipients();
    if (recipients.length === 0) {
      setSendError('Enter at least one valid email address (comma-separated for multiple).');
      return;
    }

    setSending(true);
    try {
      if (mode === 'booking' && booking) {
        const res = await api.shareBookingByEmail(booking.id, {
          recipients,
          note: note.trim() || undefined,
          addAsGuests,
        });
        if (res.booking && onBookingUpdated) {
          onBookingUpdated(res.booking);
        }
        setSendResult(
          `Join link sent to ${res.sent} guest${res.sent > 1 ? 's' : ''}.`,
        );
      } else {
        const res = await api.sendScheduleInvite({
          recipients,
          recipientName: recipientName.trim() || undefined,
          eventId: activeEvent?.id,
          message: note.trim() || undefined,
          bookingUrl: shareUrl,
        });
        setSendResult(
          `Scheduling invite sent to ${res.sent} recipient${res.sent > 1 ? 's' : ''}.`,
        );
      }
      setRecipientsInput('');
      setNote('');
      onToast('Invitation email sent');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send email');
    } finally {
      setSending(false);
    }
  }

  const tabs: Array<{ id: ShareTab; label: string; icon: typeof Link2 }> = [
    { id: 'link', label: mode === 'booking' ? 'Join Link & QR' : 'Share Link & QR', icon: Link2 },
    { id: 'email', label: 'Invite via Email', icon: Mail },
    ...(mode === 'schedule' ? [{ id: 'embed' as const, label: 'Embed on Website', icon: Code2 }] : []),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'booking' ? 'Share meeting join link' : 'Share, invite, and embed'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pop max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {tab === 'embed' ? (
              <EmbedSpotSvg size={44} />
            ) : tab === 'email' ? (
              <InviteSpotSvg size={44} />
            ) : (
              <ShareSpotSvg size={44} />
            )}
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">
                {mode === 'booking'
                  ? 'Share meeting join link'
                  : 'Share, invite & embed'}
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {mode === 'booking' && booking
                  ? `${booking.eventTitle} · ${formatLongDate(booking.date)} · ${formatTime12h(booking.time)}`
                  : 'Send guests your link, invite by email, or embed on any website.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg border border-[var(--line)] p-1.5 text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="mt-5 flex flex-wrap gap-1 rounded-lg bg-[var(--surface2)] p-1">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setSendError(null);
                setSendResult(null);
              }}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                tab === id
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        {/* Event scope selector for schedule mode */}
        {mode === 'schedule' && eventTypes.length > 0 && (
          <div className="mt-4">
            <label className={labelClass} htmlFor="share-event-select">
              Link destination
            </label>
            <select
              id="share-event-select"
              value={activeEventId}
              onChange={(e) => setActiveEventId(e.target.value)}
              className={inputClass}
            >
              <option value="all">Full booking page (all active event types)</option>
              {eventTypes.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} ({ev.duration} min)
                </option>
              ))}
            </select>
          </div>
        )}

        {/* TAB 1: Share Link & QR */}
        {tab === 'link' && (
          <div className="mt-5 space-y-5">
            {mode === 'booking' && booking && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface2)]/60 p-3.5 text-xs">
                <PlatformBadge platform={booking.location} />
                <div className="flex flex-wrap gap-3 font-mono tabular-nums text-[var(--muted)]">
                  {booking.meetingId !== '—' && <span>ID: {booking.meetingId}</span>}
                  {booking.passcode !== '—' && <span>Passcode: {booking.passcode}</span>}
                </div>
              </div>
            )}

            <div>
              <label className={labelClass} htmlFor="share-direct-url">
                {mode === 'booking' ? 'Guest join URL' : 'Public scheduling URL'}
              </label>
              <div className="flex gap-2">
                <input
                  id="share-direct-url"
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.target.select()}
                  className={`${inputClass} font-mono text-xs`}
                />
                <button
                  type="button"
                  onClick={() => onCopy(shareUrl, 'Link copied')}
                  className={`${primaryBtn} shrink-0`}
                >
                  <Copy size={14} /> Copy
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
              {qrDataUrl && (
                <div className="flex flex-col items-center rounded-xl border border-[var(--line)] bg-white p-3">
                  <img
                    src={qrDataUrl}
                    alt="Scannable QR code for sharing link"
                    width={132}
                    height={132}
                    className="h-[132px] w-[132px]"
                  />
                  <span className="mt-1.5 text-[11px] font-medium text-[#66706a]">
                    Scan to open
                  </span>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className={labelClass}>Invite message preview</label>
                  <pre className="whitespace-pre-wrap rounded-xl border border-[var(--line)] bg-[var(--surface2)]/60 p-3 font-sans text-xs leading-relaxed text-[var(--ink)]">
                    {inviteText}
                  </pre>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onCopy(inviteText, 'Invite text copied')}
                    className={secondaryBtn}
                  >
                    <Copy size={13} /> Copy invite text
                  </button>
                  {isHttpUrl(shareUrl) && (
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={secondaryBtn}
                    >
                      Open link <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Invite via Email */}
        {tab === 'email' && (
          <form onSubmit={(e) => void handleSendEmail(e)} className="mt-5 space-y-4">
            {sendResult && (
              <p className="flex items-center gap-2 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--accent)]">
                <Check size={14} /> {sendResult}
              </p>
            )}
            {sendError && (
              <p className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--danger)]">
                {sendError}
              </p>
            )}

            <div>
              <label className={labelClass} htmlFor="invite-emails">
                Recipient email(s)
              </label>
              <input
                id="invite-emails"
                className={inputClass}
                value={recipientsInput}
                onChange={(e) => setRecipientsInput(e.target.value)}
                placeholder="alex@company.com, jamie@client.io"
                required
              />
              <p className="mt-1 text-[11px] text-[var(--muted)]">
                Separate multiple emails with commas or spaces (up to 10 per send).
              </p>
            </div>

            {mode === 'schedule' && (
              <div>
                <label className={labelClass} htmlFor="invite-recipient-name">
                  Recipient name (optional)
                </label>
                <input
                  id="invite-recipient-name"
                  className={inputClass}
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Alex"
                />
              </div>
            )}

            <div>
              <label className={labelClass} htmlFor="invite-note">
                Personal note (optional)
              </label>
              <textarea
                id="invite-note"
                rows={3}
                className={inputClass}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  mode === 'booking'
                    ? 'Here is our meeting link — see you soon!'
                    : 'Looking forward to connecting! Pick whichever time works best.'
                }
              />
            </div>

            {mode === 'booking' && (
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={addAsGuests}
                  onChange={(e) => setAddAsGuests(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Also add these email addresses to the booking&apos;s guest list
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <a href={mailtoHref} className={secondaryBtn}>
                <Mail size={13} /> Open in mail app
              </a>
              <button type="submit" disabled={sending} className={primaryBtn}>
                <Send size={14} />
                {sending
                  ? 'Sending…'
                  : mode === 'booking'
                    ? 'Email join link'
                    : 'Send scheduling invite'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: Website Embed */}
        {tab === 'embed' && mode === 'schedule' && (
          <div className="mt-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className={labelClass} htmlFor="embed-format">
                  Embed style
                </label>
                <select
                  id="embed-format"
                  value={embedFormat}
                  onChange={(e) => setEmbedFormat(e.target.value as EmbedFormat)}
                  className={inputClass}
                >
                  <option value="iframe">Inline iframe</option>
                  <option value="popup">Pop-up widget</option>
                  <option value="button">Booking button</option>
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="embed-theme">
                  Theme
                </label>
                <select
                  id="embed-theme"
                  value={embedTheme}
                  onChange={(e) => setEmbedTheme(e.target.value as 'light' | 'dark')}
                  className={inputClass}
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </div>
              {embedFormat === 'button' || embedFormat === 'popup' ? (
                <div>
                  <label className={labelClass} htmlFor="embed-btn-label">
                    Button label
                  </label>
                  <input
                    id="embed-btn-label"
                    value={embedButtonText}
                    onChange={(e) => setEmbedButtonText(e.target.value)}
                    className={inputClass}
                  />
                </div>
              ) : (
                <div>
                  <label className={labelClass} htmlFor="embed-height">
                    Height (px)
                  </label>
                  <input
                    id="embed-height"
                    type="number"
                    min={520}
                    max={1100}
                    step={20}
                    value={embedHeight}
                    onChange={(e) =>
                      setEmbedHeight(Math.max(520, Math.min(1100, Number(e.target.value) || 720)))
                    }
                    className={inputClass}
                  />
                </div>
              )}
            </div>

            <div>
              <label className={labelClass} htmlFor="embed-code-box">
                Copy &amp; paste into your website HTML
              </label>
              <textarea
                id="embed-code-box"
                readOnly
                rows={4}
                value={embedSnippet}
                onFocus={(e) => e.target.select()}
                className={`${inputClass} font-mono text-[11px] leading-relaxed`}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface2)]/50 p-4">
              <div>
                <p className="text-xs font-semibold">Live preview</p>
                <p className="text-[11px] text-[var(--muted)]">
                  {embedFormat === 'iframe'
                    ? 'Responsive header-free booking iframe'
                    : embedFormat === 'popup'
                      ? 'Launches an overlay scheduler on click'
                      : 'Direct branded link button'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(embedFormat === 'popup' || embedFormat === 'button') && (
                  <span className="inline-flex items-center rounded-lg bg-[#0c7a5c] px-4 py-2 text-xs font-bold text-white">
                    {embedButtonText || 'Book a meeting'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onCopy(embedSnippet, 'Embed snippet copied')}
                  className={primaryBtn}
                >
                  <Copy size={14} /> Copy snippet
                </button>
              </div>
            </div>

            {embedFormat === 'iframe' && (
              <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--bg)]">
                <iframe
                  title="MEETLE Embed Preview"
                  src={embedUrl}
                  className="h-64 w-full border-0"
                  loading="lazy"
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
