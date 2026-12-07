import { BoxIcon, CircleAlertIcon, CircleCheckIcon, DownloadIcon, PlayIcon, PlugZapIcon, SearchIcon, SquareIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field } from '@/components/layout';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { del, post, put, useEvents, useLoad } from '../../api';
import type { OllamaInstallJob, OllamaPullJob, OllamaStatus } from '../../types';
import { MASK } from './shared';
import { HostLine, OllamaSearchDialog, bytes } from './OllamaSearch';

interface Form {
  mode: 'docker' | 'remote';
  remoteUrl: string;
  container: string;
  apiKey: string;
  hostMemGb: string;
  hostVramGb: string;
  contextLength: string;
}

function formOf(s: OllamaStatus): Form {
  return {
    mode: s.settings.mode,
    remoteUrl: s.settings.remoteUrl ?? '',
    container: s.settings.container ?? '',
    apiKey: s.settings.keySet ? MASK : '',
    hostMemGb: s.settings.hostMemGb ? String(s.settings.hostMemGb) : '',
    hostVramGb: s.settings.hostVramGb ? String(s.settings.hostVramGb) : '',
    contextLength: String(s.settings.contextLength ?? 16384),
  };
}

const num = (v: string): number | undefined => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);

/** Settings changed outside the autosaved form: the model lists and the engine choices must reload. */
const settingsChanged = (): void => {
  window.dispatchEvent(new Event('orrery:settings-saved'));
};

function InstallLog({ job }: { job: OllamaInstallJob }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 text-xs font-medium">
        {job.state === 'running' && <Spinner />}
        {job.state === 'done' && <CircleCheckIcon className="size-4 text-emerald-600" />}
        {job.state === 'failed' && <CircleAlertIcon className="size-4 text-destructive" />}
        {job.state === 'running' ? 'Installing Ollama in Docker...' : job.state === 'done' ? 'Installed' : (job.error ?? 'Installation failed')}
      </div>
      <pre className="max-h-40 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">{job.lines.join('\n')}</pre>
    </div>
  );
}

/**
 * Ollama as an engine: found in Docker (or installed there by the app), or a remote server. A successful connection
 * switches the engine on and lists its models; the library search installs more, judged against the host's resources.
 */
