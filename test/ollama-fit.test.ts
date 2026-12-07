import { describe, expect, it } from 'vitest';
import { type HostResources, assessFit, memoryNeededGb, paramsOf, sizeFromParams } from '../server/ollama/fit';

const GB = 1024 ** 3;
const gpuBox: HostResources = { source: 'configured', memTotalGb: 32, memFreeGb: 24, vramTotalGb: 12, vramFreeGb: 11 };
const cpuBox: HostResources = { source: 'configured', memTotalGb: 16, memFreeGb: 12 };

describe('paramsOf', () => {
  it('reads size labels', () => {
    expect(paramsOf('8b')).toBe(8);
    expect(paramsOf('0.6B')).toBe(0.6);
    expect(paramsOf('270m')).toBeCloseTo(0.27);
    expect(paramsOf('e2b')).toBe(2);
    expect(paramsOf('latest')).toBeUndefined();
    expect(paramsOf('8b-instruct-q4_K_M')).toBeUndefined();
  });
});

describe('memoryNeededGb', () => {
  it('adds the KV cache of the context to the weights', () => {
    const small = memoryNeededGb(5 * GB, 8, 4096);
    const large = memoryNeededGb(5 * GB, 8, 32768);
    expect(small).toBeGreaterThan(5);
    expect(large).toBeGreaterThan(small);
  });
});

describe('assessFit', () => {
  it('puts a small model on the GPU', () => {
    const fit = assessFit(4.9 * GB, 8, 8192, gpuBox);
    expect(fit.verdict).toBe('gpu');
    expect(fit.tokensPerSecond).toBeGreaterThan(20);
  });

  it('splits a model larger than the GPU between GPU and RAM', () => {
    const fit = assessFit(sizeFromParams(32), 32, 8192, gpuBox);
    expect(fit.verdict).toBe('partial');
  });

  it('runs on the CPU without a GPU, slower than on the GPU', () => {
    const cpu = assessFit(4.9 * GB, 8, 8192, cpuBox);
    const gpu = assessFit(4.9 * GB, 8, 8192, gpuBox);
    expect(cpu.verdict).toBe('cpu');
    expect(cpu.tokensPerSecond).toBeLessThan(gpu.tokensPerSecond!);
  });

  it('says too large when memory cannot hold it', () => {
    const fit = assessFit(sizeFromParams(70), 70, 8192, cpuBox);
    expect(fit.verdict).toBe('too-large');
    expect(fit.tokensPerSecond).toBeUndefined();
  });

  it('does not judge when the machine is unknown', () => {
    expect(assessFit(4.9 * GB, 8, 8192, { source: 'unknown' }).verdict).toBe('unknown');
  });

  it('needs more memory for a longer context', () => {
    const short = assessFit(8 * GB, 14, 4096, cpuBox);
    const long = assessFit(8 * GB, 14, 131072, cpuBox);
    expect(long.needGb).toBeGreaterThan(short.needGb);
  });
});
