import type { EnterpriseStore } from './enterprise-store.ts';
import type { LeadStage, McpToolId, ProjectPriority } from '../src/types/meetle.ts';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_PRIORITIES = new Set<ProjectPriority>(['low', 'medium', 'high', 'urgent']);
const VALID_LEAD_STAGES = new Set<LeadStage>(['new', 'contacted', 'qualified', 'proposal', 'won', 'lost']);

export function sanitizeHexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateMcpTokenPlaintext(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const body = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `mtl_mcp_${body}`;
}

export function isSafeExternalMcpUrl(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const host = parsed.hostname.toLowerCase();
  if (!host) return false;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }
  // Block private IPv4 ranges & link-local cloud metadata (169.254.169.254)
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a >= 224) return false;
  }
  return true;
}

export async function executeMcpTool(
  store: EnterpriseStore,
  tenantId: string,
  toolId: McpToolId | string,
  rawArgs: Record<string, unknown>,
  options: {
    direction: 'inbound' | 'assistant' | 'test';
    scopes?: Array<'read' | 'write'>;
  },
): Promise<{ ok: boolean; data?: unknown; error?: string; latencyMs: number }> {
  const start = Date.now();
  const cfg = store.getMcpConfig(tenantId);
  if (!cfg.enabled && options.direction === 'inbound') {
    const latencyMs = Date.now() - start;
    store.logMcpEvent(tenantId, {
      direction: options.direction,
      method: 'tools/call',
      toolName: String(toolId),
      status: 'error',
      latencyMs,
      summary: 'MCP server is disabled for this workspace.',
    });
    return { ok: false, error: 'MCP server is disabled for this workspace.', latencyMs };
  }

  const toolDef = cfg.tools.find((t) => t.id === toolId);
  if (!toolDef) {
    const latencyMs = Date.now() - start;
    return { ok: false, error: `Unknown MCP tool: ${String(toolId)}`, latencyMs };
  }
  if (!toolDef.enabled) {
    const latencyMs = Date.now() - start;
    store.logMcpEvent(tenantId, {
      direction: options.direction,
      method: 'tools/call',
      toolName: toolDef.id,
      status: 'error',
      latencyMs,
      summary: `Blocked disabled tool "${toolDef.id}".`,
    });
    return { ok: false, error: `Tool "${toolDef.id}" is currently disabled.`, latencyMs };
  }
  if (!toolDef.readOnly) {
    if (!cfg.allowWrites) {
      const latencyMs = Date.now() - start;
      return { ok: false, error: 'Write tools are disabled in MCP configuration.', latencyMs };
    }
    if (options.scopes && !options.scopes.includes('write')) {
      const latencyMs = Date.now() - start;
      return { ok: false, error: 'This MCP token does not have write scope.', latencyMs };
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  let data: unknown;
  let summary = '';

  try {
    switch (toolDef.id) {
      case 'get_workspace_summary': {
        const tenant = store.getTenantById(tenantId);
        const bookings = store.listBookings(tenantId);
        const upcoming = bookings.filter((b) => b.date >= today);
        const boards = store.listProjectBoards(tenantId);
        const cards = store.listProjectCards(tenantId).filter((c) => !c.archived);
        const overdueCards = cards.filter((c) => c.dueDate && c.dueDate < today);
        const leads = store.listLeads(tenantId);
        const openPipelineValue = leads
          .filter((l) => l.stage !== 'won' && l.stage !== 'lost')
          .reduce((sum, l) => sum + l.value, 0);
        const wonValue = leads.filter((l) => l.stage === 'won').reduce((sum, l) => sum + l.value, 0);
        data = {
          workspace: tenant?.name || tenantId,
          date: today,
          bookings: { total: bookings.length, upcoming: upcoming.length },
          projects: {
            boards: boards.length,
            activeCards: cards.length,
            overdueCards: overdueCards.length,
            urgentCards: cards.filter((c) => c.priority === 'urgent').length,
          },
          leads: {
            total: leads.length,
            openPipelineValue,
            wonValue,
            dueFollowUps: leads.filter((l) => l.nextFollowUp && l.nextFollowUp <= today && l.stage !== 'won' && l.stage !== 'lost').length,
          },
        };
        summary = `Read workspace summary (${upcoming.length} upcoming bookings, ${cards.length} cards, ${leads.length} leads)`;
        break;
      }

      case 'list_bookings': {
        const limit = Math.max(1, Math.min(50, Number(rawArgs.limit) || 20));
        const upcomingOnly = Boolean(rawArgs.upcomingOnly);
        const list = store
          .listBookings(tenantId)
          .filter((b) => (!upcomingOnly ? true : b.date >= today))
          .slice(0, limit)
          .map((b) => ({
            id: b.id,
            title: b.eventTitle,
            date: b.date,
            time: b.time,
            duration: b.duration,
            guestName: b.name,
            guestEmail: b.email,
            company: b.company,
            platform: b.location,
            meetingLink: b.meetingLink,
          }));
        data = { count: list.length, bookings: list };
        summary = `Listed ${list.length} bookings`;
        break;
      }

      case 'get_availability': {
        const payload = store.getSettingsPayload(tenantId);
        data = {
          timezone: payload.timezone,
          bufferMinutes: payload.settings.buffer,
          minNoticeMinutes: payload.settings.minNotice,
          maxPerDay: payload.settings.maxPerDay,
          hours: payload.hours,
          blockedDates: payload.blocked,
        };
        summary = `Read availability (${payload.timezone})`;
        break;
      }

      case 'list_projects': {
        const boardIdFilter = typeof rawArgs.boardId === 'string' ? rawArgs.boardId.trim() : '';
        const priorityFilter = typeof rawArgs.priority === 'string' ? rawArgs.priority.trim() : '';
        const boards = store.listProjectBoards(tenantId).filter((b) => (!boardIdFilter ? true : b.id === boardIdFilter));
        const cards = store
          .listProjectCards(tenantId, boardIdFilter || undefined)
          .filter((c) => !c.archived && (!priorityFilter || c.priority === priorityFilter))
          .map((c) => ({
            id: c.id,
            boardId: c.boardId,
            columnId: c.columnId,
            title: c.title,
            priority: c.priority,
            assignee: c.assigneeName || 'Unassigned',
            dueDate: c.dueDate || null,
            labels: c.labels,
            checklistDone: c.checklist.filter((i) => i.done).length,
            checklistTotal: c.checklist.length,
          }));
        data = {
          boards: boards.map((b) => ({
            id: b.id,
            name: b.name,
            accentColor: b.accentColor,
            columns: b.columns.map((col) => ({ id: col.id, title: col.title, wipLimit: col.wipLimit, color: col.color })),
          })),
          cards,
        };
        summary = `Listed ${boards.length} boards and ${cards.length} cards`;
        break;
      }

      case 'create_project_card': {
        const title = typeof rawArgs.title === 'string' ? rawArgs.title.trim().slice(0, 180) : '';
        if (!title) {
          throw new Error('Field "title" is required.');
        }
        const boards = store.listProjectBoards(tenantId);
        const requestedBoardId = typeof rawArgs.boardId === 'string' ? rawArgs.boardId.trim() : '';
        const board = boards.find((b) => b.id === requestedBoardId) || boards[0];
        if (!board) throw new Error('No project board exists yet.');
        const requestedCol = typeof rawArgs.columnId === 'string' ? rawArgs.columnId.trim() : '';
        const columnId = board.columns.some((c) => c.id === requestedCol) ? requestedCol : board.columns[0].id;
        const prioRaw = typeof rawArgs.priority === 'string' ? (rawArgs.priority as ProjectPriority) : 'medium';
        const priority = VALID_PRIORITIES.has(prioRaw) ? prioRaw : 'medium';
        const dueDate = typeof rawArgs.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawArgs.dueDate) ? rawArgs.dueDate : undefined;
        const card = store.createProjectCard(tenantId, {
          boardId: board.id,
          columnId,
          title,
          description: typeof rawArgs.description === 'string' ? rawArgs.description.slice(0, 2000) : '',
          priority,
          dueDate,
        });
        data = { card };
        summary = `Created project card "${title}"`;
        break;
      }

      case 'list_leads': {
        const stageFilter = typeof rawArgs.stage === 'string' ? rawArgs.stage.trim() : '';
        const limit = Math.max(1, Math.min(50, Number(rawArgs.limit) || 30));
        const leads = store
          .listLeads(tenantId)
          .filter((l) => (!stageFilter ? true : l.stage === stageFilter))
          .slice(0, limit)
          .map((l) => ({
            id: l.id,
            name: l.name,
            email: l.email,
            company: l.company,
            stage: l.stage,
            source: l.source,
            value: l.value,
            currency: l.currency,
            score: l.score,
            nextFollowUp: l.nextFollowUp || null,
            owner: l.ownerName || 'Unassigned',
          }));
        data = { count: leads.length, leads };
        summary = `Listed ${leads.length} leads`;
        break;
      }

      case 'create_lead': {
        const name = typeof rawArgs.name === 'string' ? rawArgs.name.trim().slice(0, 120) : '';
        const email = typeof rawArgs.email === 'string' ? rawArgs.email.trim().toLowerCase().slice(0, 160) : '';
        if (!name || !email || !email.includes('@')) {
          throw new Error('Valid "name" and "email" are required.');
        }
        const stageRaw = typeof rawArgs.stage === 'string' ? (rawArgs.stage as LeadStage) : 'new';
        const stage = VALID_LEAD_STAGES.has(stageRaw) ? stageRaw : 'new';
        const value = Number.isFinite(Number(rawArgs.value)) ? Math.max(0, Number(rawArgs.value)) : 0;
        const lead = store.createLead(tenantId, {
          name,
          email,
          company: typeof rawArgs.company === 'string' ? rawArgs.company.slice(0, 120) : '',
          stage,
          source: 'other',
          value,
          notes: typeof rawArgs.notes === 'string' ? rawArgs.notes.slice(0, 1200) : '',
        });
        data = { lead };
        summary = `Created lead "${name}" (${email})`;
        break;
      }
    }

    const latencyMs = Date.now() - start;
    store.logMcpEvent(tenantId, {
      direction: options.direction,
      method: 'tools/call',
      toolName: toolDef.id,
      status: 'ok',
      latencyMs,
      summary,
    });
    return { ok: true, data, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'Tool execution failed.';
    store.logMcpEvent(tenantId, {
      direction: options.direction,
      method: 'tools/call',
      toolName: toolDef.id,
      status: 'error',
      latencyMs,
      summary: msg,
    });
    return { ok: false, error: msg, latencyMs };
  }
}

export async function handleMcpJsonRpc(
  store: EnterpriseStore,
  tenantId: string,
  body: Record<string, unknown>,
  options: { direction: 'inbound' | 'test'; scopes?: Array<'read' | 'write'> },
): Promise<Record<string, unknown>> {
  const start = Date.now();
  const id = body.id !== undefined ? body.id : null;
  const method = typeof body.method === 'string' ? body.method : '';
  const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>;
  const cfg = store.getMcpConfig(tenantId);

  if (method === 'initialize') {
    store.logMcpEvent(tenantId, {
      direction: options.direction,
      method: 'initialize',
      status: 'ok',
      latencyMs: Date.now() - start,
      summary: 'MCP client initialized session.',
    });
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'meetle-workspace-mcp', version: '1.0.0' },
      },
    };
  }

  if (method === 'notifications/initialized') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    const tools = cfg.tools
      .filter((t) => t.enabled && (t.readOnly || cfg.allowWrites))
      .map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
    store.logMcpEvent(tenantId, {
      direction: options.direction,
      method: 'tools/list',
      status: 'ok',
      latencyMs: Date.now() - start,
      summary: `Returned ${tools.length} enabled MCP tools.`,
    });
    return { jsonrpc: '2.0', id, result: { tools } };
  }

  if (method === 'tools/call') {
    const name = typeof params.name === 'string' ? params.name : '';
    const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;
    const result = await executeMcpTool(store, tenantId, name, args, options);
    if (!result.ok) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: result.error || 'Tool execution error' }],
          isError: true,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: false,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

export async function buildWorkspaceAiContext(
  store: EnterpriseStore,
  tenantId: string,
  requestedToolIds?: McpToolId[],
): Promise<{ contextText: string; toolsUsed: string[] }> {
  const cfg = store.getMcpConfig(tenantId);
  const readOnlyIds: McpToolId[] = [
    'get_workspace_summary',
    'list_bookings',
    'get_availability',
    'list_projects',
    'list_leads',
  ];
  const selected = readOnlyIds.filter((id) => {
    const def = cfg.tools.find((t) => t.id === id);
    if (!def || !def.enabled) return false;
    if (requestedToolIds && requestedToolIds.length > 0) {
      return requestedToolIds.includes(id);
    }
    return true;
  });

  const sections: string[] = [];
  const toolsUsed: string[] = [];
  for (const id of selected) {
    const res = await executeMcpTool(store, tenantId, id, {}, { direction: 'assistant' });
    if (res.ok) {
      toolsUsed.push(id);
      sections.push(`### MCP Tool: ${id}\n${JSON.stringify(res.data)}`);
    }
  }
  return {
    contextText: sections.length > 0 ? sections.join('\n\n') : 'No MCP context tools are currently enabled.',
    toolsUsed,
  };
}
