import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Calendar,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  GanttChart,
  Kanban,
  List,
  MessageSquare,
  Minimize2,
  Maximize2,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  Booking,
  Lead,
  ProjectBoard,
  ProjectCard,
  ProjectColumn,
  ProjectPriority,
  Role,
} from '../types/meetle.ts';
import { api } from '../lib/api.ts';
import { toDateKey } from '../lib/dates.ts';
import { SWATCH_PALETTE, hexAlpha, isHexColor } from '../lib/colors.ts';
import { MeetleAnimatedLoader, MeetleErrorShieldSvg } from './MeetleIcons.tsx';
import { ProjectCardDrawer } from './ProjectCardDrawer.tsx';

type ProjectSubtab = 'board' | 'list' | 'timeline' | 'calendar' | 'analytics' | 'activity' | 'settings';

const PRIORITY_LABEL: Record<ProjectPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

const PRIORITY_RANK: Record<ProjectPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const PRIORITY_COLOR: Record<ProjectPriority, string> = {
  urgent: '#e11d48',
  high: '#d97706',
  medium: '#3b82f6',
  low: '#64748b',
};

const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function ProjectsView({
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

  const [boards, setBoards] = useState<ProjectBoard[]>([]);
  const [cards, setCards] = useState<ProjectCard[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [members, setMembers] = useState<
    Array<{ id: string; name: string; email: string; initials: string; role: Role }>
  >([]);
  const [activeBoardId, setActiveBoardId] = useState<string>('');
  const [subtab, setSubtab] = useState<ProjectSubtab>('board');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [query, setQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | ProjectPriority>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<'all' | 'unassigned' | string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [listSort, setListSort] = useState<'priority' | 'dueDate' | 'title' | 'updated'>('priority');

  // Kanban interaction state
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [dropColumnId, setDropColumnId] = useState<string | null>(null);
  const [collapsedCols, setCollapsedCols] = useState<Set<string>>(new Set());
  const [quickAddColumnId, setQuickAddColumnId] = useState<string | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState('');
  const [quickAddPriority, setQuickAddPriority] = useState<ProjectPriority>('medium');
  const [quickAddColor, setQuickAddColor] = useState<string>('');
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColumnTitle, setNewColumnTitle] = useState('');
  const [newColumnWip, setNewColumnWip] = useState('');
  const [newColumnColor, setNewColumnColor] = useState(SWATCH_PALETTE[2].hex);
  const [colorPickerColId, setColorPickerColId] = useState<string | null>(null);

  // Board creation & deletion
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [newBoardName, setNewBoardName] = useState('');
  const [newBoardDesc, setNewBoardDesc] = useState('');
  const [newBoardColor, setNewBoardColor] = useState(SWATCH_PALETTE[0].hex);
  const [confirmDeleteBoard, setConfirmDeleteBoard] = useState(false);

  // Card drawer
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  // Calendar month state
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const loadProjects = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);
      try {
        const [snapshot, leadSnap] = await Promise.all([
          api.projectsOverview(),
          api.leadsOverview().catch(() => null),
        ]);
        setBoards(snapshot.boards);
        setCards(snapshot.cards);
        setMembers(snapshot.members);
        if (leadSnap) setLeads(leadSnap.leads);
        setActiveBoardId((prev) =>
          prev && snapshot.boards.some((b) => b.id === prev)
            ? prev
            : snapshot.boards[0]?.id || '',
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load projects';
        setLoadError(msg);
        if (isRefresh) onToast(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    void loadProjects(false);
  }, [loadProjects]);

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === activeBoardId) ?? boards[0] ?? null,
    [boards, activeBoardId],
  );

  const boardAccent = isHexColor(activeBoard?.accentColor) ? activeBoard!.accentColor! : '#1a9e6a';

  const boardCards = useMemo(
    () => (activeBoard ? cards.filter((c) => c.boardId === activeBoard.id) : []),
    [cards, activeBoard],
  );

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return boardCards.filter((card) => {
      if (!showArchived && card.archived) return false;
      if (priorityFilter !== 'all' && card.priority !== priorityFilter) return false;
      if (assigneeFilter === 'unassigned' && card.assigneeId) return false;
      if (assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' && card.assigneeId !== assigneeFilter) {
        return false;
      }
      if (!q) return true;
      return [card.title, card.description, card.assigneeName || '', ...card.labels]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [boardCards, showArchived, priorityFilter, assigneeFilter, query]);

  const sortedListCards = useMemo(() => {
    return [...filteredCards].sort((a, b) => {
      if (listSort === 'title') return a.title.localeCompare(b.title);
      if (listSort === 'updated') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      if (listSort === 'dueDate') {
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
      }
      return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    });
  }, [filteredCards, listSort]);

  const stats = useMemo(() => {
    const active = boardCards.filter((c) => !c.archived);
    const doneCol = activeBoard?.columns.find((c) => /done|complete/i.test(c.title));
    const completed = doneCol ? active.filter((c) => c.columnId === doneCol.id).length : 0;
    const overdue = active.filter(
      (c) => c.dueDate && c.dueDate < todayKey && (!doneCol || c.columnId !== doneCol.id),
    ).length;
    const urgent = active.filter(
      (c) => c.priority === 'urgent' && (!doneCol || c.columnId !== doneCol.id),
    ).length;
    const totalChecks = active.reduce((sum, c) => sum + c.checklist.length, 0);
    const doneChecks = active.reduce((sum, c) => sum + c.checklist.filter((i) => i.done).length, 0);
    const completionPct = active.length > 0 ? Math.round((completed / active.length) * 100) : 0;
    return {
      total: active.length,
      completed,
      overdue,
      urgent,
      completionPct,
      totalChecks,
      doneChecks,
      checkPct: totalChecks > 0 ? Math.round((doneChecks / totalChecks) * 100) : 0,
    };
  }, [boardCards, activeBoard, todayKey]);

  const selectedCard = useMemo(
    () => cards.find((c) => c.id === selectedCardId) ?? null,
    [cards, selectedCardId],
  );

  async function handleCreateBoard(e: FormEvent) {
    e.preventDefault();
    if (!newBoardName.trim()) return;
    try {
      const res = await api.createProjectBoard({
        name: newBoardName.trim(),
        description: newBoardDesc.trim(),
        accentColor: newBoardColor,
      });
      setBoards((prev) => [...prev, res.board]);
      setActiveBoardId(res.board.id);
      setNewBoardName('');
      setNewBoardDesc('');
      setCreatingBoard(false);
      onToast(`Created board "${res.board.name}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not create board');
    }
  }

  async function handleUpdateBoard(patch: { name?: string; description?: string; accentColor?: string; columns?: ProjectColumn[] }, msg?: string) {
    if (!activeBoard) return;
    try {
      const res = await api.updateProjectBoard(activeBoard.id, patch);
      setBoards((prev) => prev.map((b) => (b.id === activeBoard.id ? res.board : b)));
      if (msg) onToast(msg);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update board');
    }
  }

  async function handleDeleteBoard() {
    if (!activeBoard) return;
    try {
      await api.deleteProjectBoard(activeBoard.id);
      const remaining = boards.filter((b) => b.id !== activeBoard.id);
      setBoards(remaining);
      setCards((prev) => prev.filter((c) => c.boardId !== activeBoard.id));
      setActiveBoardId(remaining[0]?.id || '');
      setConfirmDeleteBoard(false);
      setSubtab('board');
      onToast('Board deleted');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete board');
    }
  }

  async function handleQuickAddCard(e: FormEvent, columnId: string) {
    e.preventDefault();
    if (!activeBoard || !quickAddTitle.trim()) return;
    try {
      const colColor = activeBoard.columns.find((c) => c.id === columnId)?.color;
      const res = await api.createProjectCard({
        boardId: activeBoard.id,
        columnId,
        title: quickAddTitle.trim(),
        priority: quickAddPriority,
        color: isHexColor(quickAddColor) ? quickAddColor : colColor,
      });
      setCards((prev) => [...prev, res.card]);
      setQuickAddTitle('');
      setQuickAddPriority('medium');
      setQuickAddColor('');
      setQuickAddColumnId(null);
      onToast('Card added');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not add card');
    }
  }

  async function handleUpdateCard(cardId: string, patch: Partial<ProjectCard>) {
    try {
      const res = await api.updateProjectCard(cardId, patch);
      setCards((prev) => prev.map((c) => (c.id === cardId ? res.card : c)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update card');
    }
  }

  async function handleAddComment(cardId: string, text: string) {
    try {
      const res = await api.addProjectCardComment(cardId, text);
      setCards((prev) => prev.map((c) => (c.id === cardId ? res.card : c)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not post comment');
    }
  }

  async function handleDuplicateCard(source: ProjectCard) {
    try {
      const res = await api.createProjectCard({
        boardId: source.boardId,
        columnId: source.columnId,
        title: `${source.title} (copy)`,
        description: source.description,
        priority: source.priority,
        color: source.color,
        labels: source.labels,
        labelColors: source.labelColors,
        assigneeId: source.assigneeId,
        assigneeName: source.assigneeName,
        dueDate: source.dueDate,
        linkedBookingId: source.linkedBookingId,
        linkedLeadId: source.linkedLeadId,
        checklist: source.checklist.map((i) => ({ text: i.text, done: false })),
      });
      setCards((prev) => [...prev, res.card]);
      setSelectedCardId(res.card.id);
      onToast('Card duplicated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not duplicate card');
    }
  }

  async function handleDeleteCard(cardId: string) {
    try {
      await api.deleteProjectCard(cardId);
      setCards((prev) => prev.filter((c) => c.id !== cardId));
      if (selectedCardId === cardId) setSelectedCardId(null);
      onToast('Card deleted');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete card');
    }
  }

  async function handleMoveCard(cardId: string, toColumnId: string, toIndex?: number) {
    if (!activeBoard) return;
    const prevCards = cards;
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, columnId: toColumnId } : c)),
    );
    try {
      const res = await api.moveProjectCard({ cardId, toColumnId, toIndex });
      setCards((prev) => [
        ...prev.filter((c) => c.boardId !== activeBoard.id),
        ...res.cards,
      ]);
    } catch (err) {
      setCards(prevCards);
      onToast(err instanceof Error ? err.message : 'Could not move card');
    }
  }

  async function handleAddColumn(e: FormEvent) {
    e.preventDefault();
    if (!activeBoard || !newColumnTitle.trim()) return;
    const wip = Number(newColumnWip);
    const nextCols: ProjectColumn[] = [
      ...activeBoard.columns,
      {
        id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: newColumnTitle.trim(),
        order: activeBoard.columns.length,
        wipLimit: Number.isFinite(wip) && wip > 0 ? Math.floor(wip) : undefined,
        color: newColumnColor,
      },
    ];
    await handleUpdateBoard({ columns: nextCols }, 'List added');
    setNewColumnTitle('');
    setNewColumnWip('');
    setAddingColumn(false);
  }

  function handleDragStart(e: DragEvent, cardId: string) {
    if (!canEdit) return;
    setDraggingCardId(cardId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', cardId);
  }

  function handleColumnDrop(e: DragEvent, columnId: string) {
    e.preventDefault();
    const cardId = e.dataTransfer.getData('text/plain') || draggingCardId;
    setDraggingCardId(null);
    setDropColumnId(null);
    if (!cardId || !canEdit) return;
    void handleMoveCard(cardId, columnId);
  }

  function toggleCollapse(columnId: string) {
    setCollapsedCols((prev) => {
      const next = new Set(prev);
      if (next.has(columnId)) next.delete(columnId);
      else next.add(columnId);
      return next;
    });
  }

  function exportBoardCsv() {
    if (!activeBoard) return;
    const header = ['List', 'Title', 'Priority', 'Color', 'Assignee', 'Due Date', 'Labels', 'Checklist', 'Archived'];
    const rows = filteredCards.map((c) => {
      const col = activeBoard.columns.find((x) => x.id === c.columnId)?.title || '';
      const done = c.checklist.filter((i) => i.done).length;
      return [
        col,
        c.title,
        PRIORITY_LABEL[c.priority],
        c.color || '',
        c.assigneeName || '',
        c.dueDate || '',
        c.labels.join('; '),
        c.checklist.length > 0 ? `${done}/${c.checklist.length}` : '',
        c.archived ? 'Yes' : 'No',
      ];
    });
    const csv = [header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meetle-project-${activeBoard.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onToast(`Exported ${filteredCards.length} cards`);
  }

  // Timeline groups
  const timelineGroups = useMemo(() => {
    const plus7 = toDateKey(new Date(Date.now() + 7 * 86_400_000));
    const overdue: ProjectCard[] = [];
    const thisWeek: ProjectCard[] = [];
    const later: ProjectCard[] = [];
    const unscheduled: ProjectCard[] = [];
    for (const c of filteredCards) {
      if (!c.dueDate) unscheduled.push(c);
      else if (c.dueDate < todayKey) overdue.push(c);
      else if (c.dueDate <= plus7) thisWeek.push(c);
      else later.push(c);
    }
    const sortDue = (arr: ProjectCard[]) => arr.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    return [
      { key: 'overdue', label: 'Overdue', color: '#e11d48', items: sortDue(overdue) },
      { key: 'week', label: 'Next 7 days', color: '#d97706', items: sortDue(thisWeek) },
      { key: 'later', label: 'Later', color: '#3b82f6', items: sortDue(later) },
      { key: 'none', label: 'No due date', color: '#64748b', items: unscheduled },
    ];
  }, [filteredCards, todayKey]);

  // Calendar grid
  const calendarDays = useMemo(() => {
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateKey: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDow; i++) cells.push({ dateKey: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateKey: key, day: d });
    }
    return cells;
  }, [calMonth]);

  // Activity stream
  const activityFeed = useMemo(() => {
    const items: Array<{ id: string; cardId: string; cardTitle: string; author: string; text: string; createdAt: string; kind: 'comment' | 'update' }> = [];
    for (const c of boardCards) {
      for (const cmt of c.comments) {
        items.push({
          id: cmt.id,
          cardId: c.id,
          cardTitle: c.title,
          author: cmt.authorName,
          text: cmt.text,
          createdAt: cmt.createdAt,
          kind: 'comment',
        });
      }
      items.push({
        id: `upd-${c.id}`,
        cardId: c.id,
        cardTitle: c.title,
        author: c.assigneeName || 'Workspace',
        text: `Updated in ${activeBoard?.columns.find((col) => col.id === c.columnId)?.title || 'list'} · ${PRIORITY_LABEL[c.priority]} priority`,
        createdAt: c.updatedAt,
        kind: 'update',
      });
    }
    return items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 40);
  }, [boardCards, activeBoard]);

  if (loading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)]">
        <MeetleAnimatedLoader size={56} label="Loading project boards…" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center rounded-xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
        <MeetleErrorShieldSvg size={52} />
        <h2 className="mt-3 text-base font-bold">Could not load projects</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">{loadError}</p>
        <button type="button" onClick={() => void loadProjects(false)} className={`${primaryBtn} mt-4`}>
          Retry
        </button>
      </div>
    );
  }

  const subtabs: Array<{ key: ProjectSubtab; label: string; Icon: typeof Kanban }> = [
    { key: 'board', label: 'Board', Icon: Kanban },
    { key: 'list', label: 'List', Icon: List },
    { key: 'timeline', label: 'Timeline', Icon: GanttChart },
    { key: 'calendar', label: 'Calendar', Icon: CalendarDays },
    { key: 'analytics', label: 'Analytics', Icon: BarChart3 },
    { key: 'activity', label: 'Activity', Icon: Activity },
    { key: 'settings', label: 'Settings', Icon: Settings2 },
  ];

  return (
    <section className="rise min-w-0 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {activeBoard && (
            <span
              className="mt-1.5 h-8 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: boardAccent }}
              aria-hidden="true"
            />
          )}
          <div className="min-w-0">
            <h1 className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight">
              {activeBoard ? activeBoard.name : 'Projects'}
            </h1>
            <p className="mt-0.5 text-sm text-[var(--muted)]">
              {activeBoard
                ? activeBoard.description || 'Interactive Kanban board linked with your meetings and leads.'
                : 'Create a project board to organize deliverables, milestones, and meeting follow-ups.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={refreshing} onClick={() => void loadProjects(true)} className={secondaryBtn}>
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
          {activeBoard && (
            <button type="button" onClick={exportBoardCsv} disabled={filteredCards.length === 0} className={secondaryBtn}>
              <Download size={13} /> Export CSV
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={() => setCreatingBoard((v) => !v)} className={primaryBtn}>
              <Plus size={14} /> New board
            </button>
          )}
        </div>
      </div>

      {/* Inline Board Creator with Color Swatches */}
      {creatingBoard && canEdit && (
        <form
          onSubmit={(e) => void handleCreateBoard(e)}
          className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_1.3fr]">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]" htmlFor="new-board-name">
                Board name
              </label>
              <input
                id="new-board-name"
                value={newBoardName}
                onChange={(e) => setNewBoardName(e.target.value)}
                placeholder="Q2 Product Launch"
                className={inputClass}
                autoFocus
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--muted)]" htmlFor="new-board-desc">
                Description (optional)
              </label>
              <input
                id="new-board-desc"
                value={newBoardDesc}
                onChange={(e) => setNewBoardDesc(e.target.value)}
                placeholder="Deliverables, owners, and launch milestones"
                className={inputClass}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--muted)]">Theme color:</span>
              {SWATCH_PALETTE.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  onClick={() => setNewBoardColor(sw.hex)}
                  aria-label={`Select ${sw.name}`}
                  className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${
                    newBoardColor === sw.hex ? 'border-[var(--ink)] scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                >
                  {newBoardColor === sw.hex && <Check size={11} className="text-white" strokeWidth={3} />}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button type="submit" className={primaryBtn}>Create board</button>
              <button type="button" onClick={() => setCreatingBoard(false)} className={secondaryBtn}>Cancel</button>
            </div>
          </div>
        </form>
      )}

      {activeBoard && (
        <>
          {/* Board Switcher + Metrics Strip */}
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
              {boards.map((board) => {
                const active = board.id === activeBoard.id;
                const dotColor = isHexColor(board.accentColor) ? board.accentColor : '#1a9e6a';
                return (
                  <button
                    key={board.id}
                    type="button"
                    onClick={() => setActiveBoardId(board.id)}
                    className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : 'text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: dotColor }} />
                    {board.name}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)] tabular-nums">
              <span><strong className="text-[var(--ink)]">{stats.total}</strong> active</span>
              <span aria-hidden="true">·</span>
              <span><strong style={{ color: boardAccent }}>{stats.completionPct}%</strong> done</span>
              <span aria-hidden="true">·</span>
              <span><strong className="text-[var(--ink)]">{stats.checkPct}%</strong> subtasks</span>
              {stats.overdue > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[var(--danger)]">{stats.overdue} overdue</span>
                </>
              )}
              {stats.urgent > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[var(--danger)]">{stats.urgent} urgent</span>
                </>
              )}
            </div>
          </div>

          {/* Minimalist Underline Subtabs */}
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
                  <Icon size={14} style={active ? { color: boardAccent } : undefined} />
                  {label}
                  {active && (
                    <span
                      className="absolute inset-x-2 bottom-0 h-0.5 rounded-full"
                      style={{ backgroundColor: boardAccent }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Filter Toolbar (shown on data subtabs) */}
          {subtab !== 'settings' && subtab !== 'activity' && (
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
              <div className="relative min-w-0 flex-1">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search cards, labels, or assignees…"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by priority"
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as 'all' | ProjectPriority)}
                  className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 text-xs font-medium outline-none focus:border-[var(--accent)]"
                >
                  <option value="all">All priorities</option>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
                <select
                  aria-label="Filter by assignee"
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 text-xs font-medium outline-none focus:border-[var(--accent)]"
                >
                  <option value="all">All assignees</option>
                  <option value="unassigned">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowArchived((v) => !v)}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    showArchived
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {showArchived ? 'Showing archived' : 'Hide archived'}
                </button>
              </div>
            </div>
          )}

          {/* SUBTAB 1: COLORFUL INTERACTIVE KANBAN BOARD */}
          {subtab === 'board' && (
            <div className="flex items-start gap-4 overflow-x-auto pb-4">
              {activeBoard.columns.map((column) => {
                const colColor = isHexColor(column.color) ? column.color : '#64748b';
                const colCards = filteredCards
                  .filter((c) => c.columnId === column.id)
                  .sort((a, b) => a.order - b.order);
                const isOverWip = Boolean(column.wipLimit && colCards.length > column.wipLimit);
                const isDropActive = dropColumnId === column.id;
                const isCollapsed = collapsedCols.has(column.id);

                if (isCollapsed) {
                  return (
                    <div
                      key={column.id}
                      onDragOver={(e) => {
                        if (!canEdit) return;
                        e.preventDefault();
                        setDropColumnId(column.id);
                      }}
                      onDrop={(e) => handleColumnDrop(e, column.id)}
                      className="flex w-12 shrink-0 flex-col items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] py-3"
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colColor }} />
                      <button
                        type="button"
                        onClick={() => toggleCollapse(column.id)}
                        aria-label={`Expand ${column.title}`}
                        className="text-[var(--muted)] hover:text-[var(--ink)]"
                      >
                        <Maximize2 size={13} />
                      </button>
                      <span className="text-xs font-bold tabular-nums text-[var(--muted)]">{colCards.length}</span>
                      <span
                        className="text-xs font-semibold text-[var(--ink)]"
                        style={{ writingMode: 'vertical-rl' }}
                      >
                        {column.title}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={column.id}
                    onDragOver={(e) => {
                      if (!canEdit) return;
                      e.preventDefault();
                      setDropColumnId(column.id);
                    }}
                    onDragLeave={() => {
                      if (dropColumnId === column.id) setDropColumnId(null);
                    }}
                    onDrop={(e) => handleColumnDrop(e, column.id)}
                    className={`flex w-[300px] shrink-0 flex-col overflow-hidden rounded-xl border transition-colors ${
                      isDropActive
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                        : isOverWip
                          ? 'border-[var(--danger)]/50 bg-[var(--surface2)]/65'
                          : 'border-[var(--line)] bg-[var(--surface2)]/55'
                    }`}
                  >
                    {/* Updatable Column Color Stripe */}
                    <div className="h-1.5 w-full" style={{ backgroundColor: colColor }} />

                    {/* Column Header */}
                    <div className="relative flex items-center justify-between gap-2 border-b border-[var(--line)]/70 px-3.5 py-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colColor }} />
                        <h3 className="truncate text-xs font-bold text-[var(--ink)]">{column.title}</h3>
                        <span
                          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            isOverWip
                              ? 'bg-[var(--danger)]/15 text-[var(--danger)]'
                              : 'bg-[var(--surface)] text-[var(--muted)]'
                          }`}
                        >
                          {colCards.length}
                          {column.wipLimit ? `/${column.wipLimit}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setColorPickerColId(colorPickerColId === column.id ? null : column.id)}
                            aria-label={`Change color for ${column.title}`}
                            className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                          >
                            <Palette size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleCollapse(column.id)}
                          aria-label={`Collapse ${column.title}`}
                          className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                        >
                          <Minimize2 size={13} />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuickAddColumnId(column.id);
                              setQuickAddTitle('');
                            }}
                            aria-label={`Add card to ${column.title}`}
                            className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                          >
                            <Plus size={14} />
                          </button>
                        )}
                      </div>

                      {/* Inline Column Color Popover */}
                      {colorPickerColId === column.id && canEdit && (
                        <div className="absolute right-2 top-11 z-20 flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] p-2 shadow-lg">
                          {SWATCH_PALETTE.map((sw) => (
                            <button
                              key={sw.hex}
                              type="button"
                              title={sw.name}
                              onClick={() => {
                                const nextCols = activeBoard.columns.map((c) =>
                                  c.id === column.id ? { ...c, color: sw.hex } : c,
                                );
                                setColorPickerColId(null);
                                void handleUpdateBoard({ columns: nextCols }, `Updated "${column.title}" color`);
                              }}
                              className="h-5 w-5 rounded-full border border-black/10 transition-transform hover:scale-110"
                              style={{ backgroundColor: sw.hex }}
                            />
                          ))}
                          <input
                            type="color"
                            aria-label="Custom column color"
                            value={colColor}
                            onChange={(e) => {
                              const nextCols = activeBoard.columns.map((c) =>
                                c.id === column.id ? { ...c, color: e.target.value } : c,
                              );
                              void handleUpdateBoard({ columns: nextCols });
                            }}
                            className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                          />
                        </div>
                      )}
                    </div>

                    {isOverWip && (
                      <p className="border-b border-[var(--danger)]/20 bg-[var(--danger)]/10 px-3.5 py-1 text-[11px] font-medium text-[var(--danger)]">
                        Over WIP limit ({colCards.length} of {column.wipLimit})
                      </p>
                    )}

                    {/* Cards */}
                    <div className="flex flex-1 flex-col gap-2.5 p-2.5">
                      {colCards.length === 0 && quickAddColumnId !== column.id && (
                        <p className="rounded-lg border border-dashed border-[var(--line)] px-3 py-6 text-center text-xs text-[var(--muted)]">
                          Drop a card here
                        </p>
                      )}

                      {colCards.map((card) => {
                        const cardHex = isHexColor(card.color) ? card.color : colColor;
                        const doneChecks = card.checklist.filter((i) => i.done).length;
                        const checkPct = card.checklist.length > 0 ? Math.round((doneChecks / card.checklist.length) * 100) : 0;
                        const isOverdue = Boolean(
                          card.dueDate && card.dueDate < todayKey && !/done|complete/i.test(column.title),
                        );
                        const linkedMeeting = card.linkedBookingId
                          ? bookings.find((b) => b.id === card.linkedBookingId)
                          : undefined;
                        const linkedLead = card.linkedLeadId
                          ? leads.find((l) => l.id === card.linkedLeadId)
                          : undefined;

                        return (
                          <article
                            key={card.id}
                            draggable={canEdit}
                            onDragStart={(e) => handleDragStart(e, card.id)}
                            onDragEnd={() => {
                              setDraggingCardId(null);
                              setDropColumnId(null);
                            }}
                            onClick={() => setSelectedCardId(card.id)}
                            className={`group cursor-pointer overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--surface)] transition-all hover:border-[var(--accent)]/60 ${
                              draggingCardId === card.id ? 'opacity-45' : ''
                            } ${card.archived ? 'opacity-60' : ''}`}
                          >
                            {/* Thin Updatable Card Color Accent */}
                            <div className="h-1 w-full" style={{ backgroundColor: cardHex }} />
                            <div className="p-3">
                              {card.labels.length > 0 && (
                                <div className="mb-1.5 flex flex-wrap gap-1">
                                  {card.labels.map((tag) => {
                                    const tagHex = isHexColor(card.labelColors?.[tag]) ? card.labelColors![tag] : cardHex;
                                    return (
                                      <span
                                        key={tag}
                                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                                        style={{ backgroundColor: hexAlpha(tagHex, '1e'), color: tagHex }}
                                      >
                                        {tag}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}

                              <h4 className="text-sm font-semibold leading-snug text-[var(--ink)]">{card.title}</h4>

                              {card.checklist.length > 0 && (
                                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                                  <div className="h-full transition-all" style={{ width: `${checkPct}%`, backgroundColor: cardHex }} />
                                </div>
                              )}

                              <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--muted)] tabular-nums">
                                <span className="font-semibold" style={{ color: PRIORITY_COLOR[card.priority] }}>
                                  {PRIORITY_LABEL[card.priority]}
                                </span>
                                {card.dueDate && (
                                  <span className={`inline-flex items-center gap-1 ${isOverdue ? 'font-semibold text-[var(--danger)]' : ''}`}>
                                    <Calendar size={11} />
                                    {card.dueDate.slice(5)}
                                  </span>
                                )}
                                {card.checklist.length > 0 && (
                                  <span className="inline-flex items-center gap-1">
                                    <CheckSquare size={11} />
                                    {doneChecks}/{card.checklist.length}
                                  </span>
                                )}
                                {card.comments.length > 0 && (
                                  <span className="inline-flex items-center gap-1">
                                    <MessageSquare size={11} />
                                    {card.comments.length}
                                  </span>
                                )}
                              </div>

                              {(card.assigneeName || linkedMeeting || linkedLead) && (
                                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2 text-[11px] text-[var(--muted)]">
                                  <span className="truncate">{card.assigneeName || ''}</span>
                                  <div className="flex items-center gap-2">
                                    {linkedMeeting && <span className="font-medium text-[var(--accent)]">Meeting</span>}
                                    {linkedLead && (
                                      <span className="inline-flex items-center gap-0.5 font-medium text-[#0d9488]">
                                        <UserCheck size={10} /> Lead
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </article>
                        );
                      })}

                      {/* Inline Quick-Add Card with Color */}
                      {canEdit && quickAddColumnId === column.id ? (
                        <form
                          onSubmit={(e) => void handleQuickAddCard(e, column.id)}
                          className="space-y-2 rounded-lg border border-[var(--accent)] bg-[var(--surface)] p-2.5"
                        >
                          <textarea
                            rows={2}
                            autoFocus
                            value={quickAddTitle}
                            onChange={(e) => setQuickAddTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void handleQuickAddCard(e, column.id);
                              } else if (e.key === 'Escape') {
                                setQuickAddColumnId(null);
                              }
                            }}
                            placeholder="Enter card title…"
                            className="w-full resize-none bg-transparent text-xs outline-none"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <select
                                aria-label="Card priority"
                                value={quickAddPriority}
                                onChange={(e) => setQuickAddPriority(e.target.value as ProjectPriority)}
                                className="rounded border border-[var(--line)] bg-[var(--bg)] px-2 py-1 text-[11px] outline-none"
                              >
                                <option value="low">Low</option>
                                <option value="medium">Medium</option>
                                <option value="high">High</option>
                                <option value="urgent">Urgent</option>
                              </select>
                              <input
                                type="color"
                                aria-label="Card accent color"
                                value={isHexColor(quickAddColor) ? quickAddColor : colColor}
                                onChange={(e) => setQuickAddColor(e.target.value)}
                                className="h-6 w-6 cursor-pointer rounded border border-[var(--line)] bg-transparent p-0"
                              />
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setQuickAddColumnId(null)}
                                className="rounded p-1 text-[var(--muted)] hover:text-[var(--ink)]"
                                aria-label="Cancel adding card"
                              >
                                <X size={13} />
                              </button>
                              <button
                                type="submit"
                                className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-ink)]"
                              >
                                Add
                              </button>
                            </div>
                          </div>
                        </form>
                      ) : canEdit ? (
                        <button
                          type="button"
                          onClick={() => {
                            setQuickAddColumnId(column.id);
                            setQuickAddTitle('');
                            setQuickAddColor(colColor);
                          }}
                          className="inline-flex w-full items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                        >
                          <Plus size={13} /> Add card
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {/* Add List Slot */}
              {canEdit && (
                <div className="w-[260px] shrink-0">
                  {addingColumn ? (
                    <form
                      onSubmit={(e) => void handleAddColumn(e)}
                      className="space-y-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5"
                    >
                      <input
                        autoFocus
                        value={newColumnTitle}
                        onChange={(e) => setNewColumnTitle(e.target.value)}
                        placeholder="List title (e.g. QA)"
                        className={inputClass}
                        required
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={99}
                          value={newColumnWip}
                          onChange={(e) => setNewColumnWip(e.target.value)}
                          placeholder="WIP limit"
                          className={inputClass}
                        />
                        <input
                          type="color"
                          aria-label="List color"
                          value={newColumnColor}
                          onChange={(e) => setNewColumnColor(e.target.value)}
                          className="h-9 w-10 shrink-0 cursor-pointer rounded-lg border border-[var(--line)] bg-[var(--bg)] p-1"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="submit" className={primaryBtn}>Add list</button>
                        <button type="button" onClick={() => setAddingColumn(false)} className={secondaryBtn}>Cancel</button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingColumn(true)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-4 py-3 text-xs font-semibold text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <Plus size={14} /> Add another list
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* SUBTAB 2: SORTABLE LIST VIEW */}
          {subtab === 'list' && (
            <div className="space-y-3">
              <div className="flex items-center justify-end gap-2 text-xs">
                <span className="text-[var(--muted)]">Sort by:</span>
                <select
                  value={listSort}
                  onChange={(e) => setListSort(e.target.value as typeof listSort)}
                  className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium outline-none"
                >
                  <option value="priority">Priority</option>
                  <option value="dueDate">Due date</option>
                  <option value="title">Title</option>
                  <option value="updated">Recently updated</option>
                </select>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)]">
                <table className="w-full min-w-[740px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--surface2)]/60 font-semibold text-[var(--muted)]">
                      <th className="px-4 py-3">Task</th>
                      <th className="px-4 py-3">List</th>
                      <th className="px-4 py-3">Priority</th>
                      <th className="px-4 py-3">Assignee</th>
                      <th className="px-4 py-3">Due</th>
                      <th className="px-4 py-3 text-right">Checklist</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {sortedListCards.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-[var(--muted)]">
                          No cards match your current filters.
                        </td>
                      </tr>
                    ) : (
                      sortedListCards.map((card) => {
                        const done = card.checklist.filter((i) => i.done).length;
                        const col = activeBoard.columns.find((x) => x.id === card.columnId);
                        const cardHex = isHexColor(card.color) ? card.color : col?.color || boardAccent;
                        return (
                          <tr
                            key={card.id}
                            onClick={() => setSelectedCardId(card.id)}
                            className="cursor-pointer transition-colors hover:bg-[var(--surface2)]/40"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2.5">
                                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: cardHex }} />
                                <span className="font-semibold text-[var(--ink)]">{card.title}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                              <select
                                disabled={!canEdit}
                                value={card.columnId}
                                onChange={(e) => void handleMoveCard(card.id, e.target.value)}
                                className="rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-1 text-xs font-medium outline-none"
                              >
                                {activeBoard.columns.map((c) => (
                                  <option key={c.id} value={c.id}>{c.title}</option>
                                ))}
                              </select>
                            </td>
                            <td className="px-4 py-3 font-semibold" style={{ color: PRIORITY_COLOR[card.priority] }}>
                              {PRIORITY_LABEL[card.priority]}
                            </td>
                            <td className="px-4 py-3 text-[var(--muted)]">{card.assigneeName || '—'}</td>
                            <td className="px-4 py-3 tabular-nums text-[var(--muted)]">{card.dueDate || '—'}</td>
                            <td className="px-4 py-3 text-right tabular-nums text-[var(--muted)]">
                              {card.checklist.length > 0 ? `${done}/${card.checklist.length}` : '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUBTAB 3: TIMELINE */}
          {subtab === 'timeline' && (
            <div className="space-y-4">
              {timelineGroups.map((group) => (
                <div key={group.key} className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
                  <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--surface2)]/50 px-4 py-2.5">
                    <div className="flex items-center gap-2 text-xs font-bold">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: group.color }} />
                      {group.label}
                    </div>
                    <span className="text-xs text-[var(--muted)] tabular-nums">{group.items.length}</span>
                  </div>
                  {group.items.length === 0 ? (
                    <p className="px-4 py-4 text-xs text-[var(--muted)]">No cards in this window.</p>
                  ) : (
                    <div className="divide-y divide-[var(--line)]">
                      {group.items.map((card) => {
                        const col = activeBoard.columns.find((x) => x.id === card.columnId);
                        const done = card.checklist.filter((i) => i.done).length;
                        const pct = card.checklist.length > 0 ? Math.round((done / card.checklist.length) * 100) : 0;
                        const hex = isHexColor(card.color) ? card.color : col?.color || group.color;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => setSelectedCardId(card.id)}
                            className="flex w-full flex-col gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--surface2)]/40 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="h-6 w-1 shrink-0 rounded-full" style={{ backgroundColor: hex }} />
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-[var(--ink)]">{card.title}</p>
                                <p className="text-xs text-[var(--muted)]">
                                  {col?.title || 'List'} · {PRIORITY_LABEL[card.priority]}
                                  {card.assigneeName ? ` · ${card.assigneeName}` : ''}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-4 text-xs tabular-nums">
                              {card.checklist.length > 0 && (
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--surface2)]">
                                    <div className="h-full" style={{ width: `${pct}%`, backgroundColor: hex }} />
                                  </div>
                                  <span className="text-[var(--muted)]">{pct}%</span>
                                </div>
                              )}
                              <span className="font-semibold text-[var(--ink)]">{card.dueDate || 'Unscheduled'}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* SUBTAB 4: CALENDAR VIEW */}
          {subtab === 'calendar' && (
            <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
              <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
                <h2 className="text-sm font-bold">
                  {calMonth.toLocaleString(undefined, { month: 'long', year: 'numeric' })}
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}
                    aria-label="Previous month"
                    className="rounded-lg border border-[var(--line)] p-1.5 hover:border-[var(--accent)]"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1));
                    }}
                    className={secondaryBtn}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}
                    aria-label="Next month"
                    className="rounded-lg border border-[var(--line)] p-1.5 hover:border-[var(--accent)]"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-7 border-b border-[var(--line)] bg-[var(--surface2)]/50 text-center text-[11px] font-semibold text-[var(--muted)]">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d} className="py-2">{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-[var(--line)]">
                {calendarDays.map((cell, idx) => {
                  const dayCards = cell.dateKey ? filteredCards.filter((c) => c.dueDate === cell.dateKey) : [];
                  const isToday = cell.dateKey === todayKey;
                  return (
                    <div
                      key={idx}
                      className={`min-h-[96px] p-1.5 sm:p-2 ${!cell.day ? 'bg-[var(--surface2)]/30' : ''}`}
                    >
                      {cell.day && (
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
                            isToday ? 'text-white' : 'text-[var(--muted)]'
                          }`}
                          style={isToday ? { backgroundColor: boardAccent } : undefined}
                        >
                          {cell.day}
                        </span>
                      )}
                      <div className="mt-1 space-y-1">
                        {dayCards.slice(0, 3).map((card) => {
                          const hex = isHexColor(card.color)
                            ? card.color
                            : activeBoard.columns.find((c) => c.id === card.columnId)?.color || boardAccent;
                          return (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => setSelectedCardId(card.id)}
                              className="block w-full truncate rounded px-1.5 py-0.5 text-left text-[10px] font-semibold transition-opacity hover:opacity-80"
                              style={{ backgroundColor: hexAlpha(hex, '22'), color: hex }}
                            >
                              {card.title}
                            </button>
                          );
                        })}
                        {dayCards.length > 3 && (
                          <p className="px-1 text-[10px] text-[var(--muted)]">+{dayCards.length - 3} more</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SUBTAB 5: ANALYTICS */}
          {subtab === 'analytics' && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
                <h3 className="text-sm font-bold">Cards by list</h3>
                <div className="space-y-2.5">
                  {activeBoard.columns.map((col) => {
                    const count = boardCards.filter((c) => !c.archived && c.columnId === col.id).length;
                    const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                    const colColor = isHexColor(col.color) ? col.color : '#64748b';
                    return (
                      <div key={col.id} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium">{col.title}</span>
                          <span className="tabular-nums text-[var(--muted)]">{count} ({pct}%)</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: colColor }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
                <h3 className="text-sm font-bold">Cards by priority</h3>
                <div className="space-y-2.5">
                  {(['urgent', 'high', 'medium', 'low'] as ProjectPriority[]).map((prio) => {
                    const count = boardCards.filter((c) => !c.archived && c.priority === prio).length;
                    const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                    return (
                      <div key={prio} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium">{PRIORITY_LABEL[prio]}</span>
                          <span className="tabular-nums text-[var(--muted)]">{count} ({pct}%)</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: PRIORITY_COLOR[prio] }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 md:col-span-2">
                <h3 className="text-sm font-bold">Workload by assignee</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    ...members.map((m) => ({
                      key: m.id,
                      name: m.name,
                      count: boardCards.filter((c) => !c.archived && c.assigneeId === m.id).length,
                    })),
                    {
                      key: 'unassigned',
                      name: 'Unassigned',
                      count: boardCards.filter((c) => !c.archived && !c.assigneeId).length,
                    },
                  ].map((row) => (
                    <div key={row.key} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 text-xs">
                      <span className="truncate font-medium">{row.name}</span>
                      <span className="font-bold tabular-nums text-[var(--ink)]">{row.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* SUBTAB 6: ACTIVITY STREAM */}
          {subtab === 'activity' && (
            <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-4 py-3 text-sm font-bold">
                Board activity
              </div>
              {activityFeed.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[var(--muted)]">No activity recorded yet.</p>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {activityFeed.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedCardId(item.cardId)}
                      className="flex w-full items-start justify-between gap-4 px-4 py-3 text-left text-xs transition-colors hover:bg-[var(--surface2)]/40"
                    >
                      <div className="min-w-0">
                        <p className="text-[var(--ink)]">
                          <span className="font-semibold">{item.author}</span>{' '}
                          {item.kind === 'comment' ? 'commented on' : 'updated'}{' '}
                          <span className="font-semibold">{item.cardTitle}</span>
                        </p>
                        <p className="mt-0.5 text-[var(--muted)]">{item.text}</p>
                      </div>
                      <span className="shrink-0 text-[11px] text-[var(--muted)] tabular-nums">
                        {new Date(item.createdAt).toLocaleDateString()}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUBTAB 7: BOARD SETTINGS & COLOR CUSTOMIZATION */}
          {subtab === 'settings' && (
            <div className="space-y-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--muted)]" htmlFor="board-set-name">
                    Board name
                  </label>
                  <input
                    id="board-set-name"
                    disabled={!canEdit}
                    value={activeBoard.name}
                    onChange={(e) => {
                      const v = e.target.value;
                      setBoards((prev) => prev.map((b) => (b.id === activeBoard.id ? { ...b, name: v } : b)));
                    }}
                    onBlur={() => void handleUpdateBoard({ name: activeBoard.name }, 'Board updated')}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--muted)]" htmlFor="board-set-desc">
                    Description
                  </label>
                  <input
                    id="board-set-desc"
                    disabled={!canEdit}
                    value={activeBoard.description}
                    onChange={(e) => {
                      const v = e.target.value;
                      setBoards((prev) => prev.map((b) => (b.id === activeBoard.id ? { ...b, description: v } : b)));
                    }}
                    onBlur={() => void handleUpdateBoard({ description: activeBoard.description }, 'Board updated')}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-[var(--muted)]">Board theme color</p>
                <div className="flex flex-wrap items-center gap-2">
                  {SWATCH_PALETTE.map((sw) => {
                    const active = boardAccent.toLowerCase() === sw.hex.toLowerCase();
                    return (
                      <button
                        key={sw.hex}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => void handleUpdateBoard({ accentColor: sw.hex }, `Board theme set to ${sw.name}`)}
                        className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                          active ? 'scale-110 border-[var(--ink)]' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                        title={sw.name}
                      >
                        {active && <Check size={13} className="text-white" strokeWidth={3} />}
                      </button>
                    );
                  })}
                  {canEdit && (
                    <input
                      type="color"
                      aria-label="Custom board color"
                      value={boardAccent}
                      onChange={(e) => void handleUpdateBoard({ accentColor: e.target.value })}
                      className="h-7 w-9 cursor-pointer rounded border border-[var(--line)] bg-transparent p-0"
                    />
                  )}
                </div>
              </div>

              <div className="space-y-2 border-t border-[var(--line)] pt-5">
                <h3 className="text-sm font-bold">Lists, colors &amp; WIP limits</h3>
                <div className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
                  {activeBoard.columns.map((col, idx) => (
                    <div key={col.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-xs">
                      <input
                        type="color"
                        disabled={!canEdit}
                        aria-label={`Color for ${col.title}`}
                        value={isHexColor(col.color) ? col.color : '#64748b'}
                        onChange={(e) => {
                          const next = activeBoard.columns.map((c) =>
                            c.id === col.id ? { ...c, color: e.target.value } : c,
                          );
                          setBoards((prev) => prev.map((b) => (b.id === activeBoard.id ? { ...b, columns: next } : b)));
                          void handleUpdateBoard({ columns: next });
                        }}
                        className="h-7 w-8 cursor-pointer rounded border border-[var(--line)] bg-transparent p-0"
                      />
                      <input
                        disabled={!canEdit}
                        value={col.title}
                        onChange={(e) => {
                          const next = activeBoard.columns.map((c) =>
                            c.id === col.id ? { ...c, title: e.target.value } : c,
                          );
                          setBoards((prev) => prev.map((b) => (b.id === activeBoard.id ? { ...b, columns: next } : b)));
                        }}
                        onBlur={() => void handleUpdateBoard({ columns: activeBoard.columns }, 'List updated')}
                        className="min-w-[140px] flex-1 rounded-md border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold outline-none"
                      />
                      <label className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                        WIP:
                        <input
                          type="number"
                          disabled={!canEdit}
                          min={0}
                          max={99}
                          value={col.wipLimit ?? ''}
                          placeholder="Off"
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            const next = activeBoard.columns.map((c) =>
                              c.id === col.id
                                ? { ...c, wipLimit: Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined }
                                : c,
                            );
                            setBoards((prev) => prev.map((b) => (b.id === activeBoard.id ? { ...b, columns: next } : b)));
                          }}
                          onBlur={() => void handleUpdateBoard({ columns: activeBoard.columns })}
                          className="w-16 rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-1 text-xs tabular-nums outline-none"
                        />
                      </label>
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const copy = [...activeBoard.columns];
                              [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                              void handleUpdateBoard({ columns: copy }, 'Reordered lists');
                            }}
                            aria-label={`Move ${col.title} left`}
                            className="rounded-md border border-[var(--line)] p-1 disabled:opacity-30"
                          >
                            <ArrowLeft size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeBoard.columns.length - 1}
                            onClick={() => {
                              const copy = [...activeBoard.columns];
                              [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                              void handleUpdateBoard({ columns: copy }, 'Reordered lists');
                            }}
                            aria-label={`Move ${col.title} right`}
                            className="rounded-md border border-[var(--line)] p-1 disabled:opacity-30"
                          >
                            <ArrowRight size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={activeBoard.columns.length <= 1}
                            onClick={() => {
                              const next = activeBoard.columns.filter((c) => c.id !== col.id);
                              void handleUpdateBoard({ columns: next }, `Removed "${col.title}"`);
                            }}
                            aria-label={`Delete ${col.title}`}
                            className="rounded-md border border-[var(--line)] p-1 text-[var(--muted)] hover:border-[var(--danger)] hover:text-[var(--danger)] disabled:opacity-30"
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                  <div>
                    <p className="text-xs font-bold text-[var(--danger)]">Danger zone</p>
                    <p className="text-xs text-[var(--muted)]">Deleting this board removes all cards inside it.</p>
                  </div>
                  {confirmDeleteBoard ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDeleteBoard()}
                        className="rounded-lg bg-[var(--danger)] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Confirm delete
                      </button>
                      <button type="button" onClick={() => setConfirmDeleteBoard(false)} className={secondaryBtn}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteBoard(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--danger)]/40 px-3 py-1.5 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger)]/10"
                    >
                      <Trash2 size={13} /> Delete board
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {selectedCard && activeBoard && (
        <ProjectCardDrawer
          card={selectedCard}
          board={activeBoard}
          bookings={bookings}
          leads={leads}
          members={members}
          canEdit={canEdit}
          onClose={() => setSelectedCardId(null)}
          onUpdate={handleUpdateCard}
          onAddComment={handleAddComment}
          onDuplicate={handleDuplicateCard}
          onDelete={handleDeleteCard}
        />
      )}
    </section>
  );
}
