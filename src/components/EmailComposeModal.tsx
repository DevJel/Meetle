import { useState } from 'react';
import {
  CalendarClock,
  Code2,
  Eye,
  FileText,
  Send,
  X,
} from 'lucide-react';
import type { EmailTemplate } from '../types/meetle.ts';
import {
  EMAIL_HTML_SNIPPETS,
  EMAIL_MERGE_TAGS,
  SafeEmailHtmlFrame,
} from './SafeEmailHtmlFrame.tsx';

export interface ComposeInitialValues {
  to?: string;
  cc?: string;
  subject?: string;
  htmlBody?: string;
  textBody?: string;
  isHtml?: boolean;
  threadId?: string;
  templateId?: string;
  replyContextLabel?: string;
}

interface EmailComposeModalProps {
  templates: EmailTemplate[];
  defaultReplyTo?: string;
  initial?: ComposeInitialValues;
  smtpConfigured: boolean;
  onClose: () => void;
  onSend: (payload: {
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    htmlBody?: string;
    textBody?: string;
    isHtml: boolean;
    replyTo?: string;
    threadId?: string;
    scheduledAt?: string;
    templateId?: string;
  }) => Promise<void>;
}

function splitEmails(raw: string): string[] {
  return raw
    .split(/[,;\n\r]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function EmailComposeModal({
  templates,
  defaultReplyTo = '',
  initial,
  smtpConfigured,
  onClose,
  onSend,
}: EmailComposeModalProps) {
  const [to, setTo] = useState(initial?.to || '');
  const [cc, setCc] = useState(initial?.cc || '');
  const [bcc, setBcc] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initial?.cc));
  const [subject, setSubject] = useState(initial?.subject || '');
  const [isHtml, setIsHtml] = useState(initial?.isHtml !== false);
  const [htmlBody, setHtmlBody] = useState(
    initial?.htmlBody ||
      `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#1d2420;">Hi there,</p>\n<p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#333d37;">Write your message here or insert an HTML block below.</p>`,
  );
  const [textBody, setTextBody] = useState(initial?.textBody || '');
  const [templateId, setTemplateId] = useState(initial?.templateId || '');
  const [viewMode, setViewMode] = useState<'code' | 'split' | 'preview'>('split');
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleApplyTemplate(nextId: string) {
    setTemplateId(nextId);
    const tpl = templates.find((t) => t.id === nextId);
    if (!tpl) return;
    if (!subject.trim()) setSubject(tpl.subject);
    setIsHtml(true);
    setHtmlBody(tpl.htmlBody);
    setTextBody(tpl.textBody || '');
  }

  function insertSnippet(snippet: string) {
    if (isHtml) {
      setHtmlBody((prev) => prev + snippet);
    } else {
      setTextBody((prev) => prev + snippet);
    }
  }

  async function handleSubmit(asSchedule: boolean) {
    setError(null);
    const toList = splitEmails(to);
    if (!toList.length) {
      setError('Enter at least one recipient email address.');
      return;
    }
    if (!subject.trim()) {
      setError('Subject line is required.');
      return;
    }
    if (asSchedule) {
      if (!scheduledAt) {
        setError('Pick a future date and time to schedule this email.');
        return;
      }
      const d = new Date(scheduledAt);
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
        setError('Scheduled time must be in the future.');
        return;
      }
    }

    setSending(true);
    try {
      await onSend({
        to: toList,
        cc: splitEmails(cc),
        bcc: splitEmails(bcc),
        subject: subject.trim(),
        htmlBody: isHtml ? htmlBody : undefined,
        textBody: isHtml ? textBody : textBody,
        isHtml,
        replyTo: defaultReplyTo || undefined,
        threadId: initial?.threadId,
        scheduledAt: asSchedule && scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
        templateId: templateId || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send email.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Compose email"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-base font-extrabold tracking-tight">
              {initial?.replyContextLabel || 'Compose Email'}
            </h2>
            <p className="text-[11px] text-[var(--muted)]">
              {smtpConfigured
                ? 'Delivered live via AWS SES SMTP'
                : 'AWS SES SMTP not configured — emails save in Outbox preview'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--muted)] transition hover:text-[var(--ink)]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Fields */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {error && (
            <div className="rounded-xl border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3.5 py-2.5 text-xs font-semibold text-[var(--danger)]">
              {error}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                To
              </label>
              <input
                type="text"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="name@company.com, teammate@company.com"
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => setShowCcBcc((v) => !v)}
                className="h-[38px] rounded-lg border border-[var(--line)] px-3 text-xs font-semibold text-[var(--muted)] transition hover:text-[var(--ink)]"
              >
                {showCcBcc ? 'Hide Cc/Bcc' : 'Cc / Bcc'}
              </button>
            </div>
          </div>

          {showCcBcc && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Cc
                </label>
                <input
                  type="text"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="cc@company.com"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Bcc
                </label>
                <input
                  type="text"
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                  placeholder="bcc@company.com"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-[1fr_240px]">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Write a clear subject line"
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm font-medium outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                Load Template
              </label>
              <select
                value={templateId}
                onChange={(e) => handleApplyTemplate(e.target.value)}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
              >
                <option value="">Blank message</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Mode & HTML snippet bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--line)] py-2.5">
            <div className="flex items-center gap-1 rounded-lg bg-[var(--surface2)] p-0.5">
              <button
                type="button"
                onClick={() => setIsHtml(true)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  isHtml ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)]'
                }`}
              >
                <Code2 size={13} /> HTML Mode
              </button>
              <button
                type="button"
                onClick={() => setIsHtml(false)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  !isHtml ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)]'
                }`}
              >
                <FileText size={13} /> Plain Text
              </button>
            </div>

            {isHtml && (
              <div className="flex items-center gap-1 rounded-lg bg-[var(--surface2)] p-0.5">
                {(['code', 'split', 'preview'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setViewMode(m)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition ${
                      viewMode === m ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)]'
                    }`}
                  >
                    {m === 'preview' ? (
                      <span className="inline-flex items-center gap-1"><Eye size={12} /> Preview</span>
                    ) : (
                      m
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {isHtml && viewMode !== 'preview' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                Insert block:
              </span>
              {EMAIL_HTML_SNIPPETS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => insertSnippet(s.html)}
                  className="rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-1 text-[11px] font-semibold transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  + {s.label}
                </button>
              ))}
              <span className="ml-2 text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                Tags:
              </span>
              {EMAIL_MERGE_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => insertSnippet(tag)}
                  className="rounded-md border border-[var(--line)] bg-[var(--surface2)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                >
                  {tag}
                </button>
              ))}
            </div>
          )}

          {/* Editor & Live Sandboxed Preview */}
          {isHtml ? (
            <div className={viewMode === 'split' ? 'grid gap-3 lg:grid-cols-2' : 'block'}>
              {viewMode !== 'preview' && (
                <textarea
                  value={htmlBody}
                  onChange={(e) => setHtmlBody(e.target.value)}
                  rows={12}
                  spellCheck={false}
                  placeholder="Paste or write responsive HTML email markup..."
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3 font-mono text-xs leading-relaxed outline-none focus:border-[var(--accent)]"
                />
              )}
              {viewMode !== 'code' && (
                <SafeEmailHtmlFrame html={htmlBody} title="Composed HTML preview" minHeight={270} />
              )}
            </div>
          ) : (
            <textarea
              value={textBody}
              onChange={(e) => setTextBody(e.target.value)}
              rows={12}
              placeholder="Write your plain-text email..."
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3 text-sm leading-relaxed outline-none focus:border-[var(--accent)]"
            />
          )}

          {/* Schedule row */}
          {scheduleOpen && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/50 px-3.5 py-2.5">
              <CalendarClock size={16} className="text-[var(--accent)]" />
              <span className="text-xs font-semibold">Schedule send time:</span>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSubmit(true)}
                className="rounded-lg bg-[var(--ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--bg)] transition hover:opacity-90 disabled:opacity-50"
              >
                {sending ? 'Scheduling…' : 'Confirm schedule'}
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg)] px-5 py-3">
          <button
            type="button"
            onClick={() => setScheduleOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold transition hover:border-[var(--accent)]"
          >
            <CalendarClock size={14} /> {scheduleOpen ? 'Hide schedule' : 'Schedule send'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--line)] px-4 py-2 text-xs font-semibold text-[var(--muted)] transition hover:text-[var(--ink)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSubmit(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] transition hover:opacity-90 disabled:opacity-50"
            >
              <Send size={14} /> {sending ? 'Sending…' : smtpConfigured ? 'Send now' : 'Queue in Outbox'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
