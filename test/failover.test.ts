import { beforeEach, describe, expect, it } from 'vitest';
import {
  type Candidate,
  activeCooldowns,
  buildHandoff,
  classifyFailure,
  clearCooldowns,
  coolingDown,
  handoffBudget,
  looksLikeLimitMessage,
  nextStep,
  noteFailure,
  retryAfterMs,
  toolTrail,
  usable,
} from '../server/engine/failover';

beforeEach(() => clearCooldowns());

describe('classifyFailure', () => {
  it.each([
    ['You exceeded your current quota, please check your plan and billing details', 'credit'],
    ['402 Payment Required', 'credit'],
    ['You have reached your monthly premium request limit', 'credit'],
    ['Your credit balance is too low to access the API', 'credit'],
    ['429 Too Many Requests', 'rate-limit'],
    ['Rate limit reached for gpt-4.1. Try again in 20s', 'rate-limit'],
    ['The server is overloaded (529)', 'rate-limit'],
    ['connect ECONNREFUSED 127.0.0.1:11434', 'unavailable'],
    ['model "llama3" not found', 'unavailable'],
    ['502 Bad Gateway', 'unavailable'],
    ['401 Unauthorized', 'auth'],
    ['Invalid API key provided', 'auth'],
    ['You are not signed in', 'auth'],
    ['The model refused to answer', 'other'],
    ['SyntaxError: Unexpected token', 'other'],
  ])('%s -> %s', (message, kind) => {
    expect(classifyFailure(message)).toBe(kind);
  });
});

describe('looksLikeLimitMessage', () => {
  it('takes a short answer about a limit for a failure', () => {
    expect(looksLikeLimitMessage('You have reached your usage limit. Upgrade your plan to continue.', false)).toBe('credit');
    expect(looksLikeLimitMessage("You've hit the rate limit, try again later.", false)).toBe('rate-limit');
  });

  it('never takes real work for a failure', () => {
    expect(looksLikeLimitMessage('You have reached your usage limit.', true)).toBeUndefined();
    expect(looksLikeLimitMessage(`The usage limit is described here. ${'x'.repeat(500)}`, false)).toBeUndefined();
    expect(looksLikeLimitMessage('', false)).toBeUndefined();
    expect(looksLikeLimitMessage('Done. I changed three files.', false)).toBeUndefined();
  });
});

describe('retryAfterMs', () => {
  it('reads the wait an engine asks for', () => {
    expect(retryAfterMs('Please try again in 20s')).toBe(20_000);
    expect(retryAfterMs('Rate limited. Retry after 2 minutes')).toBe(120_000);
    expect(retryAfterMs('Your limit resets in 3 hours')).toBe(3 * 3_600_000);
    expect(retryAfterMs('retry-after: 30')).toBe(30_000);
    expect(retryAfterMs('something broke')).toBeUndefined();
  });
});

describe('cooldowns', () => {
  it('marks a model as unavailable for the credit cooldown', () => {
    const now = 1_000_000;
    noteFailure('copilot', 'gpt-5.1', 'credit', 'out of credits', 30, now);
    expect(coolingDown('copilot', 'gpt-5.1', now + 29 * 60_000)).toBeDefined();
    expect(coolingDown('copilot', 'gpt-5.1', now + 31 * 60_000)).toBeUndefined();
    // Another model of the same engine still works: credit belongs to a model.
    expect(coolingDown('copilot', 'claude-sonnet-4.5', now + 60_000)).toBeUndefined();
  });

  it('takes a whole engine out when it is down', () => {
    const now = 1_000_000;
    noteFailure('ollama', 'llama3.1:8b', 'unavailable', 'ECONNREFUSED', undefined, now);
    expect(coolingDown('ollama', 'qwen3:8b', now + 1000)).toBeDefined();
  });

  it('ignores failures that say nothing about the engine', () => {
    expect(noteFailure('copilot', undefined, 'other', 'oops')).toBeUndefined();
    expect(activeCooldowns()).toEqual([]);
  });

  it('lists and clears what is skipped now', () => {
    noteFailure('claude', 'opus', 'rate-limit', 'try again in 30s');
    expect(activeCooldowns()).toHaveLength(1);
    clearCooldowns();
    expect(activeCooldowns()).toEqual([]);
  });
});

