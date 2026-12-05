import type { LedgerEvent, WorkspaceMeta } from '../types/graph';

export interface BackendHealth {
  ok: boolean;
  backend: string;
  dbPath: string;
  torchVersion: string;
  pymupdfVersion: string;
  ollamaReachable: boolean;
  llmMode: string;
  lanIp: string;
  injectedFailureCount: number;
}

export interface BackendSandboxAttempt {
  returncode: number;
  stdout: string[];
  stderr: string[];
  envLockHash: string;
  result: {
    ok: boolean;
    pid: number;
    fidelity: string;
    lr_mult: number;
    target_lr: number;
    warmup_steps: number;
    epochs: number;
    val_loss: number;
    val_ppl: number;
    final_train_loss: number;
    peak_grad_norm: number;
    softmax_max_diff: number;
    duration_sec: number;
    peak_ram_gb: number;
    peak_ram_mb: number;
    device: string;
  } | null;
}

export interface BackendExperimentResponse {
  mode: 'fix_library_hit' | 'healed_on_retry' | 'awaiting_t3_approval' | 'passed_clean';
  failureId: string;
  signature: string;
  signatureHash: string;
  effectiveFidelity: 'L0' | 'L1' | 'L2';
  retries: number;
  healedCount: number;
  requiresT3Approval: boolean;
  packageToInstall?: string;
  fixSummary: string;
  fixDiff: string;
  metricDeltaNote: string;
  knownFix: Record<string, unknown> | null;
  attempt1: BackendSandboxAttempt | null;
  attempt2: BackendSandboxAttempt | null;
  errorLine: string | null;
  llmDiagnosis: { output: string; record: Record<string, unknown> } | null;
}

