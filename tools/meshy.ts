// Meshy REST API v2 CLI. Run: node tools/meshy.ts <command>   (Node 24, no dependencies)
// API reference: docs/research/02-characters-rigging-animation.md, sections 1.1-1.6.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";

export const BASE_URL = "https://api.meshy.ai/openapi/v2";
export const DEFAULT_CLIPS: readonly number[] = [0, 689, 14, 92, 97, 207, 178, 177, 183, 187];
export const PROP_DIR = "props";
export const DEFAULT_PROP_POLYCOUNT = 8000;
export const CREDITS = { model: 15, check: 1, rig: 5, clip: 3 } as const;
export const EXIT_ERROR = 1;
export const EXIT_NO_KEY = 2;

const DEFAULT_RETRY_AFTER_S = 5;
const MAX_RETRY_AFTER_S = 60;
const API_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 600_000;
/** The plan allows a small number of tasks at the same time (HTTP 429). A refused create call costs nothing, so it is sent again. */
const TASK_LIMIT_WAIT_S = 15;
const MAX_CLIPS = 10;
const MAX_PROMPT_CHARS = 800;
const FINAL_STATUSES: readonly string[] = ["SUCCEEDED", "FAILED", "CANCELED"];
const STEP_ORDER = ["model", "check", "rig", "anim"] as const;
/** "field" is a dot path in the task output. */
const DOWNLOADS: Partial<Record<StepName, DownloadTarget>> = {
  rig: { field: "rigged_character_glb_url", file: "rig.glb" },
  anim: { field: "animation_glb_url", file: "anim.glb" },
};
const PROP_MODEL_DOWNLOAD: DownloadTarget = { field: "model_urls.glb", file: "model.glb" };
const IMAGE_MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

// ---------- types ----------

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };
export type StepName = (typeof STEP_ORDER)[number];
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

interface DownloadTarget {
  field: string;
  file: string;
}

export interface CharacterInput {
  /** "prop" = static model: model step only, no pose, model GLB is downloaded. Absent = character. */
  kind?: "prop";
  /** Props only: value of enable_pbr. */
  pbr?: boolean;
  prompt?: string;
  /** Local file path or http(s) URL. */
  image?: string;
  height: number;
  polycount: number;
  clips: number[];
  check: boolean;
}

export interface CharacterOpts extends Partial<CharacterInput> {
  name: string;
}

export interface PropOpts {
  name: string;
  prompt?: string;
  polycount?: number;
  pbr?: boolean;
}

export interface StepState {
  /** null = a create call was sent and its result is unknown. No new create is allowed for this step. */
  id: string | null;
  status: string;
  output?: Json;
  error?: Json;
  file?: string;
}

export interface TasksState {
  version: 1;
  name: string;
  input: CharacterInput;
  steps: Partial<Record<StepName, StepState>>;
}

export interface PlanStep {
  step: StepName;
  method: "POST";
  endpoint: string;
  credits: number;
  body: JsonObject;
}

export interface Plan {
  name: string;
  steps: PlanStep[];
  credits: number;
}

export type Action =
  | { kind: "create" | "poll" | "download"; step: StepName }
  | { kind: "blocked" | "failed"; step: StepName }
  | { kind: "done" };

export interface MeshyTask extends JsonObject {
  id: string;
  status: string;
}

export interface Api {
  balance(): Promise<Json>;
  library(query: { search?: string; category?: string }): Promise<Json>;
  getTask(id: string): Promise<{ task: MeshyTask; retryAfterS: number }>;
  create(endpoint: string, body: JsonObject): Promise<MeshyTask>;
}

export interface Deps {
  fetch: FetchLike;
  env: Record<string, string | undefined>;
  /** Directory that holds one sub-directory per character. */
  outRoot: string;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export interface CliResult {
  exitCode: number;
  json: JsonObject;
}

// ---------- errors ----------

export class CliError extends Error {
  exitCode: number;
  constructor(message: string, exitCode: number = EXIT_ERROR) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
  }
}

export class MeshyHttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(`Meshy API error ${status}${code ? ` (${code})` : ""}: ${message}`);
    this.name = "MeshyHttpError";
    this.status = status;
    this.code = code;
  }
}

