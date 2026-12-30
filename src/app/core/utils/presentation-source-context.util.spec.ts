import { describe, expect, it } from 'vitest';
import { AcademicProject } from '../models/project-workspace.model';
import { Source } from '../models/research.model';
import { buildPresentationSourceContext } from './presentation-source-context.util';

const source: Source = {
  id: 'crossref:10.1000/example',
  metadata: {
    title: 'Evidence-Based Presentation Design',
    authors: ['A. Researcher', 'B. Scholar'],
    publicationYear: 2024,
    doi: '10.1000/example',
    url: 'https://doi.org/10.1000/example',
    sourceType: 'journal_article',
    verificationStatus: 'verified'
  },
  addedAt: '2026-01-01T00:00:00.000Z',
  provenance: {
    sourceProvider: 'Crossref',
    providerSourceId: '10.1000/example',
    retrievalTimestamp: '2026-01-01T00:00:00.000Z',
    verificationTimestamp: '2026-01-01T00:00:01.000Z',
    verificationProvider: 'Crossref',
    transformationHistory: []
  }
};

const project = {
  id: 'project-1',
  topic: 'Evidence-based presentation design',
  sources: [source]
} as Pick<AcademicProject, 'id' | 'topic' | 'sources'>;

describe('buildPresentationSourceContext', () => {
  it('passes only sources from an exactly matching normalized topic', () => {
    const result = buildPresentationSourceContext(project, '  EVIDENCE-BASED   PRESENTATION DESIGN ');
    expect(result.skipReason).toBeNull();
    expect(result.projectId).toBe('project-1');
    expect(result.sources).toHaveLength(1);
    expect(JSON.parse(result.sources[0])).toMatchObject({
      title: 'Evidence-Based Presentation Design',
      doi: '10.1000/example',
      registry: 'Crossref',
      verificationStatus: 'verified'
    });
  });

  it('does not attach sources from a different topic', () => {
    const result = buildPresentationSourceContext(project, 'Climate change');
    expect(result.sources).toEqual([]);
    expect(result.skipReason).toBe('topic_mismatch');
  });

  it('returns an explicit reason when there is no active research project', () => {
    const result = buildPresentationSourceContext(null, 'Any topic');
    expect(result.sources).toEqual([]);
    expect(result.skipReason).toBe('no_active_project');
  });

  it('keeps long source records valid JSON and within the API size limit', () => {
    const longSource: Source = {
      ...source,
      metadata: {
        ...source.metadata,
        title: 'A'.repeat(400),
        authors: Array.from({ length: 10 }, (_, index) => `Author ${index} ${'B'.repeat(80)}`),
        doi: `10.1000/${'c'.repeat(180)}`,
        url: `https://${'d'.repeat(220)}.example`
      },
      provenance: { ...source.provenance, sourceProvider: 'Registry '.repeat(20) }
    };
    const result = buildPresentationSourceContext({ ...project, sources: [longSource] }, project.topic);
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].length).toBeLessThanOrEqual(500);
    expect(() => JSON.parse(result.sources[0])).not.toThrow();
  });

  it('limits the number of source records and omits empty titles', () => {
    const many = { ...project, sources: [...Array.from({ length: 18 }, (_, index) => ({
      ...source,
      id: `source-${index}`,
      metadata: { ...source.metadata, title: index === 0 ? '   ' : `Source ${index}` }
    }))] };
    const result = buildPresentationSourceContext(many, project.topic, 30);
    expect(result.sources).toHaveLength(14);
  });
});

