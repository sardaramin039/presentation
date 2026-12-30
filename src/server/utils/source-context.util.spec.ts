import { describe, expect, it } from 'vitest';
import { normalizeClientSourceAsUnverified } from './source-context.util';

describe('normalizeClientSourceAsUnverified', () => {
  it('strips client-claimed registry verification and keeps bounded citation identity fields', () => {
    const normalized = JSON.parse(normalizeClientSourceAsUnverified(JSON.stringify({
      title: 'A verified title',
      authors: ['Jane Doe', 'John Smith'],
      publicationYear: 2024,
      doi: '10.1234/example',
      registry: 'Crossref',
      verificationStatus: 'verified',
      url: 'https://example.test/article',
      providerVerified: true
    }))) as Record<string, unknown>;

    expect(normalized['title']).toBe('A verified title');
    expect(normalized['authors']).toEqual(['Jane Doe', 'John Smith']);
    expect(normalized['publicationYear']).toBe(2024);
    expect(normalized['doi']).toBe('10.1234/example');
    expect(normalized['serverVerificationStatus']).toBe('unverified_on_server');
    expect(normalized['verificationStatus']).toBeUndefined();
    expect(normalized['registry']).toBeUndefined();
    expect(normalized['providerVerified']).toBeUndefined();
    expect(normalized['url']).toBeUndefined();
  });

  it('contains plain user-entered references as unverified source text', () => {
    const normalized = JSON.parse(normalizeClientSourceAsUnverified('Doe (2024), A sample work')) as Record<string, unknown>;
    expect(normalized['sourceText']).toBe('Doe (2024), A sample work');
    expect(normalized['serverVerificationStatus']).toBe('unverified_on_server');
  });

  it('bounds source fields and discards malformed author and year values', () => {
    const normalized = JSON.parse(normalizeClientSourceAsUnverified(JSON.stringify({
      title: 'T'.repeat(500),
      authors: ['A'.repeat(100), null, 'B'],
      publicationYear: 9999,
      verificationStatus: 'verified'
    }))) as Record<string, unknown>;

    expect((normalized['title'] as string).length).toBe(120);
    expect(normalized['authors']).toEqual(['A'.repeat(40), 'B']);
    expect(normalized['publicationYear']).toBeNull();
    expect(normalized['serverVerificationStatus']).toBe('unverified_on_server');
  });
});
