import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MathRenderService {
  async render(latex: string, displayMode: boolean): Promise<string> {
    const source = latex.trim();
    if (!source) throw new Error('هاوکێشەیەک بنووسە.');
    const katex = await import('katex');
    return katex.default.renderToString(source, {
      displayMode,
      throwOnError: true,
      strict: 'warn',
      trust: false,
      output: 'htmlAndMathml'
    });
  }
}
