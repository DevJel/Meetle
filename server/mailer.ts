import type {
  Booking,
  EmailOutboxItem,
  EmailTemplatePreview,
  EnvLike,
  SmtpStatus,
} from '../src/types/meetle.ts';
import { getPlatformMeta, isHttpUrl } from '../src/lib/platforms.ts';
import { buildCalendarLinks } from '../src/lib/calendar.ts';

// ---------------------------------------------------------------------------
// Brand Tokens (aligned 1:1 with MEETLE web & mobile design system)
// ---------------------------------------------------------------------------
const BRAND = {
  bg: '#f4f6f2',
  surface: '#ffffff',
  surface2: '#eef2ec',
  surfaceSoft: '#f8faf7',
  ink: '#101613',
  body: '#333d37',
  muted: '#66706a',
  subtle: '#848f88',
  line: '#e2e8e0',
  accent: '#0c7a5c',
  accentDark: '#095f48',
  accentSoft: '#e2f2ea',
  gold: '#b88618',
  goldSoft: '#fbf5e4',
  goldBorder: '#ead79f',
  danger: '#c0392b',
  dangerSoft: '#fbeceb',
  dangerBorder: '#f0c7c2',
  fontSans:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  fontMono:
    "'SF Mono', Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
} as const;

// HTML-safe escaping for all transactional email templates
export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Strip CR/LF to prevent SMTP header injection
export function sanitizeHeader(raw: string, maxLen = 200): string {
  return String(raw ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

// Allow only safe 6-digit hex colors from tenant settings
export function sanitizeBrandColor(raw?: string): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim();
  }
  return BRAND.accent;
}

function safeActionUrl(raw?: string): string {
  if (raw && isHttpUrl(raw)) return raw;
  return '';
}

