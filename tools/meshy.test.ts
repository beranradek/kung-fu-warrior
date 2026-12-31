import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BASE_URL,
  EXIT_NO_KEY,
  loadState,
  nextStep,
  parseRetryAfter,
  planCharacter,
  runCli,
  saveState,
  type Deps,
  type FetchLike,
  type JsonObject,
  type TasksState,
} from "./meshy.ts";

interface Call {
  method: string;
  url: string;
  body?: JsonObject;
  auth: string | null;
}

interface Harness {
  deps: Deps;
  calls: Call[];
  logs: string[];
  sleeps: number[];
}

const KEY = "msy_test_secret";
const CREATE_IDS: Record<string, string> = {
  "/text-to-3d": "model-1",
  "/image-to-3d": "model-1",
  "/rigging/check": "check-1",
  "/rigging": "rig-1",
  "/animations": "anim-1",
};
const OUTPUTS: Record<string, JsonObject> = {
  "model-1": { model_urls: { glb: "https://files.test/model.glb" } },
  "check-1": { riggable: true },
  "rig-1": { rigged_character_glb_url: "https://files.test/rig.glb" },
  "anim-1": { animation_glb_url: "https://files.test/anim.glb" },
};

function jsonResponse(status: number, body: JsonObject, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

/** Fake Meshy: each task is IN_PROGRESS on the first poll and SUCCEEDED on the second poll. */
function fakeMeshy(calls: Call[], failPost?: string, outputs: Record<string, JsonObject> = OUTPUTS): FetchLike {
  const polls = new Map<string, number>();
  return async (url, init) => {
    const method = init?.method ?? "GET";
    const call: Call = { method, url, auth: new Headers(init?.headers).get("authorization") };
    if (typeof init?.body === "string") call.body = JSON.parse(init.body) as JsonObject;
    calls.push(call);
    if (url.startsWith("https://files.test/")) return new Response(`GLB:${url}`);
    const path = url.slice(BASE_URL.length);
    if (method === "POST") {
      if (path === failPost) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      return jsonResponse(202, { id: CREATE_IDS[path] ?? "unknown", status: "PENDING" }, { "Retry-After": "7" });
    }
    if (path === "/balance") return jsonResponse(200, { balance: 1000 });
    const id = path.replace("/tasks/", "");
    const count = (polls.get(id) ?? 0) + 1;
    polls.set(id, count);
    if (count === 1) return jsonResponse(200, { id, status: "IN_PROGRESS", progress: 50 }, { "Retry-After": "3" });
    return jsonResponse(200, { id, status: "SUCCEEDED", progress: 100, output: outputs[id] ?? {} });
  };
}

interface HarnessOptions {
  env?: Record<string, string | undefined>;
  failPost?: string;
  outputs?: Record<string, JsonObject>;
}

function harness(outRoot: string, options: HarnessOptions = {}): Harness {
  const calls: Call[] = [];
  const logs: string[] = [];
  const sleeps: number[] = [];
  const deps: Deps = {
    fetch: fakeMeshy(calls, options.failPost, options.outputs),
    env: options.env ?? { MESHY_API_KEY: KEY },
    outRoot,
    log: (line) => logs.push(line),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    now: () => 0,
  };
  return { deps, calls, logs, sleeps };
}

function summary(calls: Call[]): string[] {
  return calls.map((call) => `${call.method} ${call.url.replace(BASE_URL, "")}`);
}

function posts(calls: Call[]): Call[] {
  return calls.filter((call) => call.method === "POST");
}

const PROP_ARGS = ["prop", "--name", "katana", "--prompt", "katana sword, stylized game prop"];
const CHARACTER_ARGS = ["character", "--name", "ninja", "--prompt", "full body ninja, A-pose", "--clips", "0,689", "--check"];

let outRoot = "";

beforeEach(() => {
  outRoot = mkdtempSync(join(tmpdir(), "meshy-test-"));
});

afterEach(() => {
  rmSync(outRoot, { recursive: true, force: true });
});

describe("planCharacter", () => {
  it("gives the steps and the credit estimate of the default sequence", () => {
    const plan = planCharacter({ name: "ninja", prompt: "ninja", check: true });
    expect(plan.steps.map((step) => `${step.endpoint}:${step.credits}`)).toEqual([
      "/text-to-3d:15",
      "/rigging/check:1",
      "/rigging:5",
      "/animations:30",
    ]);
    expect(plan.credits).toBe(51);
  });

  it("uses image-to-3d for an image and skips the check by default", () => {
    const plan = planCharacter({ name: "ninja", image: "https://example.com/a.png", clips: [0] });
    expect(plan.steps.map((step) => step.endpoint)).toEqual(["/image-to-3d", "/rigging", "/animations"]);
    expect(plan.steps[0]?.body.image_url).toBe("https://example.com/a.png");
    expect(plan.credits).toBe(23);
  });

  it("rejects bad input", () => {
    expect(() => planCharacter({ name: "ninja" })).toThrow(/exactly one/);
    expect(() => planCharacter({ name: "ninja", prompt: "x", image: "a.png" })).toThrow(/exactly one/);
    expect(() => planCharacter({ name: "../x", prompt: "x" })).toThrow(/slug/);
    expect(() => planCharacter({ name: "ninja", prompt: "x", clips: [1, 1] })).toThrow(/repeated/);
    expect(() => planCharacter({ name: "ninja", prompt: "x", clips: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] })).toThrow(/max 10/);
  });
});

