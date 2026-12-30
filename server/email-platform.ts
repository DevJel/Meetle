import type {
  CampaignRecipient,
  EmailMessage,
  EmailPlatformSettings,
  EmailTemplate,
} from '../src/types/meetle.ts';
import { escapeHtml, sanitizeHeader } from './mailer.ts';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmailAddress(raw: unknown): string {
  const cleaned = sanitizeHeader(String(raw ?? ''), 254).trim().toLowerCase();
  return EMAIL_REGEX.test(cleaned) ? cleaned : '';
}

export function normalizeEmailList(raw: unknown, maxCount = 200): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;\n\r]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const email = normalizeEmailAddress(item);
    if (email && !seen.has(email)) {
      seen.add(email);
      out.push(email);
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

export function sanitizeEmailHtml(raw: unknown): string {
  let html = String(raw ?? '').slice(0, 200_000);
  // Strip executable / dangerous container tags completely
  html = html.replace(/<\s*(script|iframe|object|embed|applet|form|input|button|select|textarea|meta|base|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  html = html.replace(/<\s*(script|iframe|object|embed|applet|form|input|button|select|textarea|meta|base|link)\b[^>]*\/?>/gi, '');
  // Strip inline DOM event handlers (onclick, onerror, onload, etc.)
  html = html.replace(/\s+on[a-z0-9_-]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize javascript:, vbscript:, and data:text/html URIs in href/src/background/action
  html = html.replace(
    /(\b(?:href|src|action|background|poster)\s*=\s*)(["']?)\s*(?:javascript|vbscript|data\s*:\s*text\/html)\s*:[^"'\s>]*\2/gi,
    '$1$2#$2',
  );
  // Neutralize CSS expression() / javascript: inside style attributes
  html = html.replace(/expression\s*\([^)]*\)/gi, '');
  html = html.replace(/url\s*\(\s*(['"]?)\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^)]*\)/gi, 'none');
  return html.trim();
}

export function htmlToPlainText(html: string): string {
  return String(html ?? '')
    .replace(/<\s*style[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|tr|li|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface MergeContext {
  name?: string;
  first_name?: string;
  email: string;
  company?: string;
  workspace?: string;
  unsubscribe_url?: string;
}

export function applyMergeTags(template: string, ctx: MergeContext, escapeValues: boolean): string {
  const safe = (v: string) => (escapeValues ? escapeHtml(v) : v);
  const fullName = (ctx.name || '').trim() || 'there';
  const firstName = (ctx.first_name || fullName.split(/\s+/)[0] || 'there').trim();
  const map: Record<string, string> = {
    name: fullName,
    first_name: firstName,
    email: ctx.email,
    company: (ctx.company || '').trim() || 'your team',
    workspace: (ctx.workspace || '').trim() || 'MEETLE',
    unsubscribe_url: ctx.unsubscribe_url || '#unsubscribe',
  };
  return String(template ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const lower = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(map, lower) ? safe(map[lower]) : match;
  });
}

export function composeFinalEmailHtml(params: {
  htmlBody: string;
  preheader?: string;
  settings: EmailPlatformSettings;
  includeUnsubscribe: boolean;
  recipient: MergeContext;
}): string {
  const merged = applyMergeTags(sanitizeEmailHtml(params.htmlBody), params.recipient, true);
  const sigHtml = params.settings.defaultSignatureHtml
    ? sanitizeEmailHtml(params.settings.defaultSignatureHtml)
    : '';
  const footer =
    params.includeUnsubscribe && params.settings.includeUnsubscribeFooter
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;border-top:1px solid #e2e8e0;padding-top:16px;">
          <tr>
            <td style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;line-height:1.6;color:#66706a;text-align:center;">
              ${escapeHtml(params.settings.unsubscribeFooterText || 'You received this email because you connected with our workspace.')}
              ${params.settings.companyAddress ? `<br />${escapeHtml(params.settings.companyAddress)}` : ''}
            </td>
          </tr>
        </table>`
      : '';

  const preheaderHtml = params.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(params.preheader)}</div>`
    : '';

  const hasDocShell = /<\s*html\b/i.test(merged) || /<\s*body\b/i.test(merged);
  if (hasDocShell) {
    if (footer && /<\/\s*body\s*>/i.test(merged)) {
      return merged.replace(/<\/\s*body\s*>/i, `${sigHtml}${footer}</body>`);
    }
    return `${preheaderHtml}${merged}${sigHtml}${footer}`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background:#f4f6f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#101613;">
  ${preheaderHtml}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f6f2;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #e2e8e0;border-radius:16px;padding:32px 28px;">
          <tr>
            <td style="font-size:15px;line-height:1.65;color:#1d2420;">
              ${merged}
              ${sigHtml ? `<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e2e8e0;">${sigHtml}</div>` : ''}
              ${footer}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function createDefaultEmailSettings(workspaceName: string, defaultFromEmail?: string): EmailPlatformSettings {
  return {
    fromName: workspaceName || 'MEETLE Team',
    replyTo: defaultFromEmail || 'no-reply@meetle.app',
    defaultSignatureHtml: `<p style="margin:0;font-size:13px;color:#5b665f;">Best regards,<br /><strong style="color:#101613;">${escapeHtml(workspaceName || 'MEETLE')}</strong></p>`,
    defaultSignatureText: `Best regards,\n${workspaceName || 'MEETLE'}`,
    includeUnsubscribeFooter: true,
    unsubscribeFooterText:
      'You are receiving this message from our workspace via AWS SES. Reply directly if you prefer not to receive future updates.',
    companyAddress: '',
    defaultBatchSize: 25,
    batchDelayMs: 250,
    dailySendCap: 500,
    sesConfigurationSet: '',
    inboundAddressHint: 'inbox@yourdomain.com',
    trackPlainTextFallback: true,
    suppressedEmails: [],
    updatedAt: new Date().toISOString(),
  };
}

export function createStarterEmailTemplates(tenantId: string): EmailTemplate[] {
  const now = new Date().toISOString();
  return [
    {
      id: `tpl-${tenantId}-newsletter`,
      tenantId,
      name: 'Monthly Product Newsletter',
      category: 'newsletter',
      subject: 'What is new at {{workspace}} this month',
      preheader: 'Fresh updates, faster scheduling, and highlights from our team.',
      accentColor: '#1a9e6a',
      isSystem: true,
      htmlBody: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#101613;">
  <p style="margin:0 0 12px 0;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#1a9e6a;">MONTHLY UPDATE</p>
  <h1 style="margin:0 0 16px 0;font-size:26px;line-height:1.2;font-weight:800;color:#101613;">Hi {{first_name}}, here is what shipped this month</h1>
  <p style="margin:0 0 16px 0;font-size:15px;line-height:1.65;color:#333d37;">Thank you for building with <strong>{{workspace}}</strong>. We focused on making scheduling, client follow-ups, and team execution even smoother.</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f8faf7;border:1px solid #e2e8e0;border-radius:12px;margin:20px 0;">
    <tr>
      <td style="padding:18px 20px;">
        <p style="margin:0 0 8px 0;font-size:14px;font-weight:700;color:#101613;">Highlights</p>
        <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.7;color:#333d37;">
          <li>Instant booking follow-up workflows into Projects and Leads.</li>
          <li>Customizable Kanban boards with timeline, calendar, and analytics views.</li>
          <li>Direct AWS SES campaign dispatching with clean HTML templates.</li>
        </ul>
      </td>
    </tr>
  </table>
  <p style="margin:24px 0 0 0;">
    <a href="https://meetle.app" style="display:inline-block;background:#1a9e6a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 22px;border-radius:10px;">Explore updates</a>
  </p>
</div>`,
      textBody:
        'Hi {{first_name}},\n\nHere is what shipped this month at {{workspace}}:\n- Instant booking follow-up workflows\n- Customizable Kanban boards\n- Direct AWS SES campaign dispatching\n\nExplore updates: https://meetle.app',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `tpl-${tenantId}-announcement`,
      tenantId,
      name: 'Launch Announcement',
      category: 'announcement',
      subject: 'Introducing something new for {{company}}',
      preheader: 'We just rolled out a major upgrade — take a quick look.',
      accentColor: '#2563eb',
      isSystem: true,
      htmlBody: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#101613;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:16px;">
    <tr>
      <td style="background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">ANNOUNCEMENT</td>
    </tr>
  </table>
  <h1 style="margin:0 0 12px 0;font-size:28px;line-height:1.18;font-weight:800;color:#101613;">Big news, {{first_name}}.</h1>
  <p style="margin:0 0 16px 0;font-size:15px;line-height:1.65;color:#333d37;">We built this release specifically with teams like <strong>{{company}}</strong> in mind. It is live today across your workspace with zero extra setup required.</p>
  <p style="margin:22px 0 0 0;">
    <a href="https://meetle.app" style="display:inline-block;background:#101613;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 22px;border-radius:10px;">Book a walkthrough</a>
  </p>
</div>`,
      textBody:
        'Big news, {{first_name}}.\n\nWe just rolled out a major upgrade tailored for teams like {{company}}. Reply to this email to book a quick walkthrough.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `tpl-${tenantId}-outreach`,
      tenantId,
      name: 'Warm Lead Outreach',
      category: 'outreach',
      subject: 'Quick idea for {{company}}',
      preheader: 'Worth a 15-minute intro this week?',
      accentColor: '#0d9488',
      isSystem: true,
      htmlBody: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#101613;">
  <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#1d2420;">Hi {{first_name}},</p>
  <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#333d37;">I wanted to reach out quickly regarding how <strong>{{company}}</strong> manages client scheduling and follow-up execution. Teams moving to {{workspace}} typically cut back-and-forth emails by more than half.</p>
  <p style="margin:0 0 18px 0;font-size:15px;line-height:1.65;color:#333d37;">Would you be open to a short 15-minute walkthrough this week?</p>
  <p style="margin:0 0 14px 0;">
    <a href="https://meetle.app" style="display:inline-block;background:#0d9488;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:10px 18px;border-radius:8px;">Pick a time</a>
  </p>
</div>`,
      textBody:
        'Hi {{first_name}},\n\nI wanted to reach out quickly regarding how {{company}} manages client scheduling and follow-ups. Would you be open to a 15-minute walkthrough this week?',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `tpl-${tenantId}-promo`,
      tenantId,
      name: 'Event / Webinar Invite',
      category: 'promotion',
      subject: 'You are invited: Live session for {{company}}',
      preheader: 'Reserve your seat for our upcoming product walkthrough.',
      accentColor: '#4f46e5',
      isSystem: true,
      htmlBody: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#101613;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#4f46e5;border-radius:12px;margin-bottom:20px;">
    <tr>
      <td style="padding:26px 24px;color:#ffffff;">
        <p style="margin:0 0 6px 0;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#c7d2fe;">LIVE INVITATION</p>
        <h1 style="margin:0;font-size:24px;line-height:1.25;font-weight:800;">Streamline your team workflow</h1>
      </td>
    </tr>
  </table>
  <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#333d37;">Hi {{first_name}}, join us for a focused 30-minute session covering live scheduling, Kanban pipelines, and automated AWS SES outreach.</p>
  <p style="margin:20px 0 0 0;">
    <a href="https://meetle.app" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 22px;border-radius:10px;">Reserve seat</a>
  </p>
</div>`,
      textBody:
        'Hi {{first_name}},\n\nYou are invited to a focused 30-minute live session on workflow automation with {{workspace}}. Reply to reserve a seat.',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function createStarterEmailMessages(tenantId: string, workspaceName: string): EmailMessage[] {
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const ahead = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  return [
    {
      id: `em-${tenantId}-in-1`,
      tenantId,
      threadId: `thr-${tenantId}-1`,
      folder: 'inbox',
      direction: 'inbound',
      fromName: 'Clara Mendoza',
      fromEmail: 'clara@northstarlabs.io',
      to: [`inbox@meetle.app`],
      cc: [],
      bcc: [],
      subject: 'Question about Q1 rollout timeline',
      textBody:
        'Hi team,\n\nThanks for sending over the proposal yesterday. Could we confirm whether onboarding for our 18 hosts includes custom HTML email templates?\n\nLooking forward to Thursday’s call.\n\nBest,\nClara',
      htmlBody:
        '<p>Hi team,</p><p>Thanks for sending over the proposal yesterday. Could we confirm whether onboarding for our 18 hosts includes custom HTML email templates?</p><p>Looking forward to Thursday’s call.</p><p>Best,<br/><strong>Clara Mendoza</strong> · Northstar Labs</p>',
      isHtml: true,
      read: false,
      starred: true,
      status: 'received',
      deliveryMode: 'inbound',
      labels: ['Lead', 'Priority'],
      createdAt: ago(3),
      updatedAt: ago(3),
    },
    {
      id: `em-${tenantId}-in-2`,
      tenantId,
      threadId: `thr-${tenantId}-2`,
      folder: 'inbox',
      direction: 'inbound',
      fromName: 'David Park',
      fromEmail: 'david.park@helioshealth.com',
      to: [`inbox@meetle.app`],
      cc: [],
      bcc: [],
      subject: 'Re: Security review & AWS SES setup',
      textBody:
        'Hello,\n\nOur IT lead approved the STARTTLS port 587 connection. Please let us know once the first campaign test email is ready.\n\nThanks,\nDavid',
      htmlBody:
        '<p>Hello,</p><p>Our IT lead approved the STARTTLS port 587 connection. Please let us know once the first campaign test email is ready.</p><p>Thanks,<br/>David Park</p>',
      isHtml: true,
      read: false,
      starred: false,
      status: 'received',
      deliveryMode: 'inbound',
      labels: ['IT'],
      createdAt: ago(9),
      updatedAt: ago(9),
    },
    {
      id: `em-${tenantId}-in-3`,
      tenantId,
      threadId: `thr-${tenantId}-3`,
      folder: 'inbox',
      direction: 'inbound',
      fromName: 'Hannah Reyes',
      fromEmail: 'hannah@vervecreative.co',
      to: [`inbox@meetle.app`],
      cc: [],
      bcc: [],
      subject: 'Loved the discovery meeting!',
      textBody:
        'Hi! Just wanted to thank you for the walkthrough. Excited to share the booking link with our producers next week.',
      htmlBody:
        '<p>Hi! Just wanted to thank you for the walkthrough. Excited to share the booking link with our producers next week.</p>',
      isHtml: true,
      read: true,
      starred: false,
      status: 'received',
      deliveryMode: 'inbound',
      labels: ['Client'],
      createdAt: ago(28),
      updatedAt: ago(28),
    },
    {
      id: `em-${tenantId}-sch-1`,
      tenantId,
      threadId: `thr-${tenantId}-4`,
      folder: 'scheduled',
      direction: 'outbound',
      fromName: workspaceName || 'MEETLE',
      fromEmail: 'no-reply@meetle.app',
      to: ['clara@northstarlabs.io'],
      cc: [],
      bcc: [],
      subject: 'Follow-up recap & next steps',
      textBody: 'Hi Clara,\n\nFollowing up with the onboarding timeline and HTML template deck.',
      htmlBody:
        '<p>Hi Clara,</p><p>Following up with the onboarding timeline and HTML template deck. Reply anytime if you would like to adjust the schedule.</p>',
      isHtml: true,
      read: true,
      starred: false,
      status: 'scheduled',
      deliveryMode: 'preview',
      scheduledAt: ahead(20),
      labels: ['Follow-up'],
      createdAt: ago(2),
      updatedAt: ago(2),
    },
  ];
}

export function parseRecipientsCsv(raw: string): Array<{ email: string; name?: string; company?: string }> {
  const lines = String(raw ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: Array<{ email: string; name?: string; company?: string }> = [];
  for (const line of lines) {
    // Support: "email, name, company" OR "Name <email>" OR bare "email"
    const angleMatch = /^([^<]+)<([^>]+)>$/.exec(line);
    if (angleMatch) {
      const email = normalizeEmailAddress(angleMatch[2]);
      if (email && !seen.has(email)) {
        seen.add(email);
        out.push({ email, name: sanitizeHeader(angleMatch[1], 100) });
      }
      continue;
    }
    const parts = line.split(/[,;\t]/).map((p) => p.trim().replace(/^["']|["']$/g, ''));
    const emailIdx = parts.findIndex((p) => EMAIL_REGEX.test(p));
    if (emailIdx === -1) continue;
    const email = normalizeEmailAddress(parts[emailIdx]);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    const others = parts.filter((_, idx) => idx !== emailIdx);
    out.push({
      email,
      name: others[0] ? sanitizeHeader(others[0], 100) : undefined,
      company: others[1] ? sanitizeHeader(others[1], 100) : undefined,
    });
    if (out.length >= 1000) break;
  }
  return out;
}

export function computeCampaignStats(recipients: CampaignRecipient[]) {
  let sent = 0;
  let queuedPreview = 0;
  let failed = 0;
  let suppressed = 0;
  for (const r of recipients) {
    if (r.status === 'sent') sent += 1;
    else if (r.status === 'queued_preview') queuedPreview += 1;
    else if (r.status === 'failed') failed += 1;
    else if (r.status === 'suppressed') suppressed += 1;
  }
  return {
    total: recipients.length,
    sent,
    queuedPreview,
    failed,
    suppressed,
  };
}
