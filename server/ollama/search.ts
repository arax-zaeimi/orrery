import { errorMessage } from '../util.js';
import { paramsOf, sizeFromParams } from './fit.js';

/** A model of the Ollama library as the search lists it. */
export interface LibraryModel {
  name: string;
  description: string;
  /** vision, tools, thinking, embedding, cloud */
  capabilities: string[];
  /** Parameter sizes it comes in: 8b, 70b... */
  sizes: string[];
  pulls?: number;
  tags?: number;
  updated?: string;
  /** From the built-in list: sizes are approximate and the listing may be out of date. */
  builtin?: boolean;
  /** Context window in tokens, when known. */
  context?: number;
}

/** One downloadable variant (a tag) of a model. */
export interface ModelVariant {
  tag: string;
  digest?: string;
  sizeBytes: number;
  /** Context window in tokens. */
  context?: number;
  inputs: string[];
  /** The size was worked out from the parameter count, not read from the library. */
  approximate?: boolean;
}

const KNOWN_CAPABILITIES = ['vision', 'tools', 'thinking', 'embedding', 'cloud'];
const SIZE_LABEL = /^e?\d+(?:\.\d+)?\s?[bm]$/i;

const decode = (s: string): string =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const strip = (html: string): string => decode(html.replace(/<[^>]+>/g, ' '));

/** "8.5M" or "120K" or "1,234" to a number. */
export function parseCount(text: string): number | undefined {
  const m = /^([\d,.]+)\s*([KMB])?$/i.exec(text.trim());
  if (!m) {
    return undefined;
  }
  const n = Number(m[1].replace(/,/g, ''));
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? '').toUpperCase() as 'K' | 'M' | 'B'] ?? 1;

  return Number.isFinite(n) ? Math.round(n * mult) : undefined;
}

/**
 * The results of ollama.com/search. The page has no stable markup contract, so this reads what it can (a link per
 * model, the description, small badges for capabilities and sizes) and ignores the rest.
 */
export function parseSearch(html: string): LibraryModel[] {
  const out: LibraryModel[] = [];
  for (const block of html.split(/<li[\s>]/i).slice(1)) {
    const item = block.split(/<\/li>/i)[0];
    const href = /href="\/library\/([^"?#:]+)"/i.exec(item) ?? /href="\/([\w.-]+\/[\w.-]+)"/i.exec(item);
    if (!href) {
      continue;
    }
    const description = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(item);
    // Capability and size badges are styled pills; plain spans hold the counts ("8.5M" pulls must not read as 8.5M parameters).
    const badges = [...item.matchAll(/<span\s[^>]*class="[^"]+"[^>]*>\s*([^<]{1,20}?)\s*<\/span>/gi)].map((m) => decode(m[1]));
    const downloads = /title="([\d,]+) downloads"/i.exec(item);
    const tags = /([\d,]+)\s*tags?\b/i.exec(strip(item));
    const updated = /title="Updated ([^"]+)"/i.exec(item);
    out.push({
      name: href[1],
      description: description ? strip(description[1]) : '',
      capabilities: KNOWN_CAPABILITIES.filter((c) => badges.some((b) => b.toLowerCase() === c)),
      sizes: [...new Set(badges.filter((b) => SIZE_LABEL.test(b)).map((b) => b.toLowerCase().replace(/\s/g, '')))],
      pulls: downloads ? parseCount(downloads[1]) : undefined,
      tags: tags ? parseCount(tags[1]) : undefined,
      updated: updated?.[1],
    });
  }

  return out;
}

const UNIT: Record<string, number> = { KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };

/** "5.2GB" to bytes (Ollama's library uses decimal units). */
export function parseFileSize(text: string): number | undefined {
  const m = /^([\d.]+)\s*(KB|MB|GB|TB)$/i.exec(text.trim());

  return m ? Math.round(Number(m[1]) * UNIT[m[2].toUpperCase()]) : undefined;
}

/** "256K" or "40K" or "1M" tokens. */
export function parseContext(text: string): number | undefined {
  const m = /^(\d+(?:\.\d+)?)\s*([KM])$/i.exec(text.trim());

  return m ? Math.round(Number(m[1]) * (m[2].toUpperCase() === 'M' ? 1024 * 1024 : 1024)) : undefined;
}

