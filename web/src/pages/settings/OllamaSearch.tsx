import { BrainIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, DownloadIcon, EyeIcon, SearchIcon, WrenchIcon, XIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { get, post, useEvents } from '../../api';
import type { FitVerdict, OllamaFit, OllamaHost, OllamaLibraryModel, OllamaPullJob, OllamaVariant } from '../../types';

export const bytes = (n: number): string => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`);

export const count = (n?: number): string => {
  if (n === undefined) {
    return '';
  }
  if (n >= 1e6) {
    return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  }

  return n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n);
};

const FIT: Record<FitVerdict, { label: string; variant: BadgeVariant }> = {
  gpu: { label: 'Fast on GPU', variant: 'success' },
  partial: { label: 'Partly on GPU', variant: 'info' },
  cpu: { label: 'CPU only', variant: 'warning' },
  tight: { label: 'Tight', variant: 'warning' },
  'too-large': { label: 'Too large', variant: 'destructive' },
  unknown: { label: 'Unknown fit', variant: 'outline' },
};

export function FitBadge({ fit, short }: { fit: OllamaFit; short?: boolean }) {
  const f = FIT[fit.verdict];
  return (
    <Badge variant={f.variant} title={`${fit.message} Needs about ${fit.needGb} GB.`}>
      {f.label}
      {!short && fit.tokensPerSecond ? ` · ~${fit.tokensPerSecond} tok/s` : ''}
    </Badge>
  );
}

export function HostLine({ host }: { host: OllamaHost }) {
  const parts = [
    host.memTotalGb !== undefined ? `${host.memTotalGb} GB RAM${host.memFreeGb !== undefined ? ` (${host.memFreeGb} GB free)` : ''}` : undefined,
    host.vramTotalGb !== undefined
      ? `${host.gpuName ?? 'GPU'} ${host.vramTotalGb} GB${host.vramFreeGb !== undefined ? ` (${host.vramFreeGb} GB free)` : ''}`
      : 'no GPU found',
    host.cpuCores ? `${host.cpuCores} CPU cores` : undefined,
  ].filter(Boolean);
  const source = {
    docker: 'read from Docker',
    host: 'read from this machine',
    configured: 'entered by you',
    unknown: 'unknown: enter it in the connection settings',
  }[host.source];
  return (
    <span>
      {parts.join(' · ')} <span className="text-muted-foreground/70">({source})</span>
    </span>
  );
}

const CAPABILITY_ICON: Record<string, React.ReactNode> = {
  tools: <WrenchIcon />,
  vision: <EyeIcon />,
  thinking: <BrainIcon />,
};

function CapabilityBadges({ list }: { list: string[] }) {
  return (
    <>
      {list.map((c) => (
        <Badge key={c} variant={c === 'tools' ? 'info' : 'secondary'} title={CAPABILITY_HELP[c]}>
          {CAPABILITY_ICON[c]}
          {c}
        </Badge>
      ))}
    </>
  );
}

const CAPABILITY_HELP: Record<string, string> = {
  tools: 'Can call tools, which Orrery needs to query your trackers and MCP servers in a chat.',
  vision: 'Understands images.',
  thinking: 'Reasons step by step before answering.',
  embedding: 'Produces embeddings; it cannot chat.',
  cloud: 'Runs on Ollama cloud, not on your machine.',
};

function Progress({ job, onCancel }: { job: OllamaPullJob; onCancel: () => void }) {
  const pct = job.total ? Math.min(100, Math.round(((job.completed ?? 0) / job.total) * 100)) : undefined;
  return (
    <div className="flex min-w-40 flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{pct === undefined ? job.status : `${job.status} ${pct}%`}</span>
        <Button variant="ghost" size="icon-sm" className="size-5" title="Cancel" onClick={onCancel}>
          <XIcon />
        </Button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full bg-primary transition-all ${pct === undefined ? 'w-1/3 animate-pulse' : ''}`}
          style={pct === undefined ? undefined : { width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function Variants({
  model,
  pulls,
  onPull,
  onCancel,
}: {
  model: OllamaLibraryModel;
  pulls: Map<string, OllamaPullJob>;
  onPull: (tag: string) => void;
  onCancel: (tag: string) => void;
}) {
  const [variants, setVariants] = useState<OllamaVariant[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    get<{ variants: OllamaVariant[] }>(`/api/ollama/library/${encodeURIComponent(model.name)}?sizes=${encodeURIComponent(model.sizes.join(','))}`)
      .then((r) => !cancelled && setVariants(r.variants))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [model.name, model.sizes]);
  if (error) {
    return <p className="p-3 text-xs text-destructive">{error}</p>;
  }
  if (!variants) {
    return (
      <p className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
        <Spinner /> Reading the variants...
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="px-3 py-1.5 font-medium">Variant</th>
            <th className="px-3 py-1.5 font-medium">Download</th>
            <th className="px-3 py-1.5 font-medium">Context</th>
            <th className="px-3 py-1.5 font-medium">Input</th>
            <th className="px-3 py-1.5 font-medium">On this machine</th>
            <th className="px-3 py-1.5" />
          </tr>
        </thead>
        <tbody>
          {variants.map((v) => {
            const job = pulls.get(v.tag);
            const running = job?.state === 'running';
            return (
              <tr key={v.tag} className="border-t">
                <td className="px-3 py-1.5 font-mono">{v.tag}</td>
                <td className="px-3 py-1.5 whitespace-nowrap" title={v.approximate ? 'Estimated from the parameter count' : undefined}>
                  {v.approximate ? '~' : ''}
                  {bytes(v.sizeBytes)}
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">{v.context ? `${count(v.context)} tokens` : ''}</td>
                <td className="px-3 py-1.5">{v.inputs.join(', ')}</td>
                <td className="px-3 py-1.5">
                  <FitBadge fit={v.fit} />
                </td>
                <td className="px-3 py-1.5 text-right">
                  {running ? (
                    <Progress job={job} onCancel={() => onCancel(v.tag)} />
                  ) : v.installed || job?.state === 'done' ? (
                    <Badge variant="success">
                      <CheckIcon /> Installed
                    </Badge>
                  ) : (
                    <Button
                      size="xs"
                      variant={v.fit.verdict === 'too-large' ? 'outline' : 'default'}
                      title={v.fit.verdict === 'too-large' ? `${v.fit.message} Install it anyway if you know better.` : v.fit.message}
                      onClick={() => onPull(v.tag)}
                    >
                      <DownloadIcon /> {v.fit.verdict === 'too-large' ? 'Install anyway' : 'Install'}
                    </Button>
                  )}
                  {job?.state === 'failed' && <div className="mt-1 max-w-56 text-destructive">{job.error}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {model.builtin && <p className="px-3 pb-2 text-xs text-muted-foreground">Sizes are approximate: ollama.com could not be read.</p>}
    </div>
  );
}

/** The Ollama library: search by name and capability, see what each model can do and whether this machine can run it, install. */
export function OllamaSearchDialog({
  open,
  onClose,
  initialPulls,
  onChanged,
  contextLength,
}: {
  open: boolean;
  onClose: () => void;
  initialPulls: OllamaPullJob[];
  /** An installation finished: the model list of the engine changed. */
  onChanged: () => void;
  contextLength: number;
}) {
  const [query, setQuery] = useState('');
  const [capability, setCapability] = useState('');
  const [sort, setSort] = useState('popular');
  const [fitOnly, setFitOnly] = useState(false);
  const [result, setResult] = useState<{ models: OllamaLibraryModel[]; offline?: string; host: OllamaHost }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [openName, setOpenName] = useState<string>();
  const [pulls, setPulls] = useState(() => new Map(initialPulls.map((p) => [p.model, p])));

  useEvents('ollama', (e) => {
    const d = e.data as { kind?: string; job?: OllamaPullJob };
    if (d.kind === 'pull' && d.job) {
      const job = d.job;
      setPulls((m) => new Map(m).set(job.model, job));
      if (job.state === 'done') {
        onChanged();
      }
    }
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      get<{ models: OllamaLibraryModel[]; offline?: string; host: OllamaHost }>(
        `/api/ollama/search?q=${encodeURIComponent(query.trim())}&capability=${encodeURIComponent(capability)}&sort=${sort}`,
      )
        .then((r) => {
          if (!cancelled) {
            setResult(r);
            setError(undefined);
          }
        })
        .catch((e: Error) => !cancelled && setError(e.message))
        .finally(() => !cancelled && setLoading(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, capability, sort]);

  const models = useMemo(
    () =>
      (result?.models ?? []).filter((m) => !fitOnly || m.fits.some((f) => f.fit.verdict === 'gpu' || f.fit.verdict === 'partial' || f.fit.verdict === 'cpu')),
    [result, fitOnly],
  );

  const pull = (tag: string): void => {
    post<OllamaPullJob>('/api/ollama/pull', { model: tag })
      .then((job) => setPulls((m) => new Map(m).set(tag, job)))
      .catch((e: Error) => setPulls((m) => new Map(m).set(tag, { model: tag, state: 'failed', status: '', error: e.message, startedAt: Date.now() })));
  };
  const cancel = (tag: string): void => {
    void post('/api/ollama/pull/cancel', { model: tag });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col gap-3">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SearchIcon className="size-5 text-primary" /> Find a model
          </DialogTitle>
          <DialogDescription>
            The Ollama library. Each size is judged against the machine that runs Ollama{result ? <>: {<HostLine host={result.host} />}</> : ''}, at a context
            of {count(contextLength)} tokens. Speeds are rough estimates.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Search models: llama, qwen coder, vision..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
          </div>
          <NativeSelect value={capability} onChange={(e) => setCapability(e.target.value)} aria-label="Capability" className="w-40">
            <option value="">Any capability</option>
            <option value="tools">Tools</option>
            <option value="vision">Vision</option>
            <option value="thinking">Thinking</option>
            <option value="embedding">Embedding</option>
          </NativeSelect>
          <NativeSelect value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className="w-36">
            <option value="popular">Most popular</option>
            <option value="newest">Newest</option>
          </NativeSelect>
          <Label className="cursor-pointer text-xs font-normal">
            <Switch checked={fitOnly} onCheckedChange={setFitOnly} /> Runs on this machine
          </Label>
        </div>
        {result?.offline && (
          <Alert variant="warning">
            <AlertDescription>{result.offline}</AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1">
          {loading && !result && (
            <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
              <Spinner /> Searching...
            </p>
          )}
          {result && models.length === 0 && !loading && <p className="p-4 text-sm text-muted-foreground">No model matches.</p>}
          {models.map((m) => {
            const expanded = openName === m.name;
            return (
              <div key={m.name} className="rounded-lg border">
                <button
                  type="button"
                  data-slot="model-row"
                  className="flex w-full items-start gap-2 p-3 text-left"
                  onClick={() => setOpenName(expanded ? undefined : m.name)}
                >
                  {expanded ? <ChevronDownIcon className="mt-0.5 size-4 shrink-0" /> : <ChevronRightIcon className="mt-0.5 size-4 shrink-0" />}
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{m.name}</span>
                      <CapabilityBadges list={m.capabilities} />
                      {m.installedTags.length > 0 && (
                        <Badge variant="success">
                          <CheckIcon /> {m.installedTags.length} installed
                        </Badge>
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground">{m.description}</span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {m.fits.map((f) => (
                        <span key={f.size} className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs" title={f.fit.message}>
                          <span className="font-mono">{f.size}</span>
                          <FitBadge fit={f.fit} short />
                        </span>
                      ))}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {[
                        m.pulls !== undefined ? `${count(m.pulls)} pulls` : undefined,
                        m.context ? `${count(m.context)} context` : undefined,
                        m.tags ? `${m.tags} variants` : undefined,
                        m.updated,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </button>
                {expanded && (
                  <div className="border-t bg-muted/20">
                    <Variants model={m} pulls={pulls} onPull={pull} onCancel={cancel} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
