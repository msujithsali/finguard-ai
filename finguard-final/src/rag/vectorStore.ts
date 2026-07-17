/**
 * Vector store — a versioned JSON index with cosine search.
 * Deliberately simple: zero-cost, zero servers, fully inspectable, and each
 * snapshot carries the manifest required by docs/DESIGN.md (chunk count,
 * sources, ingest date, embedder). For corpora at this scale (<10k chunks)
 * flat cosine search is exact and fast enough; FAISS is the documented
 * scale-up path, not a day-one need.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { KnowledgeChunk } from "../trust/knowledge.js";
import { Embedder, cosine } from "./embedder.js";

export interface IndexedChunk extends KnowledgeChunk {
  vector: number[];
}

export interface KbManifest {
  version: string;
  ingestedAt: string;
  embedder: string;
  dim: number;
  chunkCount: number;
  sources: Array<{ docId: string; file: string; sha256: string; pages: number }>;
}

export interface KbSnapshot {
  manifest: KbManifest;
  chunks: IndexedChunk[];
}

export interface Retrieved {
  chunk: KnowledgeChunk;
  score: number; // cosine similarity in [-1, 1]
}

export class VectorStore {
  private constructor(private snapshot: KbSnapshot, private embedder: Embedder) {}

  static async build(
    chunks: KnowledgeChunk[],
    embedder: Embedder,
    manifestBase: Omit<KbManifest, "chunkCount" | "dim" | "embedder" | "ingestedAt">,
  ): Promise<VectorStore> {
    const indexed: IndexedChunk[] = [];
    for (const c of chunks) {
      indexed.push({ ...c, vector: await embedder.embed(c.text) });
    }
    return new VectorStore(
      {
        manifest: {
          ...manifestBase,
          ingestedAt: new Date().toISOString(),
          embedder: embedder.name,
          dim: embedder.dim,
          chunkCount: indexed.length,
        },
        chunks: indexed,
      },
      embedder,
    );
  }

  static load(dir: string, embedder: Embedder): VectorStore {
    const snapshot = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as KbSnapshot;
    if (snapshot.manifest.embedder !== embedder.name) {
      throw new Error(
        `KB was built with embedder "${snapshot.manifest.embedder}" but "${embedder.name}" was supplied — vectors are incompatible.`,
      );
    }
    return new VectorStore(snapshot, embedder);
  }

  static exists(dir: string): boolean {
    return existsSync(join(dir, "index.json"));
  }

  save(dir: string): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.json"), JSON.stringify(this.snapshot, null, 2));
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(this.snapshot.manifest, null, 2));
  }

  get manifest(): KbManifest { return this.snapshot.manifest; }

  async search(query: string, topK = 3, minScore = 0.15): Promise<Retrieved[]> {
    const qv = await this.embedder.embed(query);
    return this.snapshot.chunks
      .map((c) => ({ chunk: stripVector(c), score: round4(cosine(qv, c.vector)) }))
      .filter((r) => r.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}

function stripVector(c: IndexedChunk): KnowledgeChunk {
  const { vector: _vector, ...chunk } = c;
  return chunk;
}
const round4 = (x: number) => Math.round(x * 10000) / 10000;
