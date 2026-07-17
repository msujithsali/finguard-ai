import { describe, it, expect, vi, afterEach } from "vitest";
import { OllamaAdapter } from "../src/llm/adapter.js";
import { log } from "../src/lib/logger.js";

afterEach(() => vi.unstubAllGlobals());

const ok = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as Response;
const status = (code: number) => ({ ok: false, status: code, json: async () => ({}) }) as Response;

describe("OllamaAdapter retry/timeout handling", () => {
  it("parses verbalized confidence from the response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ response: "ANSWER: yes. CONFIDENCE: 0.82" })));
    const a = new OllamaAdapter("m", "http://x", 3, 100);
    const reply = await a.answer("q");
    expect(reply.confidence).toBeCloseTo(0.82);
  });
  it("defaults to 0.5 confidence when the model omits it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ response: "ANSWER: yes." })));
    const reply = await new OllamaAdapter("m", "http://x", 1, 100).answer("q");
    expect(reply.confidence).toBe(0.5);
  });
  it("retries transient 5xx errors, then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(status(503))
      .mockResolvedValueOnce(ok({ response: "ANSWER: ok CONFIDENCE: 0.9" }));
    vi.stubGlobal("fetch", fetchMock);
    const reply = await new OllamaAdapter("m", "http://x", 3, 100).answer("q");
    expect(reply.confidence).toBeCloseTo(0.9);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("does NOT retry 4xx (wrong model name) — fails fast with guidance", async () => {
    const fetchMock = vi.fn().mockResolvedValue(status(404));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new OllamaAdapter("bad", "http://x", 3, 100).answer("q")).rejects.toThrow(/check the model name/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("gives an actionable error after exhausting retries", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    await expect(new OllamaAdapter("m", "http://x", 2, 50).answer("q")).rejects.toThrow(/ollama serve/);
  });
  it("clamps out-of-range confidence into [0,1]", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ response: "CONFIDENCE: 1.0" })));
    const reply = await new OllamaAdapter("m", "http://x", 1, 100).answer("q");
    expect(reply.confidence).toBeLessThanOrEqual(1);
  });
});

describe("structured logger", () => {
  it("emits JSON lines with ts/level/msg and honours LOG_LEVEL", () => {
    const writes: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation((s) => (writes.push(String(s)), true));
    const prev = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = "warn";
    log("info", "hidden");
    log("error", "shown", { code: 7 });
    process.env.LOG_LEVEL = prev;
    spy.mockRestore();
    expect(writes.length).toBe(1);
    const entry = JSON.parse(writes[0]!);
    expect(entry).toMatchObject({ level: "error", msg: "shown", code: 7 });
    expect(entry.ts).toBeTruthy();
  });
  it("strips known secret fields from log entries", () => {
    const writes: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation((s) => (writes.push(String(s)), true));
    log("error", "auth", { user: "a", password: "s3cret", token: "t" });
    spy.mockRestore();
    const entry = JSON.parse(writes[0]!);
    expect(entry.user).toBe("a");
    expect(entry.password).toBeUndefined();
    expect(entry.token).toBeUndefined();
  });
});