/** The tags page of a model: one entry per downloadable variant with its exact size and context window. */
export function parseTags(html: string): ModelVariant[] {
  const seen = new Set<string>();
  const out: ModelVariant[] = [];
  // The page has a compact block per tag (for narrow screens) holding "digest · 5.2GB · 40K context window · Text input".
  const link = /<a href="\/library\/([^"]+:[^"]+)"[^>]*class="md:hidden[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(link)) {
    const tag = decode(m[1]);
    if (seen.has(tag)) {
      continue;
    }
    const text = strip(m[2]);
    const size = /([\d.]+\s?(?:KB|MB|GB|TB))/i.exec(text);
    const bytes = size ? parseFileSize(size[1]) : undefined;
    if (!bytes) {
      continue;
    }
    seen.add(tag);
    const ctx = /(\d+(?:\.\d+)?\s?[KM])\s*context/i.exec(text);
    const digest = /\b([0-9a-f]{12})\b/.exec(text);
    out.push({
      tag,
      digest: digest?.[1],
      sizeBytes: bytes,
      context: ctx ? parseContext(ctx[1]) : undefined,
      inputs: /\bimage\b/i.test(text) ? ['text', 'image'] : ['text'],
    });
  }

  return out;
}

/* ---------- the built-in list, for when ollama.com cannot be reached ---------- */

type Entry = [name: string, description: string, capabilities: string, sizes: [label: string, gb: number][], contextK: number];

const BUILTIN: Entry[] = [
  [
    'llama3.1',
    "Meta's Llama 3.1: a general model with tool calling.",
    'tools',
    [
      ['8b', 4.9],
      ['70b', 43],
      ['405b', 243],
    ],
    128,
  ],
  [
    'llama3.2',
    'Small Llama models for laptops and quick tasks.',
    'tools',
    [
      ['1b', 1.3],
      ['3b', 2.0],
    ],
    128,
  ],
  ['llama3.3', 'Llama 3.3 70B: close to the 405B model at a fraction of the size.', 'tools', [['70b', 43]], 128],
  [
    'qwen3',
    'Qwen3: dense and mixture-of-experts models with thinking and tool calling.',
    'tools,thinking',
    [
      ['0.6b', 0.5],
      ['1.7b', 1.4],
      ['4b', 2.5],
      ['8b', 5.2],
      ['14b', 9.3],
      ['30b', 19],
      ['32b', 20],
    ],
    40,
  ],
  ['qwen3-coder', 'Qwen3-Coder: agentic coding model.', 'tools', [['30b', 19]], 256],
  [
    'qwen2.5-coder',
    'Qwen2.5-Coder: code generation, reasoning and fixing.',
    'tools',
    [
      ['1.5b', 1.0],
      ['3b', 1.9],
      ['7b', 4.7],
      ['14b', 9.0],
      ['32b', 20],
    ],
    32,
  ],
  [
    'gpt-oss',
    "OpenAI's open-weight reasoning models.",
    'tools,thinking',
    [
      ['20b', 14],
      ['120b', 65],
    ],
    128,
  ],
  [
    'deepseek-r1',
    'DeepSeek-R1: reasoning models that think before they answer.',
    'thinking',
    [
      ['1.5b', 1.1],
      ['7b', 4.7],
      ['8b', 5.2],
      ['14b', 9.0],
      ['32b', 20],
      ['70b', 43],
    ],
    128,
  ],
  [
    'gemma3',
    "Google's Gemma 3: multimodal models with a long context.",
    'vision',
    [
      ['1b', 0.8],
      ['4b', 3.3],
      ['12b', 8.1],
      ['27b', 17],
    ],
    128,
  ],
  ['mistral', 'Mistral 7B: a fast general model with tool calling.', 'tools', [['7b', 4.4]], 32],
  ['mistral-small', 'Mistral Small 24B: strong all-rounder with tools and vision.', 'tools,vision', [['24b', 15]], 128],
  ['devstral', 'Devstral: an agentic coding model from Mistral.', 'tools', [['24b', 14]], 128],
  ['phi4', "Microsoft's Phi-4: a 14B model with strong reasoning for its size.", '', [['14b', 9.1]], 16],
  ['phi4-mini', 'Phi-4-mini: small, multilingual, with tool calling.', 'tools', [['3.8b', 2.5]], 128],
  [
    'granite3.3',
    'IBM Granite 3.3: instruction models with tool calling.',
    'tools',
    [
      ['2b', 1.5],
      ['8b', 4.9],
    ],
    128,
  ],
  [
    'llava',
    'LLaVA: a vision and language model.',
    'vision',
    [
      ['7b', 4.7],
      ['13b', 8.0],
    ],
    32,
  ],
  [
    'smollm2',
    'SmolLM2: very small models for constrained devices.',
    'tools',
    [
      ['135m', 0.27],
      ['360m', 0.73],
      ['1.7b', 1.8],
    ],
    8,
  ],
  ['nomic-embed-text', 'A high-performing open embedding model.', 'embedding', [['137m', 0.27]], 8],
  ['mxbai-embed-large', 'State-of-the-art large embedding model.', 'embedding', [['335m', 0.67]], 0.5],
];

