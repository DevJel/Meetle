import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Download,
  GitBranch,
  Globe2,
  Lock,
  Mail,
  Pause,
  Play,
  PlugZap,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCheck,
  Users,
  UserX,
  Zap,
} from 'lucide-react';
import type {
  PlatformActivityEntry,
  PlatformConfig,
  PlatformGraphEdge,
  PlatformGraphNode,
  PlatformOverview,
  PlatformTenantSummary,
  PlatformUserSummary,
  Role,
  Tenant,
} from '../types/meetle.ts';
import { api } from '../lib/api.ts';
import { ALL_ROLES, ROLE_META } from '../lib/rbac.ts';
import { Avatar } from './Avatar.tsx';
import { MeetleAnimatedLoader, MeetleErrorShieldSvg } from './MeetleIcons.tsx';
import { PlatformBindingsPanel, PlatformSettingsPanel } from './PlatformSettingsPanel.tsx';

export type PlatformTab = 'overview' | 'users' | 'tenants' | 'health' | 'bindings' | 'settings' | 'audit';
type EdgeFilter = 'all' | 'identity' | 'platforms' | 'services';
type UserFilter = 'all' | 'super_admin' | 'org_admin' | 'member' | 'mfa' | 'suspended';

interface PlatformAdminViewProps {
  currentUserId: string;
  activeTenantId: string;
  activeTab?: PlatformTab;
  onTabChange?: (tab: PlatformTab) => void;
  onSwitchTenant: (tenantId: string) => Promise<void> | void;
  onConfigUpdated?: (cfg: PlatformConfig) => void;
  onToast: (msg: string) => void;
}

interface PositionedNode extends PlatformGraphNode {
  x: number;
  y: number;
}

interface LivePulsePoint {
  label: string;
  loadScore: number;
  bookings: number;
  emails: number;
  auditEvents: number;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return reduced;
}

function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatDateCompact(iso?: string): string {
  if (!iso) return 'Never';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '—';
  }
}

function csvCell(v: unknown): string {
  const s = String(v ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

function exportAuditCsv(rows: PlatformActivityEntry[]): void {
  const header = ['Timestamp', 'Workspace', 'Actor Email', 'Actor Role', 'Action', 'Target Type', 'Summary'];
  const body = rows.map((r) => [
    r.createdAt,
    r.tenantName,
    r.actorEmail,
    r.actorRole,
    r.action,
    r.targetType,
    r.summary,
  ].map(csvCell).join(','));
  const blob = new Blob([[header.join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `meetle-platform-audit-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function distributeColumn(count: number, top: number, bottom: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [(top + bottom) / 2];
  const step = (bottom - top) / (count - 1);
  return Array.from({ length: count }, (_, i) => top + i * step);
}

function edgeMatchesFilter(edge: PlatformGraphEdge, filter: EdgeFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'identity') return edge.kind === 'membership' || edge.kind === 'admin';
  if (filter === 'platforms') return edge.kind === 'booking';
  return edge.kind === 'service';
}

function buildEdgePath(a: PositionedNode, b: PositionedNode): string {
  const dx = b.x - a.x;
  const cx1 = a.x + dx * 0.48;
  const cx2 = b.x - dx * 0.48;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${cx1.toFixed(1)} ${a.y.toFixed(1)}, ${cx2.toFixed(1)} ${b.y.toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

function RadialGauge({
  value,
  label,
  sublabel,
  color,
}: {
  value: number;
  label: string;
  sublabel: string;
  color: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const r = 34;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);
  return (
    <div className="flex items-center gap-3.5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
      <div className="relative h-20 w-20 shrink-0">
        <svg viewBox="0 0 88 88" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="44" cy="44" r={r} fill="none" stroke="var(--surface2)" strokeWidth="8" />
          <circle
            cx="44"
            cy="44"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            className="transition-all duration-700"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-base font-extrabold tabular-nums text-[var(--ink)]">{clamped}%</span>
        </div>
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-[var(--ink)]">{label}</p>
        <p className="mt-0.5 text-xs text-[var(--muted)]">{sublabel}</p>
      </div>
    </div>
  );
}

function LiveHealthChart({
  series,
  live,
  reducedMotion,
}: {
  series: LivePulsePoint[];
  live: boolean;
  reducedMotion: boolean;
}) {
  const width = 640;
  const height = 220;
  const padL = 36;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const points = series.length > 0 ? series : [
    { label: '00:00', loadScore: 0, bookings: 0, emails: 0, auditEvents: 0 },
    { label: 'Now', loadScore: 0, bookings: 0, emails: 0, auditEvents: 0 },
  ];

  const maxLoad = Math.max(10, ...points.map((p) => p.loadScore));
  const maxEvents = Math.max(4, ...points.map((p) => p.bookings + p.emails + p.auditEvents));
  const xAt = (i: number) => padL + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const yLoad = (v: number) => padT + innerH - (v / maxLoad) * innerH;
  const yEvt = (v: number) => padT + innerH - (v / maxEvents) * innerH;

  const loadLine = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yLoad(p.loadScore).toFixed(1)}`)
    .join(' ');
  const loadArea = `${loadLine} L ${xAt(points.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const evtLine = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yEvt(p.bookings + p.emails + p.auditEvents).toFixed(1)}`)
    .join(' ');

  const last = points[points.length - 1];
  const lastX = xAt(points.length - 1);
  const lastY = yLoad(last.loadScore);

  const labelStep = Math.max(1, Math.ceil(points.length / 6));

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full min-w-[360px]" role="img" aria-label="Live platform throughput and activity graph">
        <defs>
          <linearGradient id="meetleHealthArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : '4 4'} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="var(--muted)" className="tabular-nums">
                {Math.round(maxLoad * t)}
              </text>
            </g>
          );
        })}

        <path d={loadArea} fill="url(#meetleHealthArea)" />
        <path d={loadLine} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <path d={evtLine} fill="none" stroke="#7c3aed" strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" strokeLinecap="round" />

        {points.map((p, i) => (
          <g key={`${p.label}-${i}`}>
            <circle cx={xAt(i)} cy={yLoad(p.loadScore)} r="3" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />
            {(i % labelStep === 0 || i === points.length - 1) && (
              <text x={xAt(i)} y={height - 10} textAnchor="middle" fontSize="10" fill="var(--muted)" className="tabular-nums">
                {p.label}
              </text>
            )}
          </g>
        ))}

        {/* Live beacon dot */}
        <circle cx={lastX} cy={lastY} r="5" fill="var(--accent)">
          {live && !reducedMotion && (
            <animate attributeName="r" values="4;9;4" dur="1.8s" repeatCount="indefinite" />
          )}
          {live && !reducedMotion && (
            <animate attributeName="opacity" values="0.9;0.25;0.9" dur="1.8s" repeatCount="indefinite" />
          )}
        </circle>
        <circle cx={lastX} cy={lastY} r="3.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="1.5" />
      </svg>
    </div>
  );
}

