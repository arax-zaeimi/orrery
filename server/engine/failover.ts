import type { FailoverConfig } from '../settings.js';
import type { EngineId } from './types.js';

/**
 * Automatic switching: when an engine cannot continue (it ran out of credit, is rate limited, is down or signed out) the run
 * moves to the next engine and model of the user's list and carries on with a summary of what happened so far.
 * The decisions here are pure so they can be tested; the session wrapper that applies them is in failover-session.ts.
 */

export interface FailoverStep {
  engine: EngineId;
  /** Empty for the engine's own default model. */
  model?: string;
}

export type FailoverSettings = FailoverConfig;

export type FailureKind = 'credit' | 'rate-limit' | 'unavailable' | 'auth' | 'other';

const PATTERNS: [FailureKind, RegExp][] = [
  [
    'credit',
    /insufficient[_ ]quota|exceeded your (current )?quota|out of (credits?|tokens|requests)|no (more )?credits?|credit balance|payment required|\b402\b|billing|usage limit|spend limit|(monthly|daily|weekly|plan|premium) (usage |request |token )?(limit|quota|allowance)|(quota|allowance|credits?|premium requests?) (is |are |has |have )?(been )?(exceeded|exhausted|used up|depleted|reached)|reached your .{0,30}limit|upgrade your plan/i,
  ],
  ['rate-limit', /rate.?limit|too many requests|\b429\b|overloaded|\b529\b|at capacity|try again (in|later|after)|retry.?after|throttl/i],
  [
    'unavailable',
    /ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up|cannot reach|no answer in time|\b50[0234]\b|service unavailable|bad gateway|gateway time-?out|model .{0,60}(not found|is not available|does not exist)|connection (refused|closed|reset)|endpoint is not configured|engine .{0,40}(stopped|exited|crashed)/i,
  ],
  [
    'auth',
    /unauthori[sz]ed|\b401\b|\b403\b|forbidden|invalid (api )?key|api key.{0,20}(invalid|expired|revoked|missing)|not (signed|logged) in|sign.?in required|authentication (failed|required)|token (has )?expired/i,
  ],
];

/** What kind of failure an error message describes. Only a failure that means "this engine cannot work now" lets the app switch. */
export function classifyFailure(message: string): FailureKind {
  for (const [kind, re] of PATTERNS) {
    if (re.test(message)) {
      return kind;
    }
  }

  return 'other';
}

/** Failures that mean "the engine is not usable now", from which another engine can carry on. */
export const SWITCHABLE: FailureKind[] = ['credit', 'rate-limit', 'unavailable', 'auth'];

/**
 * Some engines report the end of their credit as an ordinary short answer ("You have reached your usage limit").
 * A long answer, or one that used tools, is real work and is never taken for a failure.
 */
export function looksLikeLimitMessage(text: string, usedTools: boolean): FailureKind | undefined {
  const t = text.trim();
  if (usedTools || t.length === 0 || t.length > 400) {
    return undefined;
  }
  const kind = classifyFailure(t);

  return kind === 'credit' || kind === 'rate-limit' ? kind : undefined;
}

/** "try again in 20s", "retry-after: 30", "resets in 2 hours": the wait the engine asks for, in ms. */
export function retryAfterMs(message: string): number | undefined {
  const m =
    /(?:try again|retry|resets?|available again|wait)[^\d]{0,25}(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?)\b/i.exec(
      message,
    ) ?? /retry-after:?\s*(\d+)()/i.exec(message);
  if (!m) {
    return undefined;
  }
  const n = Number(m[1]);
  const unit = (m[2] ?? 's').toLowerCase();
  const ms = unit.startsWith('ms') || unit.startsWith('milli') ? n : unit.startsWith('h') ? n * 3_600_000 : unit.startsWith('m') ? n * 60_000 : n * 1000;

  return Number.isFinite(ms) ? Math.min(ms, 24 * 3_600_000) : undefined;
}

/* ---------- cooldowns ---------- */

export interface Cooldown {
  engine: EngineId;
  /** Empty: the whole engine. */
  model: string;
  kind: FailureKind;
  until: number;
  reason: string;
}

const cooldowns = new Map<string, Cooldown>();
const keyOf = (engine: EngineId, model: string): string => `${engine}\u0000${model}`;

const DEFAULT_WAIT: Record<FailureKind, number> = { credit: 60 * 60_000, 'rate-limit': 2 * 60_000, unavailable: 2 * 60_000, auth: 10 * 60_000, other: 0 };

/** Marks an engine (or one model of it) as unusable for a while. Credit and rate limits belong to a model, the rest to the engine. */
export function noteFailure(
  engine: EngineId,
  model: string | undefined,
  kind: FailureKind,
  message: string,
  creditMinutes?: number,
  now = Date.now(),
): Cooldown | undefined {
  if (kind === 'other') {
    return undefined;
  }
  const perModel = kind === 'credit' || kind === 'rate-limit';
  const asked = retryAfterMs(message);
  const wait = kind === 'credit' && creditMinutes ? creditMinutes * 60_000 : Math.max(asked ?? DEFAULT_WAIT[kind], 5000);
  const cd: Cooldown = { engine, model: perModel ? (model ?? '') : '', kind, until: now + wait, reason: message.replace(/\s+/g, ' ').slice(0, 200) };
  cooldowns.set(keyOf(cd.engine, cd.model), cd);

  return cd;
}

