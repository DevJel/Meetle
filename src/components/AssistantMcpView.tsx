import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  Bot,
  Check,
  Copy,
  Globe,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  AiChatMessage,
  AiStatusResponse,
  McpApiToken,
  McpExternalServer,
  McpLogEntry,
  McpServerConfig,
  McpToolId,
  Role,
} from '../types/meetle.ts';
import { api, copyText } from '../lib/api.ts';
import { MeetleAnimatedLoader } from './MeetleIcons.tsx';

type AssistantSubtab = 'assistant' | 'tools' | 'clients' | 'servers' | 'logs';

const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';

const QUICK_PROMPTS = [
  'Give me a morning briefing across meetings, overdue tasks, and hot leads.',
  'Which project cards are overdue or urgent, and what should I prioritize first?',
  'Rank my open CRM leads and suggest the best next follow-up for each.',
  'Draft a concise follow-up email for my top qualified lead.',
];

const CONTEXT_TOOL_OPTIONS: Array<{ id: McpToolId; label: string }> = [
  { id: 'get_workspace_summary', label: 'Summary' },
  { id: 'list_bookings', label: 'Bookings' },
  { id: 'get_availability', label: 'Availability' },
  { id: 'list_projects', label: 'Projects' },
  { id: 'list_leads', label: 'Leads' },
];

