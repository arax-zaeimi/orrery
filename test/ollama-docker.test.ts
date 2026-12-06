import { describe, expect, it } from 'vitest';
import { normalizeBaseUrl } from '../server/ollama/client';
import { MANAGED_CONTAINER, publishedPort, runArgs } from '../server/ollama/docker';

describe('publishedPort', () => {
  it('finds the host port published for Ollama', () => {
    expect(publishedPort('127.0.0.1:11434->11434/tcp')).toBe(11434);
    expect(publishedPort('0.0.0.0:8080->11434/tcp, :::8080->11434/tcp')).toBe(8080);
    expect(publishedPort('11434/tcp')).toBeUndefined();
    expect(publishedPort(undefined)).toBeUndefined();
  });
});

describe('runArgs', () => {
  it('starts a named, persistent container with the context length', () => {
    const args = runArgs({ contextLength: 16384, gpu: false, publish: true }, []);
    expect(args.slice(0, 4)).toEqual(['run', '-d', '--name', MANAGED_CONTAINER]);
    expect(args).toContain('OLLAMA_CONTEXT_LENGTH=16384');
    expect(args).toContain('127.0.0.1:11434:11434');
    expect(args).not.toContain('--gpus');
    expect(args.at(-1)).toBe('ollama/ollama');
  });

  it('adds the GPU and joins the network of the app without publishing the port', () => {
    const args = runArgs({ contextLength: 8192, gpu: true, publish: false }, ['orrery_default']);
    expect(args).toEqual(expect.arrayContaining(['--gpus', 'all', '--network', 'orrery_default']));
    expect(args).not.toContain('127.0.0.1:11434:11434');
  });

  it('publishes the port when there is no network to share', () => {
    expect(runArgs({ contextLength: 8192, gpu: false, publish: false }, [])).toContain('127.0.0.1:11434:11434');
  });
});

describe('normalizeBaseUrl', () => {
  it('turns what people type into the server root', () => {
    expect(normalizeBaseUrl('localhost:11434')).toBe('http://localhost:11434');
    expect(normalizeBaseUrl('http://host:11434/')).toBe('http://host:11434');
    expect(normalizeBaseUrl('https://ollama.example.com/v1')).toBe('https://ollama.example.com');
    expect(normalizeBaseUrl('http://host:11434/api/tags')).toBe('http://host:11434');
    expect(normalizeBaseUrl('https://proxy.example.com/ollama/v1/')).toBe('https://proxy.example.com/ollama');
  });

  it('rejects an empty address', () => {
    expect(() => normalizeBaseUrl('  ')).toThrow();
  });
});
