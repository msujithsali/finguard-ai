/**
 * Embedders. Same pattern as the LLM adapter: OllamaEmbedder for real runs
 * (zero-cost, local), HashEmbedder as a deterministic offline stand-in so
 * the ingestion → retrieval pipeline is testable on any machine. The hash
 * embedder is a character-n-gram bag projected to a fixed dimension —
 * crude, but deterministic and good enough to exercise cosine retrieval.
 */

export interface Embedder {
  name: string;
  dim: number;
  embed(text: string): Promise<number[]>;
}

export class OllamaEmbedder implements Embedder {
  name: string;
  dim = 768; // nomic-embed-text default
  constructor(private model = "nomic-embed-text", private baseUrl = "http://localhost:11434") {
    this.name = `ollama:${model}`;
  }
  async embed(text: string): Promise<number[]> {
    const res = await fetch(`${this.baseUrl}/api/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: this.model, prompt: text }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Ollama embeddings HTTP ${res.status}`);
    const data = (await res.json()) as { embedding: number[] };
    return data.embedding;
  }
}

export class HashEmbedder implements Embedder {
  name = "hash-ngram";
  constructor(public dim = 256, private n = 3) {}
  async embed(text: string): Promise<number[]> {
    const v = new Array<number>(this.dim).fill(0);
    const s = ` ${text.toLowerCase().replace(/\s+/g, " ").trim()} `;
    for (let i = 0; i <= s.length - this.n; i++) {
      const gram = s.slice(i, i + this.n);
      let h = 2166136261; // FNV-1a
      for (let j = 0; j < gram.length; j++) {
        h ^= gram.charCodeAt(j);
        h = Math.imul(h, 16777619);
      }
      v[(h >>> 0) % this.dim]! += 1;
    }
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  }
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new Error(`Dim mismatch: ${a.length} vs ${b.length}`);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}
