import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  executeGeminiWithFallback,
  resolveGeminiModelCandidates
} from './gemini-generation.util';

describe('Gemini model fallback', () => {
  it('resolves known defaults and ignores malformed or duplicate model IDs', () => {
    expect(resolveGeminiModelCandidates({
      GEMINI_MODEL: 'custom-model',
      GEMINI_FALLBACK_MODEL: 'custom-model'
    })).toEqual([
      'custom-model',
      DEFAULT_GEMINI_PRIMARY_MODEL,
      DEFAULT_GEMINI_FALLBACK_MODEL
    ]);
  });

  it('falls back to the next model after a model-specific permission error on the same key', async () => {
    const calls: string[] = [];
    const result = await executeGeminiWithFallback(
      { models: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'], apiKeyCount: 1, sleep: async () => undefined },
      async model => {
        calls.push(model);
        if (model === 'gemini-4-hydrogen') throw Object.assign(new Error('PERMISSION_DENIED'), { status: 403 });
        return 'valid-output';
      }
    );

    expect(calls).toEqual(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
    expect(result).toMatchObject({ model: 'gemini-3.5-flash-lite', keyIndex: 0, result: 'valid-output' });
  });

  it('skips an invalid key and uses the next configured key', async () => {
    const calls: string[] = [];
    const result = await executeGeminiWithFallback(
      { models: ['gemini-4-hydrogen'], apiKeyCount: 2, sleep: async () => undefined },
      async (_model, keyIndex) => {
        calls.push(String(keyIndex));
        if (keyIndex === 0) throw Object.assign(new Error('API_KEY_INVALID'), { status: 401 });
        return 'success';
      }
    );

    expect(calls).toEqual(['0', '1']);
    expect(result.keyIndex).toBe(1);
  });

  it('retries transient server failures a bounded number of times before falling back', async () => {
    const calls: string[] = [];
    const sleep = vi.fn(async () => undefined);
    const result = await executeGeminiWithFallback(
      {
        models: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        apiKeyCount: 1,
        maxAttemptsPerModelAndKey: 2,
        sleep
      },
      async model => {
        calls.push(model);
        if (model === 'gemini-4-hydrogen') throw Object.assign(new Error('temporarily unavailable'), { status: 503 });
        return 'fallback-success';
      }
    );

    expect(calls).toEqual(['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.result).toBe('fallback-success');
  });

  it('tries the next model after rate limiting without retrying the same model', async () => {
    const calls: string[] = [];
    const result = await executeGeminiWithFallback(
      { models: ['model-one', 'model-two'], apiKeyCount: 1, sleep: async () => undefined },
      async model => {
        calls.push(model);
        if (model === 'model-one') throw Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 });
        return 'ok';
      }
    );

    expect(calls).toEqual(['model-one', 'model-two']);
    expect(result.model).toBe('model-two');
  });

  it('surfaces the final upstream error after all combinations fail', async () => {
    const failure = Object.assign(new Error('permission denied'), { status: 403 });
    await expect(executeGeminiWithFallback(
      { models: ['model-one', 'model-two'], apiKeyCount: 1, sleep: async () => undefined },
      async () => { throw failure; }
    )).rejects.toBe(failure);
  });
});

