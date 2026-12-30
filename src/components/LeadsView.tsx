import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent } from 'react';
import {
  BarChart3,
  CalendarClock,
  Download,
  Import,
  Kanban,
  List,
  Palette,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
} from 'lucide-react';
import type {
  Booking,
  Lead,
  LeadActivity,
  LeadSource,
  LeadStage,
  Role,
} from '../types/meetle.ts';
import { api } from '../lib/api.ts';
import { toDateKey } from '../lib/dates.ts';
import { SWATCH_PALETTE, hexAlpha, isHexColor } from '../lib/colors.ts';
import { MeetleAnimatedLoader, MeetleErrorShieldSvg } from './MeetleIcons.tsx';
import { LeadDrawer } from './LeadDrawer.tsx';

type LeadSubtab = 'pipeline' | 'list' | 'followups' | 'analytics';

const STAGES: Array<{ id: LeadStage; label: string; weight: number }> = [
  { id: 'new', label: 'New', weight: 0.1 },
  { id: 'contacted', label: 'Contacted', weight: 0.25 },
  { id: 'qualified', label: 'Qualified', weight: 0.5 },
  { id: 'proposal', label: 'Proposal', weight: 0.75 },
  { id: 'won', label: 'Won', weight: 1 },
  { id: 'lost', label: 'Lost', weight: 0 },
];

const DEFAULT_STAGE_COLORS: Record<LeadStage, string> = {
  new: '#3b82f6',
  contacted: '#8b5cf6',
  qualified: '#0d9488',
  proposal: '#d97706',
  won: '#1a9e6a',
  lost: '#64748b',
};

const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';