/** The create call was sent, but the result is unknown (timeout, network error, 5xx). Credits may be spent. */
export class CreateUnknownError extends CliError {
  constructor(step: StepName, endpoint: string, cause: string) {
    super(
      `Create call POST ${endpoint} (step "${step}") has an unknown result: ${cause}. It was NOT sent again, because each create ` +
        `costs credits. Find the task with GET /tasks?type=<type> (compare created time and input). Then put its id into ` +
        `steps.${step}.id in tasks.json and run "resume". If no task exists, delete steps.${step} from tasks.json and run "resume".`,
    );
    this.name = "CreateUnknownError";
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ---------- pure logic ----------

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUrl(value: string): boolean {
  return /^(https?:\/\/|data:)/i.test(value);
}

export function parseClips(text: string): number[] {
  return text
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => {
      if (!/^\d+$/.test(part)) throw new CliError(`--clips: "${part}" is not an action id (non-negative integer)`);
      return Number(part);
    });
}

function validateInput(name: string, input: CharacterInput): void {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) throw new CliError("--name must be a slug: a-z, 0-9, '-', '_'");
  if ((input.prompt === undefined) === (input.image === undefined)) throw new CliError("Give exactly one of --prompt and --image");
  if (input.prompt !== undefined && (input.prompt.trim() === "" || input.prompt.length > MAX_PROMPT_CHARS)) {
    throw new CliError(`--prompt must have 1-${MAX_PROMPT_CHARS} characters`);
  }
  if (!(input.height > 0)) throw new CliError("--height must be a positive number (metres)");
  if (!Number.isInteger(input.polycount) || input.polycount < 100 || input.polycount > 30_000) {
    throw new CliError("--polycount must be an integer 100-30000 (meshy-t2.5)");
  }
  if (input.clips.length > MAX_CLIPS) throw new CliError(`--clips: max ${MAX_CLIPS} clips in one animation task`);
  if (new Set(input.clips).size !== input.clips.length) throw new CliError("--clips: no repeated action ids");
}

export function normalizeInput(opts: CharacterOpts): CharacterInput {
  const input: CharacterInput = {
    height: opts.height ?? 1.8,
    polycount: opts.polycount ?? 15_000,
    clips: [...(opts.clips ?? DEFAULT_CLIPS)],
    check: opts.check ?? false,
  };
  if (opts.prompt !== undefined) input.prompt = opts.prompt;
  if (opts.image !== undefined) input.image = opts.image;
  validateInput(opts.name, input);
  return input;
}

/** Input of a static prop. It uses the character state format with the model step only. */
export function normalizeProp(opts: PropOpts): CharacterInput {
  if (opts.prompt === undefined) throw new CliError("--prompt is required");
  const input: CharacterInput = {
    kind: "prop",
    pbr: opts.pbr ?? true,
    prompt: opts.prompt,
    height: 1,
    polycount: opts.polycount ?? DEFAULT_PROP_POLYCOUNT,
    clips: [],
    check: false,
  };
  validateInput(opts.name, input);
  return input;
}

/** Name of a prop in tasks.json and in "resume --name". It is also the directory below the output root. */
export function propStateName(name: string): string {
  return `${PROP_DIR}/${name}`;
}

export function stepsFor(input: CharacterInput): StepName[] {
  if (input.kind === "prop") return ["model"];
  return STEP_ORDER.filter((step) => (step === "check" ? input.check : step === "anim" ? input.clips.length > 0 : true));
}

export function stepEndpoint(step: StepName, input: CharacterInput): string {
  if (step === "model") return input.image !== undefined ? "/image-to-3d" : "/text-to-3d";
  if (step === "check") return "/rigging/check";
  return step === "rig" ? "/rigging" : "/animations";
}

export function stepCredits(step: StepName, input: CharacterInput): number {
  return step === "anim" ? CREDITS.clip * input.clips.length : CREDITS[step];
}

/** Default image resolver for plans: no file read, a placeholder for local files. */
function imagePlaceholder(image: string): string {
  return isUrl(image) ? image : `<data URI of ${image}>`;
}

export function imageToDataUri(image: string): string {
  if (isUrl(image)) return image;
  const mime = IMAGE_MIME[extname(image).toLowerCase()];
  if (mime === undefined) throw new CliError(`--image: file type not supported (${Object.keys(IMAGE_MIME).join(", ")}): ${image}`);
  if (!existsSync(image)) throw new CliError(`--image: file not found: ${image}`);
  return `data:${mime};base64,${readFileSync(image).toString("base64")}`;
}

