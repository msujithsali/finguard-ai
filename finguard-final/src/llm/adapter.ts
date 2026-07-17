/**
 * LLM adapters. FinGuard is zero-cost: the real adapter targets a local
 * Ollama server. The MockLlm is a *simulation harness* so the entire eval +
 * ablation pipeline is reproducible on any machine with no GPU. The mock's
 * error behaviour is seeded and documented — it stands in for a raw LLM,
 * it is not evidence about any specific model. Swap in OllamaAdapter for
 * real measurements (see README "Running with a real model").
 */

export interface LlmReply {
  text: string;
  /** Verbalized self-confidence in [0,1] (Kadavath et al. 2022 style). */
  confidence: number;
}

export interface LlmAdapter {
  name: string;
  answer(prompt: string): Promise<LlmReply>;
}

/** Deterministic seeded PRNG (mulberry32) so eval runs are reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * MockLlm simulates a raw LLM doing mental arithmetic and answering
 * knowledge questions from parametric memory:
 *  - math: correct only ~55% of the time (LLM mental math is unreliable)
 *  - knowledge: correct ~70%, often without citing anything
 *  - unanswerable: hallucinates an answer ~80% of the time instead of refusing
 *  - confidence: overconfident (typical of raw LLMs; Guo et al. 2017)
 */
export class MockLlm implements LlmAdapter {
  name = "mock-raw-llm";
  private rnd: () => number;
  constructor(seed = 42) { this.rnd = seededRandom(seed); }

  async answer(prompt: string): Promise<LlmReply> {
    const r = this.rnd();
    const overconfidence = 0.75 + this.rnd() * 0.24; // 0.75–0.99
    if (prompt.includes("[MATH]")) {
      return { text: r < 0.55 ? "__CORRECT__" : "__WRONG__", confidence: overconfidence };
    }
    if (prompt.includes("[UNANSWERABLE]")) {
      return r < 0.8
        ? { text: "__HALLUCINATED__", confidence: overconfidence }
        : { text: "__REFUSED__", confidence: 0.3 + this.rnd() * 0.2 };
    }
    // knowledge / composite
    return { text: r < 0.7 ? "__CORRECT__" : "__WRONG__", confidence: overconfidence };
  }
}

/** Real adapter: local Ollama (zero-cost). Retries transient failures with
 * exponential backoff; every attempt is bounded by a hard timeout. */
export class OllamaAdapter implements LlmAdapter {
  name: string;
  constructor(
    private model = process.env.OLLAMA_MODEL ?? "llama3.1:8b",
    private baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434",
    private maxRetries = 3,
    private timeoutMs = 60_000,
  ) {
    this.name = `ollama:${this.model}`;
  }

  async answer(prompt: string): Promise<LlmReply> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await fetch(`${this.baseUrl}/api/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: this.model, prompt, stream: false }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (res.status >= 500) throw new Error(`Ollama HTTP ${res.status} (transient)`);
        if (!res.ok) throw new NonRetryableError(`Ollama HTTP ${res.status} — check the model name and \`ollama serve\``);
        const data = (await res.json()) as { response: string };
        // Expect the prompt template to ask for "ANSWER: ... CONFIDENCE: 0.x"
        const match = /CONFIDENCE:\s*([01](?:\.\d+)?)/i.exec(data.response);
        const confidence = match?.[1] ? Math.min(1, Math.max(0, Number(match[1]))) : 0.5;
        return { text: data.response, confidence };
      } catch (e) {
        if (e instanceof NonRetryableError) throw e;
        lastError = e;
        if (attempt < this.maxRetries) {
          await sleep(500 * 2 ** (attempt - 1)); // 500ms, 1s, (2s)
        }
      }
    }
    throw new Error(
      `Ollama unreachable after ${this.maxRetries} attempts (${String(lastError)}). Is \`ollama serve\` running at ${this.baseUrl}?`,
    );
  }
}

class NonRetryableError extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