export function OllamaCard({ isDefault, onEnabled, onUseDefault }: { isDefault: boolean; onEnabled: (on: boolean) => void; onUseDefault: () => void }) {
  const status = useLoad<OllamaStatus>('/api/ollama/status');
  const s = status.data;
  const [form, setForm] = useState<Form>();
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const [install, setInstall] = useState<OllamaInstallJob>();
  const [searching, setSearching] = useState(false);
  const [gpu, setGpu] = useState(true);
  const [removing, setRemoving] = useState<string>();
  const [pulls, setPulls] = useState<OllamaPullJob[]>([]);

  useEffect(() => {
    if (s && !form) {
      setForm(formOf(s));
      setInstall(s.install);
      setPulls(s.pulls);
      setGpu(!!s.docker.nvidia);
    }
  }, [s, form]);

  useEvents('ollama', (e) => {
    const d = e.data as { kind?: string; install?: OllamaInstallJob; job?: OllamaPullJob };
    if (d.kind === 'install' && d.install) {
      setInstall(d.install);
      if (d.install.state !== 'running') {
        status.reload();
        if (d.install.state === 'done') {
          onEnabled(true);
          settingsChanged();
        }
      }
    }
    if (d.kind === 'pull' && d.job) {
      const job = d.job;
      setPulls((list) => [job, ...list.filter((p) => p.model !== job.model)]);
      if (job.state !== 'running') {
        status.reload();
        settingsChanged();
      }
    }
  });

  if (!s || !form) {
    return (
      <div className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground">
        {status.error ? (
          status.error
        ) : (
          <>
            <Spinner /> Looking for Ollama...
          </>
        )}
      </div>
    );
  }
  const set = (patch: Partial<Form>): void => setForm({ ...form, ...patch });
  const managed = s.containers.find((c) => c.managed);
  const chosen = s.containers.find((c) => c.name === (form.container || s.settings.container || managed?.name));
  const installing = install?.state === 'running';

  const run = async (what: string, work: () => Promise<void>): Promise<void> => {
    setBusy(what);
    setMessage(undefined);
    try {
      await work();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(undefined);
    }
  };

  const saveConnection = async (): Promise<OllamaStatus> => {
    const next = await put<OllamaStatus>('/api/ollama/connection', {
      mode: form.mode,
      remoteUrl: form.remoteUrl,
      container: form.mode === 'docker' ? chosen?.name : undefined,
      // The mask stands for the stored key.
      apiKey: form.apiKey === MASK ? undefined : form.apiKey,
      hostMemGb: num(form.hostMemGb) ?? 0,
      hostVramGb: num(form.hostVramGb) ?? 0,
      contextLength: num(form.contextLength),
    });
    status.setData(next);
    return next;
  };

  const connect = (): Promise<void> =>
    run('connect', async () => {
      await saveConnection();
      const r = await post<{ ok: boolean; message: string; status: OllamaStatus }>('/api/ollama/enable');
      status.setData(r.status);
      setMessage({ ok: r.ok, text: r.message });
      onEnabled(r.status.enabled);
      settingsChanged();
    });

  const disable = (): Promise<void> =>
    run('disable', async () => {
      status.setData(await post<OllamaStatus>('/api/ollama/disable'));
      onEnabled(false);
      settingsChanged();
    });

  const container = (action: 'start' | 'stop' | 'remove'): Promise<void> =>
    run(action, async () => {
      const next = await post<OllamaStatus>(`/api/ollama/container/${action}`);
      status.setData(next);
      onEnabled(next.enabled);
      settingsChanged();
    });

  const startInstall = (): Promise<void> =>
    run('install', async () => {
      await saveConnection().catch(() => undefined);
      setInstall(await post<OllamaInstallJob>('/api/ollama/install', { gpu: gpu && !!s.docker.nvidia, contextLength: num(form.contextLength) }));
    });

  const remove = (name: string): Promise<void> =>
    run('remove', async () => {
      setRemoving(name);
      try {
        status.setData(await del<OllamaStatus>(`/api/ollama/models/${encodeURIComponent(name)}`));
        settingsChanged();
      } finally {
        setRemoving(undefined);
      }
    });

  const running = pulls.filter((p) => p.state === 'running');
  return (
    <div className="flex flex-col gap-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className="cursor-pointer font-normal">
          <Switch
            checked={s.enabled}
            disabled={busy === 'connect' || busy === 'disable' || (s.enabled && isDefault)}
            title={s.enabled && isDefault ? 'The default engine cannot be switched off: pick another default first.' : undefined}
            onCheckedChange={(on) => void (on ? connect() : disable())}
          />
          <span className="font-medium">Ollama</span>
          <span className="text-xs text-muted-foreground">run open models on your own machine or server</span>
        </Label>
        <div className="flex items-center gap-2">
          {s.enabled && s.reachable && (
            <Badge variant="success">
              <CircleCheckIcon /> Connected{s.version ? ` · ${s.version}` : ''}
            </Badge>
          )}
          {s.enabled && !s.reachable && <Badge variant="destructive">Not reachable</Badge>}
          {s.enabled && !isDefault && (
            <Button variant="outline" size="xs" onClick={onUseDefault}>
              Use as default
            </Button>
          )}
        </div>
      </div>

      <div className="flex gap-1 rounded-lg border bg-muted/30 p-1 text-sm" role="tablist">
        {(['docker', 'remote'] as const).map((m) => (
          <button
            key={m}
            type="button"
            data-slot="mode-tab"
            role="tab"
            aria-selected={form.mode === m}
            className={`flex-1 rounded-md px-3 py-1.5 transition-colors ${form.mode === m ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
            onClick={() => set({ mode: m })}
          >
            {m === 'docker' ? 'Docker on this machine' : 'Remote server'}
          </button>
        ))}
      </div>

      {form.mode === 'docker' ? (
        <div className="flex flex-col gap-3">
          {!s.docker.available ? (
            <Alert variant="warning">
              <AlertDescription>
                {s.docker.problem ?? 'Docker is not available.'} Install and start Docker, or use a remote server.
                {s.inContainer ? ' Orrery runs in a container itself: the Docker socket must be mounted to manage containers from here.' : ''}
              </AlertDescription>
            </Alert>
          ) : (
            <p className="text-xs text-muted-foreground">
              Docker {s.docker.version} · {s.docker.memTotalGb !== undefined ? `${s.docker.memTotalGb} GB for containers` : ''}
              {s.docker.nvidia ? ' · NVIDIA GPU runtime found' : ' · no GPU runtime'}
            </p>
          )}
          {s.docker.available && s.containers.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium text-muted-foreground">Ollama containers found</div>
              {s.containers.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm">
                  <input type="radio" name="ollama-container" checked={chosen?.name === c.name} onChange={() => set({ container: c.name })} />
                  <BoxIcon className="size-4 text-muted-foreground" />
                  <span className="font-mono">{c.name}</span>
                  <Badge variant={c.state === 'running' ? 'success' : 'secondary'}>{c.state}</Badge>
                  {c.managed && <Badge variant="info">installed by Orrery</Badge>}
                  {c.hostPort && <span className="text-xs text-muted-foreground">port {c.hostPort}</span>}
                </label>
              ))}
              {chosen && (
                <div className="flex flex-wrap gap-2">
                  {chosen.state !== 'running' && (
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void container('start')}>
                      <PlayIcon /> Start
                    </Button>
                  )}
                  {chosen.state === 'running' && (
                    <Button size="sm" variant="outline" disabled={!!busy || (s.enabled && isDefault)} onClick={() => void container('stop')}>
                      <SquareIcon /> Stop
                    </Button>
                  )}
                  {chosen.managed && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      disabled={!!busy || (s.enabled && isDefault)}
                      title="Removes the container; the downloaded models stay in its volume"
                      onClick={() => void container('remove')}
                    >
                      <Trash2Icon /> Remove container
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {s.docker.available && !managed && (
            <div className="flex flex-col gap-2 rounded-md border border-dashed p-3">
              <div className="text-sm font-medium">{s.containers.length ? 'Or install a new Ollama container' : 'Ollama is not installed in Docker'}</div>
              <p className="text-xs text-muted-foreground">
                Pulls the <span className="font-mono">ollama/ollama</span> image and starts a container with a volume for the models. The API is published on
                localhost only.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {s.docker.nvidia && (
                  <Label className="cursor-pointer text-xs font-normal">
                    <Switch checked={gpu} onCheckedChange={setGpu} /> Use the NVIDIA GPU
                  </Label>
                )}
                <Button size="sm" disabled={!!busy || installing} onClick={() => void startInstall()}>
                  {installing ? <Spinner /> : <DownloadIcon />} Install Ollama
                </Button>
              </div>
            </div>
          )}
          {install && <InstallLog job={install} />}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Server address" hint="The Ollama host, for example http://gpu-box:11434. A /v1 or /api suffix is removed.">
            <Input className="font-mono" value={form.remoteUrl} placeholder="http://localhost:11434" onChange={(e) => set({ remoteUrl: e.target.value })} />
          </Field>
          <Field
            label="API key (optional)"
            hint={form.apiKey === MASK ? 'A key is stored. Clear the field to delete it.' : 'Only for servers behind a proxy that asks for a bearer key.'}
          >
            <Input type="password" autoComplete="new-password" value={form.apiKey} onChange={(e) => set({ apiKey: e.target.value })} />
          </Field>
          <Field label="RAM of that machine, GB (optional)" hint="Used to judge which models fit. Orrery cannot read a remote machine.">
            <Input inputMode="decimal" value={form.hostMemGb} placeholder="32" onChange={(e) => set({ hostMemGb: e.target.value })} />
          </Field>
          <Field label="GPU memory, GB (optional)" hint="Leave empty for a CPU-only machine.">
            <Input inputMode="decimal" value={form.hostVramGb} placeholder="24" onChange={(e) => set({ hostVramGb: e.target.value })} />
          </Field>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Context length, tokens"
          hint={
            form.mode === 'docker'
              ? 'Given to every model of a container Orrery installs. A longer context needs more memory.'
              : 'Used to judge which models fit. Set it on the server with OLLAMA_CONTEXT_LENGTH.'
          }
        >
          <Input inputMode="numeric" value={form.contextLength} onChange={(e) => set({ contextLength: e.target.value })} />
        </Field>
        <div className="flex items-end">
          <Button variant="outline" disabled={!!busy || installing || (form.mode === 'remote' && !form.remoteUrl.trim())} onClick={() => void connect()}>
            {busy === 'connect' ? <Spinner /> : <PlugZapIcon />} {s.enabled ? 'Save and test connection' : 'Test connection and enable'}
          </Button>
        </div>
      </div>

      {message && (
        <Alert variant={message.ok ? 'info' : 'destructive'}>
          <AlertDescription>{message.text}</AlertDescription>
        </Alert>
      )}
      {!message && s.enabled && !s.reachable && s.error && (
        <Alert variant="destructive">
          <AlertDescription>{s.error}</AlertDescription>
        </Alert>
      )}

      {s.reachable && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className="text-sm font-medium">Installed models ({s.installed.length})</span>
              <span className="text-xs text-muted-foreground">
                <HostLine host={s.host} />
              </span>
            </div>
            <Button size="sm" onClick={() => setSearching(true)}>
              <SearchIcon /> Find and install models
            </Button>
          </div>
          {s.installed.length === 0 && <p className="text-sm text-muted-foreground">No model is installed yet. Find one that fits this machine.</p>}
          {s.installed.map((m) => (
            <div key={m.name} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-mono">{m.name}</span>
                {m.loaded && (
                  <Badge variant="success" title="Loaded in memory now">
                    loaded{m.loadedVramBytes && m.loadedBytes ? ` · ${Math.round((m.loadedVramBytes / m.loadedBytes) * 100)}% on GPU` : ''}
                  </Badge>
                )}
                <span className="text-xs text-muted-foreground">
                  {[m.parameterSize, m.quantization, m.family, bytes(m.sizeBytes)].filter(Boolean).join(' · ')}
                </span>
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                title="Delete the model from disk"
                disabled={!!busy}
                onClick={() => void remove(m.name)}
              >
                {removing === m.name ? <Spinner /> : <Trash2Icon />}
              </Button>
            </div>
          ))}
          {running.length > 0 && <p className="text-xs text-muted-foreground">Downloading: {running.map((p) => p.model).join(', ')}</p>}
        </div>
      )}
      <OllamaSearchDialog
        open={searching}
        onClose={() => {
          setSearching(false);
          status.reload();
        }}
        initialPulls={pulls}
        onChanged={() => {
          status.reload();
          settingsChanged();
        }}
        contextLength={Number(form.contextLength) || s.settings.contextLength || 16384}
      />
    </div>
  );
}