describe("nextStep", () => {
  const base: TasksState = {
    version: 1,
    name: "ninja",
    input: { prompt: "x", height: 1.8, polycount: 15000, clips: [0], check: false },
    steps: {},
  };

  it("walks create - poll - download - done", () => {
    expect(nextStep(base)).toEqual({ kind: "create", step: "model" });
    expect(nextStep({ ...base, steps: { model: { id: "m", status: "PENDING" } } })).toEqual({ kind: "poll", step: "model" });
    const modelDone = { model: { id: "m", status: "SUCCEEDED" } };
    expect(nextStep({ ...base, steps: modelDone })).toEqual({ kind: "create", step: "rig" });
    const rigDone = { ...modelDone, rig: { id: "r", status: "SUCCEEDED" } };
    expect(nextStep({ ...base, steps: rigDone })).toEqual({ kind: "download", step: "rig" });
    const rigSaved = { ...modelDone, rig: { id: "r", status: "SUCCEEDED", file: "rig.glb" } };
    expect(nextStep({ ...base, steps: rigSaved })).toEqual({ kind: "create", step: "anim" });
    const all = { ...rigSaved, anim: { id: "a", status: "SUCCEEDED", file: "anim.glb" } };
    expect(nextStep({ ...base, steps: all })).toEqual({ kind: "done" });
  });

  it("never gives a create for a failed step or for a create with an unknown result", () => {
    expect(nextStep({ ...base, steps: { model: { id: "m", status: "FAILED" } } })).toEqual({ kind: "failed", step: "model" });
    expect(nextStep({ ...base, steps: { model: { id: null, status: "CREATING" } } })).toEqual({ kind: "blocked", step: "model" });
  });
});

describe("parseRetryAfter", () => {
  it("uses 5 s when the header is absent or bad", () => {
    expect(parseRetryAfter(null)).toBe(5);
    expect(parseRetryAfter("abc")).toBe(5);
    expect(parseRetryAfter("7")).toBe(7);
  });
});