function modelBody(input: CharacterInput, resolveImage: (image: string) => string): JsonObject {
  const source: JsonObject = input.image !== undefined ? { image_url: resolveImage(input.image) } : { prompt: input.prompt ?? "" };
  const body: JsonObject = { ...source, ai_model: "meshy-t2.5", texture_model: "meshy-n1" };
  if (input.kind === "prop") {
    body.enable_pbr = input.pbr ?? true;
    // meshy-n1 makes colour textures only; it refuses `enable_pbr`.
    if (body.enable_pbr) body.texture_model = "meshy-7";
  } else body.pose_mode = "a-pose";
  body.target_polycount = input.polycount;
  body.target_formats = ["glb"];
  return body;
}

function downloadTarget(step: StepName, input: CharacterInput): DownloadTarget | undefined {
  return input.kind === "prop" && step === "model" ? PROP_MODEL_DOWNLOAD : DOWNLOADS[step];
}

/** Request body of the create call of a step. Task ids not known yet are shown as placeholders. */
export function stepBody(
  step: StepName,
  input: CharacterInput,
  ids: Partial<Record<StepName, string>> = {},
  resolveImage: (image: string) => string = imagePlaceholder,
): JsonObject {
  const modelId = ids.model ?? "<model task id>";
  if (step === "model") return modelBody(input, resolveImage);
  if (step === "check") return { input_task_id: modelId };
  if (step === "rig") return { input_task_id: modelId, height_meters: input.height, skeleton_template: "mixamo" };
  return { rig_task_id: ids.rig ?? "<rig task id>", action_ids: [...input.clips] };
}

function buildPlan(name: string, input: CharacterInput, done: Partial<Record<StepName, StepState>>): Plan {
  const ids = stepIds(done);
  const steps = stepsFor(input)
    .filter((step) => done[step] === undefined)
    .map((step): PlanStep => {
      const body = stepBody(step, input, ids);
      return { step, method: "POST", endpoint: stepEndpoint(step, input), credits: stepCredits(step, input), body };
    });
  return { name, steps, credits: steps.reduce((sum, step) => sum + step.credits, 0) };
}

/** Paid steps and credit estimate of a new character sequence. Makes no call. */
export function planCharacter(opts: CharacterOpts): Plan {
  return buildPlan(opts.name, normalizeInput(opts), {});
}

/** Paid step and credit estimate of a new static prop. Makes no call. */
export function planProp(opts: PropOpts): Plan {
  return buildPlan(propStateName(opts.name), normalizeProp(opts), {});
}

/** Paid steps that are still open in a stored sequence. */
export function planRemaining(state: TasksState): Plan {
  return buildPlan(state.name, state.input, state.steps);
}

function stepIds(steps: Partial<Record<StepName, StepState>>): Partial<Record<StepName, string>> {
  const ids: Partial<Record<StepName, string>> = {};
  for (const step of STEP_ORDER) {
    const id = steps[step]?.id;
    if (typeof id === "string") ids[step] = id;
  }
  return ids;
}

/** Next action of a sequence. A step with a stored entry never gets a "create" action again. */
export function nextStep(state: TasksState): Action {
  for (const step of stepsFor(state.input)) {
    const current = state.steps[step];
    if (current === undefined) return { kind: "create", step };
    if (current.id === null) return { kind: "blocked", step };
    if (!FINAL_STATUSES.includes(current.status)) return { kind: "poll", step };
    if (current.status !== "SUCCEEDED") return { kind: "failed", step };
    if (downloadTarget(step, state.input) !== undefined && current.file === undefined) return { kind: "download", step };
  }
  return { kind: "done" };
}

export function parseRetryAfter(header: string | null): number {
  const seconds = Number(header);
  if (header === null || header.trim() === "" || !Number.isFinite(seconds) || seconds <= 0) return DEFAULT_RETRY_AFTER_S;
  return Math.min(seconds, MAX_RETRY_AFTER_S);
}

export function requireKey(env: Record<string, string | undefined>): string {
  const key = env.MESHY_API_KEY?.trim();
  if (!key) {
    throw new CliError("MESHY_API_KEY is not set. Make a key at meshy.ai/developers/keys and export it (API needs Pro plan).", EXIT_NO_KEY);
  }
  return key;
}

// ---------- API ----------

