/**
 * Ingestion — PDF/TXT sources → paragraph chunks with granular citations →
 * versioned vector index (data/kb/v{N}/).
 *
 * Usage:
 *   npx tsx src/rag/ingest.ts data/sources/manifest.json [--ollama]
 *
 * The source manifest declares provenance per file (docId, authority,
 * lastVerifiedDate) — staleness and citations are set at ingest, exactly as
 * the Tier 1 contract requires. Default embedder is the offline HashEmbedder;
 * pass --ollama to embed with nomic-embed-text for real runs.
 *
 * Example manifest (data/sources/manifest.json):
 * {
 *   "kbVersion": "v1",
 *   "files": [
 *     { "file": "rbi-fpc-2023.pdf", "docId": "RBI-FPC-2023-114",
 *       "authority": "RBI", "lastVerifiedDate": "2026-07-10" }
 *   ]
 * }
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve, extname } from "node:path";
import { KnowledgeChunk, SourceAuthority } from "../trust/knowledge.js";
import { HashEmbedder, OllamaEmbedder } from "./embedder.js";
import { VectorStore } from "./vectorStore.js";

interface SourceManifest {
  kbVersion: string;
  files: Array<{
    file: string;
    docId: string;
    authority: SourceAuthority;
    lastVerifiedDate: string;
  }>;
}

const MIN_CHUNK_CHARS = 80; // drop headers/footers/page numbers
const MAX_CHUNK_CHARS = 1200; // split very long paragraphs
/** Detects statutory section headers like "4.", "4.2", "31(1)" at line start. */
const SECTION_RE = /^\s*(\d+[A-Z]?(?:\.\d+)*(?:\(\d+\))?)[.)]?\s+/;

interface PageText { page: number; text: string }

async function extractPages(path: string): Promise<PageText[]> {
  if (extname(path).toLowerCase() === ".pdf") {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: new Uint8Array(readFileSync(path)) });
    try {
      const result = await parser.getText();
      // pdf-parse v2: result.pages is [{ num, text }]; fall back to whole text.
      const pages = (result as { pages?: Array<{ num: number; text: string }>; text: string }).pages;
      if (pages && pages.length > 0) return pages.map((p) => ({ page: p.num, text: p.text }));
      return [{ page: 1, text: (result as { text: string }).text }];
    } finally {
      await parser.destroy();
    }
  }
  // .txt fallback: form-feed (\f) separates pages, else one page.
  const raw = readFileSync(path, "utf8");
  return raw.split("\f").map((text, i) => ({ page: i + 1, text }));
}

export function chunkPage(
  pageText: string,
  page: number,
  docId: string,
  authority: SourceAuthority,
  lastVerifiedDate: string,
): KnowledgeChunk[] {
  const chunks: KnowledgeChunk[] = [];
  let currentSection = "preamble";
  let paragraphInSection = 0;
  const paragraphs = pageText
    .split(/\n\s*\n|(?<=[.;])\s{2,}/) // blank lines, or double-space after sentence end (PDF text)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= MIN_CHUNK_CHARS);

  for (const para of paragraphs) {
    const section = SECTION_RE.exec(para);
    if (section?.[1]) {
      currentSection = section[1];
      paragraphInSection = 0;
    }
    paragraphInSection++;
    // Split oversize paragraphs on sentence boundaries.
    const pieces: string[] = [];
    let rest = para;
    while (rest.length > MAX_CHUNK_CHARS) {
      const cut = rest.lastIndexOf(". ", MAX_CHUNK_CHARS);
      const at = cut > MIN_CHUNK_CHARS ? cut + 1 : MAX_CHUNK_CHARS;
      pieces.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    pieces.push(rest);
    for (const [i, text] of pieces.entries()) {
      chunks.push({
        chunkId: `${docId.toLowerCase()}-p${page}-s${currentSection}-¶${paragraphInSection}${pieces.length > 1 ? `-${i + 1}` : ""}`,
        text,
        authority,
        lastVerifiedDate,
        citation: { docId, page, section: currentSection, paragraph: paragraphInSection },
      });
    }
  }
  return chunks;
}

async function main() {
  const manifestPath = process.argv[2];
  if (!manifestPath) {
    console.error("Usage: npx tsx src/rag/ingest.ts <source-manifest.json> [--ollama]");
    process.exit(1);
  }
  const useOllama = process.argv.includes("--ollama");
  const embedder = useOllama ? new OllamaEmbedder() : new HashEmbedder();
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as SourceManifest;
  const baseDir = dirname(resolve(manifestPath));

  const allChunks: KnowledgeChunk[] = [];
  const sources: Array<{ docId: string; file: string; sha256: string; pages: number }> = [];
  for (const src of manifest.files) {
    const path = join(baseDir, src.file);
    const bytes = readFileSync(path);
    const sha256 = createHash("sha256").update(bytes).digest("hex"); // threat model: checksummed sources
    const pages = await extractPages(path);
    let count = 0;
    for (const p of pages) {
      const chunks = chunkPage(p.text, p.page, src.docId, src.authority, src.lastVerifiedDate);
      allChunks.push(...chunks);
      count += chunks.length;
    }
    sources.push({ docId: src.docId, file: src.file, sha256, pages: pages.length });
    console.log(`${src.docId}: ${pages.length} pages → ${count} chunks (sha256 ${sha256.slice(0, 12)}…)`);
  }

  const store = await VectorStore.build(allChunks, embedder, { version: manifest.kbVersion, sources });
  const outDir = join("data", "kb", manifest.kbVersion);
  store.save(outDir);
  console.log(`KB ${manifest.kbVersion}: ${allChunks.length} chunks, embedder ${embedder.name} → ${outDir}/index.json`);
}

const isDirectRun = process.argv[1]?.endsWith("ingest.ts") || process.argv[1]?.endsWith("ingest.js");
if (isDirectRun) main().catch((e) => { console.error(e); process.exit(1); });