describe("cli", () => {
  it("reports a missing key with exit code 2 and makes no call", async () => {
    const h = harness(outRoot, { env: {} });
    const result = await runCli(["balance"], h.deps);
    expect(result.exitCode).toBe(EXIT_NO_KEY);
    expect(String(result.json.error)).toMatch(/MESHY_API_KEY is not set/);
    expect(h.calls).toEqual([]);
  });

  it("stops a paid run with exit code 2 when the key is absent", async () => {
    const h = harness(outRoot, { env: {} });
    const result = await runCli([...CHARACTER_ARGS, "--yes"], h.deps);
    expect(result.exitCode).toBe(EXIT_NO_KEY);
    expect(h.calls).toEqual([]);
    expect(existsSync(join(outRoot, "ninja"))).toBe(false);
  });

  it("sends the key as a bearer token and never logs it", async () => {
    const h = harness(outRoot);
    const result = await runCli(["balance"], h.deps);
    expect(result).toEqual({ exitCode: 0, json: { balance: 1000 } });
    expect(h.calls[0]?.auth).toBe(`Bearer ${KEY}`);
    expect(h.logs.join("\n")).not.toContain(KEY);
  });

  it("dry run without --yes makes no call and writes no file, also without a key", async () => {
    const h = harness(outRoot, { env: {} });
    const result = await runCli(CHARACTER_ARGS, h.deps);
    expect(result.exitCode).toBe(0);
    expect(result.json.dryRun).toBe(true);
    expect(result.json.estimateCredits).toBe(27);
    expect(h.calls).toEqual([]);
    expect(existsSync(join(outRoot, "ninja"))).toBe(false);
    expect(h.logs.join("\n")).toMatch(/27 credits/);
  });

  it("full sequence calls the endpoints in order with the right bodies", async () => {
    const h = harness(outRoot);
    const result = await runCli([...CHARACTER_ARGS, "--height", "1.7", "--polycount", "12000", "--yes"], h.deps);
    expect(result.exitCode).toBe(0);
    expect(summary(h.calls)).toEqual([
      "POST /text-to-3d",
      "GET /tasks/model-1",
      "GET /tasks/model-1",
      "POST /rigging/check",
      "GET /tasks/check-1",
      "GET /tasks/check-1",
      "POST /rigging",
      "GET /tasks/rig-1",
      "GET /tasks/rig-1",
      "GET https://files.test/rig.glb",
      "POST /animations",
      "GET /tasks/anim-1",
      "GET /tasks/anim-1",
      "GET https://files.test/anim.glb",
    ]);
    expect(posts(h.calls).map((call) => call.body)).toEqual([
      {
        prompt: "full body ninja, A-pose",
        ai_model: "meshy-t2.5",
        texture_model: "meshy-n1",
        pose_mode: "a-pose",
        target_polycount: 12000,
        target_formats: ["glb"],
      },
      { input_task_id: "model-1" },
      { input_task_id: "model-1", height_meters: 1.7, skeleton_template: "mixamo" },
      { rig_task_id: "rig-1", action_ids: [0, 689] },
    ]);
    expect(h.sleeps).toEqual([3000, 3000, 3000, 3000]);
    expect(h.logs[0]).toMatch(/Credit estimate: 27 credits/);
    expect(h.logs.join("\n")).not.toContain(KEY);
  });

  it("downloads the GLB files without the key and stores the task ids", async () => {
    const h = harness(outRoot);
    const result = await runCli([...CHARACTER_ARGS, "--yes"], h.deps);
    const dir = join(outRoot, "ninja");
    expect(readFileSync(join(dir, "rig.glb"), "utf8")).toBe("GLB:https://files.test/rig.glb");
    expect(readFileSync(join(dir, "anim.glb"), "utf8")).toBe("GLB:https://files.test/anim.glb");
    expect(h.calls.filter((call) => call.url.startsWith("https://files.test/")).map((call) => call.auth)).toEqual([null, null]);
    expect(result.json.tasks).toEqual({ model: "model-1", check: "check-1", rig: "rig-1", anim: "anim-1" });
    expect(result.json.files).toEqual([join(dir, "rig.glb"), join(dir, "anim.glb")]);
    const state = loadState(outRoot, "ninja");
    expect(state.steps.anim).toMatchObject({ id: "anim-1", status: "SUCCEEDED", file: "anim.glb" });
  });

  it("refuses a second character run for the same name", async () => {
    const h = harness(outRoot);
    await runCli([...CHARACTER_ARGS, "--yes"], h.deps);
    const before = h.calls.length;
    const result = await runCli([...CHARACTER_ARGS, "--yes"], h.deps);
    expect(result.exitCode).toBe(1);
    expect(String(result.json.error)).toMatch(/resume/);
    expect(h.calls.length).toBe(before);
  });

  it("resume skips the steps already done", async () => {
    const state: TasksState = {
      version: 1,
      name: "ninja",
      input: { prompt: "x", height: 1.8, polycount: 15000, clips: [0, 689], check: false },
      steps: { model: { id: "model-1", status: "SUCCEEDED" }, rig: { id: "rig-1", status: "IN_PROGRESS" } },
    };
    saveState(outRoot, state);

    const dry = harness(outRoot);
    const dryResult = await runCli(["resume", "--name", "ninja"], dry.deps);
    expect(dryResult.json).toMatchObject({ dryRun: true, estimateCredits: 6 });
    expect(dry.calls).toEqual([]);

    const h = harness(outRoot);
    const result = await runCli(["resume", "--name", "ninja", "--yes"], h.deps);
    expect(result.exitCode).toBe(0);
    expect(summary(h.calls)).toEqual([
      "GET /tasks/rig-1",
      "GET /tasks/rig-1",
      "GET https://files.test/rig.glb",
      "POST /animations",
      "GET /tasks/anim-1",
      "GET /tasks/anim-1",
      "GET https://files.test/anim.glb",
    ]);

    const again = harness(outRoot);
    const done = await runCli(["resume", "--name", "ninja"], again.deps);
    expect(done.exitCode).toBe(0);
    expect(again.calls).toEqual([]);
  });

  it("does not repeat a create call after a timeout, also on resume", async () => {
    const h = harness(outRoot, { failPost: "/rigging" });
    const result = await runCli([...CHARACTER_ARGS, "--yes"], h.deps);
    expect(result.exitCode).toBe(1);
    expect(String(result.json.error)).toMatch(/GET \/tasks\?type=/);
    expect(posts(h.calls).filter((call) => call.url.endsWith("/rigging")).length).toBe(1);
    expect(loadState(outRoot, "ninja").steps.rig).toEqual({ id: null, status: "CREATING" });

    const retry = harness(outRoot);
    const resumed = await runCli(["resume", "--name", "ninja", "--yes"], retry.deps);
    expect(resumed.exitCode).toBe(1);
    expect(String(resumed.json.error)).toMatch(/GET \/tasks\?type=/);
    expect(retry.calls).toEqual([]);
  });
});