function formatMoney(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `$${amount.toLocaleString()}`;
  }
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function LeadsView({
  bookings,
  activeRole,
  onToast,
}: {
  bookings: Booking[];
  activeRole: Role;
  onToast: (message: string) => void;
}) {
  const canEdit = activeRole !== 'viewer';
  const todayKey = toDateKey(new Date());

  const [leads, setLeads] = useState<Lead[]>([]);
  const [stageColors, setStageColors] = useState<Record<LeadStage, string>>(DEFAULT_STAGE_COLORS);
  const [members, setMembers] = useState<
    Array<{ id: string; name: string; email: string; initials: string; role: Role }>
  >([]);
  const [subtab, setSubtab] = useState<LeadSubtab>('pipeline');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | LeadStage>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | LeadSource>('all');
  const [draggingLeadId, setDraggingLeadId] = useState<string | null>(null);
  const [dropStage, setDropStage] = useState<LeadStage | null>(null);
  const [colorPickerStage, setColorPickerStage] = useState<LeadStage | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);

  // New lead creator
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newStage, setNewStage] = useState<LeadStage>('new');
  const [newSource, setNewSource] = useState<LeadSource>('website');
  const [importing, setImporting] = useState(false);

  const loadLeads = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const snap = await api.leadsOverview();
        setLeads(snap.leads);
        setMembers(snap.members);
        setStageColors({ ...DEFAULT_STAGE_COLORS, ...snap.stageColors });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load leads';
        setError(msg);
        if (isRefresh) onToast(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    void loadLeads(false);
  }, [loadLeads]);

  const filteredLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((l) => {
      if (stageFilter !== 'all' && l.stage !== stageFilter) return false;
      if (sourceFilter !== 'all' && l.source !== sourceFilter) return false;
      if (!q) return true;
      return [l.name, l.email, l.company, l.ownerName || '', ...l.tags].join(' ').toLowerCase().includes(q);
    });
  }, [leads, query, stageFilter, sourceFilter]);

  const metrics = useMemo(() => {
    const open = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
    const won = leads.filter((l) => l.stage === 'won');
    const lost = leads.filter((l) => l.stage === 'lost');
    const openValue = open.reduce((sum, l) => sum + l.value, 0);
    const weighted = open.reduce((sum, l) => {
      const w = STAGES.find((s) => s.id === l.stage)?.weight ?? 0;
      return sum + l.value * w;
    }, 0);
    const wonValue = won.reduce((sum, l) => sum + l.value, 0);
    const closedCount = won.length + lost.length;
    const winRate = closedCount > 0 ? Math.round((won.length / closedCount) * 100) : 0;
    const dueFollowUps = open.filter((l) => l.nextFollowUp && l.nextFollowUp <= todayKey).length;
    return { openCount: open.length, openValue, weighted: Math.round(weighted), wonCount: won.length, wonValue, winRate, dueFollowUps };
  }, [leads, todayKey]);

  const selectedLead = useMemo(() => leads.find((l) => l.id === selectedLeadId) ?? null, [leads, selectedLeadId]);

  async function handleCreateLead(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim()) return;
    try {
      const res = await api.createLead({
        name: newName.trim(),
        email: newEmail.trim(),
        company: newCompany.trim(),
        value: Number(newValue) || 0,
        stage: newStage,
        source: newSource,
      });
      setLeads((prev) => [res.lead, ...prev]);
      setNewName('');
      setNewEmail('');
      setNewCompany('');
      setNewValue('');
      setCreating(false);
      onToast(`Added lead "${res.lead.name}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not create lead');
    }
  }

  async function handleUpdateLead(leadId: string, patch: Partial<Lead>) {
    try {
      const res = await api.updateLead(leadId, patch);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? res.lead : l)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update lead');
    }
  }

  async function handleAddActivity(leadId: string, payload: { type: LeadActivity['type']; text: string }) {
    try {
      const res = await api.addLeadActivity(leadId, payload);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? res.lead : l)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not log activity');
    }
  }

  async function handleDeleteLead(leadId: string) {
    try {
      await api.deleteLead(leadId);
      setLeads((prev) => prev.filter((l) => l.id !== leadId));
      setSelectedLeadId(null);
      onToast('Lead deleted');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete lead');
    }
  }

  async function handleImportBookings() {
    setImporting(true);
    try {
      const res = await api.importLeadsFromBookings();
      if (res.created.length > 0) {
        setLeads((prev) => [...res.created, ...prev]);
      }
      onToast(
        res.created.length > 0
          ? `Imported ${res.created.length} lead${res.created.length === 1 ? '' : 's'} from bookings`
          : 'No new booking contacts to import',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  }

  async function handleUpdateStageColor(stage: LeadStage, hex: string) {
    setStageColors((prev) => ({ ...prev, [stage]: hex }));
    setColorPickerStage(null);
    try {
      const res = await api.updateLeadStageColors({ [stage]: hex });
      setStageColors({ ...DEFAULT_STAGE_COLORS, ...res.stageColors });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update color');
    }
  }

  async function handleConvertToProjectCard(lead: Lead) {
    try {
      const proj = await api.projectsOverview();
      const board = proj.boards[0];
      if (!board || !board.columns[0]) {
        onToast('Create a project board first');
        return;
      }
      await api.createProjectCard({
        boardId: board.id,
        columnId: board.columns[0].id,
        title: `Follow up: ${lead.name}${lead.company ? ` (${lead.company})` : ''}`,
        description: `Lead stage: ${lead.stage} · Value: ${formatMoney(lead.value, lead.currency)}\n${lead.notes || ''}`,
        priority: lead.score >= 80 ? 'high' : 'medium',
        color: isHexColor(lead.color) ? lead.color : stageColors[lead.stage],
        labels: ['Lead', lead.stage],
        dueDate: lead.nextFollowUp,
        linkedBookingId: lead.linkedBookingId,
        linkedLeadId: lead.id,
      });
      onToast(`Sent "${lead.name}" to ${board.name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not create project card');
    }
  }

  function handleDragStart(e: DragEvent, leadId: string) {
    if (!canEdit) return;
    setDraggingLeadId(leadId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', leadId);
  }

  function handleDrop(e: DragEvent, stage: LeadStage) {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain') || draggingLeadId;
    setDraggingLeadId(null);
    setDropStage(null);
    if (!id || !canEdit) return;
    const current = leads.find((l) => l.id === id);
    if (!current || current.stage === stage) return;
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, stage } : l)));
    void handleUpdateLead(id, { stage });
  }

  function exportCsv() {
    const header = ['Name', 'Email', 'Company', 'Title', 'Stage', 'Source', 'Value', 'Score', 'Next Follow-Up', 'Owner'];
    const rows = filteredLeads.map((l) => [
      l.name,
      l.email,
      l.company,
      l.title || '',
      l.stage,
      l.source,
      String(l.value),
      String(l.score),
      l.nextFollowUp || '',
      l.ownerName || '',
    ]);
    const csv = [header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'meetle-leads.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onToast(`Exported ${filteredLeads.length} leads`);
  }

  if (loading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)]">
        <MeetleAnimatedLoader size={56} label="Loading leads pipeline…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center rounded-xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
        <MeetleErrorShieldSvg size={52} />
        <h2 className="mt-3 text-base font-bold">Could not load leads</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">{error}</p>
        <button type="button" onClick={() => void loadLeads(false)} className={`${primaryBtn} mt-4`}>Retry</button>
      </div>
    );
  }

  const subtabs: Array<{ key: LeadSubtab; label: string; Icon: typeof Kanban }> = [
    { key: 'pipeline', label: 'Pipeline', Icon: Kanban },
    { key: 'list', label: 'List', Icon: List },
    { key: 'followups', label: 'Follow-ups', Icon: CalendarClock },
    { key: 'analytics', label: 'Analytics', Icon: BarChart3 },
  ];

  const openFollowUps = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost' && l.nextFollowUp);
  const overdueFollowUps = openFollowUps.filter((l) => l.nextFollowUp! < todayKey);
  const todayFollowUps = openFollowUps.filter((l) => l.nextFollowUp === todayKey);
  const upcomingFollowUps = openFollowUps.filter((l) => l.nextFollowUp! > todayKey);

  return (
    <section className="rise min-w-0 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight">Leads</h1>
          <p className="mt-0.5 text-sm text-[var(--muted)]">
            Track prospects from booked meetings to closed deals with customizable pipeline stages.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={refreshing} onClick={() => void loadLeads(true)} className={secondaryBtn}>
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
          {canEdit && (
            <button type="button" disabled={importing} onClick={() => void handleImportBookings()} className={secondaryBtn}>
              <Import size={13} /> {importing ? 'Importing…' : 'Import from bookings'}
            </button>
          )}
          <button type="button" onClick={exportCsv} disabled={filteredLeads.length === 0} className={secondaryBtn}>
            <Download size={13} /> Export CSV
          </button>
          {canEdit && (
            <button type="button" onClick={() => setCreating((v) => !v)} className={primaryBtn}>
              <UserPlus size={14} /> New lead
            </button>
          )}
        </div>
      </div>

      {/* Inline New Lead Form */}
      {creating && canEdit && (
        <form onSubmit={(e) => void handleCreateLead(e)} className="grid gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:grid-cols-2 lg:grid-cols-6 sm:items-end">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">Name</label>
            <input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Alex Morgan" className={inputClass} autoFocus />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">Email</label>
            <input required type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="alex@company.com" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">Company</label>
            <input value={newCompany} onChange={(e) => setNewCompany(e.target.value)} placeholder="Acme Inc." className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">Value (USD)</label>
            <input type="number" min={0} value={newValue} onChange={(e) => setNewValue(e.target.value)} placeholder="12000" className={`${inputClass} tabular-nums`} />
          </div>
          <div className="flex gap-2">
            <select aria-label="Stage" value={newStage} onChange={(e) => setNewStage(e.target.value as LeadStage)} className={inputClass}>
              {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <select aria-label="Source" value={newSource} onChange={(e) => setNewSource(e.target.value as LeadSource)} className={inputClass}>
              <option value="website">Web</option>
              <option value="booking">Booking</option>
              <option value="referral">Referral</option>
              <option value="outbound">Outbound</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" className={primaryBtn}><Plus size={13} /> Add</button>
            <button type="button" onClick={() => setCreating(false)} className={secondaryBtn}>Cancel</button>
          </div>
        </form>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        {[
          { label: 'Open pipeline', value: formatMoney(metrics.openValue) },
          { label: 'Weighted forecast', value: formatMoney(metrics.weighted) },
          { label: 'Active leads', value: String(metrics.openCount) },
          { label: 'Closed won', value: `${metrics.wonCount} (${formatMoney(metrics.wonValue)})` },
          { label: 'Win rate', value: `${metrics.winRate}%` },
          { label: 'Due follow-ups', value: String(metrics.dueFollowUps), alert: metrics.dueFollowUps > 0 },
        ].map((kpi) => (
          <div key={kpi.label} className="px-4 py-3.5">
            <p className="text-[11px] font-medium text-[var(--muted)]">{kpi.label}</p>
            <p className={`mt-1 text-base font-bold tabular-nums ${kpi.alert ? 'text-[var(--danger)]' : 'text-[var(--ink)]'}`}>
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Subtabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--line)]">
        {subtabs.map(({ key, label, Icon }) => {
          const active = subtab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSubtab(key)}
              className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                active ? 'text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={14} className={active ? 'text-[var(--accent)]' : ''} />
              {label}
              {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[var(--accent)]" />}
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      {(subtab === 'pipeline' || subtab === 'list') && (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search leads, companies, emails, or tags…"
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--accent)]"
            />
          </div>
          <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value as 'all' | LeadStage)} className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 text-xs font-medium outline-none">
            <option value="all">All stages</option>
            {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as 'all' | LeadSource)} className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 text-xs font-medium outline-none">
            <option value="all">All sources</option>
            <option value="booking">Booking</option>
            <option value="website">Website</option>
            <option value="referral">Referral</option>
            <option value="outbound">Outbound</option>
            <option value="social">Social</option>
            <option value="event">Event</option>
          </select>
        </div>
      )}

      {/* SUBTAB 1: PIPELINE KANBAN */}
      {subtab === 'pipeline' && (
        <div className="flex items-start gap-4 overflow-x-auto pb-4">
          {STAGES.map((stage) => {
            const hex = stageColors[stage.id] || '#64748b';
            const stageLeads = filteredLeads.filter((l) => l.stage === stage.id);
            const stageSum = stageLeads.reduce((s, l) => s + l.value, 0);
            const isDrop = dropStage === stage.id;

            return (
              <div
                key={stage.id}
                onDragOver={(e) => {
                  if (!canEdit) return;
                  e.preventDefault();
                  setDropStage(stage.id);
                }}
                onDragLeave={() => {
                  if (dropStage === stage.id) setDropStage(null);
                }}
                onDrop={(e) => handleDrop(e, stage.id)}
                className={`flex w-[275px] shrink-0 flex-col overflow-hidden rounded-xl border transition-colors ${
                  isDrop ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30' : 'border-[var(--line)] bg-[var(--surface2)]/55'
                }`}
              >
                <div className="h-1.5 w-full" style={{ backgroundColor: hex }} />
                <div className="relative flex items-center justify-between gap-2 border-b border-[var(--line)]/70 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: hex }} />
                      <h3 className="text-xs font-bold">{stage.label}</h3>
                      <span className="text-[11px] font-semibold tabular-nums text-[var(--muted)]">{stageLeads.length}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] tabular-nums text-[var(--muted)]">{formatMoney(stageSum)}</p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setColorPickerStage(colorPickerStage === stage.id ? null : stage.id)}
                      aria-label={`Change ${stage.label} stage color`}
                      className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                    >
                      <Palette size={13} />
                    </button>
                  )}
                  {colorPickerStage === stage.id && canEdit && (
                    <div className="absolute right-2 top-12 z-20 flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] p-2 shadow-lg">
                      {SWATCH_PALETTE.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          onClick={() => void handleUpdateStageColor(stage.id, sw.hex)}
                          className="h-5 w-5 rounded-full border border-black/10 hover:scale-110"
                          style={{ backgroundColor: sw.hex }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col gap-2.5 p-2.5">
                  {stageLeads.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[var(--line)] px-3 py-6 text-center text-xs text-[var(--muted)]">
                      No leads here
                    </p>
                  ) : (
                    stageLeads.map((lead) => {
                      const cardHex = isHexColor(lead.color) ? lead.color : hex;
                      const isDue = Boolean(lead.nextFollowUp && lead.nextFollowUp <= todayKey && stage.id !== 'won' && stage.id !== 'lost');
                      return (
                        <article
                          key={lead.id}
                          draggable={canEdit}
                          onDragStart={(e) => handleDragStart(e, lead.id)}
                          onDragEnd={() => {
                            setDraggingLeadId(null);
                            setDropStage(null);
                          }}
                          onClick={() => setSelectedLeadId(lead.id)}
                          className="cursor-pointer overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--surface)] transition-all hover:border-[var(--accent)]/60"
                        >
                          <div className="h-1 w-full" style={{ backgroundColor: cardHex }} />
                          <div className="p-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h4 className="truncate text-sm font-semibold">{lead.name}</h4>
                                <p className="truncate text-xs text-[var(--muted)]">{lead.company || lead.email}</p>
                              </div>
                              <span className="shrink-0 text-xs font-bold tabular-nums">{formatMoney(lead.value, lead.currency)}</span>
                            </div>
                            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-[var(--muted)]">
                              <span className="rounded px-1.5 py-0.5 font-semibold" style={{ backgroundColor: hexAlpha(cardHex, '1a'), color: cardHex }}>
                                Score {lead.score}
                              </span>
                              <span className="capitalize">{lead.source}</span>
                              {lead.nextFollowUp && (
                                <span className={isDue ? 'font-semibold text-[var(--danger)]' : ''}>
                                  · {lead.nextFollowUp.slice(5)}
                                </span>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SUBTAB 2: TABLE LIST */}
      {subtab === 'list' && (
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--surface2)]/60 font-semibold text-[var(--muted)]">
                <th className="px-4 py-3">Lead</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3">Value</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Follow-up</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {filteredLeads.map((lead) => (
                <tr key={lead.id} onClick={() => setSelectedLeadId(lead.id)} className="cursor-pointer hover:bg-[var(--surface2)]/40">
                  <td className="px-4 py-3">
                    <p className="font-semibold">{lead.name}</p>
                    <p className="text-[11px] text-[var(--muted)]">{lead.company || lead.email}</p>
                  </td>
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <select
                      disabled={!canEdit}
                      value={lead.stage}
                      onChange={(e) => void handleUpdateLead(lead.id, { stage: e.target.value as LeadStage })}
                      className="rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-1 text-xs font-medium outline-none"
                    >
                      {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3 font-semibold tabular-nums">{formatMoney(lead.value, lead.currency)}</td>
                  <td className="px-4 py-3 tabular-nums">{lead.score}/100</td>
                  <td className="px-4 py-3 capitalize text-[var(--muted)]">{lead.source}</td>
                  <td className="px-4 py-3 tabular-nums text-[var(--muted)]">{lead.nextFollowUp || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SUBTAB 3: FOLLOW-UPS */}
      {subtab === 'followups' && (
        <div className="space-y-4">
          {[
            { key: 'overdue', title: 'Overdue', color: '#e11d48', items: overdueFollowUps },
            { key: 'today', title: 'Due today', color: '#d97706', items: todayFollowUps },
            { key: 'upcoming', title: 'Upcoming', color: '#3b82f6', items: upcomingFollowUps },
          ].map((group) => (
            <div key={group.key} className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
              <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--surface2)]/50 px-4 py-2.5 text-xs font-bold">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: group.color }} />
                  {group.title}
                </span>
                <span className="tabular-nums text-[var(--muted)]">{group.items.length}</span>
              </div>
              {group.items.length === 0 ? (
                <p className="px-4 py-4 text-xs text-[var(--muted)]">All clear in this group.</p>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {group.items.map((lead) => (
                    <button
                      key={lead.id}
                      type="button"
                      onClick={() => setSelectedLeadId(lead.id)}
                      className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left text-xs hover:bg-[var(--surface2)]/40"
                    >
                      <div>
                        <p className="font-semibold text-[var(--ink)]">{lead.name}</p>
                        <p className="text-[var(--muted)]">{lead.company || lead.email} · {lead.stage}</p>
                      </div>
                      <span className="font-semibold tabular-nums">{lead.nextFollowUp}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* SUBTAB 4: ANALYTICS */}
      {subtab === 'analytics' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <h3 className="text-sm font-bold">Pipeline value by stage</h3>
            <div className="space-y-3">
              {STAGES.map((st) => {
                const list = leads.filter((l) => l.stage === st.id);
                const sum = list.reduce((s, l) => s + l.value, 0);
                const maxSum = Math.max(1, ...STAGES.map((x) => leads.filter((l) => l.stage === x.id).reduce((a, b) => a + b.value, 0)));
                const pct = Math.round((sum / maxSum) * 100);
                return (
                  <div key={st.id} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium">{st.label} ({list.length})</span>
                      <span className="font-semibold tabular-nums">{formatMoney(sum)}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: stageColors[st.id] }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <h3 className="text-sm font-bold">Lead sources</h3>
            <div className="space-y-3">
              {(['booking', 'website', 'referral', 'outbound', 'social', 'event', 'other'] as LeadSource[]).map((src) => {
                const count = leads.filter((l) => l.source === src).length;
                const pct = leads.length > 0 ? Math.round((count / leads.length) * 100) : 0;
                return (
                  <div key={src} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium capitalize">{src}</span>
                      <span className="tabular-nums text-[var(--muted)]">{count} ({pct}%)</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {selectedLead && (
        <LeadDrawer
          lead={selectedLead}
          bookings={bookings}
          members={members}
          stageColors={stageColors}
          canEdit={canEdit}
          onClose={() => setSelectedLeadId(null)}
          onUpdate={handleUpdateLead}
          onAddActivity={handleAddActivity}
          onConvertToCard={handleConvertToProjectCard}
          onDelete={handleDeleteLead}
        />
      )}
    </section>
  );
}