/** The cooldown that keeps an engine and model from being used now, if any. */
export function coolingDown(engine: EngineId, model: string | undefined, now = Date.now()): Cooldown | undefined {
  for (const k of [keyOf(engine, ''), keyOf(engine, model ?? '')]) {
    const cd = cooldowns.get(k);
    if (cd && cd.until > now) {
      return cd;
    }
    if (cd) {
      cooldowns.delete(k);
    }
  }

  return undefined;
}

export function activeCooldowns(now = Date.now()): Cooldown[] {
  return [...cooldowns.values()].filter((c) => c.until > now);
}

export function clearCooldowns(): void {
  cooldowns.clear();
}

/* ---------- choosing the next engine ---------- */

export interface Candidate extends FailoverStep {
  /** The model is known to lack tool calling; unusable for a run that has MCP servers or the app's tools. */
  noTools?: boolean;
  /** Whether the engine is switched on. */
  enabled: boolean;
  /** An agent with a shell and files (needed for coding runs). */
  agent: boolean;
}

export interface Need {
  /** Coding runs need an agent with a shell. */
  shell: boolean;
  /** The run uses MCP servers or the app's own tools, so the model must support tool calling. */
  tools: boolean;
}

/** The steps a run can use, in order: the preferred one first, then the user's list; each only once. */
export function usable(preferred: FailoverStep, chain: Candidate[], need: Need, now = Date.now()): Candidate[] {
  const seen = new Set<string>();
  const list: Candidate[] = [];
  const all: Candidate[] = [{ ...preferred, enabled: true, agent: chain.find((c) => c.engine === preferred.engine)?.agent ?? false }, ...chain];
  for (const c of all) {
    const key = `${c.engine}\u0000${c.model ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    if (c.enabled && (!need.shell || c.agent) && !(need.tools && c.noTools) && !coolingDown(c.engine, c.model, now)) {
      list.push(c);
    }
  }

  return list;
}

/** The step to move to after `current` failed: the first usable one that is not `current`. */
export function nextStep(current: FailoverStep, preferred: FailoverStep, chain: Candidate[], need: Need, now = Date.now()): Candidate | undefined {
  return usable(preferred, chain, need, now).find((c) => !(c.engine === current.engine && (c.model ?? '') === (current.model ?? '')));
}

/* ---------- handing the work over ---------- */

export interface Handoff {
  from: string;
  to: string;
  reason: string;
  /** The conversation so far, oldest first, already plain text. */
  history: string;
  /** What the previous model did in this turn (tools it ran), one per line. */
  trail: string;
  /** What the previous model had written in this turn before it stopped. */
  partial: string;
  /** The task, for runs whose task is not part of the conversation (coding runs). */
  task?: string;
  /** Working directory the previous model changed (coding runs). */
  cwd?: string;
  /** Characters the new model's context can take for all of this. */
  budgetChars: number;
}

const clip = (text: string, max: number, fromEnd = false): string =>
  text.length <= max ? text : fromEnd ? `...${text.slice(text.length - max)}` : `${text.slice(0, max)}...`;

/** Characters of context to spend on a handoff for a model with a context window of `tokens` (a third of it, at 3.5 characters a token, and never more than 40,000). */
export function handoffBudget(contextTokens: number | undefined): number {
  const tokens = contextTokens ?? 32_000;

  return Math.max(2_000, Math.min(40_000, Math.floor((tokens / 3) * 3.5)));
}

/**
 * The first message to the model that takes over. It says why, shows the conversation (the oldest part is dropped first when
 * the context is small), lists what the previous model already did and asks to continue rather than start over.
 */
export function buildHandoff(h: Handoff): string {
  const head = [
    `You are taking over this work from ${h.from}, which stopped (${h.reason}). You are ${h.to}.`,
    'Continue from where it stopped. Do not repeat what is already done, and do not start the task again. If something it did looks wrong or unfinished, finish or fix it.',
  ];
  const tail = [
    h.trail ? `What ${h.from} already did in this turn (tools it ran):\n${h.trail}` : '',
    h.partial ? `What ${h.from} had written in this turn before it stopped:\n${clip(h.partial, 3000, true)}` : '',
    h.cwd
      ? `The working directory is the same as before (${h.cwd}) and already holds the changes made so far: look at git status and git diff before you change anything.`
      : '',
    'Continue now.',
  ].filter(Boolean);
  const fixed = [...head, ...tail].join('\n\n').length;
  let room = Math.max(1_000, h.budgetChars - fixed);
  const parts: string[] = [];
  if (h.task) {
    const task = clip(h.task, Math.floor(room * 0.5));
    parts.push(`The task:\n${task}`);
    room -= task.length;
  }
  if (h.history.trim()) {
    parts.push(`The conversation so far (the most recent part, oldest first):\n${clip(h.history.trim(), Math.max(500, room), true)}`);
  }

  return [...head, ...parts, ...tail].join('\n\n');
}

/** One line per tool the previous model ran, newest last, capped. */
export function toolTrail(tools: { title: string; status?: string }[], max = 25): string {
  const shown = tools.slice(-max);

  return [tools.length > max ? `(${tools.length - max} earlier calls omitted)` : '', ...shown.map((t) => `- ${t.title}${t.status ? ` [${t.status}]` : ''}`)]
    .filter(Boolean)
    .join('\n');
}
