import nodemailer from 'nodemailer';
import type { EmailOutboxItem, EnvLike } from '../src/types/meetle.ts';
import { getSmtpStatus, type RenderedEmail } from './mailer.ts';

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
      secure: smtp.secure, // true for 465, false for 587 STARTTLS
      auth: {
        user: String(env.AWS_SES_SMTP_USER),
        pass: String(env.AWS_SES_SMTP_PASS),
      },
      requireTLS: !smtp.secure,
    });

    const fromName =
      typeof env.AWS_SES_FROM_NAME === 'string' && env.AWS_SES_FROM_NAME.trim()
        ? env.AWS_SES_FROM_NAME.trim()
        : 'MEETLE';

    await transporter.sendMail({
      from: `"${fromName.replace(/["\r\n]/g, '')}" <${smtp.fromEmail}>`,
      to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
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
