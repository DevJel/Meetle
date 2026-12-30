import nodemailer from 'nodemailer';
import type { EmailOutboxItem, EnvLike } from '../src/types/meetle.ts';
import { getSmtpStatus, sanitizeHeader, type RenderedEmail } from './mailer.ts';

export interface SendEmailResult {
  delivered: boolean;
  deliveryMode: EmailOutboxItem['deliveryMode'];
  status: EmailOutboxItem['status'];
  errorMessage?: string;
}

export interface SendEmailOverrides {
  fromName?: string;
  replyTo?: string;
  cc?: string[];
  bcc?: string[];
  configurationSet?: string;
  isBulkCampaign?: boolean;
  unsubscribeUrl?: string;
}

export async function sendEmailViaAwsSmtp(
  env: EnvLike,
  to: string,
  rendered: RenderedEmail,
  overrides?: SendEmailOverrides,
): Promise<SendEmailResult> {
  const smtp = getSmtpStatus(env);

  if (!smtp.configured) {
    return {
      delivered: false,
      deliveryMode: 'preview',
      status: 'queued_preview',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure, // true for 465 TLS, false for 587 STARTTLS
      auth: {
        user: String(env.AWS_SES_SMTP_USER),
        pass: String(env.AWS_SES_SMTP_PASS),
      },
      requireTLS: !smtp.secure,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });

    const fromName = sanitizeHeader(
      overrides?.fromName?.trim() ||
        (typeof env.AWS_SES_FROM_NAME === 'string' && env.AWS_SES_FROM_NAME.trim()
          ? env.AWS_SES_FROM_NAME.trim()
          : 'MEETLE'),
      80,
    ).replace(/"/g, '');

    const safeTo = sanitizeHeader(to, 254);
    const safeSubject = sanitizeHeader(rendered.subject, 240);
    const headers: Record<string, string> = {
      'X-Meetle-Category': rendered.category,
    };

    if (overrides?.isBulkCampaign) {
      headers['Precedence'] = 'bulk';
      if (overrides.unsubscribeUrl && /^https?:\/\//i.test(overrides.unsubscribeUrl)) {
        headers['List-Unsubscribe'] = `<${sanitizeHeader(overrides.unsubscribeUrl, 240)}>`;
      }
    } else {
      headers['Auto-Submitted'] = 'auto-generated';
      headers['X-Auto-Response-Suppress'] = 'OOF, AutoReply';
    }

    const configSet = sanitizeHeader(
      overrides?.configurationSet?.trim() ||
        (typeof env.AWS_SES_CONFIGURATION_SET === 'string' ? env.AWS_SES_CONFIGURATION_SET : ''),
      120,
    );
    if (configSet) {
      headers['X-SES-CONFIGURATION-SET'] = configSet;
    }

    const replyTo = sanitizeHeader(
      overrides?.replyTo?.trim() ||
        (typeof env.AWS_SES_REPLY_TO === 'string' ? env.AWS_SES_REPLY_TO : ''),
      254,
    );

    const safeCc = overrides?.cc?.map((c) => sanitizeHeader(c, 254)).filter(Boolean);
    const safeBcc = overrides?.bcc?.map((c) => sanitizeHeader(c, 254)).filter(Boolean);

    await transporter.sendMail({
      from: `"${fromName}" <${sanitizeHeader(smtp.fromEmail, 254)}>`,
      to: safeTo,
      ...(safeCc && safeCc.length ? { cc: safeCc } : {}),
      ...(safeBcc && safeBcc.length ? { bcc: safeBcc } : {}),
      ...(replyTo ? { replyTo } : {}),
      subject: safeSubject,
      text: rendered.text,
      html: rendered.html,
      headers,
      ...(rendered.icsContent
        ? {
            icalEvent: {
              filename: 'invite.ics',
              method: rendered.icsMethod ?? 'REQUEST',
              content: rendered.icsContent,
            },
          }
        : {}),
    });

    return {
      delivered: true,
      deliveryMode: 'aws_ses_smtp',
      status: 'sent',
    };
  } catch (err) {
    return {
      delivered: false,
      deliveryMode: 'aws_ses_smtp',
      status: 'failed',
      errorMessage: err instanceof Error ? err.message : 'SMTP delivery failed',
    };
  }
}
