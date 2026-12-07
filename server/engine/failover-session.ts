import { engineFor, isAcpEngine } from './registry.js';
import {
  type Candidate,
  type FailoverStep,
  type Need,
  SWITCHABLE,
  buildHandoff,
  classifyFailure,
  coolingDown,
  handoffBudget,
  looksLikeLimitMessage,
  nextStep,
  noteFailure,
  toolTrail,
} from './failover.js';
import type { EngineSession, EngineSessionOptions, PromptImage, SessionEvent } from './types.js';

/** What the wrapper needs to know about the run it serves; the run manager supplies it. */
export interface FailoverContext {
  /** The engine and model the run was started with, which it returns to when they work again. */
  preferred: FailoverStep;
  needs: Need;
  /** The user's list, with what each step can do. Read fresh each time: settings may change mid-run. */
  candidates(): Candidate[];
  /** Characters of context the engine and model can take, for sizing the handoff. */
  contextTokens(step: FailoverStep): number | undefined;
  creditMinutes(): number | undefined;
  /** Plain-text conversation so far, newest last, within `maxChars`. */
  history(maxChars: number): string;
  /** Tools run since the user's last message. */
  tools(): { title: string; status?: string }[];
  /** Chats carry the task in the conversation; other runs send it with each prompt. */
  taskInPrompt: boolean;
  cwd?: string;
  stopped(): boolean;
  /** Tells the user and records the switch. */
  switched(from: FailoverStep, to: FailoverStep, reason: string): void;
}

const MAX_SWITCHES_PER_PROMPT = 4;
const stepName = (s: FailoverStep): string => `${s.engine}${s.model ? ` (${s.model})` : ''}`;
const same = (a: FailoverStep, b: FailoverStep): boolean => a.engine === b.engine && (a.model ?? '') === (b.model ?? '');

/**
 * An engine session that survives its engine: when a prompt fails because the engine ran out of credit, is rate limited, is
 * down or signed out, the work moves to the next usable step of the user's list in a new session of that engine, with a
 * summary of what has happened. Callers see one session.
 */
export class FailoverSession implements EngineSession {
  private inner?: EngineSession;
  private step: FailoverStep;
  private cancelled = false;
  private turnText = '';
  private turnTools = 0;

  constructor(
    private readonly options: EngineSessionOptions,
    private readonly agent: string | undefined,
    private readonly ctx: FailoverContext,
  ) {
    this.step = ctx.preferred;
  }

  get model(): string | undefined {
    return this.inner?.model;
  }

  get effort(): string | undefined {
    return this.inner?.effort;
  }

  get sessionId(): string | undefined {
    return this.inner?.sessionId;
  }

  /** The step the work is on now. */
  get current(): FailoverStep {
    return this.step;
  }

  private open(step: FailoverStep): EngineSession {
    const preferred = same(step, this.ctx.preferred);
    const session = engineFor(step.engine).createSession({
      ...this.options,
      model: step.model || (preferred ? this.options.model : undefined),
      effort: preferred ? this.options.effort : undefined,
      agent: step.engine === this.ctx.preferred.engine ? this.agent : undefined,
      onEvent: (e) => this.onEvent(e),
    });

    return session;
  }

  private onEvent(e: SessionEvent): void {
    if (e.kind === 'message') {
      this.turnText += e.text;
    } else if (e.kind === 'tool') {
      this.turnTools++;
    }
    this.options.onEvent(e);
  }

  async start(): Promise<void> {
    let step = this.ctx.preferred;
    const cooling = coolingDown(step.engine, step.model);
    if (cooling) {
      const next = nextStep(step, this.ctx.preferred, this.ctx.candidates(), this.ctx.needs);
      if (next) {
        this.ctx.switched(step, next, `${stepName(step)} is not available now: ${cooling.reason}`);
        step = next;
      }
    }
    for (let tries = 0; ; tries++) {
      this.step = step;
      this.inner = this.open(step);
      try {
        await this.inner.start();

        return;
      } catch (e) {
        this.inner.dispose();
        const message = (e as Error).message;
        const kind = classifyFailure(message);
        const next = SWITCHABLE.includes(kind) && tries < MAX_SWITCHES_PER_PROMPT ? this.failed(step, kind, message) : undefined;
        if (!next) {
          throw e;
        }
        step = next;
      }
    }
  }