function formatDateReadable(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return dateStr;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatTime12h(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h = Number(m[1]);
  const min = m[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${min} ${suffix}`;
}

export function getSmtpStatus(env: EnvLike): SmtpStatus {
  const region = (typeof env.AWS_REGION === 'string' && env.AWS_REGION.trim()) || 'us-east-1';
  const host =
    (typeof env.AWS_SES_SMTP_HOST === 'string' && env.AWS_SES_SMTP_HOST.trim()) ||
    `email-smtp.${region}.amazonaws.com`;
  const port = Number(env.AWS_SES_SMTP_PORT) || 587;
  const secure = port === 465;
  const fromEmail =
    (typeof env.AWS_SES_FROM_EMAIL === 'string' && env.AWS_SES_FROM_EMAIL.trim()) ||
    'no-reply@meetle.app';
  const configured = Boolean(
    env.AWS_SES_SMTP_USER && env.AWS_SES_SMTP_PASS && env.AWS_SES_FROM_EMAIL,
  );
  return {
    configured,
    mode: configured ? 'aws_ses_smtp' : 'preview',
    host,
    port,
    secure,
    fromEmail,
    region,
  };
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
  category: EmailOutboxItem['category'];
  textPreview: string;
  icsContent?: string;
  icsMethod?: 'REQUEST' | 'CANCEL' | 'PUBLISH';
}

// ---------------------------------------------------------------------------
// Bulletproof Email UI Primitives (table-based, Outlook MSO + Gmail + Apple Mail)
// ---------------------------------------------------------------------------
type Tone = 'accent' | 'gold' | 'danger' | 'neutral';

function toneColors(tone: Tone, brandHex: string) {
  if (tone === 'danger') {
    return { fg: BRAND.danger, bg: BRAND.dangerSoft, border: BRAND.dangerBorder };
  }
  if (tone === 'gold') {
    return { fg: BRAND.gold, bg: BRAND.goldSoft, border: BRAND.goldBorder };
  }
  if (tone === 'neutral') {
    return { fg: BRAND.muted, bg: BRAND.surface2, border: BRAND.line };
  }
  return { fg: brandHex, bg: BRAND.accentSoft, border: '#cde4d8' };
}

function renderStatusBadge(label: string, tone: Tone, brandHex: string): string {
  const c = toneColors(tone, brandHex);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px 0;">
    <tr>
      <td style="background:${c.bg};border:1px solid ${c.border};border-radius:999px;padding:5px 12px;font-family:${BRAND.fontSans};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${c.fg};line-height:1;">
        ${escapeHtml(label)}
      </td>
    </tr>
  </table>`;
}

function renderPrimaryButton(label: string, href: string, brandHex: string, secondary?: { label: string; href: string }): string {
  const safeHref = safeActionUrl(href);
  if (!safeHref) return '';
  const safeLabel = escapeHtml(label);

  // Outlook MSO VML bulletproof rounded button + standard HTML table button
  const primaryBtn = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;vertical-align:middle;margin:0 10px 8px 0;">
    <tr>
      <td align="center" bgcolor="${brandHex}" style="border-radius:999px;background:${brandHex};">
        <!--[if mso]>
        <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${escapeHtml(safeHref)}" style="height:44px;v-text-anchor:middle;width:230px;" arcsize="50%" stroke="f" fillcolor="${brandHex}">
          <w:anchorlock/>
          <center style="color:#ffffff;font-family:${BRAND.fontSans};font-size:14px;font-weight:700;">${safeLabel}</center>
        </v:roundrect>
        <![endif]-->
        <!--[if !mso]><!-->
        <a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-family:${BRAND.fontSans};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;background:${brandHex};line-height:1.2;mso-hide:all;">${safeLabel}</a>
        <!--<![endif]-->
      </td>
    </tr>
  </table>`;

  const secondarySafe = secondary ? safeActionUrl(secondary.href) : '';
  const secondaryBtn = secondary && secondarySafe
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;vertical-align:middle;margin:0 0 8px 0;">
        <tr>
          <td align="center" style="border-radius:999px;border:1px solid ${BRAND.line};background:${BRAND.surface};">
            <a href="${escapeHtml(secondarySafe)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 20px;font-family:${BRAND.fontSans};font-size:13px;font-weight:700;color:${BRAND.ink};text-decoration:none;border-radius:999px;line-height:1.2;">${escapeHtml(secondary.label)}</a>
          </td>
        </tr>
      </table>`
    : '';

  return `<div style="margin:24px 0 18px 0;font-size:0;">${primaryBtn}${secondaryBtn}</div>`;
}

interface DetailRow {
  label: string;
  valueHtml: string;
  mono?: boolean;
}

function renderDetailCard(rows: DetailRow[]): string {
  const trs = rows
    .map((row, idx) => {
      const borderTop = idx === 0 ? 'border-top:0;' : `border-top:1px solid ${BRAND.line};`;
      const font = row.mono ? BRAND.fontMono : BRAND.fontSans;
      return `<tr>
        <td width="38%" valign="top" style="${borderTop}padding:11px 16px;font-family:${BRAND.fontSans};font-size:12px;font-weight:700;color:${BRAND.muted};line-height:1.45;">
          ${escapeHtml(row.label)}
        </td>
        <td width="62%" valign="top" align="right" style="${borderTop}padding:11px 16px;font-family:${font};font-size:13px;font-weight:600;color:${BRAND.ink};line-height:1.45;word-break:break-word;">
          ${row.valueHtml}
        </td>
      </tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:0;background:${BRAND.surfaceSoft};border:1px solid ${BRAND.line};border-radius:14px;margin:18px 0 0 0;overflow:hidden;">
    ${trs}
  </table>`;
}

function renderCalloutBox(title: string, bodyText: string, tone: Tone, brandHex: string): string {
  const c = toneColors(tone, brandHex);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:0;margin:18px 0 0 0;background:${c.bg};border:1px solid ${c.border};border-radius:12px;">
    <tr>
      <td style="padding:13px 16px;font-family:${BRAND.fontSans};font-size:13px;line-height:1.55;color:${BRAND.body};">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${c.fg};margin:0 0 4px 0;">${escapeHtml(title)}</div>
        ${escapeHtml(bodyText).replace(/\n/g, '<br />')}
      </td>
    </tr>
  </table>`;
}

function renderFallbackLink(url: string, label = 'Button not working? Copy and paste this link into your browser:'): string {
  const safe = safeActionUrl(url);
  if (!safe) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:14px 0 0 0;">
    <tr>
      <td style="padding:12px 14px;background:${BRAND.surfaceSoft};border:1px solid ${BRAND.line};border-radius:10px;font-family:${BRAND.fontSans};font-size:11px;line-height:1.5;color:${BRAND.muted};word-break:break-all;">
        <div style="font-weight:700;margin:0 0 3px 0;color:${BRAND.subtle};">${escapeHtml(label)}</div>
        <a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" style="color:${BRAND.accent};text-decoration:underline;font-family:${BRAND.fontMono};font-size:11px;">${escapeHtml(safe)}</a>
      </td>
    </tr>
  </table>`;
}

function renderPlatformPill(platformLabel: string, colorHex: string): string {
  const dotColor = /^#[0-9a-fA-F]{6}$/.test(colorHex) ? colorHex : BRAND.accent;
  return `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${BRAND.surface};border:1px solid ${BRAND.line};font-family:${BRAND.fontSans};font-size:12px;font-weight:700;color:${BRAND.ink};white-space:nowrap;">
    <span style="display:inline-block;width:7px;height:7px;border-radius:999px;background:${dotColor};margin-right:6px;vertical-align:middle;"></span>${escapeHtml(platformLabel)}
  </span>`;
}

function renderCalendarStrip(booking: Booking, hostName: string): string {
  const links = buildCalendarLinks(booking, hostName);
  const item = (label: string, href: string) =>
    `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin:0 6px 6px 0;padding:7px 12px;border-radius:8px;border:1px solid ${BRAND.line};background:${BRAND.surface};font-family:${BRAND.fontSans};font-size:12px;font-weight:700;color:${BRAND.ink};text-decoration:none;">${escapeHtml(label)}</a>`;

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:18px 0 0 0;border-top:1px solid ${BRAND.line};">
    <tr>
      <td style="padding:16px 0 0 0;">
        <div style="font-family:${BRAND.fontSans};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${BRAND.muted};margin:0 0 8px 0;">Add to calendar</div>
        ${item('Google Calendar', links.google)}
        ${item('Outlook / 365', links.outlook365)}
        ${item('Outlook.com', links.outlookLive)}
        ${item('Yahoo', links.yahoo)}
      </td>
    </tr>
  </table>`;
}

function wrapEmailLayout(params: {
  title: string;
  preheader: string;
  badgeLabel: string;
  badgeTone: Tone;
  bodyHtml: string;
  orgName: string;
  brandColor?: string;
  footerNote?: string;
  supportUrl?: string;
}): string {
  const brandHex = sanitizeBrandColor(params.brandColor);
  const year = new Date().getUTCFullYear();
  const safeOrg = escapeHtml(params.orgName || 'MEETLE Workspace');
  const safePreheader = escapeHtml(params.preheader);
  const spacer = '&nbsp;&zwnj;'.repeat(40);
  const footerNote =
    params.footerNote ||
    `Sent by ${params.orgName || 'MEETLE'}. If you weren't expecting this email, you can safely ignore it.`;
  const safeSupport = safeActionUrl(params.supportUrl);

  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(params.title)}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    body { margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: ${BRAND.bg}; }
    @media only screen and (max-width: 620px) {
      .email-shell { width: 100% !important; max-width: 100% !important; }
      .email-pad { padding: 24px 20px !important; }
      .email-header-pad { padding: 18px 20px !important; }
      .email-footer-pad { padding: 18px 20px !important; }
      .otp-code { font-size: 28px !important; letter-spacing: 0.2em !important; padding: 16px 12px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${BRAND.bg};font-family:${BRAND.fontSans};color:${BRAND.ink};">
  <!-- Hidden preheader text for inbox previews -->
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">
    ${safePreheader}${spacer}
  </div>

  <!-- Outer Canvas -->
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.bg}" style="width:100%;background-color:${BRAND.bg};">
    <tr>
      <td align="center" style="padding:32px 14px 40px 14px;">
        <!--[if mso]>
        <table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" width="600">
        <tr>
        <td>
        <![endif]-->
        <table role="presentation" class="email-shell" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto;">

          <!-- Top Brand Bar above card -->
          <tr>
            <td style="padding:0 4px 14px 4px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td valign="middle" bgcolor="${brandHex}" style="width:30px;height:30px;border-radius:9px;background:${brandHex};text-align:center;font-family:${BRAND.fontSans};font-size:15px;font-weight:900;color:#ffffff;line-height:30px;">
                          M
                        </td>
                        <td valign="middle" style="padding-left:10px;">
                          <div style="font-family:${BRAND.fontSans};font-size:14px;font-weight:900;letter-spacing:0.18em;color:${BRAND.ink};line-height:1.1;">MEETLE</div>
                          <div style="font-family:${BRAND.fontSans};font-size:11px;font-weight:600;color:${BRAND.muted};line-height:1.25;">${safeOrg}</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle" style="font-family:${BRAND.fontSans};font-size:11px;font-weight:700;letter-spacing:0.04em;color:${BRAND.subtle};">
                    Meet, in a click.
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Elevated Card -->
          <tr>
            <td style="background:${BRAND.surface};border:1px solid ${BRAND.line};border-radius:20px;overflow:hidden;">
              <!-- Accent Stripe -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td height="5" bgcolor="${brandHex}" style="height:5px;line-height:5px;font-size:5px;background:${brandHex};">&nbsp;</td>
                </tr>
              </table>

              <!-- Card Body -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td class="email-pad" style="padding:32px 34px 30px 34px;">
                    ${renderStatusBadge(params.badgeLabel, params.badgeTone, brandHex)}
                    <h1 style="margin:0 0 12px 0;font-family:${BRAND.fontSans};font-size:23px;font-weight:800;line-height:1.25;letter-spacing:-0.02em;color:${BRAND.ink};">
                      ${escapeHtml(params.title)}
                    </h1>
                    ${params.bodyHtml}
                  </td>
                </tr>
              </table>

              <!-- Card Footer -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.surfaceSoft}" style="background:${BRAND.surfaceSoft};border-top:1px solid ${BRAND.line};">
                <tr>
                  <td class="email-footer-pad" style="padding:20px 34px;font-family:${BRAND.fontSans};font-size:12px;line-height:1.6;color:${BRAND.muted};">
                    <div style="margin:0 0 6px 0;">${escapeHtml(footerNote)}</div>
                    <div style="font-size:11px;color:${BRAND.subtle};">
                      &copy; ${year} MEETLE &middot; ${safeOrg}${safeSupport ? ` &middot; <a href="${escapeHtml(safeSupport)}" style="color:${brandHex};text-decoration:none;font-weight:600;">Open Workspace</a>` : ''}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Subtle Bottom Meta -->
          <tr>
            <td align="center" style="padding:16px 12px 0 12px;font-family:${BRAND.fontSans};font-size:11px;color:${BRAND.subtle};line-height:1.5;">
              Automated transactional notification &middot; Please do not reply directly to this address.
            </td>
          </tr>
        </table>
        <!--[if mso]>
        </td>
        </tr>
        </table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// 1. One-Time Passcode / MFA / Email Verification
// ---------------------------------------------------------------------------
export function buildOtpEmail(params: {
  code: string;
  orgName: string;
  purpose: 'login' | 'mfa' | 'verify';
  expiresMinutes?: number;
  brandColor?: string;
}): RenderedEmail {
  const ttl = params.expiresMinutes ?? 10;
  const brandHex = sanitizeBrandColor(params.brandColor);
  const label =
    params.purpose === 'mfa'
      ? 'Two-factor verification code'
      : params.purpose === 'verify'
        ? 'Verify your email address'
        : 'Your one-time sign-in code';
  const badge =
    params.purpose === 'mfa'
      ? 'Two-Factor Auth'
      : params.purpose === 'verify'
        ? 'Email Verification'
        : 'One-Time Passcode';

  const cleanCode = String(params.code ?? '').trim();
  const formattedCode = /^\d{6}$/.test(cleanCode)
    ? `${cleanCode.slice(0, 3)} ${cleanCode.slice(3)}`
    : cleanCode;

  const subject = sanitizeHeader(`${cleanCode} is your ${label.toLowerCase()} — ${params.orgName}`);
  const text = [
    `${label} — ${params.orgName}`,
    '',
    `Your one-time MEETLE verification code is: ${cleanCode}`,
    '',
    `This code expires in ${ttl} minutes and can only be used once.`,
    'For your security, never share this code with anyone.',
    '',
    `If you did not request this code, you can ignore this email or update your password.`,
  ].join('\n');

  const bodyHtml = `
    <p style="margin:0 0 18px 0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      Enter the verification code below to finish signing in to <strong style="color:${BRAND.ink};">${escapeHtml(params.orgName)}</strong>.
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:6px 0 18px 0;background:${BRAND.accentSoft};border:1px solid #cde4d8;border-radius:16px;">
      <tr>
        <td align="center" class="otp-code" style="padding:24px 16px;font-family:${BRAND.fontMono};font-size:36px;font-weight:800;letter-spacing:0.22em;color:${brandHex};line-height:1.1;mso-line-height-rule:exactly;">
          ${escapeHtml(formattedCode)}
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:0 16px 16px 16px;font-family:${BRAND.fontSans};font-size:12px;font-weight:600;color:${BRAND.muted};">
          Expires in <strong style="color:${BRAND.ink};">${ttl} minutes</strong> &middot; Single use only
        </td>
      </tr>
    </table>

    ${renderCalloutBox(
      'Security reminder',
      'MEETLE staff will never ask for this code by email, phone, or chat. If you did not request it, ignore this email and consider rotating your password.',
      'gold',
      brandHex,
    )}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: label,
      preheader: `Your verification code expires in ${ttl} minutes. Do not share it with anyone.`,
      badgeLabel: badge,
      badgeTone: 'accent',
      bodyHtml,
      orgName: params.orgName,
      brandColor: brandHex,
      footerNote: `Requested for your ${params.orgName} account on MEETLE.`,
    }),
    category: 'otp',
    textPreview: `${label} (expires in ${ttl} min) — code redacted in log`,
  };
}

// ---------------------------------------------------------------------------
// 2. Booking Confirmation / Reschedule / Cancellation
// ---------------------------------------------------------------------------
export function buildBookingEmail(params: {
  kind: 'booking_confirm' | 'booking_reschedule' | 'booking_cancel';
  booking: Booking;
  hostName: string;
  orgName: string;
  brandColor?: string;
  icsContent?: string;
}): RenderedEmail {
  const { kind, booking, hostName, orgName } = params;
  const brandHex = sanitizeBrandColor(params.brandColor);
  const platform = getPlatformMeta(booking.location);
  const joinLink = booking.meetingLink || booking.zoomLink || '';
  const safeJoinUrl = safeActionUrl(joinLink);
  const isCancel = kind === 'booking_cancel';
  const verb =
    kind === 'booking_confirm'
      ? 'Confirmed'
      : kind === 'booking_reschedule'
        ? 'Rescheduled'
        : 'Cancelled';
  const badgeTone: Tone = isCancel ? 'danger' : kind === 'booking_reschedule' ? 'gold' : 'accent';
  const readableDate = formatDateReadable(booking.date);
  const readableTime = formatTime12h(booking.time);

  const subject = sanitizeHeader(
    `${verb}: ${booking.eventTitle} (${platform.shortLabel}) — ${readableDate} at ${readableTime}`,
  );
  const text = [
    `Meeting ${verb}: ${booking.eventTitle} with ${hostName}`,
    `Workspace: ${orgName}`,
    `Platform: ${platform.label}`,
    `When: ${readableDate} at ${readableTime} (${booking.timezone})`,
    `Duration: ${booking.duration} minutes`,
    `Guest: ${booking.name} (${booking.email})`,
    booking.guests.length > 0 ? `Additional guests: ${booking.guests.join(', ')}` : null,
    !isCancel && safeJoinUrl ? `Join link: ${safeJoinUrl}` : null,
    !isCancel && booking.meetingId && booking.meetingId !== '—' ? `Meeting ID: ${booking.meetingId}` : null,
    !isCancel && booking.passcode && booking.passcode !== '—' ? `Passcode: ${booking.passcode}` : null,
    booking.notes ? `\nNotes:\n${booking.notes}` : null,
    !isCancel && booking.meetleLink ? `\nManage booking: ${booking.meetleLink}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const rows: DetailRow[] = [
    { label: 'Event', valueHtml: `${escapeHtml(booking.eventTitle)} &middot; ${booking.duration} min` },
    { label: 'Platform', valueHtml: renderPlatformPill(platform.label, platform.color) },
    {
      label: 'When',
      valueHtml: `${escapeHtml(readableDate)}<br /><span style="color:${BRAND.muted};font-weight:600;">${escapeHtml(readableTime)} (${escapeHtml(booking.timezone)})</span>`,
    },
    { label: 'Host', valueHtml: escapeHtml(hostName) },
    { label: 'Guest', valueHtml: `${escapeHtml(booking.name)}<br /><span style="color:${BRAND.muted};font-weight:500;">${escapeHtml(booking.email)}</span>` },
  ];
  if (booking.guests.length > 0) {
    rows.push({
      label: 'Invited Guests',
      valueHtml: booking.guests.map((g) => escapeHtml(g)).join('<br />'),
    });
  }
  if (!isCancel && booking.meetingId && booking.meetingId !== '—') {
    rows.push({ label: 'Meeting ID', valueHtml: escapeHtml(booking.meetingId), mono: true });
  }
  if (!isCancel && booking.passcode && booking.passcode !== '—') {
    rows.push({ label: 'Passcode', valueHtml: escapeHtml(booking.passcode), mono: true });
  }

  const intro = isCancel
    ? `Your scheduled session <strong style="color:${BRAND.ink};">${escapeHtml(booking.eventTitle)}</strong> with <strong style="color:${BRAND.ink};">${escapeHtml(hostName)}</strong> has been cancelled and removed from the calendar.`
    : kind === 'booking_reschedule'
      ? `Your meeting with <strong style="color:${BRAND.ink};">${escapeHtml(hostName)}</strong> has been moved to a new date and time. Please review the updated details below.`
      : `You&apos;re all set! Your meeting with <strong style="color:${BRAND.ink};">${escapeHtml(hostName)}</strong> is confirmed on <strong style="color:${BRAND.ink};">${escapeHtml(platform.label)}</strong>.`;

  const actionsHtml = !isCancel
    ? renderPrimaryButton(
        `Join ${platform.shortLabel} Meeting`,
        safeJoinUrl,
        brandHex,
        safeActionUrl(booking.meetleLink)
          ? { label: 'Manage Booking', href: booking.meetleLink }
          : undefined,
      )
    : '';

  const notesHtml = booking.notes
    ? renderCalloutBox('Agenda / Notes', booking.notes, 'neutral', brandHex)
    : '';

  const bodyHtml = `
    <p style="margin:0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      ${intro}
    </p>
    ${renderDetailCard(rows)}
    ${notesHtml}
    ${actionsHtml}
    ${!isCancel ? renderCalendarStrip(booking, hostName) : ''}
    ${!isCancel && safeJoinUrl ? renderFallbackLink(safeJoinUrl, 'Direct meeting link:') : ''}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: `Meeting ${verb}`,
      preheader: isCancel
        ? `${booking.eventTitle} on ${readableDate} was cancelled.`
        : `${booking.eventTitle} with ${hostName} — ${readableDate} at ${readableTime} (${platform.shortLabel}).`,
      badgeLabel: isCancel ? 'Cancelled' : kind === 'booking_reschedule' ? 'Time Updated' : 'Confirmed',
      badgeTone,
      bodyHtml,
      orgName,
      brandColor: brandHex,
      supportUrl: booking.meetleLink,
      footerNote: `Calendar details sent by ${orgName} via MEETLE.`,
    }),
    category: kind,
    textPreview: `${verb} ${booking.eventTitle} on ${platform.shortLabel} (${booking.date} ${booking.time})`,
    ...(params.icsContent
      ? { icsContent: params.icsContent, icsMethod: isCancel ? 'CANCEL' : 'REQUEST' }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// 3. Upcoming Meeting Reminder (24h / 1h / custom)
// ---------------------------------------------------------------------------
export function buildBookingReminderEmail(params: {
  booking: Booking;
  hostName: string;
  orgName: string;
  timeframeLabel: string; // e.g., "in 24 hours" or "in 1 hour"
  brandColor?: string;
}): RenderedEmail {
  const { booking, hostName, orgName, timeframeLabel } = params;
  const brandHex = sanitizeBrandColor(params.brandColor);
  const platform = getPlatformMeta(booking.location);
  const joinLink = booking.meetingLink || booking.zoomLink || '';
  const safeJoinUrl = safeActionUrl(joinLink);
  const readableDate = formatDateReadable(booking.date);
  const readableTime = formatTime12h(booking.time);

  const subject = sanitizeHeader(
    `Reminder: ${booking.eventTitle} starts ${timeframeLabel} (${platform.shortLabel})`,
  );
  const text = [
    `Reminder: Your meeting starts ${timeframeLabel}.`,
    `Event: ${booking.eventTitle} with ${hostName}`,
    `Platform: ${platform.label}`,
    `When: ${readableDate} at ${readableTime} (${booking.timezone})`,
    safeJoinUrl ? `Join link: ${safeJoinUrl}` : null,
    booking.meetingId && booking.meetingId !== '—' ? `Meeting ID: ${booking.meetingId}` : null,
    booking.passcode && booking.passcode !== '—' ? `Passcode: ${booking.passcode}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const rows: DetailRow[] = [
    { label: 'Starts', valueHtml: `<strong style="color:${brandHex};">${escapeHtml(timeframeLabel)}</strong>` },
    { label: 'When', valueHtml: `${escapeHtml(readableDate)}<br /><span style="color:${BRAND.muted};font-weight:600;">${escapeHtml(readableTime)} (${escapeHtml(booking.timezone)})</span>` },
    { label: 'Platform', valueHtml: renderPlatformPill(platform.label, platform.color) },
    { label: 'Host', valueHtml: escapeHtml(hostName) },
  ];
  if (booking.meetingId && booking.meetingId !== '—') {
    rows.push({ label: 'Meeting ID', valueHtml: escapeHtml(booking.meetingId), mono: true });
  }
  if (booking.passcode && booking.passcode !== '—') {
    rows.push({ label: 'Passcode', valueHtml: escapeHtml(booking.passcode), mono: true });
  }

  const bodyHtml = `
    <p style="margin:0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      Just a friendly reminder that <strong style="color:${BRAND.ink};">${escapeHtml(booking.eventTitle)}</strong> with <strong style="color:${BRAND.ink};">${escapeHtml(hostName)}</strong> begins <strong style="color:${BRAND.ink};">${escapeHtml(timeframeLabel)}</strong>.
    </p>
    ${renderDetailCard(rows)}
    ${booking.notes ? renderCalloutBox('Agenda / Notes', booking.notes, 'neutral', brandHex) : ''}
    ${renderPrimaryButton(`Join ${platform.shortLabel} Meeting`, safeJoinUrl, brandHex)}
    ${safeJoinUrl ? renderFallbackLink(safeJoinUrl, 'Direct meeting link:') : ''}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: `Starting ${timeframeLabel}`,
      preheader: `${booking.eventTitle} with ${hostName} starts ${timeframeLabel} on ${platform.shortLabel}.`,
      badgeLabel: 'Meeting Reminder',
      badgeTone: 'gold',
      bodyHtml,
      orgName,
      brandColor: brandHex,
      supportUrl: booking.meetleLink,
    }),
    category: 'reminder',
    textPreview: `Reminder (${timeframeLabel}): ${booking.eventTitle}`,
  };
}

// ---------------------------------------------------------------------------
// 4. Team Workspace Invitation
// ---------------------------------------------------------------------------
export function buildInviteEmail(params: {
  orgName: string;
  roleLabel: string;
  invitedBy: string;
  inviteUrl: string;
  expiresInDays?: number;
  brandColor?: string;
}): RenderedEmail {
  const brandHex = sanitizeBrandColor(params.brandColor);
  const safeUrl = safeActionUrl(params.inviteUrl) || '#';
  const ttlDays = params.expiresInDays ?? 7;
  const subject = sanitizeHeader(`You're invited to join ${params.orgName} on MEETLE`);
  const text = [
    `${params.invitedBy} invited you to join ${params.orgName} on MEETLE as ${params.roleLabel}.`,
    '',
    `Accept invitation: ${safeUrl}`,
    `This invitation expires in ${ttlDays} days.`,
  ].join('\n');

  const bodyHtml = `
    <p style="margin:0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      <strong style="color:${BRAND.ink};">${escapeHtml(params.invitedBy)}</strong> invited you to collaborate inside the <strong style="color:${BRAND.ink};">${escapeHtml(params.orgName)}</strong> workspace on MEETLE.
    </p>
    ${renderDetailCard([
      { label: 'Workspace', valueHtml: escapeHtml(params.orgName) },
      { label: 'Invited by', valueHtml: escapeHtml(params.invitedBy) },
      { label: 'Assigned role', valueHtml: `<span style="color:${brandHex};font-weight:800;">${escapeHtml(params.roleLabel)}</span>` },
      { label: 'Expires in', valueHtml: `${ttlDays} days` },
    ])}
    ${renderPrimaryButton('Accept Invitation', safeUrl, brandHex)}
    ${renderFallbackLink(safeUrl)}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: `Join ${params.orgName}`,
      preheader: `${params.invitedBy} invited you to join ${params.orgName} as ${params.roleLabel}.`,
      badgeLabel: 'Team Invitation',
      badgeTone: 'accent',
      bodyHtml,
      orgName: params.orgName,
      brandColor: brandHex,
      footerNote: `If you weren't expecting an invitation to ${params.orgName}, you can safely ignore this email.`,
    }),
    category: 'invite',
    textPreview: `Invited by ${params.invitedBy} as ${params.roleLabel}`,
  };
}

// ---------------------------------------------------------------------------
// 5. External Guest Scheduling Invite
// ---------------------------------------------------------------------------
export function buildScheduleInviteEmail(params: {
  orgName: string;
  hostName: string;
  recipientName?: string;
  eventTitle?: string;
  duration?: number;
  platformsLabel?: string;
  bookingUrl: string;
  message?: string;
  brandColor?: string;
}): RenderedEmail {
  const brandHex = sanitizeBrandColor(params.brandColor);
  const safeUrl = safeActionUrl(params.bookingUrl) || '#';
  const greeting = params.recipientName ? `Hi ${params.recipientName},` : 'Hello,';
  const subjectTitle = params.eventTitle
    ? `${params.eventTitle} (${params.duration || 30} min)`
    : 'a meeting';

  const subject = sanitizeHeader(`${params.hostName} invited you to schedule ${subjectTitle}`);
  const text = [
    greeting,
    '',
    `${params.hostName} invited you to pick a time for ${subjectTitle} (${params.orgName}).`,
    params.platformsLabel ? `Available platforms: ${params.platformsLabel}` : null,
    params.message ? `\nNote from ${params.hostName}:\n${params.message}` : null,
    '',
    `Choose a time: ${safeUrl}`,
  ]
    .filter((line) => line !== null)
    .join('\n');

  const rows: DetailRow[] = [
    { label: 'Host', valueHtml: escapeHtml(params.hostName) },
    { label: 'Workspace', valueHtml: escapeHtml(params.orgName) },
  ];
  if (params.eventTitle) {
    rows.push({
      label: 'Meeting type',
      valueHtml: `${escapeHtml(params.eventTitle)} &middot; ${params.duration || 30} min`,
    });
  }
  if (params.platformsLabel) {
    rows.push({ label: 'Platforms', valueHtml: escapeHtml(params.platformsLabel) });
  }

  const bodyHtml = `
    <p style="margin:0 0 10px 0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      ${escapeHtml(greeting)}
    </p>
    <p style="margin:0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      <strong style="color:${BRAND.ink};">${escapeHtml(params.hostName)}</strong> invited you to book a time for <strong style="color:${BRAND.ink};">${escapeHtml(subjectTitle)}</strong>. Pick any open slot that works in your timezone and your meeting link will be generated automatically.
    </p>
    ${renderDetailCard(rows)}
    ${params.message ? renderCalloutBox(`Personal note from ${params.hostName}`, params.message, 'neutral', brandHex) : ''}
    ${renderPrimaryButton('Pick a Time', safeUrl, brandHex)}
    ${renderFallbackLink(safeUrl)}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: `Schedule with ${params.hostName}`,
      preheader: `${params.hostName} invited you to pick a time for ${subjectTitle}.`,
      badgeLabel: 'Scheduling Invite',
      badgeTone: 'accent',
      bodyHtml,
      orgName: params.orgName,
      brandColor: brandHex,
      footerNote: `Sent on behalf of ${params.hostName} (${params.orgName}) via MEETLE.`,
    }),
    category: 'invite',
    textPreview: `Scheduling invite from ${params.hostName} for ${subjectTitle}`,
  };
}

// ---------------------------------------------------------------------------
// 6. Share Scheduled Meeting Join Link
// ---------------------------------------------------------------------------
export function buildBookingShareEmail(params: {
  orgName: string;
  hostName: string;
  booking: Booking;
  note?: string;
  brandColor?: string;
}): RenderedEmail {
  const { booking, hostName, orgName, note } = params;
  const brandHex = sanitizeBrandColor(params.brandColor);
  const platform = getPlatformMeta(booking.location);
  const joinLink = booking.meetingLink || booking.zoomLink || '';
  const safeJoinUrl = safeActionUrl(joinLink);
  const readableDate = formatDateReadable(booking.date);
  const readableTime = formatTime12h(booking.time);

  const subject = sanitizeHeader(
    `Join link: ${booking.eventTitle} (${platform.shortLabel}) — ${readableDate} at ${readableTime}`,
  );
  const text = [
    `${hostName} shared the meeting join link for ${booking.eventTitle}.`,
    `Platform: ${platform.label}`,
    `When: ${readableDate} at ${readableTime} (${booking.timezone})`,
    safeJoinUrl ? `Join link: ${safeJoinUrl}` : null,
    booking.meetingId && booking.meetingId !== '—' ? `Meeting ID: ${booking.meetingId}` : null,
    booking.passcode && booking.passcode !== '—' ? `Passcode: ${booking.passcode}` : null,
    note ? `\nNote from ${hostName}:\n${note}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const rows: DetailRow[] = [
    { label: 'Event', valueHtml: `${escapeHtml(booking.eventTitle)} &middot; ${booking.duration} min` },
    { label: 'When', valueHtml: `${escapeHtml(readableDate)}<br /><span style="color:${BRAND.muted};font-weight:600;">${escapeHtml(readableTime)} (${escapeHtml(booking.timezone)})</span>` },
    { label: 'Platform', valueHtml: renderPlatformPill(platform.label, platform.color) },
  ];
  if (booking.meetingId && booking.meetingId !== '—') {
    rows.push({ label: 'Meeting ID', valueHtml: escapeHtml(booking.meetingId), mono: true });
  }
  if (booking.passcode && booking.passcode !== '—') {
    rows.push({ label: 'Passcode', valueHtml: escapeHtml(booking.passcode), mono: true });
  }

  const bodyHtml = `
    <p style="margin:0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      <strong style="color:${BRAND.ink};">${escapeHtml(hostName)}</strong> shared access to join this scheduled session on <strong style="color:${BRAND.ink};">${escapeHtml(platform.label)}</strong>.
    </p>
    ${note ? renderCalloutBox(`Note from ${hostName}`, note, 'neutral', brandHex) : ''}
    ${renderDetailCard(rows)}
    ${renderPrimaryButton(`Join ${platform.shortLabel} Meeting`, safeJoinUrl, brandHex)}
    ${renderCalendarStrip(booking, hostName)}
    ${safeJoinUrl ? renderFallbackLink(safeJoinUrl, 'Direct meeting link:') : ''}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: `Join ${booking.eventTitle}`,
      preheader: `${hostName} shared the ${platform.shortLabel} link for ${readableDate} at ${readableTime}.`,
      badgeLabel: 'Guest Join Link',
      badgeTone: 'accent',
      bodyHtml,
      orgName,
      brandColor: brandHex,
      supportUrl: booking.meetleLink,
    }),
    category: 'invite',
    textPreview: `Shared join link for ${booking.eventTitle} (${platform.shortLabel})`,
  };
}

// ---------------------------------------------------------------------------
// 7. Welcome / Workspace Ready Email
// ---------------------------------------------------------------------------
export function buildWelcomeEmail(params: {
  name: string;
  orgName: string;
  roleLabel: string;
  dashboardUrl: string;
  bookingUrl?: string;
  brandColor?: string;
}): RenderedEmail {
  const brandHex = sanitizeBrandColor(params.brandColor);
  const firstName = params.name.trim().split(/\s+/)[0] || params.name;
  const safeDash = safeActionUrl(params.dashboardUrl);
  const safeBook = safeActionUrl(params.bookingUrl);
  const subject = sanitizeHeader(`Welcome to ${params.orgName} on MEETLE`);
  const text = [
    `Hi ${firstName},`,
    '',
    `Welcome to ${params.orgName} on MEETLE! Your account is ready with the role: ${params.roleLabel}.`,
    '',
    'Quick start:',
    '1. Set your weekly availability and blocked dates.',
    '2. Configure event types and preferred platforms (Teams, Zoom, Meet, Webex, and more).',
    '3. Share your personal booking link or invite guests by email.',
    '',
    safeDash ? `Open dashboard: ${safeDash}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const checklistItem = (num: string, heading: string, copy: string) =>
    `<tr>
      <td width="30" valign="top" style="padding:10px 0;">
        <div style="width:22px;height:22px;border-radius:999px;background:${BRAND.accentSoft};color:${brandHex};font-family:${BRAND.fontSans};font-size:11px;font-weight:800;text-align:center;line-height:22px;">${num}</div>
      </td>
      <td valign="top" style="padding:10px 0 10px 10px;font-family:${BRAND.fontSans};font-size:13px;line-height:1.5;color:${BRAND.body};">
        <strong style="color:${BRAND.ink};">${escapeHtml(heading)}</strong><br />
        <span style="color:${BRAND.muted};">${escapeHtml(copy)}</span>
      </td>
    </tr>`;

  const bodyHtml = `
    <p style="margin:0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      Hi <strong style="color:${BRAND.ink};">${escapeHtml(firstName)}</strong>, your <strong style="color:${BRAND.ink};">${escapeHtml(params.orgName)}</strong> workspace is live and ready. You&apos;re signed in as <strong style="color:${brandHex};">${escapeHtml(params.roleLabel)}</strong>.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:18px 0 0 0;padding:10px 16px;background:${BRAND.surfaceSoft};border:1px solid ${BRAND.line};border-radius:14px;">
      ${checklistItem('1', 'Set your weekly hours', 'Choose bookable windows, buffers, notice rules, and blocked dates.')}
      ${checklistItem('2', 'Customize meeting platforms', 'Microsoft Teams, Zoom, Google Meet, Webex, Jitsi, Slack, Discord, and more.')}
      ${checklistItem('3', 'Share your booking link', 'Send invites directly via email, copy your guest link, or embed on your site.')}
    </table>
    ${renderPrimaryButton(
      'Open Dashboard',
      safeDash,
      brandHex,
      safeBook ? { label: 'Preview Booking Page', href: safeBook } : undefined,
    )}
    ${safeBook ? renderFallbackLink(safeBook, 'Your public booking link:') : ''}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: `Welcome, ${firstName}!`,
      preheader: `Your ${params.orgName} workspace is ready on MEETLE.`,
      badgeLabel: 'Welcome',
      badgeTone: 'accent',
      bodyHtml,
      orgName: params.orgName,
      brandColor: brandHex,
      supportUrl: safeDash,
    }),
    category: 'welcome',
    textPreview: `Welcome email to ${firstName} (${params.orgName})`,
  };
}

// ---------------------------------------------------------------------------
// 8. Security & Account Notification Email
// ---------------------------------------------------------------------------
export function buildSecurityAlertEmail(params: {
  orgName: string;
  eventTitle: string;
  summary: string;
  actorEmail?: string;
  severity?: 'info' | 'warning' | 'critical';
  actionUrl?: string;
  actionLabel?: string;
  brandColor?: string;
}): RenderedEmail {
  const brandHex = sanitizeBrandColor(params.brandColor);
  const sev = params.severity ?? 'info';
  const tone: Tone = sev === 'critical' ? 'danger' : sev === 'warning' ? 'gold' : 'accent';
  const badgeLabel = sev === 'critical' ? 'Security Alert' : sev === 'warning' ? 'Security Change' : 'Account Update';
  const whenUtc = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const subject = sanitizeHeader(`[${params.orgName}] ${params.eventTitle}`);
  const text = [
    `${params.eventTitle} — ${params.orgName}`,
    '',
    params.summary,
    params.actorEmail ? `Initiated by: ${params.actorEmail}` : null,
    `Timestamp: ${whenUtc}`,
    params.actionUrl ? `\nReview settings: ${params.actionUrl}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const rows: DetailRow[] = [
    { label: 'Workspace', valueHtml: escapeHtml(params.orgName) },
    { label: 'Event', valueHtml: escapeHtml(params.eventTitle) },
    { label: 'Time (UTC)', valueHtml: escapeHtml(whenUtc), mono: true },
  ];
  if (params.actorEmail) {
    rows.push({ label: 'Actor', valueHtml: escapeHtml(params.actorEmail), mono: true });
  }

  const bodyHtml = `
    <p style="margin:0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      ${escapeHtml(params.summary)}
    </p>
    ${renderDetailCard(rows)}
    ${params.actionUrl ? renderPrimaryButton(params.actionLabel || 'Review Account Security', params.actionUrl, brandHex) : ''}
    ${renderCalloutBox(
      'Didn’t make this change?',
      'Please contact your workspace administrator immediately and rotate your password.',
      sev === 'critical' ? 'danger' : 'gold',
      brandHex,
    )}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: params.eventTitle,
      preheader: params.summary,
      badgeLabel,
      badgeTone: tone,
      bodyHtml,
      orgName: params.orgName,
      brandColor: brandHex,
      supportUrl: params.actionUrl,
    }),
    category: 'security',
    textPreview: `${params.eventTitle} (${sev})`,
  };
}

// ---------------------------------------------------------------------------
// 9. AWS SES SMTP Diagnostic Test Email
// ---------------------------------------------------------------------------
export function buildTestEmail(
  orgName: string,
  recipient: string,
  smtpHost: string,
  options?: { port?: number; region?: string; secure?: boolean; brandColor?: string },
): RenderedEmail {
  const brandHex = sanitizeBrandColor(options?.brandColor);
  const port = options?.port ?? 587;
  const region = options?.region ?? 'us-east-1';
  const tlsMode = options?.secure ? 'Implicit TLS (465)' : 'STARTTLS (587)';
  const whenUtc = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const subject = sanitizeHeader(`MEETLE AWS SES SMTP Verified — ${orgName}`);
  const text = [
    `AWS SES SMTP delivery succeeded for ${orgName}.`,
    `Recipient: ${recipient}`,
    `Relay host: ${smtpHost}:${port} (${tlsMode})`,
    `Region: ${region}`,
    `Timestamp: ${whenUtc}`,
    '',
    'Your OTP codes, booking confirmations, calendar invites, reminders, team invites, and security alerts are ready for production.',
  ].join('\n');

  const bodyHtml = `
    <p style="margin:0;font-family:${BRAND.fontSans};font-size:15px;line-height:1.6;color:${BRAND.body};">
      Your AWS SES SMTP relay is connected and successfully delivered this HTML verification email to <strong style="color:${BRAND.ink};">${escapeHtml(recipient)}</strong>.
    </p>
    ${renderDetailCard([
      { label: 'Workspace', valueHtml: escapeHtml(orgName) },
      { label: 'SMTP Host', valueHtml: escapeHtml(smtpHost), mono: true },
      { label: 'Port / Encryption', valueHtml: `${port} &middot; ${escapeHtml(tlsMode)}`, mono: true },
      { label: 'AWS Region', valueHtml: escapeHtml(region), mono: true },
      { label: 'Sent at (UTC)', valueHtml: escapeHtml(whenUtc), mono: true },
    ])}
    ${renderCalloutBox(
      'Ready for production',
      'Email OTP verification codes, meeting confirmations with calendar invites, reminders, team invitations, and security notifications are all using this branded template system.',
      'accent',
      brandHex,
    )}
  `;

  return {
    subject,
    text,
    html: wrapEmailLayout({
      title: 'SMTP Delivery Verified',
      preheader: `Your AWS SES SMTP relay (${smtpHost}) delivered this test message.`,
      badgeLabel: 'Connection Verified',
      badgeTone: 'accent',
      bodyHtml,
      orgName,
      brandColor: brandHex,
    }),
    category: 'test',
    textPreview: `Test SMTP email to ${recipient}`,
  };
}

// ---------------------------------------------------------------------------
// Live Branded Template Preview Gallery (Admin Console inspection)
// ---------------------------------------------------------------------------
export function buildEmailTemplatePreviews(params: {
  orgName: string;
  brandColor?: string;
  origin: string;
  hostName: string;
  hostEmail: string;
  smtp: SmtpStatus;
}): EmailTemplatePreview[] {
  const { orgName, brandColor, origin, hostName, hostEmail, smtp } = params;
  const sampleDate = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const sampleBooking: Booking = {
    id: 'bk-preview-01',
    eventId: 'ev-discovery',
    eventTitle: 'Product Strategy Call',
    duration: 30,
    color: sanitizeBrandColor(brandColor),
    location: 'ms_teams',
    date: sampleDate,
    time: '14:30',
    name: 'Alex Rivera',
    email: 'alex.rivera@example.com',
    company: 'Northwind Studio',
    notes: 'Walk through Q2 onboarding flow and rollout schedule.',
    guests: ['maya@example.com'],
    meetingLink: 'https://teams.microsoft.com/l/meetup-join/sample-session',
    zoomLink: 'https://teams.microsoft.com/l/meetup-join/sample-session',
    meetingId: '482 910 334',
    passcode: 'MTL-2026',
    meetingSource: 'live_api',
    meetleLink: `${origin}/book?booking=bk-preview-01`,
    timezone: 'America/Los_Angeles',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const entries: Array<{
    id: string;
    label: string;
    description: string;
    mail: RenderedEmail;
  }> = [
    {
      id: 'otp_mfa',
      label: 'Email OTP / 2FA',
      description: '6-digit verification code for passwordless login, MFA, and email verification.',
      mail: buildOtpEmail({ code: '482913', orgName, purpose: 'mfa', expiresMinutes: 10, brandColor }),
    },
    {
      id: 'booking_confirm',
      label: 'Booking Confirmed',
      description: 'Sent to guests & attendees with platform badge, meeting credentials, ICS invite, and calendar links.',
      mail: buildBookingEmail({ kind: 'booking_confirm', booking: sampleBooking, hostName, orgName, brandColor }),
    },
    {
      id: 'booking_reschedule',
      label: 'Booking Rescheduled',
      description: 'Updated date, time, and refreshed calendar REQUEST attachment.',
      mail: buildBookingEmail({ kind: 'booking_reschedule', booking: sampleBooking, hostName, orgName, brandColor }),
    },
    {
      id: 'booking_cancel',
      label: 'Booking Cancelled',
      description: 'Clear cancellation notice with danger status badge and ICS CANCEL update.',
      mail: buildBookingEmail({ kind: 'booking_cancel', booking: sampleBooking, hostName, orgName, brandColor }),
    },
    {
      id: 'booking_reminder',
      label: 'Meeting Reminder',
      description: 'Automated 24-hour and 1-hour pre-meeting reminder with one-click Join button.',
      mail: buildBookingReminderEmail({ booking: sampleBooking, hostName, orgName, timeframeLabel: 'in 1 hour', brandColor }),
    },
    {
      id: 'team_invite',
      label: 'Team Invitation',
      description: 'RBAC workspace onboarding email with role badge, expiry, and accept button.',
      mail: buildInviteEmail({
        orgName,
        roleLabel: 'Host',
        invitedBy: hostName,
        inviteUrl: `${origin}/login?invite=sample-token`,
        brandColor,
      }),
    },
    {
      id: 'schedule_invite',
      label: 'Schedule Invite',
      description: 'External guest invitation to pick a time on your public booking page.',
      mail: buildScheduleInviteEmail({
        orgName,
        hostName,
        recipientName: 'Alex',
        eventTitle: 'Product Strategy Call',
        duration: 30,
        platformsLabel: 'MS Teams, Zoom, Meet',
        bookingUrl: `${origin}/book`,
        message: 'Looking forward to connecting this week — grab whichever slot suits your calendar best.',
        brandColor,
      }),
    },
    {
      id: 'booking_share',
      label: 'Share Join Link',
      description: 'Forward a specific scheduled meeting’s join URL, Meeting ID, and passcode.',
      mail: buildBookingShareEmail({
        orgName,
        hostName,
        booking: sampleBooking,
        note: 'Looping you in for the design review portion.',
        brandColor,
      }),
    },
    {
      id: 'welcome',
      label: 'Welcome Email',
      description: 'Onboarding quick-start checklist sent when a new account or workspace is created.',
      mail: buildWelcomeEmail({
        name: hostName,
        orgName,
        roleLabel: 'Org Admin',
        dashboardUrl: `${origin}/dashboard`,
        bookingUrl: `${origin}/book`,
        brandColor,
      }),
    },
    {
      id: 'security_alert',
      label: 'Security Alert',
      description: 'Notifies members of 2FA changes, role updates, or workspace policy enforcement.',
      mail: buildSecurityAlertEmail({
        orgName,
        eventTitle: 'Two-factor authentication enabled',
        summary: 'Email OTP two-factor authentication was turned on for your account. Future sign-ins will require a 6-digit verification code.',
        actorEmail: hostEmail,
        severity: 'warning',
        actionUrl: `${origin}/dashboard`,
        actionLabel: 'Review Security Settings',
        brandColor,
      }),
    },
    {
      id: 'smtp_test',
      label: 'SMTP Relay Test',
      description: 'Diagnostic email sent from Admin Console to confirm live AWS SES SMTP delivery.',
      mail: buildTestEmail(orgName, hostEmail, smtp.host, {
        port: smtp.port,
        region: smtp.region,
        secure: smtp.secure,
        brandColor,
      }),
    },
  ];

  return entries.map(({ id, label, description, mail }) => ({
    id,
    label,
    category: mail.category,
    description,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  }));
}