export function builtinCatalog(): LibraryModel[] {
  return BUILTIN.map(([name, description, caps, sizes, ctx]) => ({
    name,
    description,
    capabilities: caps ? caps.split(',') : [],
    sizes: sizes.map(([l]) => l),
    builtin: true,
    context: Math.round(ctx * 1024),
  }));
}

/** Variants of a built-in model, with approximate sizes. */
export function builtinVariants(name: string): ModelVariant[] {
  const entry = BUILTIN.find((e) => e[0] === name);

  return (entry?.[3] ?? []).map(([label, gb]) => ({
    tag: `${name}:${label}`,
    sizeBytes: Math.round(gb * 1e9),
    context: Math.round(entry![4] * 1024),
    inputs: entry![2].includes('vision') ? ['text', 'image'] : ['text'],
    approximate: true,
  }));
}

/** Variants worked out from the sizes a search result lists, when the tags page cannot be read. */
export function variantsFromSizes(model: Pick<LibraryModel, 'name' | 'sizes' | 'context' | 'capabilities'>): ModelVariant[] {
  return model.sizes.flatMap((label) => {
    const params = paramsOf(label);

    return params === undefined
      ? []
      : [
          {
            tag: `${model.name}:${label}`,
            sizeBytes: sizeFromParams(params),
            context: model.context,
            inputs: model.capabilities.includes('vision') ? ['text', 'image'] : ['text'],
            approximate: true,
          },
        ];
  });
}

/* ---------- reading ollama.com ---------- */

const SITE = 'https://ollama.com';
const TTL_MS = 10 * 60_000;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) {
    return hit.value as T;
  }
  const value = await load();
  cache.set(key, { at: Date.now(), value });

  return value;
}

async function page(path: string): Promise<string> {
  const res = await fetch(`${SITE}${path}`, { headers: { Accept: 'text/html', 'User-Agent': 'Orrery' }, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) {
    throw new Error(`ollama.com answered ${res.status}`);
  }

  return res.text();
}

export interface SearchResult {
  models: LibraryModel[];
  /** The live search could not be read; these come from the built-in list. */
  offline?: string;
}

export const SORTS = ['popular', 'newest'] as const;
export type Sort = (typeof SORTS)[number];

/** Filters the built-in list like the site search would. */
export function searchBuiltin(query: string, capability?: string): LibraryModel[] {
  const q = query.trim().toLowerCase();

  return builtinCatalog().filter((m) => (!capability || m.capabilities.includes(capability)) && (!q || `${m.name} ${m.description}`.toLowerCase().includes(q)));
}

export async function searchLibrary(query: string, opts: { capability?: string; sort?: Sort } = {}): Promise<SearchResult> {
  const params = new URLSearchParams();
  if (query.trim()) {
    params.set('q', query.trim().slice(0, 100));
  }
  if (opts.capability && KNOWN_CAPABILITIES.includes(opts.capability)) {
    params.set('c', opts.capability);
  }
  if (opts.sort === 'newest') {
    params.set('o', 'newest');
  }
  try {
    const models = await cached(`search:${params.toString()}`, async () => parseSearch(await page(`/search?${params.toString()}`)));
    if (!models.length && !query.trim()) {
      throw new Error('the page had no models in a format this version reads');
    }

    return { models };
  } catch (e) {
    return { models: searchBuiltin(query, opts.capability), offline: errorMessage(e) };
  }
}

/** The variants of a library model: exact from the tags page, else estimated from the sizes the search shows. */
export async function libraryVariants(
  model: LibraryModel | { name: string; sizes?: string[]; capabilities?: string[]; context?: number },
): Promise<ModelVariant[]> {
  if (!/^[\w.-]+(?:\/[\w.-]+)?$/.test(model.name)) {
    throw new Error('Not a model name.');
  }
  try {
    const variants = await cached(`tags:${model.name}`, async () => parseTags(await page(`/library/${model.name}/tags`)));
    if (variants.length) {
      return variants;
    }
  } catch {
    // Falls through to the estimates.
  }
  const builtin = builtinVariants(model.name);

  return builtin.length
    ? builtin
    : variantsFromSizes({ name: model.name, sizes: model.sizes ?? [], context: model.context, capabilities: model.capabilities ?? [] });
}