  /** Records the failure and finds where to go next; undefined when there is nowhere. */
  private failed(step: FailoverStep, kind: ReturnType<typeof classifyFailure>, message: string): FailoverStep | undefined {
    noteFailure(step.engine, step.model, kind, message, this.ctx.creditMinutes());
    const next = nextStep(step, this.ctx.preferred, this.ctx.candidates(), this.ctx.needs);
    if (next) {
      this.ctx.switched(step, next, message.replace(/\s+/g, ' ').slice(0, 160));
    }

    return next;
  }

  /** Moves to another step with a new session; the old one is closed. */
  private async moveTo(step: FailoverStep): Promise<void> {
    this.inner?.dispose();
    this.step = step;
    this.inner = this.open(step);
    await this.inner.start();
  }

  async prompt(text: string, images: PromptImage[] = []): Promise<string> {
    this.cancelled = false;
    // Back to the preferred engine once it works again, at the start of a new turn.
    if (!same(this.step, this.ctx.preferred) && !coolingDown(this.ctx.preferred.engine, this.ctx.preferred.model) && this.ctx.taskInPrompt === false) {
      const from = this.step;
      try {
        await this.moveTo(this.ctx.preferred);
        this.ctx.switched(from, this.ctx.preferred, `${stepName(this.ctx.preferred)} is available again`);
        text = this.handoff(from, this.ctx.preferred, 'it is available again', text);
      } catch {
        // Stays on the fallback; the next turn tries again.
        await this.moveTo(from).catch(() => undefined);
      }
    }
    let attempt = text;
    for (let switches = 0; ; switches++) {
      this.turnText = '';
      this.turnTools = 0;
      let failure: { kind: ReturnType<typeof classifyFailure>; message: string } | undefined;
      try {
        const result = await this.inner!.prompt(attempt, images);
        const soft = looksLikeLimitMessage(this.turnText, this.turnTools > 0);
        if (!soft || this.cancelled || this.ctx.stopped()) {
          return result;
        }
        failure = { kind: soft, message: this.turnText };
      } catch (e) {
        const message = (e as Error).message ?? String(e);
        const kind = classifyFailure(message);
        if (this.cancelled || this.ctx.stopped() || !SWITCHABLE.includes(kind)) {
          throw e;
        }
        failure = { kind, message };
      }
      const from = this.step;
      const next = switches < MAX_SWITCHES_PER_PROMPT ? this.failed(from, failure.kind, failure.message) : undefined;
      if (!next) {
        throw new Error(`${failure.message.slice(0, 300)} (no other engine of the fallback list is available${switches ? ' after switching' : ''})`);
      }
      try {
        await this.moveTo(next);
      } catch (e) {
        // The next one cannot even start: note it and look further.
        noteFailure(
          next.engine,
          next.model,
          SWITCHABLE.includes(classifyFailure((e as Error).message)) ? classifyFailure((e as Error).message) : 'unavailable',
          (e as Error).message,
          this.ctx.creditMinutes(),
        );
        const after = nextStep(next, this.ctx.preferred, this.ctx.candidates(), this.ctx.needs);
        if (!after) {
          throw e;
        }
        await this.moveTo(after);
        this.step = after;
      }
      attempt = this.handoff(from, this.step, failure.message.replace(/\s+/g, ' ').slice(0, 160), text);
    }
  }

  private handoff(from: FailoverStep, to: FailoverStep, reason: string, original: string): string {
    const budget = handoffBudget(this.ctx.contextTokens(to));
    const body = buildHandoff({
      from: stepName(from),
      to: stepName(to),
      reason,
      history: this.ctx.history(budget),
      trail: toolTrail(this.ctx.tools()),
      partial: '',
      task: this.ctx.taskInPrompt ? original : undefined,
      cwd: this.ctx.taskInPrompt ? this.ctx.cwd : undefined,
      budgetChars: budget,
    });
    // Agents have no system prompt of ours: the instructions travel with the first message.
    const instructions = this.options.instructions;

    return isAcpEngine(to.engine) && instructions ? `${instructions}\n\n---\n\n${body}` : body;
  }

  configure(change: { model?: string; effort?: string }): Promise<boolean> {
    // A live model change belongs to the preferred engine; while on a fallback the next turn returns to it.
    return same(this.step, this.ctx.preferred) && this.inner?.configure ? this.inner.configure(change) : Promise.resolve(false);
  }

  async cancel(): Promise<void> {
    this.cancelled = true;
    await this.inner?.cancel();
  }

  dispose(): void {
    this.cancelled = true;
    this.inner?.dispose();
  }
}
