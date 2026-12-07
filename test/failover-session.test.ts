import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type FailoverContext, FailoverSession } from '../server/engine/failover-session';
import { clearCooldowns, coolingDown } from '../server/engine/failover';
import type { EngineSession, EngineSessionOptions, SessionEvent } from '../server/engine/types';

const engines = vi.hoisted(() => ({
  scripts: new Map<string, (prompt: string, emit: (text: string) => void) => Promise<string>>(),
  started: [] as string[],
  startFails: new Map<string, Error>(),
}));

vi.mock('../server/engine/registry', () => ({
  isAcpEngine: (id: string) => ['copilot', 'claude', 'codex', 'gemini'].includes(id),
  engineFor: (id: string) => ({
    id,
    label: id,
    createSession(options: EngineSessionOptions): EngineSession {
      return {
        model: options.model,
        async start() {
          engines.started.push(`${id}/${options.model ?? ''}`);
          const fail = engines.startFails.get(id);
          if (fail) {
            throw fail;
          }
        },
        async prompt(text: string) {
          const script = engines.scripts.get(`${id}/${options.model ?? ''}`) ?? engines.scripts.get(id);
          if (!script) {
            throw new Error(`no script for ${id}`);
          }
          return script(text, (t) => options.onEvent({ kind: 'message', text: t }));
        },
        async cancel() {},
        dispose() {},
      };
    },
  }),
}));

const options = (events: SessionEvent[]): EngineSessionOptions =>
  ({
    runId: 'r1',
    cwd: '/work',
    servers: [],
    token: 't',
    instructions: 'Be careful.',
    bridge: {},
    onEvent: (e: SessionEvent) => events.push(e),
    onPermission: async () => true,
    onLog: () => undefined,
  }) as unknown as EngineSessionOptions;

function context(over: Partial<FailoverContext> = {}): FailoverContext & { switches: string[] } {
  const switches: string[] = [];
  return {
    preferred: { engine: 'copilot', model: 'gpt-5.1' },
    needs: { shell: false, tools: false },
    candidates: () => [
      { engine: 'ollama', model: 'qwen3:8b', enabled: true, agent: false },
      { engine: 'claude', enabled: true, agent: true },
    ],
    contextTokens: () => 8192,
    creditMinutes: () => 30,
    history: () => 'user: what is wrong with the build?',
    tools: () => [{ title: 'Read log', status: 'completed' }],
    taskInPrompt: false,
    stopped: () => false,
    switched: (from, to, reason) => switches.push(`${from.engine} -> ${to.engine}: ${reason}`),
    switches,
    ...over,
  };
}

beforeEach(() => {
  clearCooldowns();
  engines.scripts.clear();
  engines.started.length = 0;
  engines.startFails.clear();
});

describe('FailoverSession', () => {
  it('behaves like the engine while it works', async () => {
    engines.scripts.set('copilot', async () => 'all good');
    const ctx = context();
    const session = new FailoverSession(options([]), undefined, ctx);
    await session.start();
    expect(await session.prompt('hello')).toBe('all good');
    expect(ctx.switches).toEqual([]);
  });

  it('moves on when the engine runs out of credit and hands the work over', async () => {
    const seen: string[] = [];
    engines.scripts.set('copilot', async () => {
      throw new Error('You exceeded your current quota, please check your plan and billing details');
    });
    engines.scripts.set('ollama', async (text) => {
      seen.push(text);
      return 'carrying on';
    });
    const ctx = context();
    const session = new FailoverSession(options([]), undefined, ctx);
    await session.start();
    expect(await session.prompt('why is the build red?')).toBe('carrying on');
    expect(ctx.switches).toHaveLength(1);
    expect(ctx.switches[0]).toContain('copilot -> ollama');
    expect(seen[0]).toContain('taking over');
    expect(seen[0]).toContain('what is wrong with the build?');
    expect(seen[0]).toContain('Read log');
    expect(coolingDown('copilot', 'gpt-5.1')).toBeDefined();
    expect(session.current.engine).toBe('ollama');
  });

  it('takes a short "usage limit" answer for a failure', async () => {
    engines.scripts.set('copilot', async (_t) => {
      throw new Error('unused');
    });
    engines.scripts.set('copilot/gpt-5.1', async (_t, emit) => {
      emit('You have reached your usage limit. Upgrade your plan to continue.');
      return 'You have reached your usage limit. Upgrade your plan to continue.';
    });
    engines.scripts.set('ollama', async () => 'fine');
    const ctx = context();
    const session = new FailoverSession(options([]), undefined, ctx);
    await session.start();
    expect(await session.prompt('go')).toBe('fine');
    expect(ctx.switches).toHaveLength(1);
  });

  it('does not switch for an ordinary error', async () => {
    engines.scripts.set('copilot', async () => {
      throw new Error('The model produced invalid output');
    });
    const ctx = context();
    const session = new FailoverSession(options([]), undefined, ctx);
    await session.start();
    await expect(session.prompt('go')).rejects.toThrow('invalid output');
    expect(ctx.switches).toEqual([]);
  });

  it('adds the instructions to the handoff of an agent, which has no system prompt of ours', async () => {
    const seen: string[] = [];
    engines.scripts.set('copilot', async () => {
      throw new Error('429 Too Many Requests');
    });
    engines.scripts.set('claude', async (t) => {
      seen.push(t);
      return 'done';
    });
    const ctx = context({ candidates: () => [{ engine: 'claude', enabled: true, agent: true }] });
    const session = new FailoverSession(options([]), undefined, ctx);
    await session.start();
    await session.prompt('go');
    expect(seen[0].startsWith('Be careful.')).toBe(true);
  });

  it('gives up with a clear error when nothing else is available', async () => {
    engines.scripts.set('copilot', async () => {
      throw new Error('402 Payment Required');
    });
    const ctx = context({ candidates: () => [] });
    const session = new FailoverSession(options([]), undefined, ctx);
    await session.start();
    await expect(session.prompt('go')).rejects.toThrow(/no other engine/);
  });

  it('skips an engine that is down when it starts', async () => {
    engines.scripts.set('copilot', async () => {
      throw new Error('Rate limit reached, try again in 2 minutes');
    });
    engines.startFails.set('ollama', new Error('connect ECONNREFUSED 127.0.0.1:11434'));
    engines.scripts.set('claude', async () => 'from claude');
    const ctx = context();
    const session = new FailoverSession(options([]), undefined, ctx);
    await session.start();
    expect(await session.prompt('go')).toBe('from claude');
    expect(session.current.engine).toBe('claude');
  });

  it('starts on the next engine when the preferred one is known to be out', async () => {
    engines.scripts.set('ollama', async () => 'local answer');
    const first = new FailoverSession(options([]), undefined, context());
    engines.scripts.set('copilot', async () => {
      throw new Error('You exceeded your current quota');
    });
    await first.start();
    await first.prompt('x');
    const ctx = context();
    const second = new FailoverSession(options([]), undefined, ctx);
    await second.start();
    expect(engines.started.at(-1)).toBe('ollama/qwen3:8b');
    expect(ctx.switches[0]).toContain('is not available now');
  });
});
