import { describe, expect, it } from 'vitest';
import {
  builtinCatalog,
  builtinVariants,
  parseContext,
  parseCount,
  parseFileSize,
  parseSearch,
  parseTags,
  searchBuiltin,
  variantsFromSizes,
} from '../server/ollama/search';

const RESULT = `
<ul>
  <li x-test-model class="flex">
    <a href="/library/qwen3" class="group">
      <div><h2><span x-test-search-response-title class="font-medium">qwen3</span></h2>
      <p class="max-w-lg break-words">Qwen3 is the latest generation of large language models &amp; more.</p></div>
      <div>
        <span class="rounded">tools</span>
        <span class="rounded">thinking</span>
        <span class="rounded">0.6b</span>
        <span class="rounded">8b</span>
        <span class="rounded">32b</span>
      </div>
      <p><span title="9,230,000 downloads">9.2M</span> Pulls <span >58 Tags</span> <span class="flex-none" title="Updated 1 week ago">1w</span></p>
    </a>
  </li>
  <li x-test-model>
    <a href="/library/nomic-embed-text"><p>An embedding model.</p><span class="rounded">embedding</span></a>
  </li>
  <li><a href="/about">not a model</a></li>
</ul>`;

describe('parseCount', () => {
  it('reads abbreviated counts', () => {
    expect(parseCount('9.2M')).toBe(9_200_000);
    expect(parseCount('120K')).toBe(120_000);
    expect(parseCount('1,234')).toBe(1234);
    expect(parseCount('lots')).toBeUndefined();
  });
});

describe('parseSearch', () => {
  it('reads name, description, capabilities and sizes', () => {
    const models = parseSearch(RESULT);
    expect(models.map((m) => m.name)).toEqual(['qwen3', 'nomic-embed-text']);
    const q = models[0];
    expect(q.description).toBe('Qwen3 is the latest generation of large language models & more.');
    expect(q.capabilities).toEqual(['tools', 'thinking']);
    expect(q.sizes).toEqual(['0.6b', '8b', '32b']);
    expect(q.tags).toBe(58);
    expect(q.pulls).toBe(9_230_000);
    expect(models[1].capabilities).toEqual(['embedding']);
  });

  it('returns nothing for a page without models', () => {
    expect(parseSearch('<html><body>Oops</body></html>')).toEqual([]);
  });
});

describe('parseFileSize and parseContext', () => {
  it('reads sizes and contexts', () => {
    expect(parseFileSize('5.2GB')).toBe(5_200_000_000);
    expect(parseFileSize('523MB')).toBe(523_000_000);
    expect(parseFileSize('big')).toBeUndefined();
    expect(parseContext('40K')).toBe(40 * 1024);
    expect(parseContext('1M')).toBe(1024 * 1024);
  });
});

describe('parseTags', () => {
  it('reads one variant per tag with its size and context', () => {
    const html = `
      <a href="/library/qwen3:8b" class="md:hidden flex"><div>a1b2c3d4e5f6 · 5.2GB · 40K context window · Text input</div></a>
      <a href="/library/qwen3:8b" class="md:hidden flex"><div>a1b2c3d4e5f6 · 5.2GB · 40K context window · Text input</div></a>
      <a href="/library/gemma3:4b" class="md:hidden flex"><div>0123456789ab · 3.3GB · 128K context window · Text, Image input</div></a>
      <a href="/library/gemma3:broken" class="md:hidden flex"><div>no size here</div></a>`;
    const tags = parseTags(html);
    expect(tags.map((t) => t.tag)).toEqual(['qwen3:8b', 'gemma3:4b']);
    expect(tags[0]).toMatchObject({ sizeBytes: 5_200_000_000, context: 40 * 1024, digest: 'a1b2c3d4e5f6', inputs: ['text'] });
    expect(tags[1].inputs).toEqual(['text', 'image']);
  });
});

describe('built-in catalog', () => {
  it('has models with sizes and finds them by name and capability', () => {
    expect(builtinCatalog().length).toBeGreaterThan(10);
    expect(searchBuiltin('qwen').every((m) => m.name.includes('qwen') || m.description.toLowerCase().includes('qwen'))).toBe(true);
    expect(searchBuiltin('', 'embedding').every((m) => m.capabilities.includes('embedding'))).toBe(true);
  });

  it('lists variants with approximate sizes', () => {
    const variants = builtinVariants('llama3.1');
    expect(variants.some((v) => v.tag === 'llama3.1:8b')).toBe(true);
    expect(variants.every((v) => v.sizeBytes > 0)).toBe(true);
    const guessed = variantsFromSizes({ name: 'x', sizes: ['7b'], capabilities: [], context: 8192 });
    expect(guessed[0]).toMatchObject({ tag: 'x:7b', approximate: true });
  });
});