describe("task limit", () => {
  it("sends a create call again when the plan allows no more tasks (429): the refused call cost nothing", async () => {
    const outRoot = mkdtempSync(join(tmpdir(), "meshy-limit-"));
    try {
      const calls: Call[] = [];
      const sleeps: number[] = [];
      const inner = fakeMeshy(calls);
      let refused = 0;
      const deps: Deps = {
        fetch: async (url, init) => (init?.method === "POST" && refused++ < 2
          ? jsonResponse(429, { code: "pending_task_limit_reached", message: "NoMorePendingTasks" }) : inner(url, init)),
        env: { MESHY_API_KEY: KEY }, outRoot, log: () => undefined, sleep: async (ms) => void sleeps.push(ms), now: () => 0,
      };
      const result = await runCli(["prop", "--name", "pot", "--prompt", "a pot", "--no-pbr", "--yes"], deps);
      expect(result.exitCode).toBe(0);
      expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
      expect(sleeps.slice(0, 2)).toEqual([15_000, 15_000]);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
});

describe("prop", () => {
  const propDir = (): string => join(outRoot, "props", "katana");

  it("dry run without --yes makes no call and writes no file, also without a key", async () => {
    const h = harness(outRoot, { env: {} });
    const result = await runCli(PROP_ARGS, h.deps);
    expect(result.exitCode).toBe(0);
    expect(result.json).toMatchObject({ dryRun: true, name: "props/katana", estimateCredits: 15 });
    expect(result.json.plan).toEqual([
      {
        step: "model",
        method: "POST",
        endpoint: "/text-to-3d",
        credits: 15,
        body: {
          prompt: "katana sword, stylized game prop",
          ai_model: "meshy-t2.5",
          texture_model: "meshy-7",
          enable_pbr: true,
          target_polycount: 8000,
          target_formats: ["glb"],
        },
      },
    ]);
    expect(h.calls).toEqual([]);
    expect(existsSync(join(outRoot, "props"))).toBe(false);
  });

  it("--yes sends one create call without pose_mode, polls and downloads the model GLB", async () => {
    const h = harness(outRoot);
    const result = await runCli([...PROP_ARGS, "--polycount", "5000", "--no-pbr", "--yes"], h.deps);
    expect(result.exitCode).toBe(0);
    expect(summary(h.calls)).toEqual([
      "POST /text-to-3d",
      "GET /tasks/model-1",
      "GET /tasks/model-1",
      "GET https://files.test/model.glb",
    ]);
    const body = posts(h.calls)[0]?.body;
    expect(body).toEqual({
      prompt: "katana sword, stylized game prop",
      ai_model: "meshy-t2.5",
      texture_model: "meshy-n1",
      enable_pbr: false,
      target_polycount: 5000,
      target_formats: ["glb"],
    });
    expect(body).not.toHaveProperty("pose_mode");
    expect(readFileSync(join(propDir(), "model.glb"), "utf8")).toBe("GLB:https://files.test/model.glb");
    expect(h.calls.at(-1)?.auth).toBeNull();
    expect(result.json).toMatchObject({
      name: "props/katana",
      dir: propDir(),
      estimateCredits: 15,
      tasks: { model: "model-1" },
      files: [join(propDir(), "model.glb")],
    });
    expect(loadState(outRoot, "props/katana").steps.model).toMatchObject({ id: "model-1", status: "SUCCEEDED", file: "model.glb" });
    expect(h.logs.join("\n")).not.toContain(KEY);
  });

  it("resume continues an interrupted prop task and does not POST again", async () => {
    const state: TasksState = {
      version: 1,
      name: "props/katana",
      input: { kind: "prop", pbr: true, prompt: "x", height: 1, polycount: 8000, clips: [], check: false },
      steps: { model: { id: "model-1", status: "IN_PROGRESS" } },
    };
    saveState(outRoot, state);
    const h = harness(outRoot);
    const result = await runCli(["resume", "--name", "props/katana"], h.deps);
    expect(result.exitCode).toBe(0);
    expect(summary(h.calls)).toEqual(["GET /tasks/model-1", "GET /tasks/model-1", "GET https://files.test/model.glb"]);
    expect(existsSync(join(propDir(), "model.glb"))).toBe(true);

    const second = await runCli([...PROP_ARGS, "--yes"], h.deps);
    expect(second.exitCode).toBe(1);
    expect(String(second.json.error)).toMatch(/resume --name props\/katana/);
    expect(posts(h.calls)).toEqual([]);
  });

  it("does not repeat the create call after a timeout, also on resume", async () => {
    const h = harness(outRoot, { failPost: "/text-to-3d" });
    const result = await runCli([...PROP_ARGS, "--yes"], h.deps);
    expect(result.exitCode).toBe(1);
    expect(posts(h.calls).length).toBe(1);
    expect(loadState(outRoot, "props/katana").steps.model).toEqual({ id: null, status: "CREATING" });

    const retry = harness(outRoot);
    const resumed = await runCli(["resume", "--name", "props/katana", "--yes"], retry.deps);
    expect(resumed.exitCode).toBe(1);
    expect(retry.calls).toEqual([]);
  });

  it("gives a clear error when the task output has no model_urls.glb", async () => {
    const h = harness(outRoot, { outputs: { "model-1": { thumbnail_url: "https://files.test/t.png" } } });
    const result = await runCli([...PROP_ARGS, "--yes"], h.deps);
    expect(result.exitCode).toBe(1);
    expect(String(result.json.error)).toMatch(/model-1 .*has no output\.model_urls\.glb/);
    expect(posts(h.calls).length).toBe(1);
    expect(existsSync(join(propDir(), "model.glb"))).toBe(false);
  });

  it("rejects bad input and makes no call", async () => {
    const h = harness(outRoot);
    expect(String((await runCli(["prop", "--name", "katana", "--yes"], h.deps)).json.error)).toMatch(/--prompt is required/);
    expect(String((await runCli(["prop", "--name", "a/b", "--prompt", "x", "--yes"], h.deps)).json.error)).toMatch(/slug/);
    expect(h.calls).toEqual([]);
  });
});
