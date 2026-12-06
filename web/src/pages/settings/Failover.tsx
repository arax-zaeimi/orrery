import { ArrowDownIcon, ArrowUpIcon, PlusIcon, RefreshCwIcon, ShuffleIcon, Trash2Icon } from 'lucide-react';
import { Field } from '@/components/layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { post, useLoad } from '../../api';
import { useModels } from '../../components/ModelSelect';
import type { FailoverConfig, FailoverCooldown } from '../../types';

type Step = FailoverConfig['chain'][number];

function StepRow({
  step,
  index,
  last,
  choices,
  onChange,
  onMove,
  onRemove,
}: {
  step: Step;
  index: number;
  last: boolean;
  choices: { id: string; label: string }[];
  onChange: (patch: Partial<Step>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const view = useModels(step.engine);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border p-2">
      <span className="w-5 text-center text-xs font-medium text-muted-foreground">{index + 1}</span>
      <NativeSelect className="w-44" aria-label="Engine" value={step.engine} onChange={(e) => onChange({ engine: e.target.value, model: undefined })}>
        {!choices.some((c) => c.id === step.engine) && <option value={step.engine}>{step.engine}</option>}
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect className="min-w-48 flex-1" aria-label="Model" value={step.model ?? ''} onChange={(e) => onChange({ model: e.target.value || undefined })}>
        <option value="">Engine default model</option>
        {step.model && !view?.models.some((m) => m.id === step.model) && <option value={step.model}>{step.model}</option>}
        {view?.models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </NativeSelect>
      <div className="flex">
        <Button size="icon-sm" variant="ghost" title="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUpIcon />
        </Button>
        <Button size="icon-sm" variant="ghost" title="Move down" disabled={last} onClick={() => onMove(1)}>
          <ArrowDownIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          title="Remove"
          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
    </div>
  );
}

const FAILURE: Record<string, string> = {
  credit: 'out of credit',
  'rate-limit': 'rate limited',
  unavailable: 'unavailable',
  auth: 'signed out',
};

/**
 * Automatic switching: when the engine of a run cannot continue (no credit left, rate limited, unreachable, signed out),
 * the run moves to the next engine and model of this list and carries on with a summary of what happened so far.
 */
export function FailoverCard({
  failover,
  onChange,
  choices,
}: {
  failover?: FailoverConfig;
  onChange: (f: FailoverConfig) => void;
  choices: { id: string; label: string }[];
}) {
  const cooldowns = useLoad<{ cooldowns: FailoverCooldown[] }>(failover?.enabled ? '/api/failover' : undefined);
  const f: FailoverConfig = failover ?? { enabled: false, chain: [] };
  const set = (patch: Partial<FailoverConfig>): void => onChange({ ...f, ...patch });
  const setStep = (i: number, patch: Partial<Step>): void => set({ chain: f.chain.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, by: -1 | 1): void => {
    const chain = [...f.chain];
    [chain[i], chain[i + by]] = [chain[i + by], chain[i]];
    set({ chain });
  };
  const unused = choices.find((c) => !f.chain.some((s) => s.engine === c.id));
  const label = (id: string): string => choices.find((c) => c.id === id)?.label ?? id;
  const active = cooldowns.data?.cooldowns ?? [];
  return (
    <div className="flex flex-col gap-4 rounded-lg border p-4">
      <div className="flex flex-col gap-1">
        <Label className="cursor-pointer font-normal">
          <Switch checked={f.enabled} onCheckedChange={(enabled) => set({ enabled })} />
          <ShuffleIcon className="size-4 text-muted-foreground" />
          <span className="font-medium">Switch engine automatically</span>
        </Label>
        <p className="text-xs text-muted-foreground">
          When an engine runs out of credit, hits a rate limit, goes down or is signed out, the run continues on the next engine and model below. The new model
          gets a summary of the task, what was done so far and the latest messages, so it can carry on where the last one stopped. Chats switch back to the
          first engine once it is available again.
        </p>
      </div>
      {f.enabled && (
        <>
          <div className="flex flex-col gap-2">
            <div className="text-xs font-medium text-muted-foreground">Next in line, in order (after the engine a run starts on)</div>
            {f.chain.length === 0 && <p className="text-sm text-muted-foreground">Nothing to switch to yet: add at least one engine.</p>}
            {f.chain.map((step, i) => (
              <StepRow
                key={i}
                step={step}
                index={i}
                last={i === f.chain.length - 1}
                choices={choices}
                onChange={(patch) => setStep(i, patch)}
                onMove={(by) => move(i, by)}
                onRemove={() => set({ chain: f.chain.filter((_, j) => j !== i) })}
              />
            ))}
            <div>
              <Button
                size="sm"
                variant="outline"
                disabled={f.chain.length >= 10 || choices.length === 0}
                onClick={() => set({ chain: [...f.chain, { engine: (unused ?? choices[0]).id }] })}
              >
                <PlusIcon /> Add engine
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Coding runs (implement, review, test) need an agent with a shell, so they only switch to agents: Ollama and API connections are skipped for them.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Skip an engine without credit for, minutes"
              hint="After a run found it out of credit, other runs do not try it again until this time has passed. Rate limits wait for the time the engine asks."
            >
              <Input
                inputMode="numeric"
                value={f.creditCooldownMinutes ?? 60}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  set({ creditCooldownMinutes: Number.isFinite(n) ? Math.max(1, Math.min(1440, n)) : 60 });
                }}
              />
            </Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Engines being skipped now</span>
              {active.length === 0 ? (
                <span className="text-sm text-muted-foreground">None.</span>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {active.map((c) => (
                    <Badge key={`${c.engine}/${c.model}`} variant="warning" title={c.reason}>
                      {label(c.engine)}
                      {c.model ? ` ${c.model}` : ''}: {FAILURE[c.kind] ?? c.kind} until{' '}
                      {new Date(c.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Badge>
                  ))}
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      void post('/api/failover/reset').then(() => cooldowns.reload());
                    }}
                  >
                    <RefreshCwIcon /> Try them again
                  </Button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
