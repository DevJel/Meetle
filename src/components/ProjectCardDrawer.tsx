import { useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  Calendar,
  Check,
  Copy,
  MessageSquare,
  Plus,
  RotateCcw,
  Trash2,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import type {
  Booking,
  Lead,
  ProjectBoard,
  ProjectCard,
  ProjectChecklistItem,
  ProjectPriority,
  Role,
} from '../types/meetle.ts';
import { isHttpUrl } from '../lib/platforms.ts';
import { SWATCH_PALETTE, hexAlpha, isHexColor } from '../lib/colors.ts';

const labelClass = 'mb-1.5 block text-xs font-semibold text-[var(--muted)]';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';

const PRIORITIES: Array<{ value: ProjectPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

export function ProjectCardDrawer({
  card,
  board,
  bookings,
  leads,
  members,
  canEdit,
  onClose,
  onUpdate,
  onAddComment,
  onDuplicate,
  onDelete,
}: {
  card: ProjectCard;
  board: ProjectBoard;
  bookings: Booking[];
  leads?: Lead[];
  members: Array<{ id: string; name: string; email: string; initials: string; role: Role }>;
  canEdit: boolean;
  onClose: () => void;
  onUpdate: (cardId: string, patch: Partial<ProjectCard>) => Promise<void>;
  onAddComment: (cardId: string, text: string) => Promise<void>;
  onDuplicate: (card: ProjectCard) => Promise<void>;
  onDelete: (cardId: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [columnId, setColumnId] = useState(card.columnId);
  const [priority, setPriority] = useState<ProjectPriority>(card.priority);
  const [color, setColor] = useState<string>(card.color || '');
  const [assigneeId, setAssigneeId] = useState(card.assigneeId || '');
  const [dueDate, setDueDate] = useState(card.dueDate || '');
  const [linkedBookingId, setLinkedBookingId] = useState(card.linkedBookingId || '');
  const [linkedLeadId, setLinkedLeadId] = useState(card.linkedLeadId || '');
  const [labels, setLabels] = useState<string[]>(card.labels);
  const [labelColors, setLabelColors] = useState<Record<string, string>>(card.labelColors || {});
  const [newLabel, setNewLabel] = useState('');
  const [newLabelColor, setNewLabelColor] = useState(SWATCH_PALETTE[2].hex);
  const [checklist, setChecklist] = useState<ProjectChecklistItem[]>(card.checklist);
  const [newCheckItem, setNewCheckItem] = useState('');
  const [commentText, setCommentText] = useState('');
  const [saving, setSaving] = useState(false);
  const [postingComment, setPostingComment] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setTitle(card.title);
    setDescription(card.description);
    setColumnId(card.columnId);
    setPriority(card.priority);
    setColor(card.color || '');
    setAssigneeId(card.assigneeId || '');
    setDueDate(card.dueDate || '');
    setLinkedBookingId(card.linkedBookingId || '');
    setLinkedLeadId(card.linkedLeadId || '');
    setLabels(card.labels);
    setLabelColors(card.labelColors || {});
    setChecklist(card.checklist);
    setConfirmDelete(false);
  }, [card]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const linkedBooking = bookings.find((b) => b.id === linkedBookingId) ?? null;
  const linkedLead = (leads || []).find((l) => l.id === linkedLeadId) ?? null;
  const completedChecks = checklist.filter((i) => i.done).length;
  const checkProgress = checklist.length > 0 ? Math.round((completedChecks / checklist.length) * 100) : 0;

  async function saveChanges(overrides?: Partial<ProjectCard>) {
    if (!canEdit) return;
    setSaving(true);
    try {
      const targetAssigneeId = overrides?.assigneeId !== undefined ? overrides.assigneeId : assigneeId;
      const assignedMember = members.find((m) => m.id === targetAssigneeId);
      const nextColor = overrides?.color !== undefined ? overrides.color : color;
      await onUpdate(card.id, {
        title: (overrides?.title ?? title).trim() || card.title,
        description: overrides?.description ?? description,
        columnId: overrides?.columnId ?? columnId,
        priority: overrides?.priority ?? priority,
        color: isHexColor(nextColor) ? nextColor : undefined,
        assigneeId: targetAssigneeId || undefined,
        assigneeName: assignedMember?.name || (targetAssigneeId ? card.assigneeName : undefined),
        dueDate: (overrides?.dueDate !== undefined ? overrides.dueDate : dueDate) || undefined,
        linkedBookingId:
          (overrides?.linkedBookingId !== undefined ? overrides.linkedBookingId : linkedBookingId) ||
          undefined,
        linkedLeadId:
          (overrides?.linkedLeadId !== undefined ? overrides.linkedLeadId : linkedLeadId) ||
          undefined,
        labels: overrides?.labels ?? labels,
        labelColors: overrides?.labelColors ?? labelColors,
        checklist: overrides?.checklist ?? checklist,
        archived: overrides?.archived ?? card.archived,
      });
    } finally {
      setSaving(false);
    }
  }

  function addLabel() {
    const clean = newLabel.trim();
    if (!clean || labels.includes(clean) || labels.length >= 8) return;
    const next = [...labels, clean];
    const nextColors = { ...labelColors, [clean]: newLabelColor };
    setLabels(next);
    setLabelColors(nextColors);
    setNewLabel('');
    void saveChanges({ labels: next, labelColors: nextColors });
  }

  function removeLabel(tag: string) {
    const next = labels.filter((l) => l !== tag);
    const nextColors = { ...labelColors };
    delete nextColors[tag];
    setLabels(next);
    setLabelColors(nextColors);
    void saveChanges({ labels: next, labelColors: nextColors });
  }

  function cycleLabelColor(tag: string) {
    if (!canEdit) return;
    const cur = labelColors[tag] || SWATCH_PALETTE[0].hex;
    const idx = SWATCH_PALETTE.findIndex((s) => s.hex.toLowerCase() === cur.toLowerCase());
    const nextHex = SWATCH_PALETTE[(idx + 1) % SWATCH_PALETTE.length].hex;
    const nextColors = { ...labelColors, [tag]: nextHex };
    setLabelColors(nextColors);
    void saveChanges({ labelColors: nextColors });
  }

  function addChecklistItem(e: FormEvent) {
    e.preventDefault();
    const clean = newCheckItem.trim();
    if (!clean) return;
    const next: ProjectChecklistItem[] = [
      ...checklist,
      { id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text: clean, done: false },
    ];
    setChecklist(next);
    setNewCheckItem('');
    void saveChanges({ checklist: next });
  }

  function toggleChecklistItem(id: string) {
    const next = checklist.map((item) => (item.id === id ? { ...item, done: !item.done } : item));
    setChecklist(next);
    void saveChanges({ checklist: next });
  }

  function removeChecklistItem(id: string) {
    const next = checklist.filter((item) => item.id !== id);
    setChecklist(next);
    void saveChanges({ checklist: next });
  }

  async function submitComment(e: FormEvent) {
    e.preventDefault();
    const text = commentText.trim();
    if (!text) return;
    setPostingComment(true);
    try {
      await onAddComment(card.id, text);
      setCommentText('');
    } finally {
      setPostingComment(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label={`Card details: ${card.title}`}
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-[var(--line)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Updatable Top Color Bar */}
        <div
          className="h-1.5 w-full shrink-0 transition-colors"
          style={{ backgroundColor: isHexColor(color) ? color : 'var(--accent)' }}
        />

        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
          <div className="min-w-0 text-xs text-[var(--muted)]">
            <span className="font-semibold text-[var(--ink)]">{board.name}</span>
            <span aria-hidden="true"> / </span>
            <span>{board.columns.find((c) => c.id === columnId)?.title || 'Card'}</span>
            {card.archived && <span className="font-semibold text-[var(--danger)]"> · Archived</span>}
          </div>
          <div className="flex items-center gap-2">
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => void onDuplicate(card)}
                  className={secondaryBtn}
                >
                  <Copy size={12} /> Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => void saveChanges({ archived: !card.archived })}
                  className={secondaryBtn}
                >
                  {card.archived ? (
                    <>
                      <RotateCcw size={12} /> Restore
                    </>
                  ) : (
                    <>
                      <Archive size={12} /> Archive
                    </>
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close card drawer"
              className="rounded-lg border border-[var(--line)] p-1.5 text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Title & Description */}
          <div className="space-y-3">
            <div>
              <label className={labelClass} htmlFor="card-title">
                Title
              </label>
              <input
                id="card-title"
                value={title}
                disabled={!canEdit}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => {
                  if (title.trim() && title !== card.title) void saveChanges();
                }}
                className={`${inputClass} text-base font-bold`}
              />
            </div>

            <div>
              <label className={labelClass} htmlFor="card-desc">
                Description
              </label>
              <textarea
                id="card-desc"
                rows={4}
                disabled={!canEdit}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add scope notes, acceptance criteria, or meeting takeaways…"
                className={inputClass}
              />
            </div>
          </div>

          {/* Card Accent Color Picker */}
          <div className="space-y-2">
            <span className={labelClass}>Card accent color</span>
            <div className="flex flex-wrap items-center gap-2">
              {SWATCH_PALETTE.map((swatch) => {
                const active = color.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    disabled={!canEdit}
                    aria-label={`Set card color to ${swatch.name}`}
                    title={swatch.name}
                    onClick={() => {
                      setColor(swatch.hex);
                      void saveChanges({ color: swatch.hex });
                    }}
                    className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform ${
                      active ? 'scale-110 border-[var(--ink)]' : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  >
                    {active && <Check size={13} className="text-white" strokeWidth={3} />}
                  </button>
                );
              })}
              {canEdit && (
                <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)]">
                  <span>Custom</span>
                  <input
                    type="color"
                    value={isHexColor(color) ? color : '#1a9e6a'}
                    onChange={(e) => {
                      setColor(e.target.value);
                      void saveChanges({ color: e.target.value });
                    }}
                    className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Fields Grid */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="card-column">
                List / status
              </label>
              <select
                id="card-column"
                disabled={!canEdit}
                value={columnId}
                onChange={(e) => {
                  setColumnId(e.target.value);
                  void saveChanges({ columnId: e.target.value });
                }}
                className={inputClass}
              >
                {board.columns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass} htmlFor="card-priority">
                Priority
              </label>
              <select
                id="card-priority"
                disabled={!canEdit}
                value={priority}
                onChange={(e) => {
                  const val = e.target.value as ProjectPriority;
                  setPriority(val);
                  void saveChanges({ priority: val });
                }}
                className={inputClass}
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass} htmlFor="card-assignee">
                Assignee
              </label>
              <select
                id="card-assignee"
                disabled={!canEdit}
                value={assigneeId}
                onChange={(e) => {
                  const val = e.target.value;
                  setAssigneeId(val);
                  void saveChanges({ assigneeId: val });
                }}
                className={inputClass}
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.email})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass} htmlFor="card-due">
                Due date
              </label>
              <input
                id="card-due"
                type="date"
                disabled={!canEdit}
                value={dueDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setDueDate(val);
                  void saveChanges({ dueDate: val });
                }}
                className={`${inputClass} tabular-nums`}
              />
            </div>
          </div>

          {/* Linked Meeting & Lead */}
          <div className="grid gap-4 border-t border-[var(--line)] pt-5 sm:grid-cols-2">
            <div className="space-y-2">
              <label className={labelClass} htmlFor="card-meeting">
                Linked MEETLE meeting
              </label>
              <select
                id="card-meeting"
                disabled={!canEdit}
                value={linkedBookingId}
                onChange={(e) => {
                  const val = e.target.value;
                  setLinkedBookingId(val);
                  void saveChanges({ linkedBookingId: val });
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
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[var(--ink)] tabular-nums">
                    <Calendar size={12} className="text-[var(--accent)]" />
                    <strong className="truncate">{linkedBooking.eventTitle}</strong>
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

            {leads && (
              <div className="space-y-2">
                <label className={labelClass} htmlFor="card-lead">
                  Linked CRM lead
                </label>
                <select
                  id="card-lead"
                  disabled={!canEdit}
                  value={linkedLeadId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLinkedLeadId(val);
                    void saveChanges({ linkedLeadId: val });
                  }}
                  className={inputClass}
                >
                  <option value="">No lead linked</option>
                  {leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} — {l.company || l.email}
                    </option>
                  ))}
                </select>
                {linkedLead && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs">
                    <UserCheck size={12} className="text-[var(--accent)]" />
                    <span className="font-semibold">{linkedLead.name}</span>
                    <span className="text-[var(--muted)]">· {linkedLead.stage}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Color-coded Labels */}
          <div className="space-y-2 border-t border-[var(--line)] pt-5">
            <div className="flex items-center justify-between">
              <p className={labelClass}>Labels</p>
              {canEdit && labels.length > 0 && (
                <span className="text-[11px] text-[var(--muted)]">Click a label to cycle color</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {labels.length === 0 && <span className="text-[var(--muted)]">No labels added.</span>}
              {labels.map((tag) => {
                const tagHex = isHexColor(labelColors[tag]) ? labelColors[tag] : '#64748b';
                return (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-semibold"
                    style={{
                      borderColor: hexAlpha(tagHex, '55'),
                      backgroundColor: hexAlpha(tagHex, '18'),
                      color: tagHex,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => cycleLabelColor(tag)}
                      disabled={!canEdit}
                      className="cursor-pointer"
                      title="Change label color"
                    >
                      {tag}
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`Remove label ${tag}`}
                        onClick={() => removeLabel(tag)}
                        className="opacity-70 hover:opacity-100"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addLabel();
                    }
                  }}
                  placeholder="Add label (e.g. Client, Design)"
                  maxLength={28}
                  className={`${inputClass} max-w-[220px]`}
                />
                <input
                  type="color"
                  aria-label="New label color"
                  value={newLabelColor}
                  onChange={(e) => setNewLabelColor(e.target.value)}
                  className="h-9 w-9 cursor-pointer rounded-lg border border-[var(--line)] bg-[var(--bg)] p-1"
                />
                <button type="button" onClick={addLabel} className={secondaryBtn}>
                  <Plus size={13} /> Add
                </button>
              </div>
            )}
          </div>

          {/* Checklist */}
          <div className="space-y-3 border-t border-[var(--line)] pt-5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--muted)]">Checklist</span>
              {checklist.length > 0 && (
                <span className="font-semibold text-[var(--ink)] tabular-nums">
                  {completedChecks}/{checklist.length} ({checkProgress}%)
                </span>
              )}
            </div>
            {checklist.length > 0 && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                <div
                  className="h-full transition-all duration-200"
                  style={{
                    width: `${checkProgress}%`,
                    backgroundColor: isHexColor(color) ? color : 'var(--accent)',
                  }}
                />
              </div>
            )}
            <div className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] bg-[var(--bg)]">
              {checklist.length === 0 ? (
                <p className="px-3.5 py-3 text-xs text-[var(--muted)]">No checklist items yet.</p>
              ) : (
                checklist.map((item) => (
                  <div key={item.id} className="flex items-center gap-2.5 px-3 py-2.5 text-xs">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => toggleChecklistItem(item.id)}
                      aria-label={item.done ? 'Mark incomplete' : 'Mark complete'}
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        item.done
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'border-[var(--line)] bg-[var(--surface)]'
                      }`}
                    >
                      {item.done && <Check size={11} strokeWidth={3} />}
                    </button>
                    <span
                      className={`flex-1 ${
                        item.done ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'
                      }`}
                    >
                      {item.text}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => removeChecklistItem(item.id)}
                        aria-label={`Remove ${item.text}`}
                        className="text-[var(--muted)] hover:text-[var(--danger)]"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
            {canEdit && (
              <form onSubmit={addChecklistItem} className="flex gap-2">
                <input
                  value={newCheckItem}
                  onChange={(e) => setNewCheckItem(e.target.value)}
                  placeholder="Add a subtask…"
                  className={inputClass}
                />
                <button type="submit" className={secondaryBtn}>
                  <Plus size={13} /> Add item
                </button>
              </form>
            )}
          </div>

          {/* Activity Comments */}
          <div className="space-y-3 border-t border-[var(--line)] pt-5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
              <MessageSquare size={13} /> Comments ({card.comments.length})
            </div>

            {canEdit && (
              <form onSubmit={(e) => void submitComment(e)} className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write an update or mention a decision…"
                  className={inputClass}
                />
                <button
                  type="submit"
                  disabled={postingComment || !commentText.trim()}
                  className={primaryBtn}
                >
                  {postingComment ? 'Posting…' : 'Post'}
                </button>
              </form>
            )}

            <div className="space-y-3">
              {card.comments.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">No comments yet.</p>
              ) : (
                [...card.comments].reverse().map((cmt) => (
                  <div
                    key={cmt.id}
                    className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold text-[var(--ink)]">{cmt.authorName}</span>
                      <span className="text-[11px] text-[var(--muted)] tabular-nums">
                        {new Date(cmt.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[var(--ink)]">{cmt.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Drawer Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg)] px-5 py-3.5">
          {canEdit ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[var(--danger)]">Delete permanently?</span>
                <button
                  type="button"
                  onClick={() => void onDelete(card.id)}
                  className="rounded-lg bg-[var(--danger)] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className={secondaryBtn}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--danger)] hover:underline"
              >
                <Trash2 size={13} /> Delete card
              </button>
            )
          ) : (
            <span className="text-xs text-[var(--muted)]">Read-only access</span>
          )}

          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveChanges()}
                className={primaryBtn}
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            )}
            <button type="button" onClick={onClose} className={secondaryBtn}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
