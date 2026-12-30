import nodemailer from 'nodemailer';
import type { EmailOutboxItem, EnvLike } from '../src/types/meetle.ts';
import { getSmtpStatus, sanitizeHeader, type RenderedEmail } from './mailer.ts';

export interface SendEmailResult {
  delivered: boolean;
  deliveryMode: EmailOutboxItem['deliveryMode'];
  status: EmailOutboxItem['status'];
  errorMessage?: string;
}

export async function sendEmailViaAwsSmtp(
  env: EnvLike,
  to: string,
  rendered: RenderedEmail,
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
      typeof env.AWS_SES_FROM_NAME === 'string' && env.AWS_SES_FROM_NAME.trim()
        ? env.AWS_SES_FROM_NAME.trim()
        : 'MEETLE',
      80,
    ).replace(/"/g, '');

    const safeTo = sanitizeHeader(to, 254);
    const safeSubject = sanitizeHeader(rendered.subject, 240);
    const headers: Record<string, string> = {
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'OOF, AutoReply',
      'X-Meetle-Category': rendered.category,
    };

    const configSet =
      typeof env.AWS_SES_CONFIGURATION_SET === 'string'
        ? sanitizeHeader(env.AWS_SES_CONFIGURATION_SET, 120)
        : '';
    if (configSet) {
      headers['X-SES-CONFIGURATION-SET'] = configSet;
    }

    const replyTo =
      typeof env.AWS_SES_REPLY_TO === 'string' ? sanitizeHeader(env.AWS_SES_REPLY_TO, 254) : '';

    await transporter.sendMail({
      from: `"${fromName}" <${sanitizeHeader(smtp.fromEmail, 254)}>`,
      to: safeTo,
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