function toTask(value: Json): MeshyTask {
  if (!isRecord(value) || typeof value.id !== "string" || value.id === "") {
    throw new CliError(`Meshy response has no task id: ${JSON.stringify(value).slice(0, 300)}`);
  }
  return { ...value, id: value.id, status: typeof value.status === "string" ? value.status : "PENDING" };
}

async function readJson(res: Response): Promise<Json> {
  const text = await res.text();
  try {
    return JSON.parse(text) as Json;
  } catch {
    return text;
  }
}

function httpError(status: number, body: Json): MeshyHttpError {
  const record = isRecord(body) ? body : {};
  const code = typeof record.code === "string" ? record.code : "";
  const message = typeof record.message === "string" ? record.message : JSON.stringify(body).slice(0, 300);
  return new MeshyHttpError(status, code, message);
}

export function createApi(fetchFn: FetchLike, apiKey: string, baseUrl: string = BASE_URL): Api {
  async function request(method: "GET" | "POST", path: string, body?: JsonObject): Promise<{ data: Json; res: Response }> {
    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(API_TIMEOUT_MS) };
    if (body !== undefined) init.body = JSON.stringify(body);
    const res = await fetchFn(`${baseUrl}${path}`, init);
    const data = await readJson(res);
    if (!res.ok) throw httpError(res.status, data);
    return { data, res };
  }

  return {
    balance: async () => (await request("GET", "/balance")).data,
    library: async (query) => {
      const params = new URLSearchParams();
      if (query.search) params.set("search", query.search);
      if (query.category) params.set("category", query.category);
      const suffix = params.size > 0 ? `?${params.toString()}` : "";
      return (await request("GET", `/animations/library${suffix}`)).data;
    },
    getTask: async (id) => {
      const { data, res } = await request("GET", `/tasks/${encodeURIComponent(id)}`);
      return { task: toTask(data), retryAfterS: parseRetryAfter(res.headers.get("retry-after")) };
    },
    create: async (endpoint, body) => toTask((await request("POST", endpoint, body)).data),
  };
}

// ---------- tasks.json ----------

export function characterDir(outRoot: string, name: string): string {
  return join(outRoot, name);
}

function tasksPath(outRoot: string, name: string): string {
  return join(characterDir(outRoot, name), "tasks.json");
}

export function saveState(outRoot: string, state: TasksState): void {
  mkdirSync(characterDir(outRoot, state.name), { recursive: true });
  writeFileSync(tasksPath(outRoot, state.name), `${JSON.stringify(state, null, 2)}\n`);
}

export function loadState(outRoot: string, name: string): TasksState {
  const path = tasksPath(outRoot, name);
  if (!existsSync(path)) throw new CliError(`No sequence to resume: ${path} not found`);
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed) || parsed.name !== name || !isRecord(parsed.input) || !isRecord(parsed.steps)) {
    throw new CliError(`${path} is not a valid tasks file for "${name}"`);
  }
  return parsed as unknown as TasksState;
}

// ---------- sequence ----------

interface RunContext {
  api: Api;
  deps: Deps;
  state: TasksState;
  deadline: number;
}

function requireStep(state: TasksState, step: StepName): StepState & { id: string } {
  const current = state.steps[step];
  if (current === undefined || current.id === null) throw new CliError(`Step "${step}" has no task id in tasks.json`);
  return current as StepState & { id: string };
}

/** Sends the one create call of a step. The marker and the id are written to tasks.json before any other work. */
async function createStep(ctx: RunContext, step: StepName): Promise<void> {
  const { api, deps, state } = ctx;
  const endpoint = stepEndpoint(step, state.input);
  const body = stepBody(step, state.input, stepIds(state.steps), imageToDataUri);
  state.steps[step] = { id: null, status: "CREATING" };
  saveState(deps.outRoot, state);
  deps.log(`[${step}] POST ${endpoint} (${stepCredits(step, state.input)} credits)`);
  try {
    const task = await api.create(endpoint, body);
    state.steps[step] = { id: task.id, status: task.status };
  } catch (err) {
    if (!(err instanceof MeshyHttpError) || err.status >= 500) throw new CreateUnknownError(step, endpoint, errorMessage(err));
    delete state.steps[step];
    if (err.status !== 429 || deps.now() + TASK_LIMIT_WAIT_S * 1000 > ctx.deadline) throw err;
    deps.log(`[${step}] too many tasks run now, will try again in ${TASK_LIMIT_WAIT_S} s`);
  } finally {
    saveState(deps.outRoot, state);
  }
  const id = state.steps[step]?.id;
  if (id) deps.log(`[${step}] task ${id} stored in tasks.json`);
  else await deps.sleep(TASK_LIMIT_WAIT_S * 1000);
}