export function AssistantMcpView({
  activeRole,
  onToast,
}: {
  activeRole: Role;
  onToast: (message: string) => void;
}) {
  const canEdit = activeRole !== 'viewer';
  const [subtab, setSubtab] = useState<AssistantSubtab>('assistant');

  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [mcpConfig, setMcpConfig] = useState<McpServerConfig | null>(null);
  const [tokens, setTokens] = useState<McpApiToken[]>([]);
  const [externalServers, setExternalServers] = useState<McpExternalServer[]>([]);
  const [logs, setLogs] = useState<McpLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Assistant chat state
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [selectedTools, setSelectedTools] = useState<McpToolId[]>([
    'get_workspace_summary',
    'list_bookings',
    'list_projects',
    'list_leads',
  ]);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // MCP tool test output
  const [testingTool, setTestingTool] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ toolName: string; ok: boolean; latencyMs?: number; payload: string } | null>(null);

  // Token creation
  const [newTokenName, setNewTokenName] = useState('');
  const [newTokenRead, setNewTokenRead] = useState(true);
  const [newTokenWrite, setNewTokenWrite] = useState(false);
  const [justCreatedToken, setJustCreatedToken] = useState<string | null>(null);
  const [clientTab, setClientTab] = useState<'claude' | 'cursor' | 'vscode' | 'curl'>('claude');

  // External MCP server form
  const [srvName, setSrvName] = useState('');
  const [srvUrl, setSrvUrl] = useState('');
  const [srvTransport, setSrvTransport] = useState<'http' | 'sse'>('http');
  const [srvDesc, setSrvDesc] = useState('');

  const loadAll = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const [status, snap] = await Promise.all([
          api.aiStatus().catch(() => null),
          api.mcpConfig(),
        ]);
        if (status) setAiStatus(status);
        setMcpConfig(snap.config);
        setTokens(snap.tokens);
        setExternalServers(snap.externalServers);
        setLogs(snap.logs);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Could not load AI & MCP settings');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  async function sendPrompt(textToSend?: string) {
    const clean = (textToSend ?? prompt).trim();
    if (!clean || sending) return;
    setChatError(null);
    const userMsg: AiChatMessage = {
      id: `usr-${Date.now()}`,
      role: 'user',
      text: clean,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setSending(true);
    try {
      const res = await api.aiChat({
        prompt: clean,
        history: messages.map((m) => ({ role: m.role, text: m.text })),
        enabledTools: selectedTools,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `ast-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          toolsUsed: res.toolsUsed,
          createdAt: new Date().toISOString(),
        },
      ]);
      // Refresh logs after tool grounding read
      void api.mcpConfig().then((snap) => setLogs(snap.logs)).catch(() => undefined);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to get a response from the AI assistant.';
      setChatError(msg);
    } finally {
      setSending(false);
    }
  }

  async function handleUpdateConfig(patch: {
    enabled?: boolean;
    allowWrites?: boolean;
    rateLimitPerMin?: number;
    toolToggles?: Record<string, boolean>;
  }) {
    try {
      const res = await api.updateMcpConfig(patch);
      setMcpConfig(res.config);
      onToast('MCP configuration updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update MCP configuration');
    }
  }

  async function handleRunTest(toolName: string) {
    setTestingTool(toolName);
    try {
      const res = await api.testMcpTool({ toolName });
      setTestResult({
        toolName,
        ok: Boolean(res.ok),
        latencyMs: res.latencyMs,
        payload: JSON.stringify(res.ok ? res.data : { error: res.error }, null, 2),
      });
      const snap = await api.mcpConfig();
      setLogs(snap.logs);
      onToast(res.ok ? `Tested ${toolName} (${res.latencyMs ?? 0}ms)` : `Test failed: ${res.error || 'Error'}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'MCP test failed');
    } finally {
      setTestingTool(null);
    }
  }

  async function handleCreateToken(e: FormEvent) {
    e.preventDefault();
    if (!newTokenName.trim()) return;
    const scopes: Array<'read' | 'write'> = [];
    if (newTokenRead) scopes.push('read');
    if (newTokenWrite && canEdit) scopes.push('write');
    if (scopes.length === 0) scopes.push('read');
    try {
      const res = await api.createMcpToken({ name: newTokenName.trim(), scopes });
      setTokens((prev) => [res.token, ...prev]);
      setJustCreatedToken(res.plaintextToken);
      setNewTokenName('');
      onToast('MCP access token generated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not create token');
    }
  }

  async function handleRevokeToken(tokenId: string) {
    try {
      await api.revokeMcpToken(tokenId);
      setTokens((prev) =>
        prev.map((t) => (t.id === tokenId ? { ...t, revokedAt: new Date().toISOString() } : t)),
      );
      onToast('MCP token revoked');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not revoke token');
    }
  }

  async function handleAddServer(e: FormEvent) {
    e.preventDefault();
    if (!srvName.trim() || !srvUrl.trim()) return;
    try {
      const res = await api.addMcpExternalServer({
        name: srvName.trim(),
        url: srvUrl.trim(),
        transport: srvTransport,
        description: srvDesc.trim() || undefined,
      });
      setExternalServers((prev) => [res.server, ...prev]);
      setSrvName('');
      setSrvUrl('');
      setSrvDesc('');
      onToast(`Added MCP server "${res.server.name}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not add external MCP server');
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-app.example';
  const mcpEndpointUrl = `${origin}/api/mcp`;
  const tokenPlaceholder = justCreatedToken || '<YOUR_MEETLE_MCP_TOKEN>';

  const clientSnippets: Record<typeof clientTab, string> = {
    claude: JSON.stringify(
      {
        mcpServers: {
          meetle: {
            url: mcpEndpointUrl,
            headers: { Authorization: `Bearer ${tokenPlaceholder}` },
          },
        },
      },
      null,
      2,
    ),
    cursor: JSON.stringify(
      {
        mcpServers: {
          'meetle-workspace': {
            transport: 'http',
            url: mcpEndpointUrl,
            headers: { Authorization: `Bearer ${tokenPlaceholder}` },
          },
        },
      },
      null,
      2,
    ),
    vscode: JSON.stringify(
      {
        servers: {
          meetle: {
            type: 'http',
            url: mcpEndpointUrl,
            headers: { Authorization: `Bearer ${tokenPlaceholder}` },
          },
        },
      },
      null,
      2,
    ),
    curl: `curl -X POST "${mcpEndpointUrl}" \\\n  -H "Authorization: Bearer ${tokenPlaceholder}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
  };

  if (loading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)]">
        <MeetleAnimatedLoader size={56} label="Loading AI Assistant & MCP…" />
      </div>
    );
  }

  const subtabs: Array<{ key: AssistantSubtab; label: string; Icon: typeof Bot }> = [
    { key: 'assistant', label: 'Assistant', Icon: Bot },
    { key: 'tools', label: 'MCP Tools', Icon: Wrench },
    { key: 'clients', label: 'Tokens & Clients', Icon: KeyRound },
    { key: 'servers', label: 'External Servers', Icon: Globe },
    { key: 'logs', label: 'Request Log', Icon: Activity },
  ];

  return (
    <section className="rise min-w-0 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight">
            AI Assistant &amp; MCP
          </h1>
          <p className="mt-0.5 text-sm text-[var(--muted)]">
            Ask questions across your bookings, projects, and leads, or connect external AI clients over Model Context Protocol.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--muted)]">
            Endpoint: <strong className="font-mono text-[var(--ink)]">/api/mcp</strong>
          </span>
          <span aria-hidden="true" className="text-[var(--line)]">·</span>
          <span className="text-[var(--muted)] tabular-nums">
            {mcpConfig?.tools.filter((t) => t.enabled).length ?? 0} tools active
          </span>
          <button type="button" disabled={refreshing} onClick={() => void loadAll(true)} className={secondaryBtn}>
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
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

      {/* SUBTAB 1: AI ASSISTANT CHAT */}
      {subtab === 'assistant' && (
        <div className="space-y-4">
          {aiStatus && !aiStatus.configured && (
            <div className="rounded-xl border border-[#d97706]/40 bg-[#d97706]/10 px-4 py-3 text-xs text-[var(--ink)]">
              The live AI model is waiting for <strong>GEMINI_API_KEY</strong> in <strong>Settings &gt; Secrets</strong>. All MCP server tools, tokens, and external client configs are active now.
            </div>
          )}

          {/* Grounding Context Selector */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-xs">
            <span className="font-semibold text-[var(--muted)]">MCP context:</span>
            {CONTEXT_TOOL_OPTIONS.map((opt) => {
              const active = selectedTools.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setSelectedTools((prev) =>
                      prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id],
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-semibold transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active && <Check size={11} />}
                  {opt.label}
                </button>
              );
            })}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setChatError(null);
                }}
                className="ml-auto inline-flex items-center gap-1 text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <RotateCcw size={12} /> Clear
              </button>
            )}
          </div>

          {/* Chat Container */}
          <div className="flex min-h-[420px] flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              {messages.length === 0 ? (
                <div className="mx-auto flex max-w-xl flex-col items-center py-8 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                    <Bot size={24} />
                  </div>
                  <h2 className="mt-4 text-base font-bold">How can I help with your workspace?</h2>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Responses read live data from your enabled MCP tools without exposing private credentials to the browser.
                  </p>
                  <div className="mt-5 grid w-full gap-2 sm:grid-cols-2">
                    {QUICK_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void sendPrompt(q)}
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg)] p-3 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)]"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-[var(--ink)] text-[var(--bg)]'
                          : 'border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)]'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{m.text}</p>
                      {m.toolsUsed && m.toolsUsed.length > 0 && (
                        <p className="mt-2 border-t border-[var(--line)] pt-2 text-[11px] text-[var(--muted)]">
                          Context tools used: {m.toolsUsed.join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}

              {sending && (
                <div className="flex justify-start">
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-4 py-3 text-xs text-[var(--muted)]">
                    Thinking with live workspace context…
                  </div>
                </div>
              )}

              {chatError && (
                <div className="rounded-lg border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-4 py-3 text-xs text-[var(--danger)]">
                  {chatError}
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt();
              }}
              className="flex items-center gap-2 border-t border-[var(--line)] bg-[var(--bg)] p-3"
            >
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask about bookings, overdue cards, leads, or draft a follow-up…"
                className="flex-1 bg-transparent px-2 py-1.5 text-sm outline-none"
                disabled={sending}
              />
              <button type="submit" disabled={sending || !prompt.trim()} className={primaryBtn}>
                <Send size={13} /> Send
              </button>
            </form>
          </div>
        </div>
      )}

      {/* SUBTAB 2: MCP TOOLS REGISTRY */}
      {subtab === 'tools' && mcpConfig && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-5 py-4">
            <div className="space-y-0.5">
              <h2 className="text-sm font-bold">MCP Server Controls</h2>
              <p className="text-xs text-[var(--muted)]">
                JSON-RPC 2.0 endpoint at <code className="font-mono">{mcpConfig.endpointPath}</code> · protocol 2025-03-26
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={mcpConfig.enabled}
                  onChange={(e) => void handleUpdateConfig({ enabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Server enabled
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={mcpConfig.allowWrites}
                  onChange={(e) => void handleUpdateConfig({ allowWrites: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Allow write tools
              </label>
              <label className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                Rate/min:
                <input
                  type="number"
                  min={10}
                  max={600}
                  disabled={!canEdit}
                  value={mcpConfig.rateLimitPerMin}
                  onChange={(e) =>
                    setMcpConfig((prev) => (prev ? { ...prev, rateLimitPerMin: Number(e.target.value) || 60 } : prev))
                  }
                  onBlur={() => void handleUpdateConfig({ rateLimitPerMin: mcpConfig.rateLimitPerMin })}
                  className="w-16 rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-1 text-xs tabular-nums outline-none"
                />
              </label>
            </div>
          </div>

          <div className="divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
            {mcpConfig.tools.map((tool) => (
              <div key={tool.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[var(--ink)]">{tool.name}</span>
                    <span className="text-[var(--muted)]">· {tool.category}</span>
                    <span className={`font-semibold ${tool.readOnly ? 'text-[var(--accent)]' : 'text-[#d97706]'}`}>
                      · {tool.readOnly ? 'Read-only' : 'Write'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--muted)]">{tool.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  {tool.readOnly && (
                    <button
                      type="button"
                      disabled={testingTool === tool.id || !tool.enabled}
                      onClick={() => void handleRunTest(tool.id)}
                      className={secondaryBtn}
                    >
                      <Play size={12} /> {testingTool === tool.id ? 'Testing…' : 'Test'}
                    </button>
                  )}
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={tool.enabled}
                      onChange={(e) => void handleUpdateConfig({ toolToggles: { [tool.id]: e.target.checked } })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    {tool.enabled ? 'On' : 'Off'}
                  </label>
                </div>
              </div>
            ))}
          </div>

          {testResult && (
            <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
              <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--surface2)]/50 px-4 py-2.5 text-xs">
                <span className="font-semibold">
                  Test output: <code className="font-mono">{testResult.toolName}</code> ·{' '}
                  <span className={testResult.ok ? 'text-[var(--accent)]' : 'text-[var(--danger)]'}>
                    {testResult.ok ? 'OK' : 'Error'}
                  </span>
                  {testResult.latencyMs !== undefined ? ` · ${testResult.latencyMs}ms` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    copyText(testResult.payload);
                    onToast('Copied tool output');
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  <Copy size={12} /> Copy
                </button>
              </div>
              <pre className="max-h-72 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-[var(--ink)]">
                {testResult.payload}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: TOKENS & CLIENT CONFIGS */}
      {subtab === 'clients' && (
        <div className="space-y-5">
          {canEdit && (
            <form onSubmit={(e) => void handleCreateToken(e)} className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <h2 className="text-sm font-bold">Generate MCP access token</h2>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <input
                  value={newTokenName}
                  onChange={(e) => setNewTokenName(e.target.value)}
                  placeholder="e.g. Claude Desktop — MacBook"
                  className={inputClass}
                  required
                />
                <label className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold">
                  <input type="checkbox" checked={newTokenRead} onChange={(e) => setNewTokenRead(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                  Read
                </label>
                <label className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold">
                  <input type="checkbox" checked={newTokenWrite} onChange={(e) => setNewTokenWrite(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                  Write
                </label>
                <button type="submit" className={primaryBtn}><Plus size={13} /> Create token</button>
              </div>
              {justCreatedToken && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)]/50 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--ink)]">Copy this token now — it will not be shown again:</p>
                    <code className="mt-0.5 block truncate font-mono text-[11px] text-[var(--accent)]">{justCreatedToken}</code>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      copyText(justCreatedToken);
                      onToast('MCP token copied');
                    }}
                    className={secondaryBtn}
                  >
                    <Copy size={12} /> Copy token
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Active Tokens Table */}
          <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
            <div className="border-b border-[var(--line)] px-4 py-3 text-sm font-bold">Issued tokens</div>
            {tokens.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-[var(--muted)]">No MCP tokens issued yet.</p>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {tokens.map((tok) => (
                  <div key={tok.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--ink)]">
                        {tok.name} <span className="font-mono font-normal text-[var(--muted)]">({tok.prefix})</span>
                      </p>
                      <p className="text-[11px] text-[var(--muted)]">
                        Scopes: {tok.scopes.join(', ')} · Created {new Date(tok.createdAt).toLocaleDateString()}
                        {tok.lastUsedAt ? ` · Last used ${new Date(tok.lastUsedAt).toLocaleString()}` : ''}
                        {tok.revokedAt ? ' · Revoked' : ''}
                      </p>
                    </div>
                    {canEdit && !tok.revokedAt && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeToken(tok.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--danger)]/40 px-2.5 py-1.5 font-semibold text-[var(--danger)] hover:bg-[var(--danger)]/10"
                      >
                        <Trash2 size={12} /> Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Client Config Snippets */}
          <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
              <div className="flex items-center gap-1">
                {([
                  ['claude', 'Claude Desktop'],
                  ['cursor', 'Cursor'],
                  ['vscode', 'VS Code'],
                  ['curl', 'cURL'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setClientTab(key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      clientTab === key ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  copyText(clientSnippets[clientTab]);
                  onToast('Client configuration copied');
                }}
                className={secondaryBtn}
              >
                <Copy size={12} /> Copy snippet
              </button>
            </div>
            <pre className="overflow-x-auto bg-[var(--bg)] p-4 font-mono text-[11px] leading-relaxed text-[var(--ink)]">
              {clientSnippets[clientTab]}
            </pre>
          </div>
        </div>
      )}

      {/* SUBTAB 4: EXTERNAL SERVERS */}
      {subtab === 'servers' && (
        <div className="space-y-4">
          {canEdit && (
            <form onSubmit={(e) => void handleAddServer(e)} className="grid gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:grid-cols-2 lg:grid-cols-5 sm:items-end">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">Server name</label>
                <input required value={srvName} onChange={(e) => setSrvName(e.target.value)} placeholder="Linear MCP" className={inputClass} />
              </div>
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">Public URL (https://)</label>
                <input required type="url" value={srvUrl} onChange={(e) => setSrvUrl(e.target.value)} placeholder="https://mcp.example.com/sse" className={inputClass} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--muted)]">Transport</label>
                <select value={srvTransport} onChange={(e) => setSrvTransport(e.target.value as 'http' | 'sse')} className={inputClass}>
                  <option value="http">Streamable HTTP</option>
                  <option value="sse">SSE</option>
                </select>
              </div>
              <button type="submit" className={primaryBtn}><Plus size={13} /> Add server</button>
            </form>
          )}

          <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
            {externalServers.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                No external MCP servers registered yet. Add any public HTTP or SSE MCP server above.
              </p>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {externalServers.map((srv) => (
                  <div key={srv.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--ink)]">{srv.name}</p>
                      <p className="truncate font-mono text-[11px] text-[var(--muted)]">
                        {srv.url} · {srv.transport.toUpperCase()}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={srv.enabled}
                          onChange={async (e) => {
                            try {
                              const res = await api.updateMcpExternalServer(srv.id, { enabled: e.target.checked });
                              setExternalServers((prev) => prev.map((x) => (x.id === srv.id ? res.server : x)));
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Update failed');
                            }
                          }}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                        {srv.enabled ? 'Enabled' : 'Disabled'}
                      </label>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.deleteMcpExternalServer(srv.id);
                              setExternalServers((prev) => prev.filter((x) => x.id !== srv.id));
                              onToast('External server removed');
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Delete failed');
                            }
                          }}
                          className="text-[var(--muted)] hover:text-[var(--danger)]"
                          aria-label={`Remove ${srv.name}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 5: REQUEST LOG */}
      {subtab === 'logs' && (
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--surface2)]/60 font-semibold text-[var(--muted)]">
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Method / Tool</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Latency</th>
                <th className="px-4 py-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--muted)]">
                    No MCP requests logged yet. Try testing a tool or asking the AI assistant a question.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-4 py-2.5 tabular-nums text-[var(--muted)]">{new Date(entry.createdAt).toLocaleTimeString()}</td>
                    <td className="px-4 py-2.5 capitalize">{entry.direction}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold">{entry.toolName || entry.method}</td>
                    <td className={`px-4 py-2.5 font-semibold ${entry.status === 'ok' ? 'text-[var(--accent)]' : 'text-[var(--danger)]'}`}>
                      {entry.status === 'ok' ? 'OK' : 'Error'}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-[var(--muted)]">{entry.latencyMs}ms</td>
                    <td className="px-4 py-2.5 text-[var(--muted)]">{entry.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