const chain: Candidate[] = [
  { engine: 'copilot', model: 'gpt-5.1', enabled: true, agent: true },
  { engine: 'ollama', model: 'qwen3:8b', enabled: true, agent: false },
  { engine: 'ollama', model: 'phi4', enabled: true, agent: false, noTools: true },
  { engine: 'claude', enabled: false, agent: true },
  { engine: 'codex', enabled: true, agent: true },
];
const preferred = { engine: 'copilot', model: 'claude-sonnet-4.5' };

describe('usable and nextStep', () => {
  it('lists the preferred step first, then the chain, each once, only what is switched on', () => {
    const steps = usable(preferred, chain, { shell: false, tools: false });
    expect(steps.map((s) => `${s.engine}/${s.model ?? ''}`)).toEqual([
      'copilot/claude-sonnet-4.5',
      'copilot/gpt-5.1',
      'ollama/qwen3:8b',
      'ollama/phi4',
      'codex/',
    ]);
  });

  it('keeps shell-less engines away from coding runs', () => {
    const steps = usable(preferred, chain, { shell: true, tools: true });
    expect(steps.map((s) => s.engine)).toEqual(['copilot', 'copilot', 'codex']);
  });

  it('keeps models without tool calling away from runs that need tools', () => {
    const steps = usable(preferred, chain, { shell: false, tools: true });
    expect(steps.some((s) => s.model === 'phi4')).toBe(false);
    expect(steps.some((s) => s.model === 'qwen3:8b')).toBe(true);
  });

  it('skips what is cooling down', () => {
    noteFailure('copilot', 'gpt-5.1', 'credit', 'no credits', 60);
    const next = nextStep(preferred, preferred, chain, { shell: false, tools: false });
    expect(next).toMatchObject({ engine: 'ollama', model: 'qwen3:8b' });
  });

  it('finds nothing when every step failed', () => {
    noteFailure('copilot', 'claude-sonnet-4.5', 'credit', 'x', 60);
    noteFailure('copilot', 'gpt-5.1', 'credit', 'x', 60);
    noteFailure('ollama', undefined, 'unavailable', 'x');
    noteFailure('codex', undefined, 'auth', 'x');
    expect(nextStep(preferred, preferred, chain, { shell: false, tools: false })).toBeUndefined();
  });
});

describe('handoff', () => {
  it('sizes the budget to the context window of the new model', () => {
    expect(handoffBudget(8192)).toBeLessThan(handoffBudget(200_000));
    expect(handoffBudget(1_000_000)).toBe(40_000);
    expect(handoffBudget(undefined)).toBeGreaterThan(2_000);
    expect(handoffBudget(100)).toBe(2_000);
  });

  it('tells the new model why, what happened and to continue', () => {
    const text = buildHandoff({
      from: 'copilot (gpt-5.1)',
      to: 'ollama (qwen3:8b)',
      reason: 'out of credit',
      history: 'user: why is the build red?\nagent: looking at the pipeline',
      trail: '- Read build log [completed]',
      partial: '',
      budgetChars: 20_000,
    });
    expect(text).toContain('taking over');
    expect(text).toContain('out of credit');
    expect(text).toContain('why is the build red?');
    expect(text).toContain('Read build log');
    expect(text).toContain('Continue now.');
  });

  it('drops the oldest history first when the context is small', () => {
    const history = Array.from({ length: 400 }, (_, i) => `line ${i}`).join('\n');
    const text = buildHandoff({ from: 'a', to: 'b', reason: 'r', history, trail: '', partial: '', budgetChars: 3000 });
    expect(text.length).toBeLessThan(4500);
    expect(text).toContain('line 399');
    expect(text).not.toContain('line 0\n');
  });

  it('carries the task and the working directory of a coding run', () => {
    const text = buildHandoff({
      from: 'a',
      to: 'b',
      reason: 'r',
      history: '',
      trail: '',
      partial: '',
      task: 'Implement #42: add a button',
      cwd: '/work/repo',
      budgetChars: 10_000,
    });
    expect(text).toContain('Implement #42: add a button');
    expect(text).toContain('/work/repo');
    expect(text).toContain('git diff');
  });

  it('lists the tools the previous model ran, capped', () => {
    const tools = Array.from({ length: 40 }, (_, i) => ({ title: `tool ${i}`, status: 'completed' }));
    const trail = toolTrail(tools, 25);
    expect(trail).toContain('15 earlier calls omitted');
    expect(trail).toContain('tool 39');
    expect(trail).not.toContain('tool 5 ');
  });
});
