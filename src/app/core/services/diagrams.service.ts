import { Injectable } from '@angular/core';

export interface DiagramRenderResult {
  svg: string;
  bindFunctions?: (element: Element) => void;
}

@Injectable({ providedIn: 'root' })
export class DiagramsService {
  private configured = false;
  private loadPromise?: ReturnType<typeof import('mermaid').then>;

  async render(source: string): Promise<DiagramRenderResult> {
    const clean = source.trim();
    if (!clean) throw new Error('سەرەتا کۆدی هێڵکاری بنووسە.');
    if (!/^(flowchart|graph|timeline|mindmap)\b/i.test(clean)) {
      throw new Error('تەنها فلوچارت، هێڵی کاتی یان مایندمەپی Mermaid پشتگیری دەکرێت.');
    }

    const module = await (this.loadPromise ??= import('mermaid'));
    const mermaid = module.default;
    if (!this.configured) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        flowchart: { htmlLabels: true, useMaxWidth: true },
        themeVariables: {
          fontFamily: 'Noto Sans Arabic, Vazirmatn, sans-serif',
          fontSize: '16px',
          primaryColor: '#e0e7ff',
          primaryTextColor: '#1e293b',
          lineColor: '#64748b'
        }
      });
      this.configured = true;
    }

    const id = `aso-diagram-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const rendered = await mermaid.render(id, clean);
    return { svg: rendered.svg, bindFunctions: rendered.bindFunctions };
  }
}
