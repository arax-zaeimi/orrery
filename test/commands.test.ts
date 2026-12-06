import { describe, expect, it } from 'vitest';
import { type Command, filterCommands } from '../web/src/lib/commands';

const cmd = (id: string, label: string, group: string, keywords?: string): Command => ({ id, label, group, keywords, run: () => undefined });
const all = [
  cmd('chat', 'Chat', 'Work'),
  cmd('runs', 'Runs', 'Work'),
  cmd('mcp', 'MCP servers', 'Agents'),
  cmd('s-acc', 'Settings: Accounts', 'Settings', 'identities sign in'),
  cmd('t-nord', 'Theme: Nord', 'Appearance', 'color dark'),
];
const ids = (q: string): string[] => filterCommands(all, q).map((c) => c.id);

describe('filterCommands', () => {
  it('returns everything for an empty query', () => {
    expect(ids('')).toEqual(['chat', 'runs', 'mcp', 's-acc', 't-nord']);
    expect(ids('   ')).toHaveLength(5);
  });

  it('matches case-insensitively on the label', () => {
    expect(ids('RUN')).toEqual(['runs']);
  });

  it('needs every word to match somewhere in label, group or keywords', () => {
    expect(ids('settings sign')).toEqual(['s-acc']);
    expect(ids('work chat')).toEqual(['chat']);
    expect(ids('nord banana')).toEqual([]);
  });

  it('finds a command by its keywords', () => {
    expect(ids('color')).toEqual(['t-nord']);
  });

  it('puts label matches before group-only matches', () => {
    // "work" is the group of Chat and Runs, but a label for none of them; "Settings: Accounts" mentions "settings" in its label.
    expect(ids('settings')[0]).toBe('s-acc');
    const withLabel = [cmd('a', 'Alpha', 'Beta'), cmd('b', 'Beta thing', 'Other')];
    expect(filterCommands(withLabel, 'beta').map((c) => c.id)).toEqual(['b', 'a']);
  });
});