function isTransient(err: unknown): boolean {
  return !(err instanceof CliError) && (!(err instanceof MeshyHttpError) || err.status === 429 || err.status >= 500);
}

async function pollOnce(ctx: RunContext, step: StepName, id: string): Promise<number> {
  try {
    const { task, retryAfterS } = await ctx.api.getTask(id);
    const current = requireStep(ctx.state, step);
    current.status = task.status;
    if (FINAL_STATUSES.includes(task.status)) {
      current.output = task.output ?? null;
      if (task.task_error !== undefined && task.task_error !== null) current.error = task.task_error;
    }
    ctx.deps.log(`[${step}] ${task.status} ${typeof task.progress === "number" ? `${task.progress}%` : ""}`.trimEnd());
    return retryAfterS;
  } catch (err) {
    if (!isTransient(err)) throw err;
    ctx.deps.log(`[${step}] poll failed, will try again: ${errorMessage(err)}`);
    return DEFAULT_RETRY_AFTER_S;
  }
}

async function pollStep(ctx: RunContext, step: StepName): Promise<void> {
  const { deps, state } = ctx;
  const { id } = requireStep(state, step);
  for (;;) {
    const waitS = await pollOnce(ctx, step, id);
    if (FINAL_STATUSES.includes(requireStep(state, step).status)) break;
    if (deps.now() + waitS * 1000 > ctx.deadline) {
      saveState(deps.outRoot, state);
      const status = requireStep(state, step).status;
      throw new CliError(`Timeout while task ${id} (step "${step}") is ${status}. Run "resume --name ${state.name}".`);
    }
    await deps.sleep(waitS * 1000);
  }
  saveState(deps.outRoot, state);
  if (step === "check") deps.log(`[check] output: ${JSON.stringify(requireStep(state, step).output ?? null)}`);
}

/** Non-empty string at a dot path, for example "model_urls.glb". */
function stringAt(value: unknown, path: string): string | undefined {
  let current: unknown = value;
  for (const key of path.split(".")) current = isRecord(current) ? current[key] : undefined;
  return typeof current === "string" && current !== "" ? current : undefined;
}

async function fetchOutputUrl(ctx: RunContext, step: StepName, field: string): Promise<string> {
  const current = requireStep(ctx.state, step);
  let url = stringAt(current.output, field);
  if (url === undefined) {
    // Signed URLs are read again from the API. Some task types can have the field at the top level of the task.
    const { task } = await ctx.api.getTask(current.id);
    url = stringAt(task.output, field) ?? stringAt(task, field);
  }
  if (url === undefined) {
    throw new CliError(`Task ${current.id} (step "${step}") has no output.${field}. Read the task with "task ${current.id}".`);
  }
  return url;
}

async function downloadStep(ctx: RunContext, step: StepName): Promise<void> {
  const { deps, state } = ctx;
  const target = downloadTarget(step, state.input);
  if (target === undefined) return;
  const url = await fetchOutputUrl(ctx, step, target.field);
  deps.log(`[${step}] download ${target.file}`);
  const res = await deps.fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok) throw new CliError(`Download of ${target.file} failed with HTTP ${res.status}. Run "resume --name ${state.name}".`);
  writeFileSync(join(characterDir(deps.outRoot, state.name), target.file), Buffer.from(await res.arrayBuffer()));
  requireStep(state, step).file = target.file;
  saveState(deps.outRoot, state);
}

function stopMessage(state: TasksState, action: { kind: "blocked" | "failed"; step: StepName }): string {
  const { step } = action;
  if (action.kind === "blocked") {
    return (
      `Step "${step}" has a create call with an unknown result. Find the task with GET /tasks?type=<type>, put its id into ` +
      `steps.${step}.id in tasks.json (or delete steps.${step} if no task exists), then run "resume".`
    );
  }
  const current = state.steps[step];
  return (
    `Task ${current?.id ?? ""} (step "${step}") ended with ${current?.status ?? ""}: ${JSON.stringify(current?.error ?? null)}. ` +
    `To make a new task for this step, delete steps.${step} from tasks.json and run "resume" (this costs credits again).`
  );
}

