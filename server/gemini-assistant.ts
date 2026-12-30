import { GoogleGenAI } from '@google/genai';

const DEFAULT_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export function getAssistantStatus() {
  return {
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    model: DEFAULT_MODEL,
  };
}

export async function runWorkspaceAssistant(params: {
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  workspaceContext: string;
  workspaceName: string;
  userName: string;
}): Promise<{ reply: string; model: string; latencyMs: number }> {
  const client = getGeminiClient();
  if (!client) {
    const err = new Error(
      'AI Assistant is not configured yet. Set GEMINI_API_KEY in Settings > Secrets to enable live responses.',
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  const start = Date.now();
  const transcript = (params.history || [])
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
    .join('\n\n');

  const input = [
    transcript ? `Previous conversation:\n${transcript}` : '',
    `Live workspace data (from enabled MCP tools):\n${params.workspaceContext}`,
    `Current user message from ${params.userName}:\n${params.prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

  const systemInstruction = [
    `You are the MEETLE Workspace AI Assistant for "${params.workspaceName}".`,
    'Answer concisely, accurately, and practically using ONLY the live workspace data provided below when citing counts, meetings, leads, or tasks.',
    'If the user asks to draft emails, meeting agendas, follow-ups, or action checklists, write clear ready-to-use text.',
    'Do not fabricate meetings, lead values, or project cards that are not present in the data.',
    'Format responses cleanly with short headings or concise bullet points so they read effortlessly.',
  ].join(' ');

  const interaction = await client.interactions.create({
    model: DEFAULT_MODEL,
    input,
    system_instruction: systemInstruction,
    store: false,
  });

  const reply = interaction.output_text?.trim();
  if (!reply) {
    throw new Error('The AI assistant returned an empty response. Please try again.');
  }

  return {
    reply,
    model: DEFAULT_MODEL,
    latencyMs: Date.now() - start,
  };
}
