import { AcademicProject } from '../models/project-workspace.model';
import { Source } from '../models/research.model';

export type SourceContextSkipReason = 'no_active_project' | 'topic_mismatch' | 'no_sources' | null;

export interface PresentationSourceContext {
  sources: string[];
  projectId: string | null;
  skipReason: SourceContextSkipReason;
}

function normalizeTopic(value: string | undefined): string {
  return (value || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function serializeSource(source: Source): string | null {
  const metadata = source.metadata;
  const title = typeof metadata.title === 'string' ? metadata.title.trim() : '';
  if (!title) return null;

  const authors = (Array.isArray(metadata.authors) ? metadata.authors : [])
    .filter((author): author is string => typeof author === 'string' && author.trim().length > 0)
    .slice(0, 5)
    .map(author => author.trim().slice(0, 60));
  const registry = (source.provenance?.verificationProvider || source.provenance?.sourceProvider || 'unknown').slice(0, 60);
  const payload = {
    title: title.slice(0, 180),
    authors,
    publicationYear: Number.isInteger(metadata.publicationYear) ? metadata.publicationYear : null,
    doi: typeof metadata.doi === 'string' ? metadata.doi.trim().slice(0, 150) || null : null,
    url: typeof metadata.url === 'string' ? metadata.url.trim().slice(0, 180) || null : null,
    registry,
    verificationStatus: metadata.verificationStatus || 'unverified'
  };

  let serialized = JSON.stringify(payload);
  if (serialized.length <= 500) return serialized;

  // Keep valid JSON: trim optional fields rather than slicing serialized text.
  payload.url = null;
  payload.title = title.slice(0, 120);
  payload.authors = authors.slice(0, 3).map(author => author.slice(0, 40));
  payload.doi = payload.doi?.slice(0, 100) || null;
  payload.registry = registry.slice(0, 40);
  serialized = JSON.stringify(payload);
  if (serialized.length <= 500) return serialized;

  payload.title = title.slice(0, 90);
  payload.authors = authors.slice(0, 2).map(author => author.slice(0, 30));
  payload.doi = payload.doi?.slice(0, 70) || null;
  payload.registry = 'registry-record';
  serialized = JSON.stringify(payload);
  return serialized.length <= 500 ? serialized : null;
}

/**
 * Builds a conservative, topic-scoped bibliography payload for AI generation.
 * Sources from an unrelated active project are never silently attached.
 */
export function buildPresentationSourceContext(
  project: Pick<AcademicProject, 'id' | 'topic' | 'sources'> | null | undefined,
  requestedTopic: string,
  limit = 15
): PresentationSourceContext {
  if (!project) return { sources: [], projectId: null, skipReason: 'no_active_project' };

  const requested = normalizeTopic(requestedTopic);
  const activeTopic = normalizeTopic(project.topic);
  if (!requested || !activeTopic || requested !== activeTopic) {
    return { sources: [], projectId: project.id, skipReason: 'topic_mismatch' };
  }

  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.min(15, Math.trunc(limit))) : 15;
  const projectSources = Array.isArray(project.sources) ? project.sources : [];
  const sources = projectSources
    .slice(0, safeLimit)
    .map(serializeSource)
    .filter((value): value is string => Boolean(value));

  return {
    sources,
    projectId: project.id,
    skipReason: sources.length > 0 ? null : 'no_sources'
  };
}