/** Runs the sequence from its stored state to the end. Safe to call again after a stop. */
export async function runSequence(api: Api, deps: Deps, state: TasksState, timeoutMin: number): Promise<TasksState> {
  const ctx: RunContext = { api, deps, state, deadline: deps.now() + timeoutMin * 60_000 };
  for (;;) {
    const action = nextStep(state);
    if (action.kind === "done") return state;
    if (action.kind === "blocked" || action.kind === "failed") throw new CliError(stopMessage(state, action));
    if (action.kind === "create") await createStep(ctx, action.step);
    else if (action.kind === "poll") await pollStep(ctx, action.step);
    else await downloadStep(ctx, action.step);
  }
}

// ---------- CLI ----------

const USAGE = `Usage: node tools/meshy.ts <command>
  balance
  library [--search s] [--category c]
  character --name <slug> (--prompt "<text>" | --image <path-or-url>) [--height 1.8] [--polycount 15000]
            [--clips 0,689,...] [--check] [--timeout-min 30] [--yes]
  prop --name <slug> --prompt "<text>" [--polycount 8000] [--no-pbr] [--timeout-min 30] [--yes]
       Static model, no rig, no animation. Output: assets-raw/meshy/props/<slug>/model.glb
  resume --name <slug> [--timeout-min 30] [--yes]
       For a prop: resume --name props/<slug>
  task <id>
Without --yes, "character", "prop" and "resume" print the plan and the credit estimate only (dry run).`;

