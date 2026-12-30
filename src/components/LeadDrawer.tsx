import { useEffect, useState, type FormEvent } from 'react';
import {
  Calendar,
  Check,
  Kanban,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type {
  Booking,
  Lead,
  LeadActivity,
  LeadSource,
  LeadStage,
  Role,
} from '../types/meetle.ts';
import { isHttpUrl } from '../lib/platforms.ts';
import { SWATCH_PALETTE, isHexColor } from '../lib/colors.ts';

const labelClass = 'mb-1.5 block text-xs font-semibold text-[var(--muted)]';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';

const STAGES: Array<{ id: LeadStage; label: string }> = [
  { id: 'new', label: 'New' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'qualified', label: 'Qualified' },
  { id: 'proposal', label: 'Proposal' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
];

const SOURCES: Array<{ id: LeadSource; label: string }> = [
  { id: 'booking', label: 'Booking' },
  { id: 'website', label: 'Website' },
  { id: 'referral', label: 'Referral' },
  { id: 'outbound', label: 'Outbound' },
  { id: 'social', label: 'Social' },
  { id: 'event', label: 'Event' },
  { id: 'other', label: 'Other' },
];

export function LeadDrawer({
  lead,
  bookings,
  members,
  stageColors,
  canEdit,
  onClose,
  onUpdate,
  onAddActivity,
  onConvertToCard,
  onDelete,
}: {
  lead: Lead;
  bookings: Booking[];
  members: Array<{ id: string; name: string; email: string; initials: string; role: Role }>;
  stageColors: Record<LeadStage, string>;
  canEdit: boolean;
  onClose: () => void;
  onUpdate: (leadId: string, patch: Partial<Lead>) => Promise<void>;
  onAddActivity: (leadId: string, payload: { type: LeadActivity['type']; text: string }) => Promise<void>;
  onConvertToCard: (lead: Lead) => Promise<void>;
  onDelete: (leadId: string) => Promise<void>;
}) {
  const [name, setName] = useState(lead.name);
  const [email, setEmail] = useState(lead.email);
  const [phone, setPhone] = useState(lead.phone || '');
  const [company, setCompany] = useState(lead.company);
  const [title, setTitle] = useState(lead.title || '');
  const [stage, setStage] = useState<LeadStage>(lead.stage);
  const [source, setSource] = useState<LeadSource>(lead.source);
  const [value, setValue] = useState(String(lead.value));
  const [score, setScore] = useState(lead.score);
  const [color, setColor] = useState(lead.color || stageColors[lead.stage] || '#3b82f6');
  const [ownerId, setOwnerId] = useState(lead.ownerId || '');
  const [nextFollowUp, setNextFollowUp] = useState(lead.nextFollowUp || '');
  const [linkedBookingId, setLinkedBookingId] = useState(lead.linkedBookingId || '');
  const [tags, setTags] = useState<string[]>(lead.tags);
  const [newTag, setNewTag] = useState('');
  const [notes, setNotes] = useState(lead.notes);
  const [activityType, setActivityType] = useState<LeadActivity['type']>('note');
  const [activityText, setActivityText] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setName(lead.name);
    setEmail(lead.email);
    setPhone(lead.phone || '');
    setCompany(lead.company);
    setTitle(lead.title || '');
    setStage(lead.stage);
    setSource(lead.source);
    setValue(String(lead.value));
    setScore(lead.score);
    setColor(lead.color || stageColors[lead.stage] || '#3b82f6');
    setOwnerId(lead.ownerId || '');
    setNextFollowUp(lead.nextFollowUp || '');
    setLinkedBookingId(lead.linkedBookingId || '');
    setTags(lead.tags);
    setNotes(lead.notes);
    setConfirmDelete(false);
  }, [lead, stageColors]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const linkedBooking = bookings.find((b) => b.id === linkedBookingId) ?? null;

  async function save(overrides?: Partial<Lead>) {
    if (!canEdit) return;
    setSaving(true);
    try {
      const targetOwnerId = overrides?.ownerId !== undefined ? overrides.ownerId : ownerId;
      const owner = members.find((m) => m.id === targetOwnerId);
      const nextColor = overrides?.color !== undefined ? overrides.color : color;
      await onUpdate(lead.id, {
        name: (overrides?.name ?? name).trim() || lead.name,
        email: (overrides?.email ?? email).trim().toLowerCase() || lead.email,
        phone: (overrides?.phone !== undefined ? overrides.phone : phone).trim() || undefined,
        company: (overrides?.company ?? company).trim(),
        title: (overrides?.title !== undefined ? overrides.title : title).trim() || undefined,
        stage: overrides?.stage ?? stage,
        source: overrides?.source ?? source,
        value: overrides?.value !== undefined ? overrides.value : Number(value) || 0,
        score: overrides?.score !== undefined ? overrides.score : score,
        color: isHexColor(nextColor) ? nextColor : undefined,
        ownerId: targetOwnerId || undefined,
        ownerName: owner?.name || (targetOwnerId ? lead.ownerName : undefined),
        nextFollowUp: (overrides?.nextFollowUp !== undefined ? overrides.nextFollowUp : nextFollowUp) || undefined,
        linkedBookingId: (overrides?.linkedBookingId !== undefined ? overrides.linkedBookingId : linkedBookingId) || undefined,
        tags: overrides?.tags ?? tags,
        notes: overrides?.notes ?? notes,
      });
    } finally {
      setSaving(false);
    }
  }

  function addTag() {
    const clean = newTag.trim();
    if (!clean || tags.includes(clean) || tags.length >= 8) return;
    const next = [...tags, clean];
    setTags(next);
    setNewTag('');
    void save({ tags: next });
  }

  async function submitActivity(e: FormEvent) {
    e.preventDefault();
    const text = activityText.trim();
    if (!text) return;
    await onAddActivity(lead.id, { type: activityType, text });
    setActivityText('');
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label={`Lead details: ${lead.name}`}
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-[var(--line)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="h-1.5 w-full shrink-0"
          style={{ backgroundColor: isHexColor(color) ? color : stageColors[stage] }}
        />
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold">{lead.name}</h2>
            <p className="truncate text-xs text-[var(--muted)]">{lead.company || lead.email}</p>
          </div>
          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => void onConvertToCard(lead)}
                className={secondaryBtn}
              >
                <Kanban size={13} /> Send to Projects
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close lead drawer"
              className="rounded-lg border border-[var(--line)] p-1.5 text-[var(--muted)] hover:text-[var(--ink)]"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Quick Contact Links */}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)] hover:underline">
              <Mail size={13} /> {lead.email}
            </a>
            {lead.phone && (
              <a href={`tel:${lead.phone}`} className="inline-flex items-center gap-1.5 font-medium text-[var(--muted)] hover:text-[var(--ink)]">
                <Phone size={13} /> {lead.phone}
              </a>
            )}
          </div>

          {/* Core Fields */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="ld-name">Full name</label>
              <input id="ld-name" disabled={!canEdit} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-email">Email</label>
              <input id="ld-email" type="email" disabled={!canEdit} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-company">Company</label>
              <input id="ld-company" disabled={!canEdit} value={company} onChange={(e) => setCompany(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-title">Job title</label>
              <input id="ld-title" disabled={!canEdit} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-phone">Phone</label>
              <input id="ld-phone" disabled={!canEdit} value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-value">Deal value ({lead.currency})</label>
              <input id="ld-value" type="number" min={0} disabled={!canEdit} value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} tabular-nums`} />
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-stage">Stage</label>
              <select
                id="ld-stage"
                disabled={!canEdit}
                value={stage}
                onChange={(e) => {
                  const val = e.target.value as LeadStage;
                  setStage(val);
                  void save({ stage: val });
                }}
                className={inputClass}
              >
                {STAGES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-source">Source</label>
              <select
                id="ld-source"
                disabled={!canEdit}
                value={source}
                onChange={(e) => {
                  const val = e.target.value as LeadSource;
                  setSource(val);
                  void save({ source: val });
                }}
                className={inputClass}
              >
                {SOURCES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-owner">Owner</label>
              <select
                id="ld-owner"
                disabled={!canEdit}
                value={ownerId}
                onChange={(e) => {
                  setOwnerId(e.target.value);
                  void save({ ownerId: e.target.value });
                }}
                className={inputClass}
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="ld-followup">Next follow-up</label>
              <input
                id="ld-followup"
                type="date"
                disabled={!canEdit}
                value={nextFollowUp}
                onChange={(e) => {
                  setNextFollowUp(e.target.value);
                  void save({ nextFollowUp: e.target.value });
                }}
                className={`${inputClass} tabular-nums`}
              />
            </div>
          </div>

          {/* Score Slider + Card Color */}
          <div className="grid gap-4 border-t border-[var(--line)] pt-5 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--muted)]">Lead score</span>
                <span className="font-bold tabular-nums">{score} / 100</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                disabled={!canEdit}
                value={score}
                onChange={(e) => setScore(Number(e.target.value))}
                onMouseUp={() => void save({ score })}
                onTouchEnd={() => void save({ score })}
                className="w-full accent-[var(--accent)]"
              />
            </div>
            <div>
              <span className={labelClass}>Card color</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {SWATCH_PALETTE.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => {
                      setColor(sw.hex);
                      void save({ color: sw.hex });
                    }}
                    className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${
                      color.toLowerCase() === sw.hex.toLowerCase() ? 'scale-110 border-[var(--ink)]' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  >
                    {color.toLowerCase() === sw.hex.toLowerCase() && <Check size={11} className="text-white" strokeWidth={3} />}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Linked Meeting */}
          <div className="space-y-2 border-t border-[var(--line)] pt-5">
            <label className={labelClass} htmlFor="ld-booking">Linked MEETLE meeting</label>
            <select
              id="ld-booking"
              disabled={!canEdit}
              value={linkedBookingId}
              onChange={(e) => {
                setLinkedBookingId(e.target.value);
                void save({ linkedBookingId: e.target.value });
              }}
              className={inputClass}
            >
              <option value="">No meeting linked</option>
              {bookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.date} {b.time} — {b.eventTitle} ({b.name})
                </option>
              ))}
            </select>
            {linkedBooking && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Calendar size={12} className="text-[var(--accent)]" />
                  <strong>{linkedBooking.eventTitle}</strong> · {linkedBooking.date} {linkedBooking.time}
                </span>
                {isHttpUrl(linkedBooking.meetingLink || linkedBooking.zoomLink) && (
                  <a
                    href={linkedBooking.meetingLink || linkedBooking.zoomLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                  >
                    <Video size={12} /> Join
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Tags & Notes */}
          <div className="space-y-3 border-t border-[var(--line)] pt-5">
            <div>
              <p className={labelClass}>Tags</p>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {tags.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-0.5 font-medium">
                    {t}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = tags.filter((x) => x !== t);
                          setTags(next);
                          void save({ tags: next });
                        }}
                        className="text-[var(--muted)] hover:text-[var(--danger)]"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              {canEdit && (
                <div className="mt-2 flex gap-2">
                  <input
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addTag();
                      }
                    }}
                    placeholder="Add tag (e.g. Enterprise)"
                    className={`${inputClass} max-w-xs`}
                  />
                  <button type="button" onClick={addTag} className={secondaryBtn}>
                    <Plus size={12} /> Add
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className={labelClass} htmlFor="ld-notes">Qualification notes</label>
              <textarea
                id="ld-notes"
                rows={3}
                disabled={!canEdit}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Goals, timeline, budget, objections…"
                className={inputClass}
              />
            </div>
          </div>

          {/* Activity Timeline */}
          <div className="space-y-3 border-t border-[var(--line)] pt-5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
              <MessageSquare size={13} /> Activity log ({lead.activities.length})
            </div>
            {canEdit && (
              <form onSubmit={(e) => void submitActivity(e)} className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={activityType}
                  onChange={(e) => setActivityType(e.target.value as LeadActivity['type'])}
                  className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-2 text-xs font-medium outline-none sm:w-28"
                >
                  <option value="note">Note</option>
                  <option value="call">Call</option>
                  <option value="email">Email</option>
                  <option value="meeting">Meeting</option>
                </select>
                <input
                  value={activityText}
                  onChange={(e) => setActivityText(e.target.value)}
                  placeholder="Log a call summary, email, or next step…"
                  className={inputClass}
                />
                <button type="submit" disabled={!activityText.trim()} className={primaryBtn}>Log</button>
              </form>
            )}
            <div className="space-y-2">
              {lead.activities.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">No activities logged yet.</p>
              ) : (
                [...lead.activities].reverse().map((act) => (
                  <div key={act.id} className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold capitalize text-[var(--ink)]">{act.type.replace('_', ' ')} · {act.authorName}</span>
                      <span className="text-[11px] text-[var(--muted)] tabular-nums">{new Date(act.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[var(--ink)]">{act.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg)] px-5 py-3.5">
          {canEdit ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[var(--danger)]">Delete permanently?</span>
                <button type="button" onClick={() => void onDelete(lead.id)} className="rounded-lg bg-[var(--danger)] px-3 py-1.5 text-xs font-semibold text-white">Delete</button>
                <button type="button" onClick={() => setConfirmDelete(false)} className={secondaryBtn}>Cancel</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--danger)] hover:underline">
                <Trash2 size={13} /> Delete lead
              </button>
            )
          ) : (
            <span className="text-xs text-[var(--muted)]">Read-only access</span>
          )}
          <div className="flex items-center gap-2">
            {canEdit && (
              <button type="button" disabled={saving} onClick={() => void save()} className={primaryBtn}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            )}
            <button type="button" onClick={onClose} className={secondaryBtn}>Close</button>
          </div>
        </div>
      </div>
    </div>
  );
}
