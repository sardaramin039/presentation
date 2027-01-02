import { Injectable, inject } from '@angular/core';
import { PresentationService } from './presentation/presentation.service';

export interface SlideSnapshotWarning {
  slideNumber: number;
  message: string;
}

export interface SlideSnapshotResult {
  images: Map<number, string>;
  warnings: SlideSnapshotWarning[];
}

/**
 * Browser-only snapshots are deliberately on-demand. Slide text and speaker notes
 * remain in the native PPTX model; these images preserve advanced visual fidelity.
 */
@Injectable({ providedIn: 'root' })
export class SlideSnapshotService {
  private readonly presentation = inject(PresentationService);

  async captureAdvancedVisuals(): Promise<SlideSnapshotResult> {
    return this.captureDeck('visual');
  }

  async captureFullSlides(): Promise<SlideSnapshotResult> {
    return this.captureDeck('slide');
  }

  private async captureDeck(kind: 'visual' | 'slide'): Promise<SlideSnapshotResult> {
    const pres = this.presentation.currentPresentation();
    if (!pres || typeof document === 'undefined') {
      return { images: new Map(), warnings: [] };
    }

    const { toPng } = await import('html-to-image');
    const previousIndex = this.presentation.activeSlideIndex();
    const images = new Map<number, string>();
    const warnings: SlideSnapshotWarning[] = [];

    try {
      await document.fonts?.ready;
      for (let index = 0; index < pres.slides.length; index++) {
        this.presentation.setActiveSlide(index);
        await this.nextFrame();
        await this.nextFrame();
        await this.waitForFontsAndVisuals();

        const selector = kind === 'slide'
          ? '[data-slide-snapshot]'
          : 'app-slide-enhanced-visual[data-has-visual="true"]';
        const element = Array.from(document.querySelectorAll<HTMLElement>(selector))
          .find(node => !node.hidden && node.getClientRects().length > 0);
        if (!element) continue;

        try {
          const rect = element.getBoundingClientRect();
          const width = kind === 'slide' ? 1280 : Math.max(1, Math.ceil(element.scrollWidth || rect.width));
          const height = kind === 'slide' ? 720 : Math.max(1, Math.ceil(element.scrollHeight || rect.height));
          const scale = Math.max(1, Math.min(2, Math.sqrt(14_000_000 / (width * height))));
          const image = await toPng(element, {
            cacheBust: true,
            pixelRatio: scale,
            width,
            height,
            backgroundColor: '#ffffff',
            filter: node => !(node instanceof HTMLElement && node.hasAttribute('data-export-ignore'))
          });
          images.set(index, image);
        } catch (error) {
          warnings.push({
            slideNumber: index + 1,
            message: this.isCanvasSecurityError(error)
              ? 'وێنەی دیمەنەکە بەهۆی سنووری CORS یان Canvas نەهەنێردرا.'
              : 'وێنەی ئەم سلایدە لە وێبگەڕدا نەگیرا.'
          });
        }
      }
    } finally {
      this.presentation.setActiveSlide(previousIndex);
      await this.nextFrame();
    }

    return { images, warnings };
  }

  private async waitForFontsAndVisuals(): Promise<void> {
    await document.fonts?.ready;
    // Third-party renderers are lazy-loaded on demand. Allow a short, bounded
    // paint window so the final diagram/chart/formula pixels reach the DOM.
    for (let attempt = 0; attempt < 60; attempt++) {
      await this.nextFrame();
      const pending = Array.from(document.querySelectorAll<HTMLElement>('[data-slide-advanced-visual] [aria-busy]'))
        .some(node => node.getAttribute('aria-busy') === 'true');
      if (!pending) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    await this.nextFrame();
  }

  private nextFrame(): Promise<void> {
    return new Promise(resolve => requestAnimationFrame(() => resolve()));
  }

  private isCanvasSecurityError(error: unknown): boolean {
    const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    return message.includes('taint') || message.includes('security') || message.includes('cross-origin') || message.includes('cors');
  }
}
