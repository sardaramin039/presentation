import { Injectable } from '@angular/core';

export interface LocalIllustration {
  file: string;
  label: string;
  alt: string;
}

@Injectable({ providedIn: 'root' })
export class IllustrationRegistryService {
  private cache: LocalIllustration[] | null = null;

  async list(): Promise<LocalIllustration[]> {
    if (this.cache) return this.cache;
    try {
      const response = await fetch('/assets/illustrations/manifest.json', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) return [];
      const payload = await response.json() as { items?: unknown };
      const items = Array.isArray(payload.items) ? payload.items : [];
      this.cache = items.flatMap(item => {
        if (!item || typeof item !== 'object') return [];
        const entry = item as Record<string, unknown>;
        const file = typeof entry['file'] === 'string' ? entry['file'] : '';
        const label = typeof entry['label'] === 'string' ? entry['label'] : '';
        const alt = typeof entry['alt'] === 'string' ? entry['alt'] : label;
        if (!/^[a-zA-Z0-9_-]+\.svg$/.test(file) || !label.trim()) return [];
        return [{ file, label: label.slice(0, 80), alt: alt.slice(0, 180) }];
      });
      return this.cache;
    } catch {
      return [];
    }
  }
}