export interface BackendWhatIfResponse {
  baselinePpl: number;
  forkedPpl: number;
  deltaPpl: number;
  deltaSign: string;
  envLockHash: string;
  summary: string;
  attributions: Array<{ key: string; delta: string; sharePct: number }>;
  baseline: Record<string, unknown>;
  forked: Record<string, unknown>;
  ablated: Record<string, unknown>;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

function apiUrl(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path;
}

function wsUrl(path: string): string {
  if (API_BASE) {
    const parsed = new URL(API_BASE);
    const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${parsed.host}${path}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 4500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(txt || `HTTP ${res.status}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      throw new Error(`Expected JSON response, got ${contentType || 'unknown'}`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkBackendHealth(): Promise<BackendHealth | null> {
  try {
    const h = await fetchJson<BackendHealth>(apiUrl('/api/health'), undefined, 1100);
    return h?.ok ? h : null;
  } catch {
    return null;
  }
}

export async function syncBackendLedger(
  workspaces: WorkspaceMeta[],
  events: LedgerEvent[],
  reset = false
): Promise<{ workspaces: WorkspaceMeta[]; events: LedgerEvent[] } | null> {
  try {
    return await fetchJson<{ workspaces: WorkspaceMeta[]; events: LedgerEvent[] }>(
      apiUrl('/api/ws/sync'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaces, events, reset }),
      },
      6000
    );
  } catch {
    return null;
  }
}

export async function upsertBackendWorkspace(ws: WorkspaceMeta): Promise<void> {
  try {
    await fetchJson(apiUrl('/api/ws'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ws),
    });
  } catch {
    // offline safe
  }
}

export async function appendBackendEvent(wsId: string, ev: LedgerEvent): Promise<void> {
  try {
    await fetchJson(apiUrl(`/api/ws/${encodeURIComponent(wsId)}/events`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ev),
    });
  } catch {
    // offline safe: localStorage remains durable
  }
}

export async function ingestFileBackend(
  wsId: string,
  file: File
): Promise<{
  extracted: {
    type: string;
    title: string;
    summary: string;
    tags: string[];
    authors?: string;
    extractor: string;
    untrusted: boolean;
    pageCount?: number;
    datasetRows?: string;
    language?: string;
  };
} | null> {
  try {
    const fd = new FormData();
    fd.append('file', file);
    return await fetchJson(
      apiUrl(`/api/ws/${encodeURIComponent(wsId)}/ingest/file`),
      { method: 'POST', body: fd },
      12000
    );
  } catch {
    return null;
  }
}

export async function ingestUrlBackend(
  wsId: string,
  url: string
): Promise<{
  extracted: {
    type: string;
    title: string;
    summary: string;
    tags: string[];
    arxivId?: string;
    extractor: string;
    offlineFallback: boolean;
    untrusted: boolean;
  };
} | null> {
  try {
    return await fetchJson(
      apiUrl(`/api/ws/${encodeURIComponent(wsId)}/ingest/url`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      },
      6000
    );
  } catch {
    return null;
  }
}

export async function runExperimentBackend(
  wsId: string,
  failureId: string,
  fidelity: string
): Promise<BackendExperimentResponse | null> {
  try {
    return await fetchJson<BackendExperimentResponse>(
      apiUrl(`/api/ws/${encodeURIComponent(wsId)}/experiments/run`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ failureId, fidelity, allowT3Auto: false }),
      },
      25000
    );
  } catch {
    return null;
  }
}

export async function resumeExperimentBackend(
  wsId: string,
  failureId: string,
  fidelity: string
): Promise<{ attempt2: BackendSandboxAttempt | null; effectiveFidelity: string } | null> {
  try {
    return await fetchJson(
      apiUrl(`/api/ws/${encodeURIComponent(wsId)}/experiments/resume`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ failureId, fidelity }),
      },
      25000
    );
  } catch {
    return null;
  }
}

export async function runWhatIfBackend(
  wsId: string,
  lrMultiplier: number
): Promise<BackendWhatIfResponse | null> {
  try {
    return await fetchJson<BackendWhatIfResponse>(
      apiUrl(`/api/ws/${encodeURIComponent(wsId)}/experiments/what-if`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lrMultiplier }),
      },
      30000
    );
  } catch {
    return null;
  }
}

export async function decideIntentBackend(
  wsId: string,
  intentId: string,
  body: {
    decision: 'approve' | 'reject' | 'redirect';
    via: string;
    secondConfirmed?: boolean;
    signedToken?: string;
    instruction?: string;
  },
  branch = 'main'
): Promise<boolean> {
  try {
    await fetchJson(
      apiUrl(`/api/ws/${encodeURIComponent(wsId)}/intents/${encodeURIComponent(intentId)}/decide?branch=${encodeURIComponent(branch)}`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      5000
    );
    return true;
  } catch {
    return false;
  }
}

export async function syncLLMConfigBackend(cfg: {
  mode?: string;
  cloudCircuitOpen?: boolean;
  ollamaCircuitOpen?: boolean;
}): Promise<void> {
  try {
    await fetchJson(apiUrl('/api/llm/config'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    });
  } catch {
    // offline safe
  }
}

export function connectWorkspaceStream(
  wsId: string,
  onEvent: (ev: LedgerEvent) => void
): () => void {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
    return () => undefined;
  }
  const url = wsUrl(`/api/ws/${encodeURIComponent(wsId)}/stream`);
  let socket: WebSocket | null = null;
  let closed = false;

  try {
    socket = new WebSocket(url);
    socket.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data) as { kind?: string; event?: LedgerEvent };
        if (data.kind === 'ledger_event' && data.event) {
          onEvent(data.event);
        }
      } catch {
        // ignore malformed WS frames
      }
    };
  } catch {
    return () => undefined;
  }

  const heartbeat = window.setInterval(() => {
    if (!closed && socket && socket.readyState === WebSocket.OPEN) {
      socket.send('ping');
    }
  }, 20000);

  return () => {
    closed = true;
    window.clearInterval(heartbeat);
    try {
      socket?.close();
    } catch {
      // ignore
    }
  };
}