const CLI_OPTIONS = {
  name: { type: "string" },
  prompt: { type: "string" },
  image: { type: "string" },
  height: { type: "string" },
  polycount: { type: "string" },
  clips: { type: "string" },
  check: { type: "boolean" },
  "no-pbr": { type: "boolean" },
  yes: { type: "boolean" },
  search: { type: "string" },
  category: { type: "string" },
  "timeout-min": { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

type CliValues = ReturnType<typeof parseCliArgs>["values"];

function parseCliArgs(argv: string[]) {
  try {
    return parseArgs({ args: argv, options: CLI_OPTIONS, allowPositionals: true });
  } catch (err) {
    throw new CliError(`${errorMessage(err)}\n${USAGE}`);
  }
}

function numberOption(flag: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (value.trim() === "" || !Number.isFinite(parsed)) throw new CliError(`--${flag} must be a number`);
  return parsed;
}

function timeoutMin(values: CliValues): number {
  const minutes = numberOption("timeout-min", values["timeout-min"]) ?? 30;
  if (minutes <= 0) throw new CliError("--timeout-min must be more than 0");
  return minutes;
}

function requireName(values: CliValues): string {
  if (!values.name) throw new CliError("--name <slug> is required");
  return values.name;
}

function toCharacterOpts(values: CliValues): CharacterOpts {
  const opts: CharacterOpts = { name: requireName(values), check: values.check ?? false };
  if (values.prompt !== undefined) opts.prompt = values.prompt;
  if (values.image !== undefined) opts.image = values.image;
  const height = numberOption("height", values.height);
  if (height !== undefined) opts.height = height;
  const polycount = numberOption("polycount", values.polycount);
  if (polycount !== undefined) opts.polycount = polycount;
  if (values.clips !== undefined) opts.clips = parseClips(values.clips);
  return opts;
}

function asJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

function dryRun(deps: Deps, plan: Plan): CliResult {
  deps.log(`Dry run. Estimate: ${plan.credits} credits. Add --yes to spend credits.`);
  return { exitCode: 0, json: { dryRun: true, name: plan.name, estimateCredits: plan.credits, plan: asJson(plan.steps) } };
}

async function runPaid(deps: Deps, state: TasksState, plan: Plan, minutes: number): Promise<CliResult> {
  const api = createApi(deps.fetch, requireKey(deps.env));
  const parts = plan.steps.map((step) => `${step.step} ${step.credits}`).join(" + ");
  deps.log(`Credit estimate: ${plan.credits} credits${parts ? ` (${parts})` : ""}`);
  const result = await runSequence(api, deps, state, minutes);
  const dir = characterDir(deps.outRoot, state.name);
  const files = STEP_ORDER.flatMap((step) => {
    const file = result.steps[step]?.file;
    return file === undefined ? [] : [join(dir, file)];
  });
  const tasks = asJson(stepIds(result.steps));
  const json: JsonObject = { name: state.name, dir, estimateCredits: plan.credits, tasks, files };
  if (result.steps.check !== undefined) json.check = result.steps.check.output ?? null;
  return { exitCode: 0, json };
}

async function cmdCharacter(values: CliValues, deps: Deps): Promise<CliResult> {
  const opts = toCharacterOpts(values);
  const input = normalizeInput(opts);
  const path = tasksPath(deps.outRoot, opts.name);
  if (existsSync(path)) {
    throw new CliError(`${path} exists. Use "resume --name ${opts.name}" (no create call is sent again), or use a new name.`);
  }
  const plan = planCharacter(opts);
  if (!values.yes) return dryRun(deps, plan);
  requireKey(deps.env);
  if (input.image !== undefined) imageToDataUri(input.image);
  return runPaid(deps, { version: 1, name: opts.name, input, steps: {} }, plan, timeoutMin(values));
}

async function cmdProp(values: CliValues, deps: Deps): Promise<CliResult> {
  const opts: PropOpts = { name: requireName(values), pbr: !values["no-pbr"] };
  if (values.prompt !== undefined) opts.prompt = values.prompt;
  const polycount = numberOption("polycount", values.polycount);
  if (polycount !== undefined) opts.polycount = polycount;
  const input = normalizeProp(opts);
  const name = propStateName(opts.name);
  const path = tasksPath(deps.outRoot, name);
  if (existsSync(path)) {
    throw new CliError(`${path} exists. Use "resume --name ${name}" (no create call is sent again), or use a new name.`);
  }
  const plan = planProp(opts);
  if (!values.yes) return dryRun(deps, plan);
  return runPaid(deps, { version: 1, name, input, steps: {} }, plan, timeoutMin(values));
}

async function cmdResume(values: CliValues, deps: Deps): Promise<CliResult> {
  const state = loadState(deps.outRoot, requireName(values));
  const plan = planRemaining(state);
  if (plan.credits > 0 && !values.yes) return dryRun(deps, plan);
  return runPaid(deps, state, plan, timeoutMin(values));
}

async function cmdLibrary(values: CliValues, deps: Deps): Promise<CliResult> {
  const query: { search?: string; category?: string } = {};
  if (values.search !== undefined) query.search = values.search;
  if (values.category !== undefined) query.category = values.category;
  const data = await createApi(deps.fetch, requireKey(deps.env)).library(query);
  return { exitCode: 0, json: Array.isArray(data) ? { count: data.length, items: data } : { result: data } };
}

function asObject(data: Json): JsonObject {
  return isRecord(data) ? (data as JsonObject) : { result: data };
}

async function dispatch(argv: string[], deps: Deps): Promise<CliResult> {
  const { values, positionals } = parseCliArgs(argv);
  const [command, arg] = positionals;
  if (values.help || command === undefined) throw new CliError(USAGE);
  if (command === "balance") return { exitCode: 0, json: asObject(await createApi(deps.fetch, requireKey(deps.env)).balance()) };
  if (command === "library") return cmdLibrary(values, deps);
  if (command === "character") return cmdCharacter(values, deps);
  if (command === "prop") return cmdProp(values, deps);
  if (command === "resume") return cmdResume(values, deps);
  if (command === "task") {
    if (!arg) throw new CliError("Usage: task <id>");
    return { exitCode: 0, json: (await createApi(deps.fetch, requireKey(deps.env)).getTask(arg)).task };
  }
  throw new CliError(`Unknown command "${command}"\n${USAGE}`);
}

/** Runs one CLI command. Never throws: an error becomes { error } with a non-zero exit code. */
export async function runCli(argv: string[], deps: Deps): Promise<CliResult> {
  try {
    return await dispatch(argv, deps);
  } catch (err) {
    const message = errorMessage(err);
    deps.log(`Error: ${message}`);
    return { exitCode: err instanceof CliError ? err.exitCode : EXIT_ERROR, json: { error: message } };
  }
}

export function defaultDeps(): Deps {
  return {
    fetch: (url, init) => fetch(url, init),
    env: process.env,
    outRoot: join(import.meta.dirname, "..", "assets-raw", "meshy"),
    log: (line) => process.stderr.write(`${line}\n`),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
  };
}

if (import.meta.main) {
  const result = await runCli(process.argv.slice(2), defaultDeps());
  process.stdout.write(`${JSON.stringify(result.json, null, 2)}\n`);
  process.exitCode = result.exitCode;
}
