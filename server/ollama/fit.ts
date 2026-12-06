/**
 * Whether a model fits the machine that will run it. The numbers are estimates (a quantised model needs about its file
 * size in memory, plus the KV cache of the context and some overhead), good enough to say "fast on the GPU", "will run
 * on the CPU, slowly" or "too large", which is what the user needs to decide.
 */

export interface HostResources {
  /** RAM of the machine running Ollama, in GB. */
  memTotalGb?: number;
  memFreeGb?: number;
  /** GPU memory in GB; undefined without a GPU or when unknown. */
  vramTotalGb?: number;
  vramFreeGb?: number;
  cpuCores?: number;
  /** Where the numbers come from, so the UI can say how much to trust them. */
  source: 'docker' | 'host' | 'configured' | 'unknown';
  gpuName?: string;
}

export type FitVerdict = 'gpu' | 'partial' | 'cpu' | 'tight' | 'too-large' | 'unknown';

export interface Fit {
  verdict: FitVerdict;
  /** Memory the model needs while loaded, in GB. */
  needGb: number;
  /** Rough generation speed in tokens per second; undefined when it cannot be told. */
  tokensPerSecond?: number;
  /** One sentence for the user. */
  message: string;
}

const GB = 1024 ** 3;
const OVERHEAD_GB = 0.6;
/** What the operating system and the app keep for themselves when the model runs from RAM. */
const RAM_RESERVE_GB = 1.5;
/** KV cache in GB per billion parameters per 1K tokens of context (fp16, grouped-query attention). */
const KV_GB_PER_B_PER_KTOKEN = 0.016;
/** Usable memory bandwidth of a typical desktop, in GB/s: CPU generation is bound by reading the weights once per token. */
const RAM_BANDWIDTH_GBS = 25;
const VRAM_BANDWIDTH_GBS = 300;

export const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Parameter counts of a size label: 8b -> 8, 270m -> 0.27, e2b -> 2. */
export function paramsOf(label: string): number | undefined {
  const m = /^e?(\d+(?:\.\d+)?)\s*([bm])$/i.exec(label.trim());
  if (!m) {
    return undefined;
  }
  const n = Number(m[1]);

  return m[2].toLowerCase() === 'm' ? n / 1000 : n;
}

/** The file size of a quantised model when only its parameter count is known (about 4.5 bits per weight). */
export function sizeFromParams(paramsB: number): number {
  return Math.round(paramsB * 0.6 * GB);
}

/** Memory a model needs loaded, with the KV cache of `contextTokens`. */
export function memoryNeededGb(sizeBytes: number, paramsB: number | undefined, contextTokens: number): number {
  const weights = sizeBytes / GB;
  const params = paramsB ?? weights / 0.6;
  const kv = params * (contextTokens / 1024) * KV_GB_PER_B_PER_KTOKEN;

  return round1(weights + kv + OVERHEAD_GB);
}

export function assessFit(sizeBytes: number, paramsB: number | undefined, contextTokens: number, host: HostResources): Fit {
  const need = memoryNeededGb(sizeBytes, paramsB, contextTokens);
  const weights = sizeBytes / GB;
  const vram = host.vramFreeGb ?? host.vramTotalGb;
  const ram = host.memFreeGb ?? host.memTotalGb;
  const speed = (bandwidth: number): number => Math.max(1, Math.round(bandwidth / Math.max(weights, 0.1)));
  if (vram === undefined && ram === undefined) {
    return {
      verdict: 'unknown',
      needGb: need,
      message: `Needs about ${need} GB. The memory of the machine running Ollama is not known: enter it in the Ollama settings to see whether it fits.`,
    };
  }
  if (vram !== undefined && need <= vram * 0.95) {
    return { verdict: 'gpu', needGb: need, tokensPerSecond: speed(VRAM_BANDWIDTH_GBS), message: `Fits in GPU memory (${need} of ${round1(vram)} GB): fast.` };
  }
  const usableRam = ram === undefined ? undefined : Math.max(0, ram - RAM_RESERVE_GB);
  if (vram !== undefined && usableRam !== undefined && need <= vram * 0.95 + usableRam && vram > 1) {
    return {
      verdict: 'partial',
      needGb: need,
      tokensPerSecond: speed(RAM_BANDWIDTH_GBS * 1.6),
      message: `Needs ${need} GB: part on the GPU (${round1(vram)} GB), the rest in RAM. Slower than a full fit.`,
    };
  }
  if (usableRam !== undefined && need <= usableRam * 0.8) {
    return {
      verdict: 'cpu',
      needGb: need,
      tokensPerSecond: speed(RAM_BANDWIDTH_GBS),
      message: `Runs from RAM (${need} of ${round1(ram!)} GB free), on the CPU: expect roughly ${speed(RAM_BANDWIDTH_GBS)} tokens/s.`,
    };
  }
  if (usableRam !== undefined && need <= usableRam) {
    return {
      verdict: 'tight',
      needGb: need,
      tokensPerSecond: speed(RAM_BANDWIDTH_GBS),
      message: `Needs ${need} GB of ${round1(ram!)} GB free: it may run, but the machine will be close to swapping.`,
    };
  }

  return {
    verdict: 'too-large',
    needGb: need,
    message: `Needs about ${need} GB, more than this machine has free (${round1((vram ?? 0) + (usableRam ?? 0))} GB usable). Pick a smaller model or a lower quantisation.`,
  };
}

export const FIT_RANK: Record<FitVerdict, number> = { gpu: 0, partial: 1, cpu: 2, tight: 3, unknown: 4, 'too-large': 5 };
