import type {
  Booking,
  EmailOutboxItem,
  EnvLike,
  SmtpStatus,
} from '../src/types/meetle.ts';
import { getPlatformMeta, isHttpUrl } from '../src/lib/platforms.ts';

// HTML-safe escaping for all transactional email templates
export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
}

function wrapEmailLayout(title: string, bodyHtml: string, orgName: string): string {
  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#f4f6f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#101613;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:20px;border:1px solid #e2e8e0;overflow:hidden;">
    <div style="background:#0c7a5c;padding:20px 28px;color:#ffffff;">
      <strong style="letter-spacing:0.18em;font-size:15px;">MEETLE</strong>
      <span style="opacity:0.85;font-size:13px;margin-left:10px;">${escapeHtml(orgName)}</span>
    </div>
    <div style="padding:28px;">
      <h1 style="margin:0 0 12px;font-size:20px;color:#101613;">${escapeHtml(title)}</h1>
      ${bodyHtml}
    </div>
    <div style="padding:16px 28px;border-top:1px solid #e2e8e0;font-size:12px;color:#66706a;">
      Sent securely by MEETLE · If you didn&apos;t request this email, you can safely ignore it.
    </div>
  </div>
</body>
</html>`;
}

export function buildOtpEmail(params: {
  code: string;
  orgName: string;
  purpose: 'login' | 'mfa' | 'verify';
  expiresMinutes?: number;
}): RenderedEmail {
  const ttl = params.expiresMinutes ?? 10;
  const label =
    params.purpose === 'mfa'
      ? 'Two-factor verification code'
      : params.purpose === 'verify'
        ? 'Verify your email address'
        : 'Your one-time sign-in code';
  const subject = `${params.code} — ${label} (${params.orgName})`;
  const text = `Your MEETLE verification code is ${params.code}.\nIt expires in ${ttl} minutes.\nWorkspace: ${params.orgName}`;
  const html = wrapEmailLayout(
    label,
    `<p style="font-size:14px;line-height:1.6;color:#414a44;">Use this one-time code to continue signing in to <strong>${escapeHtml(params.orgName)}</strong>:</p>
     <div style="margin:20px 0;padding:18px;border-radius:14px;background:#e2f2ea;text-align:center;font-size:32px;font-weight:800;letter-spacing:0.28em;color:#0c7a5c;font-family:monospace;">${escapeHtml(params.code)}</div>
     <p style="font-size:13px;color:#66706a;">This code expires in <strong>${ttl} minutes</strong> and can only be used once. Never share it with anyone.</p>`,
    params.orgName,
  );
  return {
    subject,
    text,
    html,
    category: 'otp',
    textPreview: `${label} (expires in ${ttl} min) — code redacted in log`,
  };
}

export function buildBookingEmail(params: {
  kind: 'booking_confirm' | 'booking_reschedule' | 'booking_cancel';
  booking: Booking;
  hostName: string;
  orgName: string;
}): RenderedEmail {
  const { kind, booking, hostName, orgName } = params;
  const platform = getPlatformMeta(booking.location);
  const joinLink = booking.meetingLink || booking.zoomLink || '';
  const verb =
    kind === 'booking_confirm'
      ? 'Confirmed'
      : kind === 'booking_reschedule'
        ? 'Rescheduled'
        : 'Cancelled';
  const subject = `${verb}: ${booking.eventTitle} (${platform.shortLabel}) — ${booking.date} ${booking.time}`;
  const text = [
    `Meeting ${verb.toLowerCase()}: ${booking.eventTitle} with ${hostName}`,
    `Platform: ${platform.label}`,
    `When: ${booking.date} at ${booking.time} (${booking.timezone})`,
    kind !== 'booking_cancel' ? `Join: ${joinLink}` : null,
    booking.meetingId !== '—' && kind !== 'booking_cancel' ? `Meeting ID: ${booking.meetingId}` : null,
    booking.passcode !== '—' && kind !== 'booking_cancel' ? `Passcode: ${booking.passcode}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const safeJoinBtn =
    kind !== 'booking_cancel' && isHttpUrl(joinLink)
      ? `<p style="margin:22px 0;"><a href="${escapeHtml(joinLink)}" style="display:inline-block;background:#0c7a5c;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">Join ${escapeHtml(platform.shortLabel)} Meeting</a></p>`
      : '';

  const html = wrapEmailLayout(
    `Meeting ${verb}`,
    `<p style="font-size:14px;line-height:1.6;"><strong>${escapeHtml(booking.eventTitle)}</strong> with <strong>${escapeHtml(hostName)}</strong></p>
     <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;background:#eef2ec;border-radius:12px;">
       <tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">Platform</td><td style="padding:10px 14px;text-align:right;font-weight:700;">${escapeHtml(platform.label)}</td></tr>
       <tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">When</td><td style="padding:10px 14px;text-align:right;font-weight:700;">${escapeHtml(booking.date)} · ${escapeHtml(booking.time)} (${escapeHtml(booking.timezone)})</td></tr>
       <tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">Guest</td><td style="padding:10px 14px;text-align:right;">${escapeHtml(booking.name)} (${escapeHtml(booking.email)})</td></tr>
       ${booking.meetingId !== '—' && kind !== 'booking_cancel' ? `<tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">Meeting ID</td><td style="padding:10px 14px;text-align:right;font-family:monospace;">${escapeHtml(booking.meetingId)}</td></tr>` : ''}
       ${booking.passcode !== '—' && kind !== 'booking_cancel' ? `<tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">Passcode</td><td style="padding:10px 14px;text-align:right;font-family:monospace;">${escapeHtml(booking.passcode)}</td></tr>` : ''}
     </table>
     ${safeJoinBtn}`,
    orgName,
  );
  return {
    subject,
    text,
    html,
    category: kind,
    textPreview: `${verb} ${booking.eventTitle} on ${platform.shortLabel} (${booking.date} ${booking.time})`,
  };
}

export function buildInviteEmail(params: {
  orgName: string;
  roleLabel: string;
  invitedBy: string;
  inviteUrl: string;
}): RenderedEmail {
  const safeUrl = isHttpUrl(params.inviteUrl) ? params.inviteUrl : '#';
  const subject = `You're invited to join ${params.orgName} on MEETLE`;
  const text = `${params.invitedBy} invited you to join ${params.orgName} on MEETLE as ${params.roleLabel}.\nAccept invite: ${safeUrl}`;
  const html = wrapEmailLayout(
    `Join ${params.orgName}`,
    `<p style="font-size:14px;line-height:1.6;"><strong>${escapeHtml(params.invitedBy)}</strong> invited you to collaborate in <strong>${escapeHtml(params.orgName)}</strong> with the role <strong>${escapeHtml(params.roleLabel)}</strong>.</p>
     <p style="margin:22px 0;"><a href="${escapeHtml(safeUrl)}" style="display:inline-block;background:#0c7a5c;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">Accept Invitation</a></p>
     <p style="font-size:12px;color:#66706a;">Or paste this link into your browser: ${escapeHtml(safeUrl)}</p>`,
    params.orgName,
  );
  return {
    subject,
    text,
    html,
    category: 'invite',
    textPreview: `Invited by ${params.invitedBy} as ${params.roleLabel}`,
  };
}

export function buildTestEmail(orgName: string, recipient: string, smtpHost: string): RenderedEmail {
  const subject = `MEETLE AWS SES SMTP Test — ${orgName}`;
  const text = `Your AWS SES SMTP configuration (${smtpHost}) successfully delivered this test email to ${recipient}.`;
  const html = wrapEmailLayout(
    'SMTP Delivery Verified',
    `<p style="font-size:14px;line-height:1.6;">Your AWS SES SMTP relay (<strong>${escapeHtml(smtpHost)}</strong>) successfully sent this test notification to <strong>${escapeHtml(recipient)}</strong>.</p>
     <p style="font-size:13px;color:#0c7a5c;font-weight:700;">Email OTP codes, booking confirmations, and team invites are ready for production.</p>`,
    orgName,
  );
  return {
    subject,
    text,
    html,
    category: 'test',
    textPreview: `Test SMTP email to ${recipient}`,
  };
}

export function buildScheduleInviteEmail(params: {
  orgName: string;
  hostName: string;
  recipientName?: string;
  eventTitle?: string;
  duration?: number;
  platformsLabel?: string;
  bookingUrl: string;
  message?: string;
}): RenderedEmail {
  const safeUrl = isHttpUrl(params.bookingUrl) ? params.bookingUrl : '#';
  const greeting = params.recipientName ? `Hi ${params.recipientName},` : 'Hello,';
  const subjectTitle = params.eventTitle
    ? `${params.eventTitle} (${params.duration || 30} min)`
    : 'a meeting';
  const subject = `${params.hostName} invited you to schedule ${subjectTitle}`;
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

  const noteBlock = params.message
    ? `<div style="margin:16px 0;padding:14px 16px;border-radius:12px;background:#eef2ec;font-size:13px;line-height:1.6;color:#2c3530;">
         <strong style="display:block;font-size:11px;color:#66706a;margin-bottom:4px;">Personal note</strong>
         ${escapeHtml(params.message)}
       </div>`
    : '';

  const html = wrapEmailLayout(
    `Schedule with ${params.hostName}`,
    `<p style="font-size:14px;line-height:1.6;">${escapeHtml(greeting)}</p>
     <p style="font-size:14px;line-height:1.6;"><strong>${escapeHtml(params.hostName)}</strong> invited you to book <strong>${escapeHtml(subjectTitle)}</strong> on MEETLE.</p>
     ${params.platformsLabel ? `<p style="font-size:13px;color:#66706a;">Platforms: <strong>${escapeHtml(params.platformsLabel)}</strong></p>` : ''}
     ${noteBlock}
     <p style="margin:22px 0;"><a href="${escapeHtml(safeUrl)}" style="display:inline-block;background:#0c7a5c;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">Pick a Time</a></p>
     <p style="font-size:12px;color:#66706a;">Or open this link in your browser: ${escapeHtml(safeUrl)}</p>`,
    params.orgName,
  );
  return {
    subject,
    text,
    html,
    category: 'invite',
    textPreview: `Scheduling invite from ${params.hostName} for ${subjectTitle}`,
  };
}

export function buildBookingShareEmail(params: {
  orgName: string;
  hostName: string;
  booking: Booking;
  note?: string;
}): RenderedEmail {
  const { booking, hostName, orgName, note } = params;
  const platform = getPlatformMeta(booking.location);
  const joinLink = booking.meetingLink || booking.zoomLink || '';
  const safeJoinUrl = isHttpUrl(joinLink) ? joinLink : '';
  const subject = `Join link: ${booking.eventTitle} (${platform.shortLabel}) — ${booking.date} ${booking.time}`;
  const text = [
    `${hostName} shared the meeting join link for ${booking.eventTitle}.`,
    `Platform: ${platform.label}`,
    `When: ${booking.date} at ${booking.time} (${booking.timezone})`,
    safeJoinUrl ? `Join link: ${safeJoinUrl}` : null,
    booking.meetingId !== '—' ? `Meeting ID: ${booking.meetingId}` : null,
    booking.passcode !== '—' ? `Passcode: ${booking.passcode}` : null,
    note ? `\nNote: ${note}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const html = wrapEmailLayout(
    `Join ${booking.eventTitle}`,
    `<p style="font-size:14px;line-height:1.6;"><strong>${escapeHtml(hostName)}</strong> invited you to join this scheduled session on <strong>${escapeHtml(platform.label)}</strong>.</p>
     ${note ? `<p style="margin:14px 0;padding:12px 14px;border-radius:10px;background:#eef2ec;font-size:13px;color:#2c3530;">${escapeHtml(note)}</p>` : ''}
     <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;background:#eef2ec;border-radius:12px;">
       <tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">When</td><td style="padding:10px 14px;text-align:right;font-weight:700;">${escapeHtml(booking.date)} · ${escapeHtml(booking.time)} (${escapeHtml(booking.timezone)})</td></tr>
       <tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">Platform</td><td style="padding:10px 14px;text-align:right;font-weight:700;">${escapeHtml(platform.label)}</td></tr>
       ${booking.meetingId !== '—' ? `<tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">Meeting ID</td><td style="padding:10px 14px;text-align:right;font-family:monospace;">${escapeHtml(booking.meetingId)}</td></tr>` : ''}
       ${booking.passcode !== '—' ? `<tr><td style="padding:10px 14px;color:#66706a;font-weight:700;">Passcode</td><td style="padding:10px 14px;text-align:right;font-family:monospace;">${escapeHtml(booking.passcode)}</td></tr>` : ''}
     </table>
     ${safeJoinUrl ? `<p style="margin:22px 0;"><a href="${escapeHtml(safeJoinUrl)}" style="display:inline-block;background:#0c7a5c;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">Join ${escapeHtml(platform.shortLabel)} Meeting</a></p>` : ''}`,
    orgName,
  );
  return {
    subject,
    text,
    html,
    category: 'invite',
    textPreview: `Shared join link for ${booking.eventTitle} (${platform.shortLabel})`,
  };
}

