import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Code2,
  Copy,
  Eye,
  FileCode2,
  Forward,
  Inbox,
  LayoutTemplate,
  Mail,
  Megaphone,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  RotateCw,
  Search,
  Send,
  Settings as SettingsIcon,
  ShieldAlert,
  Star,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  CampaignAudienceType,
  EmailCampaign,
  EmailMessage,
  EmailOverviewSnapshot,
  EmailPlatformSettings,
  EmailTemplate,
  EmailTemplateCategory,
  LeadStage,
  Role,
} from '../types/meetle.ts';
import { api, copyText } from '../lib/api.ts';
import { SWATCH_PALETTE } from '../lib/colors.ts';
import { MeetleAnimatedLoader } from './MeetleIcons.tsx';
import {
  EMAIL_HTML_SNIPPETS,
  EMAIL_MERGE_TAGS,
  SafeEmailHtmlFrame,
} from './SafeEmailHtmlFrame.tsx';
import {
  EmailComposeModal,
  type ComposeInitialValues,
} from './EmailComposeModal.tsx';

type EmailSubtab =
  | 'inbox'
  | 'sent'
  | 'outbox'
  | 'scheduled'
  | 'campaigns'
  | 'templates'
  | 'settings';

interface EmailPlatformViewProps {
  activeRole: Role;
  userEmail: string;
  onToast: (msg: string) => void;
}

const TEMPLATE_CATEGORIES: Array<{ value: EmailTemplateCategory; label: string }> = [
  { value: 'newsletter', label: 'Newsletter' },
  { value: 'announcement', label: 'Announcement' },
  { value: 'outreach', label: 'Outreach' },
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'promotion', label: 'Promotion' },
  { value: 'transactional', label: 'Transactional' },
  { value: 'custom', label: 'Custom HTML' },
];

const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  proposal: 'Proposal',
  won: 'Won',
  lost: 'Lost',
};

function fmtTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function parseCsvClient(raw: string): Array<{ email: string; name?: string; company?: string }> {
  const regex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: Array<{ email: string; name?: string; company?: string }> = [];
  for (const line of lines) {
    const angle = /^([^<]+)<([^>]+)>$/.exec(line);
    if (angle) {
      const email = angle[2].trim().toLowerCase();
      if (regex.test(email) && !seen.has(email)) {
        seen.add(email);
        out.push({ email, name: angle[1].trim() });
      }
      continue;
    }
    const parts = line.split(/[,;\t]/).map((p) => p.trim().replace(/^["']|["']$/g, ''));
    const idx = parts.findIndex((p) => regex.test(p));
    if (idx === -1) continue;
    const email = parts[idx].toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    const rest = parts.filter((_, i) => i !== idx);
    out.push({ email, name: rest[0] || undefined, company: rest[1] || undefined });
  }
  return out;
}

function statusBadgeStyle(status: string): string {
  switch (status) {
    case 'sent':
    case 'received':
      return 'bg-[#1a9e6a]/12 text-[#1a9e6a]';
    case 'scheduled':
    case 'sending':
      return 'bg-[#2563eb]/12 text-[#2563eb]';
    case 'queued_preview':
    case 'queued':
    case 'partial':
    case 'draft':
    case 'paused':
      return 'bg-[#d97706]/12 text-[#b45309]';
    case 'failed':
      return 'bg-[var(--danger)]/12 text-[var(--danger)]';
    default:
      return 'bg-[var(--surface2)] text-[var(--muted)]';
  }
}

export function EmailPlatformView({ activeRole, userEmail, onToast }: EmailPlatformViewProps) {
  const canEdit = activeRole !== 'viewer';

  const [tab, setTab] = useState<EmailSubtab>('inbox');
  const [data, setData] = useState<EmailOverviewSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Mail list & viewer state
  const [search, setSearch] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [readerMode, setReaderMode] = useState<'html' | 'text'>('html');
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  // Compose modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeInitial, setComposeInitial] = useState<ComposeInitialValues | undefined>(undefined);

  // Campaigns builder state
  const [cmpEditorOpen, setCmpEditorOpen] = useState(false);
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [cmpName, setCmpName] = useState('');
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpPreheader, setCmpPreheader] = useState('');
  const [cmpTemplateId, setCmpTemplateId] = useState('');
  const [cmpHtml, setCmpHtml] = useState('');
  const [cmpText, setCmpText] = useState('');
  const [cmpAudience, setCmpAudience] = useState<CampaignAudienceType>('leads_all');
  const [cmpStage, setCmpStage] = useState<LeadStage>('qualified');
  const [cmpManualText, setCmpManualText] = useState('');
  const [cmpBatchSize, setCmpBatchSize] = useState(25);
  const [cmpDelayMs, setCmpDelayMs] = useState(250);
  const [cmpIncludeUnsub, setCmpIncludeUnsub] = useState(true);
  const [cmpScheduleAt, setCmpScheduleAt] = useState('');
  const [cmpPreviewMode, setCmpPreviewMode] = useState<'split' | 'code' | 'preview'>('split');
  const [cmpSaving, setCmpSaving] = useState(false);
  const [launchingCmpId, setLaunchingCmpId] = useState<string | null>(null);
  const [confirmBlastCmpId, setConfirmBlastCmpId] = useState<string | null>(null);
  const [testEmailTarget, setTestEmailTarget] = useState(userEmail);
  const [testingCmpId, setTestingCmpId] = useState<string | null>(null);
  const [confirmDeleteCmpId, setConfirmDeleteCmpId] = useState<string | null>(null);

  // Template editor state
  const [tplFilter, setTplFilter] = useState<string>('all');
  const [tplEditorOpen, setTplEditorOpen] = useState(false);
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState<EmailTemplateCategory>('newsletter');
  const [tplSubject, setTplSubject] = useState('');
  const [tplPreheader, setTplPreheader] = useState('');
  const [tplHtml, setTplHtml] = useState('');
  const [tplText, setTplText] = useState('');
  const [tplColor, setTplColor] = useState('#1a9e6a');
  const [tplPreviewMode, setTplPreviewMode] = useState<'split' | 'code' | 'preview'>('split');
  const [tplSaving, setTplSaving] = useState(false);
  const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(null);

  // Settings form state
  const [settingsDraft, setSettingsDraft] = useState<EmailPlatformSettings | null>(null);
  const [suppressedText, setSuppressedText] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [smtpTestEmail, setSmtpTestEmail] = useState(userEmail);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpTestResult, setSmtpTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const loadOverview = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    setError(null);
    try {
      const snap = await api.emailOverview();
      setData(snap);
      setSettingsDraft((prev) => prev || snap.settings);
      setSuppressedText((prev) =>
        prev || snap.settings.suppressedEmails.join('\n'),
      );
      setCmpBatchSize((prev) => prev || snap.settings.defaultBatchSize);
      setCmpDelayMs((prev) => prev ?? snap.settings.batchDelayMs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load email workspace.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const folderMessages = useMemo(() => {
    if (!data) return [];
    const targetFolder =
      tab === 'inbox' || tab === 'sent' || tab === 'outbox' || tab === 'scheduled'
        ? tab
        : 'inbox';
    const q = search.trim().toLowerCase();
    return data.messages.filter((m) => {
      if (m.folder !== targetFolder) return false;
      if (tab === 'inbox' && onlyUnread && m.read) return false;
      if (onlyStarred && !m.starred) return false;
      if (!q) return true;
      return (
        m.subject.toLowerCase().includes(q) ||
        m.fromName.toLowerCase().includes(q) ||
        m.fromEmail.toLowerCase().includes(q) ||
        m.to.some((t) => t.toLowerCase().includes(q)) ||
        m.textBody.toLowerCase().includes(q)
      );
    });
  }, [data, tab, search, onlyUnread, onlyStarred]);

  const selectedMessage = useMemo(() => {
    if (!data || !selectedMsgId) return null;
    return data.messages.find((m) => m.id === selectedMsgId) || null;
  }, [data, selectedMsgId]);

  const scheduledCampaigns = useMemo(
    () => (data?.campaigns || []).filter((c) => c.status === 'scheduled'),
    [data],
  );

  const filteredTemplates = useMemo(() => {
    if (!data) return [];
    if (tplFilter === 'all') return data.templates;
    return data.templates.filter((t) => t.category === tplFilter);
  }, [data, tplFilter]);

  function openCompose(init?: ComposeInitialValues) {
    setComposeInitial(init);
    setComposeOpen(true);
  }

  async function handleSelectMessage(msg: EmailMessage) {
    setSelectedMsgId(msg.id);
    setConfirmDeleteMsgId(null);
    if (!msg.read) {
      try {
        const res = await api.updateEmailMessage(msg.id, { read: true });
        setData((prev) =>
          prev
            ? {
                ...prev,
                messages: prev.messages.map((m) => (m.id === msg.id ? res.message : m)),
                counts: {
                  ...prev.counts,
                  inboxUnread: Math.max(0, prev.counts.inboxUnread - (msg.folder === 'inbox' ? 1 : 0)),
                },
              }
            : prev,
        );
      } catch {
        // ignore read update failure
      }
    }
  }

  async function handleToggleStar(msg: EmailMessage) {
    try {
      const res = await api.updateEmailMessage(msg.id, { starred: !msg.starred });
      setData((prev) =>
        prev
          ? { ...prev, messages: prev.messages.map((m) => (m.id === msg.id ? res.message : m)) }
          : prev,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update star.');
    }
  }

  async function handleToggleRead(msg: EmailMessage) {
    try {
      const res = await api.updateEmailMessage(msg.id, { read: !msg.read });
      setData((prev) =>
        prev
          ? { ...prev, messages: prev.messages.map((m) => (m.id === msg.id ? res.message : m)) }
          : prev,
      );
      void loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update message.');
    }
  }

  async function handleMoveFolder(msg: EmailMessage, folder: EmailMessage['folder']) {
    try {
      await api.moveEmailFolder(msg.id, folder);
      if (selectedMsgId === msg.id) setSelectedMsgId(null);
      onToast(folder === 'archived' ? 'Moved to Archive' : folder === 'trash' ? 'Moved to Trash' : `Moved to ${folder}`);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to move message.');
    }
  }

  async function handleDeleteMessage(id: string) {
    try {
      await api.deleteEmailMessage(id);
      if (selectedMsgId === id) setSelectedMsgId(null);
      setConfirmDeleteMsgId(null);
      onToast('Message deleted');
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  }

  async function handleRetryMessage(msg: EmailMessage) {
    setRetryingId(msg.id);
    try {
      const res = await api.retryEmailMessage(msg.id);
      onToast(
        res.message.status === 'sent'
          ? 'Email delivered via AWS SES SMTP'
          : res.message.errorMessage || 'Saved in Outbox preview',
      );
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setRetryingId(null);
    }
  }

  // ---- Campaigns helpers ----
  function startNewCampaign(tpl?: EmailTemplate) {
    setEditingCampaignId(null);
    setCmpName(tpl ? `${tpl.name} Campaign` : '');
    setCmpSubject(tpl ? tpl.subject : '');
    setCmpPreheader(tpl ? tpl.preheader : '');
    setCmpTemplateId(tpl ? tpl.id : '');
    setCmpHtml(
      tpl
        ? tpl.htmlBody
        : `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#101613;">\n  <h1 style="margin:0 0 12px 0;font-size:24px;font-weight:800;">Hi {{first_name}},</h1>\n  <p style="margin:0 0 16px 0;font-size:15px;line-height:1.65;color:#333d37;">Share your update with <strong>{{company}}</strong>.</p>\n</div>`,
    );
    setCmpText(tpl ? tpl.textBody : '');
    setCmpAudience('leads_all');
    setCmpManualText('');
    setCmpBatchSize(data?.settings.defaultBatchSize || 25);
    setCmpDelayMs(data?.settings.batchDelayMs ?? 250);
    setCmpIncludeUnsub(true);
    setCmpScheduleAt('');
    setCmpEditorOpen(true);
    setTab('campaigns');
  }

  function startEditCampaign(cmp: EmailCampaign) {
    setEditingCampaignId(cmp.id);
    setCmpName(cmp.name);
    setCmpSubject(cmp.subject);
    setCmpPreheader(cmp.preheader || '');
    setCmpTemplateId(cmp.templateId || '');
    setCmpHtml(cmp.htmlBody);
    setCmpText(cmp.textBody || '');
    setCmpAudience(cmp.audienceType);
    if (cmp.audienceStage) setCmpStage(cmp.audienceStage);
    setCmpManualText(
      cmp.audienceType === 'manual'
        ? cmp.recipients.map((r) => [r.email, r.name || '', r.company || ''].filter(Boolean).join(', ')).join('\n')
        : '',
    );
    setCmpBatchSize(cmp.batchSize);
    setCmpDelayMs(cmp.delayMs);
    setCmpIncludeUnsub(cmp.includeUnsubscribe);
    setCmpScheduleAt(cmp.scheduledAt ? cmp.scheduledAt.slice(0, 16) : '');
    setCmpEditorOpen(true);
  }

  async function handleSaveCampaign(launchImmediately: boolean) {
    if (!cmpName.trim() || !cmpSubject.trim() || !cmpHtml.trim()) {
      onToast('Campaign name, subject, and HTML body are required.');
      return;
    }
    const manualRecipients = cmpAudience === 'manual' ? parseCsvClient(cmpManualText) : undefined;
    if (cmpAudience === 'manual' && (!manualRecipients || manualRecipients.length === 0)) {
      onToast('Paste at least one valid email address for the manual audience.');
      return;
    }
    const scheduledAt =
      !launchImmediately && cmpScheduleAt ? new Date(cmpScheduleAt).toISOString() : undefined;

    setCmpSaving(true);
    try {
      let saved: EmailCampaign;
      if (editingCampaignId) {
        const res = await api.updateEmailCampaign(editingCampaignId, {
          name: cmpName.trim(),
          subject: cmpSubject.trim(),
          preheader: cmpPreheader.trim(),
          templateId: cmpTemplateId || undefined,
          htmlBody: cmpHtml,
          textBody: cmpText,
          audienceType: cmpAudience,
          audienceStage: cmpAudience === 'leads_stage' ? cmpStage : undefined,
          manualRecipients,
          scheduledAt: scheduledAt ?? null,
          batchSize: cmpBatchSize,
          delayMs: cmpDelayMs,
          includeUnsubscribe: cmpIncludeUnsub,
        });
        saved = res.campaign;
      } else {
        const res = await api.createEmailCampaign({
          name: cmpName.trim(),
          subject: cmpSubject.trim(),
          preheader: cmpPreheader.trim(),
          templateId: cmpTemplateId || undefined,
          htmlBody: cmpHtml,
          textBody: cmpText,
          audienceType: cmpAudience,
          audienceStage: cmpAudience === 'leads_stage' ? cmpStage : undefined,
          manualRecipients,
          scheduledAt,
          batchSize: cmpBatchSize,
          delayMs: cmpDelayMs,
          includeUnsubscribe: cmpIncludeUnsub,
        });
        saved = res.campaign;
      }

      if (launchImmediately) {
        setCmpEditorOpen(false);
        await handleBlastCampaign(saved.id);
      } else {
        onToast(scheduledAt ? 'Campaign scheduled' : 'Campaign saved as draft');
        setCmpEditorOpen(false);
        await loadOverview();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save campaign.');
    } finally {
      setCmpSaving(false);
    }
  }

  async function handleBlastCampaign(id: string) {
    setLaunchingCmpId(id);
    setConfirmBlastCmpId(null);
    try {
      const res = await api.sendEmailCampaign(id);
      const { sent, queuedPreview, failed, suppressed } = res.campaign.stats;
      if (sent > 0) {
        onToast(`Campaign sent: ${sent} delivered${failed ? `, ${failed} failed` : ''}${suppressed ? `, ${suppressed} suppressed` : ''}`);
      } else if (queuedPreview > 0) {
        onToast(`AWS SES not configured — ${queuedPreview} emails queued in Outbox preview.`);
      } else {
        onToast(`Campaign finished with ${failed} failed.`);
      }
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Campaign blast failed.');
    } finally {
      setLaunchingCmpId(null);
    }
  }

  async function handleSendCampaignTest(id: string) {
    setTestingCmpId(id);
    try {
      const res = await api.sendEmailCampaignTest(id, testEmailTarget || userEmail);
      onToast(
        res.delivered
          ? `Test sent to ${testEmailTarget || userEmail}`
          : res.errorMessage || 'AWS SES SMTP not configured — test not delivered externally.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Test send failed.');
    } finally {
      setTestingCmpId(null);
    }
  }

  async function handleDeleteCampaign(id: string) {
    try {
      await api.deleteEmailCampaign(id);
      setConfirmDeleteCmpId(null);
      onToast('Campaign deleted');
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete campaign.');
    }
  }

  async function handleCsvUpload(file: File | null) {
    if (!file) return;
    const text = await file.text();
    const parsed = parseCsvClient(text);
    if (!parsed.length) {
      onToast('No valid email addresses found in file.');
      return;
    }
    setCmpAudience('manual');
    setCmpManualText(
      parsed.map((r) => [r.email, r.name || '', r.company || ''].filter(Boolean).join(', ')).join('\n'),
    );
    onToast(`Loaded ${parsed.length} recipient${parsed.length === 1 ? '' : 's'} from CSV`);
  }

  // ---- Template helpers ----
  function startNewTemplate() {
    setEditingTplId(null);
    setTplName('');
    setTplCategory('newsletter');
    setTplSubject('');
    setTplPreheader('');
    setTplColor('#1a9e6a');
    setTplHtml(
      `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#101613;">\n  <h1 style="margin:0 0 12px 0;font-size:24px;font-weight:800;">Hello {{first_name}},</h1>\n  <p style="margin:0 0 16px 0;font-size:15px;line-height:1.65;color:#333d37;">Build your reusable HTML template here.</p>\n</div>`,
    );
    setTplText('');
    setTplEditorOpen(true);
  }

  function startEditTemplate(t: EmailTemplate) {
    setEditingTplId(t.id);
    setTplName(t.name);
    setTplCategory(t.category);
    setTplSubject(t.subject);
    setTplPreheader(t.preheader || '');
    setTplColor(t.accentColor || '#1a9e6a');
    setTplHtml(t.htmlBody);
    setTplText(t.textBody || '');
    setTplEditorOpen(true);
  }

  async function handleSaveTemplate() {
    if (!tplName.trim() || !tplSubject.trim() || !tplHtml.trim()) {
      onToast('Template name, subject, and HTML body are required.');
      return;
    }
    setTplSaving(true);
    try {
      if (editingTplId) {
        await api.updateEmailTemplate(editingTplId, {
          name: tplName.trim(),
          category: tplCategory,
          subject: tplSubject.trim(),
          preheader: tplPreheader.trim(),
          htmlBody: tplHtml,
          textBody: tplText,
          accentColor: tplColor,
        });
        onToast('Template updated');
      } else {
        await api.createEmailTemplate({
          name: tplName.trim(),
          category: tplCategory,
          subject: tplSubject.trim(),
          preheader: tplPreheader.trim(),
          htmlBody: tplHtml,
          textBody: tplText,
          accentColor: tplColor,
        });
        onToast('Template saved');
      }
      setTplEditorOpen(false);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save template.');
    } finally {
      setTplSaving(false);
    }
  }

  async function handleDeleteTemplate(id: string) {
    try {
      await api.deleteEmailTemplate(id);
      setConfirmDeleteTplId(null);
      onToast('Template deleted');
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete template.');
    }
  }

  // ---- Settings helpers ----
  async function handleSaveSettings() {
    if (!settingsDraft) return;
    setSavingSettings(true);
    try {
      const suppressedEmails = suppressedText
        .split(/[\n,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      const res = await api.updateEmailSettings({
        ...settingsDraft,
        suppressedEmails,
      });
      setSettingsDraft(res.settings);
      setSuppressedText(res.settings.suppressedEmails.join('\n'));
      onToast('Email settings saved');
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleVerifySmtp() {
    setTestingSmtp(true);
    setSmtpTestResult(null);
    try {
      const res = await api.verifyEmailSmtp(smtpTestEmail || userEmail);
      if (res.delivered) {
        setSmtpTestResult({
          ok: true,
          message: `Test email delivered via ${res.host}:${res.port} (${res.region}) to ${smtpTestEmail || userEmail}.`,
        });
      } else if (!res.configured) {
        setSmtpTestResult({
          ok: false,
          message: 'AWS SES SMTP credentials are not configured yet. Add AWS_SES_SMTP_USER, AWS_SES_SMTP_PASS, and AWS_SES_FROM_EMAIL in Settings > Secrets.',
        });
      } else {
        setSmtpTestResult({
          ok: false,
          message: res.errorMessage || 'SMTP connection failed.',
        });
      }
    } catch (err) {
      setSmtpTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to test SMTP.',
      });
    } finally {
      setTestingSmtp(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <MeetleAnimatedLoader size={56} label="Loading Email Platform…" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
        <p className="text-sm font-semibold text-[var(--danger)]">{error || 'Unable to load Email Platform.'}</p>
        <button
          type="button"
          onClick={() => void loadOverview(true)}
          className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)]"
        >
          Retry
        </button>
      </div>
    );
  }

  const subtabs: Array<{ key: EmailSubtab; label: string; Icon: typeof Inbox; count?: number }> = [
    { key: 'inbox', label: 'Inbox', Icon: Inbox, count: data.counts.inboxUnread || undefined },
    { key: 'sent', label: 'Sent', Icon: Send, count: data.counts.sent || undefined },
    { key: 'outbox', label: 'Outbox', Icon: Paperclip, count: data.counts.outbox || undefined },
    { key: 'scheduled', label: 'Scheduled', Icon: CalendarClock, count: data.counts.scheduled || undefined },
    { key: 'campaigns', label: 'Campaigns', Icon: Megaphone, count: data.campaigns.length || undefined },
    { key: 'templates', label: 'Templates', Icon: LayoutTemplate, count: data.templates.length || undefined },
    { key: 'settings', label: 'Settings', Icon: SettingsIcon },
  ];

  const isMailFolderTab = tab === 'inbox' || tab === 'sent' || tab === 'outbox';

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl tracking-tight text-[var(--ink)] sm:text-4xl">
            Email & Campaigns
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {data.smtp.configured
              ? `Powered by AWS SES SMTP (${data.smtp.region} · ${data.smtp.fromEmail})`
              : 'AWS SES SMTP preview mode — configure server secrets to deliver live'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview(true)}
            disabled={refreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-semibold transition hover:border-[var(--accent)]"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => startNewCampaign()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-semibold transition hover:border-[var(--accent)]"
              >
                <Megaphone size={14} /> New campaign
              </button>
              <button
                type="button"
                onClick={() => openCompose()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
              >
                <Plus size={14} /> Compose
              </button>
            </>
          )}
        </div>
      </div>

      {/* Slim KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Inbox Unread', value: data.counts.inboxUnread, sub: `${data.counts.inbox} total`, accent: '#1a9e6a' },
          { label: 'Sent Today', value: data.counts.sentToday, sub: `Cap ${data.settings.dailySendCap}/day`, accent: '#2563eb' },
          { label: 'Scheduled Queue', value: data.counts.scheduled, sub: 'Emails & campaigns', accent: '#8b5cf6' },
          {
            label: 'AWS SES Status',
            value: data.smtp.configured ? 'Connected' : 'Preview',
            sub: data.smtp.configured ? data.smtp.region : 'Set secrets to send',
            accent: data.smtp.configured ? '#1a9e6a' : '#d97706',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3"
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
              {kpi.label}
            </p>
            <p className="mt-1 text-xl font-extrabold tabular-nums" style={{ color: kpi.accent }}>
              {kpi.value}
            </p>
            <p className="text-[11px] text-[var(--muted)]">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Underline Subtabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-[var(--line)]" role="tablist" aria-label="Email sections">
        {subtabs.map(({ key, label, Icon, count }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(key);
                setSelectedMsgId(null);
              }}
              className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-sm font-semibold transition ${
                active ? 'text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={15} className={active ? 'text-[var(--accent)]' : ''} />
              {label}
              {count !== undefined && count > 0 && (
                <span className="ml-0.5 text-[11px] font-bold tabular-nums text-[var(--muted)]">
                  {count}
                </span>
              )}
              {active && (
                <span className="absolute inset-x-1 bottom-0 h-0.5 bg-[var(--accent)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* INBOX / SENT / OUTBOX */}
      {isMailFolderTab && (
        <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
          {/* Message List */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
            <div className="space-y-2 border-b border-[var(--line)] p-3">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Search ${tab}…`}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] py-1.5 pl-9 pr-3 text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                {tab === 'inbox' && (
                  <button
                    type="button"
                    onClick={() => setOnlyUnread((v) => !v)}
                    className={`rounded-md border px-2 py-1 transition ${
                      onlyUnread
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--line)] text-[var(--muted)]'
                    }`}
                  >
                    Unread only
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOnlyStarred((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 transition ${
                    onlyStarred
                      ? 'border-[#d97706] bg-[#d97706]/10 text-[#b45309]'
                      : 'border-[var(--line)] text-[var(--muted)]'
                  }`}
                >
                  <Star size={11} /> Starred
                </button>
                <span className="ml-auto text-[var(--muted)]">{folderMessages.length} shown</span>
              </div>
            </div>

            <div className="max-h-[600px] divide-y divide-[var(--line)] overflow-y-auto">
              {folderMessages.length === 0 ? (
                <div className="px-5 py-12 text-center">
                  <Mail size={28} className="mx-auto text-[var(--muted)]/50" />
                  <p className="mt-2 text-sm font-semibold">No messages in {tab}</p>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                    {tab === 'outbox'
                      ? 'Failed or preview-mode sends will appear here for one-click retry.'
                      : 'Compose a message or adjust your search filter.'}
                  </p>
                </div>
              ) : (
                folderMessages.map((msg) => {
                  const active = selectedMsgId === msg.id;
                  return (
                    <button
                      key={msg.id}
                      type="button"
                      onClick={() => void handleSelectMessage(msg)}
                      className={`block w-full px-4 py-3 text-left transition ${
                        active ? 'bg-[var(--accent-soft)]/60' : 'hover:bg-[var(--surface2)]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-1.5">
                          {!msg.read && tab === 'inbox' && (
                            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
                          )}
                          <span className={`truncate text-xs ${!msg.read ? 'font-extrabold text-[var(--ink)]' : 'font-semibold text-[var(--ink)]'}`}>
                            {msg.direction === 'inbound' ? msg.fromName || msg.fromEmail : msg.to.join(', ')}
                          </span>
                        </div>
                        <span className="shrink-0 text-[10px] text-[var(--muted)]">
                          {fmtTime(msg.sentAt || msg.createdAt)}
                        </span>
                      </div>
                      <p className={`mt-0.5 truncate text-xs ${!msg.read ? 'font-bold text-[var(--ink)]' : 'text-[var(--ink)]/90'}`}>
                        {msg.subject}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                        {msg.textBody.replace(/\s+/g, ' ').slice(0, 90)}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusBadgeStyle(msg.status)}`}>
                          {msg.status.replace('_', ' ')}
                        </span>
                        {msg.starred && <Star size={12} className="fill-[#d97706] text-[#d97706]" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Reading Pane */}
          <div className="flex min-h-[420px] flex-col rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
            {!selectedMessage ? (
              <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
                <Mail size={34} className="text-[var(--muted)]/40" />
                <p className="mt-3 text-sm font-bold">Select an email to read</p>
                <p className="mt-1 max-w-xs text-xs text-[var(--muted)]">
                  HTML messages render inside a strict sandboxed frame so scripts never execute.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] p-5">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-extrabold tracking-tight">{selectedMessage.subject}</h2>
                    <div className="mt-1.5 space-y-0.5 text-xs text-[var(--muted)]">
                      <p>
                        <strong className="text-[var(--ink)]">{selectedMessage.fromName}</strong> &lt;{selectedMessage.fromEmail}&gt;
                      </p>
                      <p>
                        To: {selectedMessage.to.join(', ')}
                        {selectedMessage.cc.length ? ` · Cc: ${selectedMessage.cc.join(', ')}` : ''}
                      </p>
                      <p>{fmtTime(selectedMessage.sentAt || selectedMessage.createdAt)}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleToggleStar(selectedMessage)}
                          aria-label="Toggle star"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] hover:border-[#d97706]"
                        >
                          <Star
                            size={14}
                            className={selectedMessage.starred ? 'fill-[#d97706] text-[#d97706]' : 'text-[var(--muted)]'}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleRead(selectedMessage)}
                          className="h-8 rounded-lg border border-[var(--line)] px-2.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                        >
                          Mark {selectedMessage.read ? 'unread' : 'read'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openCompose({
                              to: selectedMessage.direction === 'inbound' ? selectedMessage.fromEmail : selectedMessage.to.join(', '),
                              subject: selectedMessage.subject.startsWith('Re:')
                                ? selectedMessage.subject
                                : `Re: ${selectedMessage.subject}`,
                              threadId: selectedMessage.threadId,
                              htmlBody: `<p></p><br/><blockquote style="margin:12px 0 0 0;padding-left:12px;border-left:2px solid #e2e8e0;color:#66706a;font-size:13px;">On ${fmtTime(selectedMessage.createdAt)}, ${selectedMessage.fromName} wrote:<br/>${selectedMessage.textBody.replace(/\n/g, '<br/>')}</blockquote>`,
                              replyContextLabel: `Reply to ${selectedMessage.fromName}`,
                            })
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 text-[11px] font-semibold text-[var(--accent-ink)]"
                        >
                          <Reply size={13} /> Reply
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openCompose({
                              subject: selectedMessage.subject.startsWith('Fwd:')
                                ? selectedMessage.subject
                                : `Fwd: ${selectedMessage.subject}`,
                              htmlBody: `<p></p><hr style="border:none;border-top:1px solid #e2e8e0;margin:16px 0;"/><p style="font-size:12px;color:#66706a;"><strong>Forwarded message</strong> from ${selectedMessage.fromName} &lt;${selectedMessage.fromEmail}&gt;</p>${selectedMessage.htmlBody}`,
                              replyContextLabel: 'Forward email',
                            })
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                        >
                          <Forward size={13} /> Forward
                        </button>
                        {tab === 'outbox' && (
                          <button
                            type="button"
                            disabled={retryingId === selectedMessage.id}
                            onClick={() => void handleRetryMessage(selectedMessage)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-2.5 text-[11px] font-semibold text-[var(--accent)] disabled:opacity-50"
                          >
                            <RotateCw size={12} className={retryingId === selectedMessage.id ? 'animate-spin' : ''} /> Retry send
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleMoveFolder(selectedMessage, 'archived')}
                          aria-label="Archive"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]"
                        >
                          <Archive size={14} />
                        </button>
                        {confirmDeleteMsgId === selectedMessage.id ? (
                          <button
                            type="button"
                            onClick={() => void handleDeleteMessage(selectedMessage.id)}
                            className="h-8 rounded-lg bg-[var(--danger)] px-2.5 text-[11px] font-semibold text-white"
                          >
                            Confirm delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMsgId(selectedMessage.id)}
                            aria-label="Delete"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--muted)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {selectedMessage.errorMessage && (
                  <div className="mx-5 mt-4 rounded-xl border border-[#d97706]/35 bg-[#d97706]/10 px-3.5 py-2.5 text-xs font-medium text-[#b45309]">
                    {selectedMessage.errorMessage}
                  </div>
                )}

                <div className="flex items-center justify-between px-5 pt-3">
                  <div className="flex items-center gap-1 rounded-lg bg-[var(--surface2)] p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setReaderMode('html')}
                      className={`rounded-md px-2.5 py-1 ${readerMode === 'html' ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)]'}`}
                    >
                      HTML View
                    </button>
                    <button
                      type="button"
                      onClick={() => setReaderMode('text')}
                      className={`rounded-md px-2.5 py-1 ${readerMode === 'text' ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)]'}`}
                    >
                      Plain Text
                    </button>
                  </div>
                  {selectedMessage.labels.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {selectedMessage.labels.map((l) => (
                        <span key={l} className="rounded bg-[var(--surface2)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                          {l}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex-1 p-5">
                  {readerMode === 'html' ? (
                    <SafeEmailHtmlFrame
                      html={selectedMessage.htmlBody}
                      title={selectedMessage.subject}
                      minHeight={340}
                    />
                  ) : (
                    <pre className="whitespace-pre-wrap rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4 font-sans text-sm leading-relaxed">
                      {selectedMessage.textBody}
                    </pre>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SCHEDULED */}
      {tab === 'scheduled' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-extrabold">Scheduled Single Emails</h2>
                <p className="text-xs text-[var(--muted)]">Automatically dispatched via AWS SES SMTP when the scheduled time arrives.</p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openCompose()}
                  className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--accent)]"
                >
                  + Schedule email
                </button>
              )}
            </div>
            {folderMessages.length === 0 ? (
              <p className="px-5 py-10 text-center text-xs text-[var(--muted)]">No scheduled single emails right now.</p>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {folderMessages.map((msg) => (
                  <div key={msg.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{msg.subject}</p>
                      <p className="text-xs text-[var(--muted)]">
                        To: {msg.to.join(', ')} · Scheduled for <strong className="text-[var(--ink)]">{fmtTime(msg.scheduledAt)}</strong>
                      </p>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRetryMessage(msg)}
                          className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)]"
                        >
                          Send now
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMessage(msg.id)}
                          className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs font-semibold text-[var(--danger)] hover:border-[var(--danger)]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-extrabold">Scheduled Campaign Blasts</h2>
                <p className="text-xs text-[var(--muted)]">Multi-recipient campaigns queued for timed AWS SES batch delivery.</p>
              </div>
            </div>
            {scheduledCampaigns.length === 0 ? (
              <p className="px-5 py-10 text-center text-xs text-[var(--muted)]">No scheduled campaigns right now.</p>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {scheduledCampaigns.map((cmp) => (
                  <div key={cmp.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <p className="text-sm font-bold">{cmp.name}</p>
                      <p className="text-xs text-[var(--muted)]">
                        {cmp.stats.total} recipients · Sends <strong className="text-[var(--ink)]">{fmtTime(cmp.scheduledAt)}</strong>
                      </p>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleBlastCampaign(cmp.id)}
                          className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)]"
                        >
                          Launch now
                        </button>
                        <button
                          type="button"
                          onClick={() => void api.updateEmailCampaign(cmp.id, { scheduledAt: null }).then(() => loadOverview())}
                          className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs font-semibold"
                        >
                          Move to draft
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* CAMPAIGNS (Email Blasting) */}
      {tab === 'campaigns' && (
        <div className="space-y-5">
          {cmpEditorOpen ? (
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                <div>
                  <h2 className="text-base font-extrabold">{editingCampaignId ? 'Edit Campaign' : 'Create Email Blast Campaign'}</h2>
                  <p className="text-xs text-[var(--muted)]">Send personalized HTML campaigns through AWS SES SMTP with batch throttling & merge tags.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCmpEditorOpen(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)]"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Campaign name</label>
                  <input
                    type="text"
                    value={cmpName}
                    onChange={(e) => setCmpName(e.target.value)}
                    placeholder="e.g. Q1 Product Release Blast"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Load template</label>
                  <select
                    value={cmpTemplateId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setCmpTemplateId(id);
                      const t = data.templates.find((x) => x.id === id);
                      if (t) {
                        setCmpSubject(t.subject);
                        setCmpPreheader(t.preheader);
                        setCmpHtml(t.htmlBody);
                        setCmpText(t.textBody);
                      }
                    }}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  >
                    <option value="">Custom HTML</option>
                    {data.templates.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Subject line</label>
                  <input
                    type="text"
                    value={cmpSubject}
                    onChange={(e) => setCmpSubject(e.target.value)}
                    placeholder="Supports {{first_name}}, {{company}}, {{workspace}}"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Preview text (preheader)</label>
                  <input
                    type="text"
                    value={cmpPreheader}
                    onChange={(e) => setCmpPreheader(e.target.value)}
                    placeholder="Short inbox preview snippet"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              {/* Audience Targeting */}
              <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider">
                    <Users size={14} className="text-[var(--accent)]" /> Audience & Targeting
                  </h3>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--accent)]">
                    <Upload size={12} /> Import CSV / TXT
                    <input
                      type="file"
                      accept=".csv,.txt"
                      className="hidden"
                      onChange={(e) => void handleCsvUpload(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    { id: 'leads_all' as const, label: 'All CRM Leads', meta: `${data.leadStages.reduce((a, s) => a + s.count, 0)} contacts` },
                    { id: 'leads_stage' as const, label: 'Leads by Stage', meta: 'Filter pipeline' },
                    { id: 'bookings' as const, label: 'Booking Contacts', meta: `${data.bookingContactCount} unique` },
                    { id: 'manual' as const, label: 'Manual / CSV List', meta: 'Paste recipients' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCmpAudience(opt.id)}
                      className={`rounded-xl border p-3 text-left transition ${
                        cmpAudience === opt.id
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60'
                          : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--muted)]'
                      }`}
                    >
                      <p className="text-xs font-bold">{opt.label}</p>
                      <p className="text-[11px] text-[var(--muted)]">{opt.meta}</p>
                    </button>
                  ))}
                </div>

                {cmpAudience === 'leads_stage' && (
                  <select
                    value={cmpStage}
                    onChange={(e) => setCmpStage(e.target.value as LeadStage)}
                    className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold"
                  >
                    {data.leadStages.map((s) => (
                      <option key={s.stage} value={s.stage}>
                        {LEAD_STAGE_LABELS[s.stage]} ({s.count} leads)
                      </option>
                    ))}
                  </select>
                )}

                {cmpAudience === 'manual' && (
                  <div>
                    <textarea
                      rows={4}
                      value={cmpManualText}
                      onChange={(e) => setCmpManualText(e.target.value)}
                      placeholder={'One per line: email, name, company\nclara@northstarlabs.io, Clara Mendoza, Northstar Labs\nDavid Park <david@helioshealth.com>'}
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3 font-mono text-xs outline-none focus:border-[var(--accent)]"
                    />
                    <p className="mt-1 text-[11px] text-[var(--muted)]">
                      Detected {parseCsvClient(cmpManualText).length} valid unique email addresses.
                    </p>
                  </div>
                )}
              </div>

              {/* HTML Body Editor + Live Preview */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Insert HTML:</span>
                    {EMAIL_HTML_SNIPPETS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setCmpHtml((p) => p + s.html)}
                        className="rounded border border-[var(--line)] px-2 py-0.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                      >
                        + {s.label}
                      </button>
                    ))}
                    {EMAIL_MERGE_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setCmpHtml((p) => p + tag)}
                        className="rounded bg-[var(--surface2)] px-2 py-0.5 font-mono text-[10px] font-semibold"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-[var(--surface2)] p-0.5 text-[11px] font-semibold">
                    {(['code', 'split', 'preview'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCmpPreviewMode(m)}
                        className={`rounded px-2 py-1 capitalize ${cmpPreviewMode === m ? 'bg-[var(--surface)] shadow-sm' : 'text-[var(--muted)]'}`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={cmpPreviewMode === 'split' ? 'grid gap-3 lg:grid-cols-2' : 'block'}>
                  {cmpPreviewMode !== 'preview' && (
                    <textarea
                      rows={14}
                      value={cmpHtml}
                      onChange={(e) => setCmpHtml(e.target.value)}
                      spellCheck={false}
                      className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3 font-mono text-xs leading-relaxed outline-none focus:border-[var(--accent)]"
                    />
                  )}
                  {cmpPreviewMode !== 'code' && (
                    <SafeEmailHtmlFrame html={cmpHtml} title="Campaign HTML preview" minHeight={310} />
                  )}
                </div>
              </div>

              {/* Throttling & Scheduling */}
              <div className="grid gap-3 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Batch size</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={cmpBatchSize}
                    onChange={(e) => setCmpBatchSize(Number(e.target.value) || 25)}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Batch delay (ms)</label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={cmpDelayMs}
                    onChange={(e) => setCmpDelayMs(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Schedule (optional)</label>
                  <input
                    type="datetime-local"
                    value={cmpScheduleAt}
                    onChange={(e) => setCmpScheduleAt(e.target.value)}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 pt-5 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={cmpIncludeUnsub}
                    onChange={(e) => setCmpIncludeUnsub(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Include unsubscribe footer
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
                <button
                  type="button"
                  onClick={() => setCmpEditorOpen(false)}
                  className="rounded-lg border border-[var(--line)] px-4 py-2 text-xs font-semibold text-[var(--muted)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={cmpSaving}
                  onClick={() => void handleSaveCampaign(false)}
                  className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs font-semibold hover:border-[var(--accent)] disabled:opacity-50"
                >
                  {cmpScheduleAt ? 'Save & Schedule' : 'Save Draft'}
                </button>
                <button
                  type="button"
                  disabled={cmpSaving}
                  onClick={() => void handleSaveCampaign(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] disabled:opacity-50"
                >
                  <Megaphone size={14} /> {cmpSaving ? 'Saving…' : 'Save & Blast Now'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-5 py-4">
                <div>
                  <h2 className="text-sm font-extrabold">AWS SES Campaign Blasting</h2>
                  <p className="text-xs text-[var(--muted)]">
                    Target CRM leads, booking contacts, or imported CSV lists with personalized HTML emails and suppression protection.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="email"
                    value={testEmailTarget}
                    onChange={(e) => setTestEmailTarget(e.target.value)}
                    placeholder="Test email recipient"
                    className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-xs outline-none focus:border-[var(--accent)]"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => startNewCampaign()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)]"
                    >
                      <Plus size={14} /> Create campaign
                    </button>
                  )}
                </div>
              </div>

              {data.campaigns.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)] px-6 py-14 text-center">
                  <Megaphone size={32} className="mx-auto text-[var(--muted)]/40" />
                  <h3 className="mt-3 text-base font-extrabold">No campaigns yet</h3>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Create your first HTML email blast using a starter template or paste your own custom HTML.
                  </p>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => startNewCampaign()}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)]"
                    >
                      <Plus size={14} /> New campaign
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid gap-4">
                  {data.campaigns.map((cmp) => (
                    <div key={cmp.id} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-extrabold">{cmp.name}</h3>
                            <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusBadgeStyle(cmp.status)}`}>
                              {cmp.status.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--muted)]">
                            Subject: <span className="font-semibold text-[var(--ink)]">{cmp.subject}</span>
                            {cmp.scheduledAt ? ` · Scheduled ${fmtTime(cmp.scheduledAt)}` : ''}
                            {cmp.sentAt ? ` · Dispatched ${fmtTime(cmp.sentAt)}` : ''}
                          </p>
                        </div>

                        {canEdit && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditCampaign(cmp)}
                              className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs font-semibold hover:border-[var(--accent)]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={testingCmpId === cmp.id}
                              onClick={() => void handleSendCampaignTest(cmp.id)}
                              className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs font-semibold hover:border-[var(--accent)] disabled:opacity-50"
                            >
                              {testingCmpId === cmp.id ? 'Testing…' : 'Send test'}
                            </button>
                            {confirmBlastCmpId === cmp.id ? (
                              <button
                                type="button"
                                disabled={launchingCmpId === cmp.id}
                                onClick={() => void handleBlastCampaign(cmp.id)}
                                className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)]"
                              >
                                {launchingCmpId === cmp.id ? 'Blasting…' : `Confirm (${cmp.stats.total})`}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmBlastCmpId(cmp.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] px-3 py-1.5 text-xs font-semibold text-[var(--bg)]"
                              >
                                <Send size={12} /> {cmp.status === 'sent' ? 'Re-blast' : 'Blast now'}
                              </button>
                            )}
                            {confirmDeleteCmpId === cmp.id ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteCampaign(cmp.id)}
                                className="rounded-lg bg-[var(--danger)] px-2.5 py-1.5 text-xs font-semibold text-white"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCmpId(cmp.id)}
                                aria-label="Delete campaign"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--muted)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Stats Bar */}
                      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                        {[
                          { label: 'Audience', val: cmp.stats.total, cls: 'text-[var(--ink)]' },
                          { label: 'Delivered', val: cmp.stats.sent, cls: 'text-[#1a9e6a]' },
                          { label: 'Preview Queue', val: cmp.stats.queuedPreview, cls: 'text-[#b45309]' },
                          { label: 'Failed', val: cmp.stats.failed, cls: 'text-[var(--danger)]' },
                          { label: 'Suppressed', val: cmp.stats.suppressed, cls: 'text-[var(--muted)]' },
                        ].map((s) => (
                          <div key={s.label} className="rounded-lg bg-[var(--bg)] px-3 py-2">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">{s.label}</p>
                            <p className={`text-lg font-extrabold tabular-nums ${s.cls}`}>{s.val}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TEMPLATES */}
      {tab === 'templates' && (
        <div className="space-y-4">
          {tplEditorOpen ? (
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                <div>
                  <h2 className="text-base font-extrabold">{editingTplId ? 'Edit HTML Template' : 'New HTML Email Template'}</h2>
                  <p className="text-xs text-[var(--muted)]">Supports full HTML, inline CSS, table layouts, and merge tags.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setTplEditorOpen(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)]"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Name</label>
                  <input
                    type="text"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="Template name"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Category</label>
                  <select
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value as EmailTemplateCategory)}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
                  >
                    {TEMPLATE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Default Subject</label>
                  <input
                    type="text"
                    value={tplSubject}
                    onChange={(e) => setTplSubject(e.target.value)}
                    placeholder="Subject line"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Accent Color</label>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                    {SWATCH_PALETTE.slice(0, 7).map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        aria-label={sw.name}
                        onClick={() => setTplColor(sw.hex)}
                        className={`h-6 w-6 rounded-full border-2 ${tplColor === sw.hex ? 'border-[var(--ink)] scale-110' : 'border-transparent'}`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {EMAIL_HTML_SNIPPETS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setTplHtml((p) => p + s.html)}
                      className="rounded border border-[var(--line)] px-2 py-0.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                    >
                      + {s.label}
                    </button>
                  ))}
                  {EMAIL_MERGE_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setTplHtml((p) => p + tag)}
                      className="rounded bg-[var(--surface2)] px-2 py-0.5 font-mono text-[10px] font-semibold"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-[var(--surface2)] p-0.5 text-[11px] font-semibold">
                  {(['code', 'split', 'preview'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTplPreviewMode(m)}
                      className={`rounded px-2 py-1 capitalize ${tplPreviewMode === m ? 'bg-[var(--surface)] shadow-sm' : 'text-[var(--muted)]'}`}
                    >
                      {m === 'code' ? <span className="inline-flex items-center gap-1"><Code2 size={11} /> HTML</span> : m === 'preview' ? <span className="inline-flex items-center gap-1"><Eye size={11} /> Preview</span> : 'Split'}
                    </button>
                  ))}
                </div>
              </div>

              <div className={tplPreviewMode === 'split' ? 'grid gap-3 lg:grid-cols-2' : 'block'}>
                {tplPreviewMode !== 'preview' && (
                  <textarea
                    rows={14}
                    value={tplHtml}
                    onChange={(e) => setTplHtml(e.target.value)}
                    spellCheck={false}
                    className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3 font-mono text-xs leading-relaxed outline-none focus:border-[var(--accent)]"
                  />
                )}
                {tplPreviewMode !== 'code' && (
                  <SafeEmailHtmlFrame html={tplHtml} title="Template preview" minHeight={310} />
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-[var(--line)] pt-3">
                <button
                  type="button"
                  onClick={() => setTplEditorOpen(false)}
                  className="rounded-lg border border-[var(--line)] px-4 py-2 text-xs font-semibold text-[var(--muted)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={tplSaving}
                  onClick={() => void handleSaveTemplate()}
                  className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] disabled:opacity-50"
                >
                  {tplSaving ? 'Saving…' : 'Save template'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTplFilter('all')}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      tplFilter === 'all' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--line)] text-[var(--muted)]'
                    }`}
                  >
                    All ({data.templates.length})
                  </button>
                  {TEMPLATE_CATEGORIES.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setTplFilter(c.value)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        tplFilter === c.value ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--line)] text-[var(--muted)]'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={startNewTemplate}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)]"
                  >
                    <FileCode2 size={14} /> New HTML template
                  </button>
                )}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {filteredTemplates.map((tpl) => (
                  <div key={tpl.id} className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
                    <div className="h-1.5 w-full" style={{ backgroundColor: tpl.accentColor || '#1a9e6a' }} />
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-extrabold">{tpl.name}</h3>
                          <p className="truncate text-xs text-[var(--muted)]">{tpl.subject}</p>
                        </div>
                        <span className="shrink-0 rounded bg-[var(--surface2)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--muted)]">
                          {tpl.category.replace('_', ' ')}
                        </span>
                      </div>

                      <div className="mt-3">
                        <SafeEmailHtmlFrame html={tpl.htmlBody} title={tpl.name} minHeight={200} />
                      </div>

                      {canEdit && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startNewCampaign(tpl)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-ink)]"
                          >
                            <Megaphone size={12} /> Use in campaign
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openCompose({
                                subject: tpl.subject,
                                htmlBody: tpl.htmlBody,
                                textBody: tpl.textBody,
                                templateId: tpl.id,
                              })
                            }
                            className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                          >
                            Compose
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditTemplate(tpl)}
                            className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                          >
                            Edit HTML
                          </button>
                          {confirmDeleteTplId === tpl.id ? (
                            <button
                              type="button"
                              onClick={() => void handleDeleteTemplate(tpl.id)}
                              className="rounded-lg bg-[var(--danger)] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTplId(tpl.id)}
                              aria-label="Delete template"
                              className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--muted)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* SETTINGS */}
      {tab === 'settings' && settingsDraft && (
        <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-4">
              <h2 className="text-sm font-extrabold">Sender Identity & Signature</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">From Name</label>
                  <input
                    type="text"
                    value={settingsDraft.fromName}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, fromName: e.target.value })}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Reply-To Address</label>
                  <input
                    type="email"
                    value={settingsDraft.replyTo}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, replyTo: e.target.value })}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Default HTML Signature</label>
                <textarea
                  rows={4}
                  value={settingsDraft.defaultSignatureHtml}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, defaultSignatureHtml: e.target.value })}
                  spellCheck={false}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] p-3 font-mono text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-4">
              <h2 className="text-sm font-extrabold">Campaign Blasting & Compliance</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Default Batch Size</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={settingsDraft.defaultBatchSize}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, defaultBatchSize: Number(e.target.value) || 25 })}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Batch Delay (ms)</label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={settingsDraft.batchDelayMs}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, batchDelayMs: Number(e.target.value) || 0 })}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Daily Send Cap</label>
                  <input
                    type="number"
                    min={10}
                    max={50000}
                    value={settingsDraft.dailySendCap}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, dailySendCap: Number(e.target.value) || 500 })}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">AWS SES Configuration Set (optional)</label>
                  <input
                    type="text"
                    value={settingsDraft.sesConfigurationSet}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, sesConfigurationSet: e.target.value })}
                    placeholder="e.g. meetle-prod-events"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Mailing Address (footer)</label>
                  <input
                    type="text"
                    value={settingsDraft.companyAddress}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, companyAddress: e.target.value })}
                    placeholder="Street, City, Country"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={settingsDraft.includeUnsubscribeFooter}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, includeUnsubscribeFooter: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Automatically append compliance unsubscribe footer on bulk campaigns
              </label>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Footer text</label>
                <input
                  type="text"
                  value={settingsDraft.unsubscribeFooterText}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, unsubscribeFooterText: e.target.value })}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">Suppression / Unsubscribe List (one email per line)</label>
                <textarea
                  rows={4}
                  value={suppressedText}
                  onChange={(e) => setSuppressedText(e.target.value)}
                  placeholder="optout@example.com"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] p-3 font-mono text-xs"
                />
              </div>
              {canEdit && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSaveSettings()}
                    className="rounded-lg bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-ink)] disabled:opacity-50"
                  >
                    {savingSettings ? 'Saving…' : 'Save email settings'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right column: AWS SES Relay Status & Inbound Webhook */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-3">
              <div className="flex items-center gap-2">
                {data.smtp.configured ? (
                  <CheckCircle2 size={18} className="text-[#1a9e6a]" />
                ) : (
                  <ShieldAlert size={18} className="text-[#d97706]" />
                )}
                <h3 className="text-sm font-extrabold">AWS SES SMTP Relay</h3>
              </div>
              <p className="text-xs text-[var(--muted)]">
                SMTP usernames and passwords stay strictly on the server via environment secrets — never stored in the browser.
              </p>
              <dl className="space-y-1.5 rounded-xl bg-[var(--bg)] p-3 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--muted)]">Host</dt>
                  <dd className="truncate font-mono font-semibold">{data.smtp.host}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--muted)]">Port</dt>
                  <dd className="font-mono font-semibold">{data.smtp.port} ({data.smtp.secure ? 'TLS' : 'STARTTLS'})</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--muted)]">Region</dt>
                  <dd className="font-mono font-semibold">{data.smtp.region}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--muted)]">From</dt>
                  <dd className="truncate font-mono font-semibold">{data.smtp.fromEmail}</dd>
                </div>
              </dl>

              {!data.smtp.configured && (
                <p className="rounded-lg border border-[#d97706]/30 bg-[#d97706]/10 p-2.5 text-[11px] text-[#b45309]">
                  Set <span className="font-mono font-bold">AWS_SES_SMTP_USER</span>,{' '}
                  <span className="font-mono font-bold">AWS_SES_SMTP_PASS</span>, and{' '}
                  <span className="font-mono font-bold">AWS_SES_FROM_EMAIL</span> in{' '}
                  <strong>Settings &gt; Secrets</strong> to deliver live emails.
                </p>
              )}

              {canEdit && (
                <div className="space-y-2 pt-1">
                  <input
                    type="email"
                    value={smtpTestEmail}
                    onChange={(e) => setSmtpTestEmail(e.target.value)}
                    placeholder="Send test email to..."
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={testingSmtp}
                    onClick={() => void handleVerifySmtp()}
                    className="w-full rounded-lg bg-[var(--ink)] px-3 py-2 text-xs font-semibold text-[var(--bg)] disabled:opacity-50"
                  >
                    {testingSmtp ? 'Testing AWS SES…' : 'Send SMTP test email'}
                  </button>
                  {smtpTestResult && (
                    <p
                      className={`rounded-lg px-3 py-2 text-[11px] font-medium ${
                        smtpTestResult.ok
                          ? 'bg-[#1a9e6a]/12 text-[#1a9e6a]'
                          : 'bg-[var(--danger)]/10 text-[var(--danger)]'
                      }`}
                    >
                      {smtpTestResult.message}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-2.5">
              <h3 className="text-sm font-extrabold">Inbound Inbox Webhook</h3>
              <p className="text-xs text-[var(--muted)]">
                Connect AWS SES receipt rules (via SNS/Lambda) to pipe incoming emails directly into your Inbox tab.
              </p>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg)] px-3 py-2 font-mono text-[11px]">
                <span className="truncate">POST /api/email/inbound</span>
                <button
                  type="button"
                  onClick={() => {
                    copyText(`${window.location.origin}/api/email/inbound`);
                    onToast('Webhook URL copied');
                  }}
                  aria-label="Copy webhook URL"
                  className="shrink-0 text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  <Copy size={13} />
                </button>
              </div>
              <p className="text-[11px] text-[var(--muted)]">
                Status:{' '}
                <strong className={data.inboundWebhookConfigured ? 'text-[#1a9e6a]' : 'text-[#b45309]'}>
                  {data.inboundWebhookConfigured ? 'Secret configured' : 'Set EMAIL_INBOUND_SECRET in Secrets'}
                </strong>
                . Send header <span className="font-mono">x-meetle-inbound-secret</span> with JSON payload.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Compose / Reply / Forward Modal */}
      {composeOpen && (
        <EmailComposeModal
          templates={data.templates}
          defaultReplyTo={data.settings.replyTo}
          initial={composeInitial}
          smtpConfigured={data.smtp.configured}
          onClose={() => setComposeOpen(false)}
          onSend={async (payload) => {
            const res = await api.sendEmailMessage(payload);
            if (payload.scheduledAt) {
              onToast('Email scheduled');
            } else if (res.message.status === 'sent') {
              onToast('Email sent via AWS SES SMTP');
            } else {
              onToast(res.message.errorMessage || 'Saved in Outbox preview');
            }
            await loadOverview();
          }}
        />
      )}
    </div>
  );
}
