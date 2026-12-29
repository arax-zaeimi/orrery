import { HistoryIcon, RefreshCwIcon, ScrollTextIcon } from 'lucide-react';
import { useDeferredValue, useState } from 'react';

import { EmptyState, PageHeader } from '@/components/layout';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { timeAgo, useLoad } from '../api';

export interface AuditRow {
  id: number;
  ts: number;
  server: string;
  tool: string;
  source: string;
  args: string;
  ok: number;
  duration_ms: number;
  error?: string;
}

/** A change made in the app: who called which endpoint, on what. */
export interface ChangeRow {
  id: number;
  ts: number;
  actor: 'user' | 'chat' | 'app';
  /** Feature the endpoint belongs to. */
  area: string;
  action: string;
  target?: string | null;
  ok: number;
  detail?: string | null;
}

const ACTORS: Record<ChangeRow['actor'], string> = { user: 'You', chat: 'Chat', app: 'App' };

export function AuditPage({ tab, navigate }: { tab?: string; navigate: (path: string) => void }) {
  const [tick, setTick] = useState(0);
  return (
    <div className="page">
      <PageHeader
        title="Audit"
        description="Every tool call of chats, agents and automations, and every change made in the app. Secrets are masked."
        actions={
          <Button variant="outline" onClick={() => setTick((t) => t + 1)}>
            <RefreshCwIcon /> Refresh
          </Button>
        }
      />
      <Tabs value={tab === 'changes' ? 'changes' : 'calls'} onValueChange={(v) => navigate(v === 'changes' ? '/audit/changes' : '/audit')}>
        <TabsList>
          <TabsTrigger value="calls">Tool calls</TabsTrigger>
          <TabsTrigger value="changes">Changes</TabsTrigger>
        </TabsList>
        <TabsContent value="calls">
          <ToolCalls tick={tick} />
        </TabsContent>
        <TabsContent value="changes">
          <Changes tick={tick} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Changes({ tick }: { tick: number }) {
  const [text, setText] = useState('');
  const [actor, setActor] = useState('');
  const [failed, setFailed] = useState(false);
  const q = useDeferredValue(text.trim());
  const filter = new URLSearchParams({ limit: '300', ...(q && { q }), ...(actor && { actor }), ...(failed && { failed: '1' }) });
  const list = useLoad<ChangeRow[]>(`/api/audit/changes?${filter}`, [tick]);
  const filtered = !!(q || actor || failed);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          aria-label="Search changes"
          placeholder="Search action, target or detail"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-72"
        />
        <NativeSelect aria-label="Who" value={actor} onChange={(e) => setActor(e.target.value)} className="w-40">
          <option value="">Anyone</option>
          {Object.entries(ACTORS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={failed} onCheckedChange={setFailed} /> Failed only
        </label>
      </div>
      {list.error && <div className="text-sm text-destructive">{list.error}</div>}
      {list.data?.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon />}
          title={filtered ? 'No matching changes' : 'No changes yet'}
          description={filtered ? 'Try another search or clear the filters.' : 'Changes to settings, runs, tests and everything else in the app appear here.'}
        />
      ) : (
        <Card className="py-0">
          <Table className="text-sm">
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>Area</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data?.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground" title={new Date(r.ts).toLocaleString()}>
                    {timeAgo(r.ts)}
                  </TableCell>
                  <TableCell>{ACTORS[r.actor] ?? r.actor}</TableCell>
                  <TableCell className="font-medium">{r.area}</TableCell>
                  <TableCell className="font-mono text-xs">{r.action}</TableCell>
                  <TableCell className="max-w-56 truncate font-mono text-xs text-muted-foreground" title={r.target ?? undefined}>
                    {r.target}
                  </TableCell>
                  <TableCell>
                    <Badge variant={r.ok ? 'success' : 'destructive'}>{r.ok ? 'ok' : 'failed'}</Badge>
                  </TableCell>
                  <TableCell className="max-w-md truncate text-xs text-muted-foreground" title={r.detail ?? undefined}>
                    {r.detail}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function ToolCalls({ tick }: { tick: number }) {
  const list = useLoad<AuditRow[]>('/api/audit?limit=300', [tick]);
  return (
    <>
      {list.data?.length === 0 ? (
        <EmptyState icon={<ScrollTextIcon />} title="No tool calls yet" description="Tool calls appear here once an agent uses an MCP server." />
      ) : (
        <Card className="py-0">
          <Table className="text-sm">
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Server</TableHead>
                <TableHead>Tool</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Arguments</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data?.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{timeAgo(r.ts)}</TableCell>
                  <TableCell className="font-medium">{r.server}</TableCell>
                  <TableCell className="font-mono text-xs">{r.tool}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.source}</TableCell>
                  <TableCell className="max-w-56">
                    <Badge variant={r.ok ? 'success' : 'destructive'}>
                      {r.ok ? 'ok' : 'error'} {r.duration_ms}ms
                    </Badge>
                    {r.error && <div className="mt-1 truncate text-xs text-destructive">{r.error}</div>}
                  </TableCell>
                  <TableCell className="max-w-md truncate font-mono text-xs text-muted-foreground" title={r.args}>
                    {r.args}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}
