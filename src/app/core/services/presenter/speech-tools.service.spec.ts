import { describe, expect, it } from 'vitest';
import { SpeechToolsService } from './speech-tools.service';

describe('SpeechToolsService', () => {
  it('reports unsupported APIs safely during server rendering', () => {
    const service = new SpeechToolsService();
    expect(service.getSupport('ckb')).toMatchObject({
      recognition: false,
      synthesis: false,
      locale: 'ckb-IQ'
    });
  });

  it('returns a safe cleanup callback when recognition is unavailable', () => {
    const service = new SpeechToolsService();
    let message = '';
    const cleanup = service.startDictation('ckb', () => undefined, value => { message = value; });
    expect(typeof cleanup).toBe('function');
    cleanup();
    expect(message.length).toBeGreaterThan(0);
  });
});
