/**
 * Deterministic fast hex hash (dual FNV-1a) for content hashes,
 * env lock hashes, error signature hashes, and snapshot verification.
 */
export function fnvHash(input: string, len = 12): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex =
    ((h1 >>> 0).toString(16).padStart(8, '0') +
      (h2 >>> 0).toString(16).padStart(8, '0'));
  return hex.slice(0, len);
}

export function canonicalPair(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  const stamp = Date.now().toString(36).slice(-4);
  return `${prefix}_${stamp}${rand}`;
}

/**
 * Generates a short-lived signed deep-link token (simulated HMAC-SHA256
 * using local workspace nonce; real keyring secret in backend deployment).
 */
export function signDeepLinkToken(intentId: string, ws: string, expiresIso: string): string {
  const payload = `${ws}|${intentId}|${expiresIso}|rg-local-nonce-2026`;
  return `rg_tok_${fnvHash(payload, 16)}`;
}

export function computeEnvLockHash(deps: string[], pythonVer = '3.11.9', device = 'cpu'): string {
  const normalized = [...deps].sort().join(',') + `@py${pythonVer}@${device}`;
  return `uv-${fnvHash(normalized, 10)}`;
}

/**
 * Compute a deterministic local CPU text embedding (48-dim L2-normalized vector)
 * capturing word tokens, stemmed roots, and character trigrams so semantic similarity
 * actually works accurately offline with zero network calls.
 */
const EMBED_DIM = 48;

const DOMAIN_SYNONYM_GROUPS: string[][] = [
  ['attention', 'softmax', 'self-attention', 'transformer', 'qkv', 'flash', 'head', 'mha', 'gqa'],
  ['memory', 'sram', 'hbm', 'io-aware', 'tiling', 'oom', 'ram', 'bandwidth', 'cache', 'kv'],
  ['sparse', 'block', 'sliding', 'window', 'long', 'context', 'linear', 'ring', 'sequence', '128k', '1m'],
  ['cuda', 'gpu', 'cpu', 'device', 'torch', 'kernel', 'triton', 'pytorch', 'hardware', 'import'],
  ['lr', 'learning', 'rate', 'hyperparameter', 'warmup', 'adam', 'optimizer', 'loss', 'perplexity', 'ppl', 'epoch', 'seed'],
  ['dataset', 'wikitext', 'pg19', 'pile', 'benchmark', 'eval', 'longbench', 'needle', 'haystack', 'tokens'],
  ['reproduce', 'experiment', 'run', 'fidelity', 'smoke', 'ablation', 'delta', 'gap', 'variance', 'metric'],
  ['fix', 'patch', 'error', 'heal', 'debug', 'traceback', 'signature', 'dependency', 'install', 'version'],
  ['rag', 'retrieval', 'bm25', 'vector', 'chunk', 'hybrid', 'rerank', 'citation', 'hallucination', 'faithfulness'],
];

export function computeLocalEmbedding(text: string): number[] {
  const vec = new Array<number>(EMBED_DIM).fill(0);
  const clean = text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ');
  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2);

  for (const tok of tokens) {
    // Direct token hashing into dimensions 0..31
    const h = parseInt(fnvHash(tok, 8), 16);
    const d1 = h % 32;
    const d2 = (h >>> 5) % 32;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[d1] += 1.0 * sign;
    vec[d2] += 0.45 * -sign;

    // Char trigram hashing for morphological overlap
    if (tok.length >= 4) {
      for (let i = 0; i <= tok.length - 3; i++) {
        const tri = tok.slice(i, i + 3);
        const th = parseInt(fnvHash(tri, 6), 16);
        vec[th % 32] += 0.25 * ((th & 2) === 0 ? 1 : -1);
      }
    }

    // Concept axis activation in dimensions 32..47 (gives real semantic relatedness across synonyms)
    DOMAIN_SYNONYM_GROUPS.forEach((group, gIdx) => {
      if (group.some((kw) => tok.includes(kw) || kw.includes(tok))) {
        const dim = 32 + (gIdx % 16);
        vec[dim] += 1.9;
      }
    });
  }

  let norm = 0;
  for (let i = 0; i < EMBED_DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  return vec.map((v) => Number((v / norm).toFixed(4)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || b.length === 0) return 0;
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom === 0) return 0;
  // Map [-1, 1] -> [0, 1] slightly emphasizing positive alignment
  return Math.max(0, Math.min(1, (dot / denom + 0.15) / 1.15));
}