function BondingTopologyGraph({
  nodes,
  edges,
  live,
  reducedMotion,
  selectedId,
  onSelectNode,
  edgeFilter,
  query,
}: {
  nodes: PlatformGraphNode[];
  edges: PlatformGraphEdge[];
  live: boolean;
  reducedMotion: boolean;
  selectedId: string | null;
  onSelectNode: (id: string | null) => void;
  edgeFilter: EdgeFilter;
  query: string;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const viewW = 980;
  const viewH = 520;

  const { positioned, nodeMap, visibleEdges } = useMemo(() => {
    const users = nodes.filter((n) => n.kind === 'user').slice(0, 12);
    const tenants = nodes.filter((n) => n.kind === 'tenant').slice(0, 8);
    const core = nodes.filter((n) => n.kind === 'core');
    const services = nodes.filter((n) => n.kind === 'service').slice(0, 8);
    const platforms = nodes.filter((n) => n.kind === 'platform').slice(0, 10);

    const pos: PositionedNode[] = [];
    const userYs = distributeColumn(users.length, 62, viewH - 62);
    users.forEach((n, i) => pos.push({ ...n, x: 112, y: userYs[i] }));

    const tenantYs = distributeColumn(tenants.length, 92, viewH - 92);
    tenants.forEach((n, i) => pos.push({ ...n, x: 312, y: tenantYs[i] }));

    core.forEach((n) => pos.push({ ...n, x: 492, y: viewH / 2 }));

    const serviceYs = distributeColumn(services.length, 82, viewH - 82);
    services.forEach((n, i) => pos.push({ ...n, x: 682, y: serviceYs[i] }));

    const platYs = distributeColumn(platforms.length, 58, viewH - 58);
    platforms.forEach((n, i) => pos.push({ ...n, x: 870, y: platYs[i] }));

    const map = new Map<string, PositionedNode>();
    pos.forEach((n) => map.set(n.id, n));

    const filteredEdges = edges.filter(
      (e) => map.has(e.from) && map.has(e.to) && edgeMatchesFilter(e, edgeFilter),
    );
    return { positioned: pos, nodeMap: map, visibleEdges: filteredEdges };
  }, [nodes, edges, edgeFilter]);

  const activeFocusId = hoveredId ?? selectedId;
  const q = query.trim().toLowerCase();

  const matchingNodeIds = useMemo(() => {
    if (!q) return null;
    const set = new Set<string>();
    positioned.forEach((n) => {
      if (
        n.label.toLowerCase().includes(q) ||
        n.sublabel.toLowerCase().includes(q) ||
        n.kind.toLowerCase().includes(q)
      ) {
        set.add(n.id);
      }
    });
    return set;
  }, [positioned, q]);

  const connectedToFocus = useMemo(() => {
    if (!activeFocusId) return null;
    const set = new Set<string>([activeFocusId]);
    visibleEdges.forEach((e) => {
      if (e.from === activeFocusId) set.add(e.to);
      if (e.to === activeFocusId) set.add(e.from);
    });
    return set;
  }, [activeFocusId, visibleEdges]);

  const shouldAnimate = live && !reducedMotion;

  return (
    <div className="w-full overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--bg)]">
      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        className="h-auto w-full min-w-[720px] select-none"
        role="img"
        aria-label="Live platform bonding topology graph connecting users, workspaces, core engine, services, and video platforms"
        onClick={() => onSelectNode(null)}
      >
        <defs>
          <radialGradient id="meetleCoreGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Subtle lane column headers */}
        {[
          { x: 112, label: 'USERS & ADMINS' },
          { x: 312, label: 'WORKSPACES' },
          { x: 492, label: 'CORE ENGINE' },
          { x: 682, label: 'SERVICES' },
          { x: 870, label: 'PLATFORMS' },
        ].map((col) => (
          <text
            key={col.label}
            x={col.x}
            y="26"
            textAnchor="middle"
            fontSize="10"
            fontWeight="700"
            letterSpacing="0.12em"
            fill="var(--muted)"
          >
            {col.label}
          </text>
        ))}

        {/* Curved bond edges + flowing dot particles */}
        <g>
          {visibleEdges.map((edge) => {
            const a = nodeMap.get(edge.from);
            const b = nodeMap.get(edge.to);
            if (!a || !b) return null;
            const d = buildEdgePath(a, b);
            const isFocused = activeFocusId
              ? edge.from === activeFocusId || edge.to === activeFocusId
              : matchingNodeIds
                ? matchingNodeIds.has(edge.from) || matchingNodeIds.has(edge.to)
                : true;
            const strokeOpacity = isFocused ? (edge.active ? 0.65 : 0.25) : 0.08;
            const strokeWidth = isFocused && activeFocusId ? Math.min(3.5, 1.5 + edge.weight * 0.25) : Math.min(2.6, 1 + edge.weight * 0.16);
            const durationSec = Math.max(1.8, Math.min(4.8, 4.4 - edge.weight * 0.28));
            const dotCount = edge.active ? (edge.weight >= 4 ? 2 : 1) : 0;

            return (
              <g key={edge.id}>
                <path
                  d={d}
                  fill="none"
                  stroke={edge.color}
                  strokeWidth={strokeWidth}
                  strokeOpacity={strokeOpacity}
                  strokeDasharray={edge.active ? undefined : '4 5'}
                  className="transition-all duration-300"
                />
                {shouldAnimate && isFocused && Array.from({ length: dotCount }).map((_, idx) => (
                  <circle
                    key={`${edge.id}-dot-${idx}`}
                    r={edge.kind === 'admin' ? 3.5 : 3}
                    fill={edge.color}
                    fillOpacity="0.95"
                  >
                    <animateMotion
                      dur={`${durationSec.toFixed(2)}s`}
                      begin={`${(idx * (durationSec / dotCount)).toFixed(2)}s`}
                      repeatCount="indefinite"
                      path={d}
                    />
                  </circle>
                ))}
              </g>
            );
          })}
        </g>

        {/* Nodes */}
        <g>
          {positioned.map((node) => {
            const isSelected = selectedId === node.id;
            const isHovered = hoveredId === node.id;
            const isFocused = connectedToFocus
              ? connectedToFocus.has(node.id)
              : matchingNodeIds
                ? matchingNodeIds.has(node.id)
                : true;
            const opacity = isFocused ? 1 : 0.22;
            const radius = node.kind === 'core' ? 30 : node.kind === 'tenant' ? 19 : 14;
            const shortLabel = node.label.length > 16 ? `${node.label.slice(0, 15)}…` : node.label;
            const labelAnchor = node.kind === 'user' ? 'end' : node.kind === 'platform' ? 'start' : 'middle';
            const labelX = node.kind === 'user' ? node.x - radius - 8 : node.kind === 'platform' ? node.x + radius + 8 : node.x;
            const labelY = node.kind === 'user' || node.kind === 'platform' ? node.y + 4 : node.y + radius + 15;

            return (
              <g
                key={node.id}
                transform={`translate(0,0)`}
                style={{ opacity, cursor: 'pointer' }}
                className="transition-opacity duration-300"
                onMouseEnter={() => setHoveredId(node.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectNode(node.id === selectedId ? null : node.id);
                }}
                role="button"
                tabIndex={0}
                aria-label={`${node.label}, ${node.sublabel}`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNode(node.id === selectedId ? null : node.id);
                  }
                }}
              >
                {node.kind === 'core' && (
                  <>
                    <circle cx={node.x} cy={node.y} r="62" fill="url(#meetleCoreGlow)" />
                    <circle cx={node.x} cy={node.y} r="42" fill="none" stroke="var(--accent)" strokeOpacity="0.22" strokeWidth="1.5">
                      {shouldAnimate && (
                        <>
                          <animate attributeName="r" values="32;56;32" dur="3.4s" repeatCount="indefinite" />
                          <animate attributeName="stroke-opacity" values="0.45;0;0.45" dur="3.4s" repeatCount="indefinite" />
                        </>
                      )}
                    </circle>
                  </>
                )}

                {(isSelected || isHovered) && (
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={radius + 6}
                    fill="none"
                    stroke={node.color}
                    strokeWidth="2"
                    strokeOpacity="0.7"
                  />
                )}

                <circle
                  cx={node.x}
                  cy={node.y}
                  r={radius}
                  fill="var(--surface)"
                  stroke={node.color}
                  strokeWidth={node.kind === 'core' ? 3.5 : 2.5}
                />

                {/* Status pip */}
                <circle
                  cx={node.x + radius * 0.7}
                  cy={node.y - radius * 0.7}
                  r={node.kind === 'core' ? 5.5 : 3.8}
                  fill={
                    node.status === 'critical'
                      ? '#c0392b'
                      : node.status === 'warning'
                        ? '#c99a2e'
                        : node.status === 'inactive'
                          ? '#94a3b8'
                          : '#10b981'
                  }
                  stroke="var(--surface)"
                  strokeWidth="1.5"
                />

                {/* Inner glyph dot / text */}
                <text
                  x={node.x}
                  y={node.y + 4}
                  textAnchor="middle"
                  fontSize={node.kind === 'core' ? '12' : '9.5'}
                  fontWeight="800"
                  fill={node.color}
                >
                  {node.kind === 'core'
                    ? 'ML'
                    : node.label
                        .split(/\s+/)
                        .map((w) => w[0] || '')
                        .join('')
                        .slice(0, 2)
                        .toUpperCase()}
                </text>

                <text
                  x={labelX}
                  y={labelY}
                  textAnchor={labelAnchor}
                  fontSize={node.kind === 'core' ? '12' : '10.5'}
                  fontWeight={node.kind === 'core' || node.kind === 'tenant' ? '700' : '600'}
                  fill="var(--ink)"
                >
                  {shortLabel}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

export function PlatformAdminView({
  currentUserId,
  activeTenantId,
  activeTab,
  onTabChange,
  onSwitchTenant,
  onConfigUpdated,
  onToast,
}: PlatformAdminViewProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [internalTab, setInternalTab] = useState<PlatformTab>('overview');
  const tab: PlatformTab = activeTab ?? internalTab;
  const setTab = (next: PlatformTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [pollingSeconds, setPollingSeconds] = useState(8);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [liveHistory, setLiveHistory] = useState<LivePulsePoint[]>([]);

  // Topology controls
  const [edgeFilter, setEdgeFilter] = useState<EdgeFilter>('all');
  const [graphQuery, setGraphQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // User directory controls
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [userQuery, setUserQuery] = useState('');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Workspace creation controls
  const [showNewTenant, setShowNewTenant] = useState(false);
  const [newTenantName, setNewTenantName] = useState('');
  const [newTenantDomain, setNewTenantDomain] = useState('');
  const [newTenantPlan, setNewTenantPlan] = useState<Tenant['plan']>('business');

  // Audit controls
  const [auditQuery, setAuditQuery] = useState('');

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadOverview = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const data = await api.platformOverview();
      if (!mountedRef.current) return;
      setOverview(data);
      setError(null);
      setLastSyncedAt(data.generatedAt);
      const timeLabel = new Date(data.generatedAt).toLocaleTimeString([], {
        minute: '2-digit',
        second: '2-digit',
      });
      setLiveHistory((prev) => {
        const nextPoint: LivePulsePoint = {
          label: timeLabel,
          loadScore: data.health.score,
          bookings: data.totals.bookings,
          emails: data.totals.emailsSent,
          auditEvents: data.totals.auditEvents,
        };
        const merged = [...prev, nextPoint];
        return merged.slice(-12);
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load platform overview.');
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  useEffect(() => {
    if (!live) return;
    const ms = Math.max(4, Math.min(60, pollingSeconds)) * 1000;
    const id = window.setInterval(() => {
      void loadOverview(false);
    }, ms);
    return () => window.clearInterval(id);
  }, [live, pollingSeconds, loadOverview]);

  const handleConfigSynced = useCallback(
    (cfg: PlatformConfig) => {
      setPollingSeconds(Math.max(4, Math.min(60, cfg.livePollingSeconds || 8)));
      onConfigUpdated?.(cfg);
    },
    [onConfigUpdated],
  );

  const handleDeleteUser = async (user: PlatformUserSummary) => {
    const key = `del:${user.id}`;
    setBusyKey(key);
    try {
      await api.platformDeleteUser(user.id);
      setConfirmDeleteUserId(null);
      onToast(`Removed user ${user.email}`);
      await loadOverview(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete user.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTenantName.trim()) return;
    setBusyKey('create-tenant');
    try {
      await api.platformCreateTenant({
        name: newTenantName.trim(),
        domain: newTenantDomain.trim() || undefined,
        plan: newTenantPlan,
      });
      setNewTenantName('');
      setNewTenantDomain('');
      setShowNewTenant(false);
      onToast(`Provisioned workspace "${newTenantName.trim()}"`);
      await loadOverview(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not provision workspace.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateUser = async (
    user: PlatformUserSummary,
    patch: { status?: 'active' | 'suspended'; mfaEnabled?: boolean; emailVerified?: boolean },
    key: string,
    successMsg: string,
  ) => {
    setBusyKey(key);
    try {
      await api.platformUpdateUser(user.id, patch);
      onToast(successMsg);
      await loadOverview(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update user.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateUserRole = async (userId: string, tenantId: string, role: Role) => {
    const key = `role:${userId}:${tenantId}`;
    setBusyKey(key);
    try {
      await api.platformUpdateUserRole(userId, tenantId, role);
      onToast(`Updated role to ${ROLE_META[role].label}`);
      await loadOverview(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update role.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateTenant = async (
    tenant: PlatformTenantSummary,
    patch: { plan?: Tenant['plan']; mfaRequired?: boolean; ssoEnforced?: boolean },
    key: string,
    successMsg: string,
  ) => {
    setBusyKey(key);
    try {
      await api.platformUpdateTenant(tenant.id, patch);
      onToast(successMsg);
      await loadOverview(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update workspace.');
    } finally {
      setBusyKey(null);
    }
  };

  const selectedNode = useMemo(
    () => overview?.graph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [overview, selectedNodeId],
  );

  const selectedNodeBonds = useMemo(() => {
    if (!overview || !selectedNodeId) return [];
    const byId = new Map(overview.graph.nodes.map((n) => [n.id, n]));
    return overview.graph.edges
      .filter((e) => e.from === selectedNodeId || e.to === selectedNodeId)
      .map((e) => {
        const otherId = e.from === selectedNodeId ? e.to : e.from;
        return {
          edge: e,
          peer: byId.get(otherId),
          direction: e.from === selectedNodeId ? 'outgoing' : 'incoming',
        };
      });
  }, [overview, selectedNodeId]);

  const filteredUsers = useMemo(() => {
    if (!overview) return [];
    const q = userQuery.trim().toLowerCase();
    return overview.users.filter((u) => {
      if (userFilter === 'super_admin' && u.highestRole !== 'super_admin') return false;
      if (userFilter === 'org_admin' && u.highestRole !== 'org_admin') return false;
      if (userFilter === 'member' && (u.highestRole === 'super_admin' || u.highestRole === 'org_admin')) return false;
      if (userFilter === 'mfa' && !u.mfaEnabled) return false;
      if (userFilter === 'suspended' && u.status !== 'suspended') return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.memberships.some((m) => m.tenantName.toLowerCase().includes(q) || m.role.toLowerCase().includes(q))
      );
    });
  }, [overview, userFilter, userQuery]);

  const filteredAudit = useMemo(() => {
    if (!overview) return [];
    const q = auditQuery.trim().toLowerCase();
    if (!q) return overview.recentActivity;
    return overview.recentActivity.filter(
      (a) =>
        a.summary.toLowerCase().includes(q) ||
        a.actorEmail.toLowerCase().includes(q) ||
        a.tenantName.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q),
    );
  }, [overview, auditQuery]);

  const mergedSeries = useMemo<LivePulsePoint[]>(() => {
    if (!overview) return [];
    if (liveHistory.length >= 2) return liveHistory;
    return overview.timeSeries.map((b) => ({
      label: b.label,
      loadScore: b.loadScore,
      bookings: b.bookings,
      emails: b.emails,
      auditEvents: b.auditEvents,
    }));
  }, [overview, liveHistory]);

  if (loading && !overview) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center">
        <MeetleAnimatedLoader size={64} label="Loading Platform Control Plane…" />
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
        <MeetleErrorShieldSvg size={56} />
        <h2 className="mt-4 text-lg font-extrabold">Platform control plane unavailable</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">{error}</p>
        <button
          type="button"
          onClick={() => void loadOverview(true)}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)]"
        >
          <RefreshCw size={14} /> Retry
        </button>
      </div>
    );
  }

  if (!overview) return null;

  const { totals, health } = overview;
  const maxPlatformCount = Math.max(1, ...overview.platformBreakdown.map((p) => p.count));
  const maxRoleCount = Math.max(1, ...overview.roleBreakdown.map((r) => r.count));

  const tabs: Array<{ key: PlatformTab; label: string; Icon: typeof Activity }> = [
    { key: 'overview', label: 'Overview & Topology', Icon: GitBranch },
    { key: 'users', label: `Users & Admins (${totals.users})`, Icon: Users },
    { key: 'tenants', label: `Workspaces (${totals.tenants})`, Icon: Building2 },
    { key: 'health', label: 'Health & Flows', Icon: Activity },
    { key: 'bindings', label: 'Bindings', Icon: PlugZap },
    { key: 'settings', label: 'Settings', Icon: Sliders },
    { key: 'audit', label: `Global Audit (${totals.auditEvents})`, Icon: Shield },
  ];

  const kpis = [
    { label: 'Total Users', value: totals.users, sub: `${totals.activeUsers} active · ${totals.suspendedUsers} suspended`, Icon: Users, color: '#0c7a5c' },
    { label: 'Admins', value: totals.superAdmins + totals.orgAdmins, sub: `${totals.superAdmins} super · ${totals.orgAdmins} org`, Icon: ShieldCheck, color: '#7c3aed' },
    { label: 'Workspaces', value: totals.tenants, sub: `${totals.pendingInvites} pending invites`, Icon: Building2, color: '#2563eb' },
    { label: 'Active Bonds', value: totals.activeBonds, sub: `${totals.memberships} user links`, Icon: GitBranch, color: '#0891b2' },
    { label: 'Bookings', value: totals.bookings, sub: `${totals.upcomingBookings} upcoming`, Icon: Zap, color: '#c99a2e' },
    { label: 'Email Delivery', value: `${health.emailDeliveryRate}%`, sub: `${totals.emailsSent} sent · ${totals.emailsFailed} failed`, Icon: Mail, color: health.emailDeliveryRate >= 90 ? '#10b981' : '#c0392b' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#7c3aed]/12 text-[#7c3aed]">
              <Shield size={18} />
            </span>
            <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Platform Admin</h1>
            <span className="rounded-md bg-[#7c3aed]/12 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#7c3aed]">
              Super Admin
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                health.status === 'healthy'
                  ? 'bg-[#10b981]/12 text-[#059669]'
                  : health.status === 'warning'
                    ? 'bg-[#c99a2e]/15 text-[#9a7215]'
                    : 'bg-[#c0392b]/12 text-[#c0392b]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  health.status === 'healthy'
                    ? 'bg-[#10b981]'
                    : health.status === 'warning'
                      ? 'bg-[#c99a2e]'
                      : 'bg-[#c0392b]'
                } ${live && !reducedMotion ? 'animate-pulse' : ''}`}
              />
              {live ? `Live · ${pollingSeconds}s` : 'Paused'}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[var(--muted)]">
            Global cross-tenant topology, live health telemetry, user roles, and workspace policies.
            {lastSyncedAt ? ` Synced ${formatTimeShort(lastSyncedAt)}.` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLive((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              live
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--line)] bg-[var(--bg)] text-[var(--muted)]'
            }`}
          >
            {live ? <Pause size={13} /> : <Play size={13} />}
            {live ? 'Pause live' : 'Resume live'}
          </button>
          <button
            type="button"
            onClick={() => void loadOverview(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs font-semibold transition hover:border-[var(--accent)] disabled:opacity-60"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map(({ label, value, sub, Icon, color }) => (
          <div key={label} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{label}</span>
              <Icon size={15} style={{ color }} />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--ink)]">{value}</p>
            <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">{sub}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-[var(--line)] pb-px">
        {tabs.map(({ key, label, Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-bold transition ${
                active
                  ? 'border-[#7c3aed] text-[#7c3aed]'
                  : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={14} />
              {label}
            </button>
          );
        })}
      </div>

      {/* TAB: OVERVIEW & TOPOLOGY */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Live Bonding Topology */}
          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-base font-extrabold">Live Bonding Topology</h2>
                <p className="text-xs text-[var(--muted)]">
                  Real-time flows connecting users, admins, workspaces, core engine, services, and video platforms. Click any node to inspect bonds.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                  <input
                    type="search"
                    value={graphQuery}
                    onChange={(e) => setGraphQuery(e.target.value)}
                    placeholder="Highlight node…"
                    className="w-40 rounded-lg border border-[var(--line)] bg-[var(--bg)] py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-[var(--accent)]"
                  />
                </div>
                {([
                  { key: 'all', label: 'All' },
                  { key: 'identity', label: 'Users ↔ Workspaces' },
                  { key: 'platforms', label: 'Workspaces ↔ Platforms' },
                  { key: 'services', label: 'Security & Email' },
                ] as Array<{ key: EdgeFilter; label: string }>).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setEdgeFilter(f.key)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      edgeFilter === f.key
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]'
                        : 'border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_290px]">
              <BondingTopologyGraph
                nodes={overview.graph.nodes}
                edges={overview.graph.edges}
                live={live}
                reducedMotion={reducedMotion}
                selectedId={selectedNodeId}
                onSelectNode={setSelectedNodeId}
                edgeFilter={edgeFilter}
                query={graphQuery}
              />

              {/* Node Inspector */}
              <div className="flex flex-col rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4">
                {selectedNode ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: selectedNode.color }}>
                          {selectedNode.kind}
                        </span>
                        <h3 className="truncate text-sm font-extrabold">{selectedNode.label}</h3>
                        <p className="truncate text-xs text-[var(--muted)]">{selectedNode.sublabel}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedNodeId(null)}
                        className="rounded-md border border-[var(--line)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
                      >
                        Clear
                      </button>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {Object.entries(selectedNode.meta).slice(0, 6).map(([k, v]) => (
                        <div key={k} className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5">
                          <p className="text-[10px] uppercase tracking-wider text-[var(--muted)]">{k}</p>
                          <p className="truncate text-xs font-bold tabular-nums">{String(v)}</p>
                        </div>
                      ))}
                    </div>

                    <p className="mt-4 text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                      Connected Bonds ({selectedNodeBonds.length})
                    </p>
                    <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {selectedNodeBonds.map(({ edge, peer }) => (
                        <li key={edge.id}>
                          <button
                            type="button"
                            onClick={() => peer && setSelectedNodeId(peer.id)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-xs transition hover:border-[var(--accent)]"
                          >
                            <span className="min-w-0 truncate font-semibold">
                              <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: edge.color }} />
                              {peer?.label || edge.to}
                            </span>
                            <span className="shrink-0 text-[10px] text-[var(--muted)]">{edge.label}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center py-8 text-center">
                    <Globe2 size={28} className="text-[var(--muted)]" />
                    <p className="mt-3 text-sm font-bold">Select a node to inspect</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      Click any user, workspace, core hub, service, or platform dot to trace active bonds and metadata.
                    </p>
                    <div className="mt-5 w-full space-y-1.5 border-t border-[var(--line)] pt-4 text-left text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#7c3aed]" /> Super Admin bond</span>
                        <span className="font-bold tabular-nums">{overview.graph.edges.filter((e) => e.kind === 'admin').length}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#0c7a5c]" /> Member bond</span>
                        <span className="font-bold tabular-nums">{overview.graph.edges.filter((e) => e.kind === 'membership').length}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#2563eb]" /> Platform flow</span>
                        <span className="font-bold tabular-nums">{overview.graph.edges.filter((e) => e.kind === 'booking').length}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#0891b2]" /> Core / Service link</span>
                        <span className="font-bold tabular-nums">{overview.graph.edges.filter((e) => e.kind === 'service').length}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Radial Health Gauges */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <RadialGauge value={health.score} label="Platform Health" sublabel={`Uptime ${formatUptime(health.uptimeSeconds)}`} color="#0c7a5c" />
            <RadialGauge value={health.mfaAdoptionRate} label="MFA Adoption" sublabel={`${totals.mfaEnabledUsers} of ${totals.users} users`} color="#7c3aed" />
            <RadialGauge value={health.emailDeliveryRate} label="Email Delivery" sublabel={health.smtpConfigured ? 'AWS SES SMTP Live' : 'Preview Mode'} color="#2563eb" />
            <RadialGauge value={health.activeUserRate} label="Active Accounts" sublabel={`${totals.activeUsers} active accounts`} color="#0891b2" />
          </div>

          {/* Live Health Chart + Breakdowns */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.35fr_1fr]">
            <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold">Live Health & Event Throughput</h2>
                  <p className="text-xs text-[var(--muted)]">Rolling platform health score (green) vs cumulative activity volume (violet dashed).</p>
                </div>
                <span className="text-xs font-bold tabular-nums text-[var(--accent)]">{health.score}/100</span>
              </div>
              <LiveHealthChart series={mergedSeries} live={live} reducedMotion={reducedMotion} />
            </section>

            <section className="space-y-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <div>
                <h2 className="text-base font-extrabold">Video Platform Flows</h2>
                <div className="mt-3 space-y-2.5">
                  {overview.platformBreakdown.slice(0, 6).map((p) => (
                    <div key={p.id}>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
                          {p.label}
                          {p.live && <span className="text-[10px] font-bold text-[#059669]">LIVE</span>}
                        </span>
                        <span className="font-bold tabular-nums">{p.count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--surface2)]">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${Math.max(p.count > 0 ? 8 : 0, (p.count / maxPlatformCount) * 100)}%`, backgroundColor: p.color }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-[var(--line)] pt-4">
                <h3 className="text-sm font-extrabold">Role Distribution</h3>
                <div className="mt-2.5 space-y-2">
                  {overview.roleBreakdown.map((r) => (
                    <div key={r.role} className="flex items-center gap-2 text-xs">
                      <span className="w-24 truncate font-semibold">{r.label}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface2)]">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${Math.max(r.count > 0 ? 6 : 0, (r.count / maxRoleCount) * 100)}%`, backgroundColor: r.color }}
                        />
                      </div>
                      <span className="w-6 text-right font-bold tabular-nums">{r.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB: USERS & ADMINS */}
      {tab === 'users' && (
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {([
                { key: 'all', label: 'All' },
                { key: 'super_admin', label: 'Super Admins' },
                { key: 'org_admin', label: 'Org Admins' },
                { key: 'member', label: 'Members' },
                { key: 'mfa', label: 'MFA On' },
                { key: 'suspended', label: 'Suspended' },
              ] as Array<{ key: UserFilter; label: string }>).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setUserFilter(f.key)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    userFilter === f.key
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]'
                      : 'border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative w-full lg:w-64">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input
                type="search"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search users, emails, workspaces…"
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  <th className="py-2.5 pr-4 font-bold">User</th>
                  <th className="py-2.5 pr-4 font-bold">Status & MFA</th>
                  <th className="py-2.5 pr-4 font-bold">Workspace Bonds & Roles</th>
                  <th className="py-2.5 pr-4 font-bold">Last Login</th>
                  <th className="py-2.5 text-right font-bold">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredUsers.map((user) => {
                  const isSelf = user.id === currentUserId;
                  const suspendKey = `status:${user.id}`;
                  const mfaKey = `mfa:${user.id}`;
                  return (
                    <tr key={user.id} className="align-top">
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar src={user.avatarUrl} name={user.name} initials={user.initials} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate font-bold text-[var(--ink)]">
                              {user.name} {isSelf && <span className="text-[10px] font-semibold text-[#7c3aed]">(You)</span>}
                            </p>
                            <p className="truncate text-[var(--muted)]">{user.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              user.status === 'active'
                                ? 'bg-[#10b981]/12 text-[#059669]'
                                : 'bg-[#c0392b]/12 text-[#c0392b]'
                            }`}
                          >
                            {user.status === 'active' ? <UserCheck size={11} /> : <UserX size={11} />}
                            {user.status}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              user.mfaEnabled
                                ? 'bg-[#7c3aed]/12 text-[#7c3aed]'
                                : 'bg-[var(--surface2)] text-[var(--muted)]'
                            }`}
                          >
                            <Lock size={10} /> {user.mfaEnabled ? 'MFA On' : 'MFA Off'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="space-y-1.5">
                          {user.memberships.length === 0 ? (
                            <span className="text-[var(--muted)]">No workspace bonds</span>
                          ) : (
                            user.memberships.map((m) => {
                              const roleKey = `role:${user.id}:${m.tenantId}`;
                              const lockSelfRole = isSelf && m.tenantId === activeTenantId;
                              return (
                                <div key={m.membershipId} className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-[var(--ink)]">{m.tenantName}</span>
                                  <select
                                    aria-label={`Role for ${user.name} in ${m.tenantName}`}
                                    value={m.role}
                                    disabled={busyKey === roleKey || lockSelfRole}
                                    onChange={(e) => void handleUpdateUserRole(user.id, m.tenantId, e.target.value as Role)}
                                    className="rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-1 text-[11px] font-semibold outline-none focus:border-[var(--accent)] disabled:opacity-60"
                                  >
                                    {ALL_ROLES.map((r) => (
                                      <option key={r} value={r}>
                                        {ROLE_META[r].label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-[var(--muted)] tabular-nums">
                        {formatDateCompact(user.lastLoginAt)}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey === mfaKey}
                            onClick={() =>
                              void handleUpdateUser(
                                user,
                                { mfaEnabled: !user.mfaEnabled },
                                mfaKey,
                                `${user.mfaEnabled ? 'Disabled' : 'Enabled'} MFA for ${user.email}`,
                              )
                            }
                            className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-[11px] font-semibold transition hover:border-[var(--accent)] disabled:opacity-60"
                          >
                            {user.mfaEnabled ? 'Disable MFA' : 'Enable MFA'}
                          </button>
                          <button
                            type="button"
                            disabled={isSelf || busyKey === suspendKey}
                            onClick={() =>
                              void handleUpdateUser(
                                user,
                                { status: user.status === 'active' ? 'suspended' : 'active' },
                                suspendKey,
                                `${user.status === 'active' ? 'Suspended' : 'Reactivated'} ${user.email}`,
                              )
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-40 ${
                              user.status === 'active'
                                ? 'border-[var(--danger)]/40 text-[var(--danger)] hover:bg-[var(--danger)]/10'
                                : 'border-[#10b981]/40 text-[#059669] hover:bg-[#10b981]/10'
                            }`}
                          >
                            {user.status === 'active' ? 'Suspend' : 'Reactivate'}
                          </button>
                          {!isSelf && (
                            confirmDeleteUserId === user.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busyKey === `del:${user.id}`}
                                  onClick={() => void handleDeleteUser(user)}
                                  className="rounded-lg bg-[var(--danger)] px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-60"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserId(null)}
                                  className="rounded-lg border border-[var(--line)] px-2 py-1.5 text-[11px] font-semibold text-[var(--muted)]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                title={`Remove ${user.email}`}
                                aria-label={`Remove ${user.email}`}
                                onClick={() => setConfirmDeleteUserId(user.id)}
                                className="inline-flex items-center justify-center rounded-lg border border-[var(--line)] p-1.5 text-[var(--muted)] transition hover:border-[var(--danger)] hover:text-[var(--danger)]"
                              >
                                <Trash2 size={13} />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[var(--muted)]">
                      No users match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB: WORKSPACES */}
      {tab === 'tenants' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-extrabold">Multi-Tenant Workspaces</h2>
              <p className="text-xs text-[var(--muted)]">Provision new workspaces, enforce MFA/SSO policies, and switch context cleanly.</p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewTenant((prev) => !prev)}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#7c3aed] px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90"
            >
              <Plus size={14} /> {showNewTenant ? 'Cancel' : 'New workspace'}
            </button>
          </div>

          {showNewTenant && (
            <form
              onSubmit={(e) => void handleCreateTenant(e)}
              className="grid grid-cols-1 gap-3 rounded-2xl border border-[#7c3aed]/35 bg-[var(--surface)] p-4 sm:grid-cols-4 sm:items-end"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--muted)]" htmlFor="new-tn-name">Workspace Name</label>
                <input
                  id="new-tn-name"
                  type="text"
                  required
                  value={newTenantName}
                  onChange={(e) => setNewTenantName(e.target.value)}
                  placeholder="Acme Corp"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs outline-none focus:border-[#7c3aed]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--muted)]" htmlFor="new-tn-domain">Domain (optional)</label>
                <input
                  id="new-tn-domain"
                  type="text"
                  value={newTenantDomain}
                  onChange={(e) => setNewTenantDomain(e.target.value)}
                  placeholder="acme.com"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs outline-none focus:border-[#7c3aed]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--muted)]" htmlFor="new-tn-plan">Plan</label>
                <select
                  id="new-tn-plan"
                  value={newTenantPlan}
                  onChange={(e) => setNewTenantPlan(e.target.value as Tenant['plan'])}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs font-semibold outline-none focus:border-[#7c3aed]"
                >
                  <option value="starter">Starter</option>
                  <option value="business">Business</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busyKey === 'create-tenant'}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] disabled:opacity-60"
              >
                <Plus size={14} /> {busyKey === 'create-tenant' ? 'Provisioning…' : 'Create'}
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {overview.tenants.map((t) => {
            const isActive = t.id === activeTenantId;
            return (
              <div
                key={t.id}
                className={`rounded-2xl border bg-[var(--surface)] p-5 ${
                  isActive ? 'border-[var(--accent)]' : 'border-[var(--line)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: t.brandColor || '#0c7a5c' }} />
                      <h3 className="truncate text-base font-extrabold">{t.name}</h3>
                      {isActive && (
                        <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--accent)]">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">/{t.slug}{t.domain ? ` · ${t.domain}` : ''}</p>
                  </div>
                  <select
                    aria-label={`Plan for ${t.name}`}
                    value={t.plan}
                    disabled={busyKey === `plan:${t.id}`}
                    onChange={(e) =>
                      void handleUpdateTenant(
                        t,
                        { plan: e.target.value as Tenant['plan'] },
                        `plan:${t.id}`,
                        `Updated ${t.name} to ${e.target.value} plan`,
                      )
                    }
                    className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-bold capitalize outline-none focus:border-[var(--accent)]"
                  >
                    <option value="starter">Starter</option>
                    <option value="business">Business</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[var(--bg)] p-2.5">
                    <p className="text-lg font-extrabold tabular-nums">{t.memberCount}</p>
                    <p className="text-[10px] font-bold uppercase text-[var(--muted)]">Members</p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg)] p-2.5">
                    <p className="text-lg font-extrabold tabular-nums">{t.bookingCount}</p>
                    <p className="text-[10px] font-bold uppercase text-[var(--muted)]">Bookings</p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg)] p-2.5">
                    <p className="text-lg font-extrabold tabular-nums">{t.emailsSent}</p>
                    <p className="text-[10px] font-bold uppercase text-[var(--muted)]">Emails</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyKey === `tmfa:${t.id}`}
                      onClick={() =>
                        void handleUpdateTenant(
                          t,
                          { mfaRequired: !t.mfaRequired },
                          `tmfa:${t.id}`,
                          `${t.mfaRequired ? 'Disabled' : 'Enabled'} required MFA for ${t.name}`,
                        )
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                        t.mfaRequired
                          ? 'border-[#7c3aed] bg-[#7c3aed]/10 text-[#7c3aed]'
                          : 'border-[var(--line)] text-[var(--muted)]'
                      }`}
                    >
                      MFA {t.mfaRequired ? 'Required' : 'Optional'}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `tsso:${t.id}`}
                      onClick={() =>
                        void handleUpdateTenant(
                          t,
                          { ssoEnforced: !t.ssoEnforced },
                          `tsso:${t.id}`,
                          `${t.ssoEnforced ? 'Disabled' : 'Enforced'} SSO policy for ${t.name}`,
                        )
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                        t.ssoEnforced
                          ? 'border-[#2563eb] bg-[#2563eb]/10 text-[#2563eb]'
                          : 'border-[var(--line)] text-[var(--muted)]'
                      }`}
                    >
                      SSO {t.ssoEnforced ? 'Enforced' : 'Optional'}
                    </button>
                  </div>

                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => void onSwitchTenant(t.id)}
                      className="rounded-lg bg-[var(--ink)] px-3 py-1.5 text-[11px] font-semibold text-[var(--bg)] transition hover:opacity-90"
                    >
                      Enter workspace
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* TAB: HEALTH & FLOWS */}
      {tab === 'health' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Runtime Uptime</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums">{formatUptime(health.uptimeSeconds)}</p>
            </div>
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Memory Usage</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums">
                {health.memoryUsedMb > 0 ? `${health.memoryUsedMb} MB` : 'Edge'}
              </p>
              <p className="text-[11px] text-[var(--muted)]">
                {health.memoryRssMb > 0 ? `RSS ${health.memoryRssMb} MB` : 'Serverless runtime'}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">AWS SES SMTP</p>
              <p className="mt-2 text-lg font-extrabold">{health.smtpConfigured ? 'Live SMTP' : 'Preview Mode'}</p>
              <p className="text-[11px] text-[var(--muted)]">{totals.emailsQueued} queued previews</p>
            </div>
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">Live Providers</p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums">
                {health.liveProvidersCount}/{health.totalProviders}
              </p>
            </div>
          </div>

          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <h2 className="mb-3 text-base font-extrabold">Live Throughput Stream</h2>
            <LiveHealthChart series={mergedSeries} live={live} reducedMotion={reducedMotion} />
          </section>

          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <div className="mb-4 flex items-center gap-2">
              <Server size={16} className="text-[var(--accent)]" />
              <h2 className="text-base font-extrabold">Service Health Matrix</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
                    <th className="py-2 pr-4 font-bold">Service</th>
                    <th className="py-2 pr-4 font-bold">Category</th>
                    <th className="py-2 pr-4 font-bold">Status</th>
                    <th className="py-2 pr-4 font-bold">Latency</th>
                    <th className="py-2 font-bold">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {overview.services.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 pr-4 font-bold text-[var(--ink)]">{s.name}</td>
                      <td className="py-3 pr-4 capitalize text-[var(--muted)]">{s.category}</td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            s.status === 'healthy'
                              ? 'bg-[#10b981]/12 text-[#059669]'
                              : s.status === 'preview'
                                ? 'bg-[#2563eb]/12 text-[#2563eb]'
                                : 'bg-[#c0392b]/12 text-[#c0392b]'
                          }`}
                        >
                          {s.status === 'healthy' ? <CheckCircle2 size={10} /> : <ShieldAlert size={10} />}
                          {s.status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-semibold tabular-nums">{s.latencyMs} ms</td>
                      <td className="py-3 text-[var(--muted)]">{s.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB: BINDINGS */}
      {tab === 'bindings' && (
        <PlatformBindingsPanel onToast={onToast} onConfigSynced={handleConfigSynced} />
      )}

      {/* TAB: SETTINGS */}
      {tab === 'settings' && (
        <PlatformSettingsPanel onToast={onToast} onConfigSynced={handleConfigSynced} />
      )}

      {/* TAB: GLOBAL AUDIT */}
      {tab === 'audit' && (
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:w-80">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input
                type="search"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Search actions, actors, workspaces…"
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                exportAuditCsv(filteredAudit);
                onToast(`Exported ${filteredAudit.length} audit events`);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2 text-xs font-semibold transition hover:border-[var(--accent)]"
            >
              <Download size={13} /> Export CSV
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  <th className="py-2 pr-4 font-bold">Time</th>
                  <th className="py-2 pr-4 font-bold">Workspace</th>
                  <th className="py-2 pr-4 font-bold">Actor</th>
                  <th className="py-2 pr-4 font-bold">Action</th>
                  <th className="py-2 font-bold">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredAudit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-3 pr-4 whitespace-nowrap text-[var(--muted)] tabular-nums">
                      {formatDateCompact(entry.createdAt)}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-[var(--ink)]">{entry.tenantName}</td>
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-[var(--ink)]">{entry.actorEmail}</p>
                      <p className="text-[10px] uppercase text-[var(--muted)]">
                        {entry.actorRole && entry.actorRole in ROLE_META
                          ? ROLE_META[entry.actorRole as Role].label
                          : entry.actorRole || 'system'}
                      </p>
                    </td>
                    <td className="py-3 pr-4 font-mono text-[11px] text-[#7c3aed]">{entry.action}</td>
                    <td className="py-3 text-[var(--muted)]">{entry.summary}</td>
                  </tr>
                ))}
                {filteredAudit.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[var(--muted)]">
                      No audit events recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
