import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AcademicRefsService, AcademicReference, ReferenceStyle } from '../../core/services/academic-refs.service';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { Slide } from '../../core/models/presentation.model';

@Component({
  selector: 'app-refs-search-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './refs-search-panel.component.html',
  styleUrl: './refs-search-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RefsSearchPanelComponent {
  @Output() changed = new EventEmitter<void>();
  private readonly searchService = inject(AcademicRefsService);
  private readonly presentation = inject(PresentationService);
  readonly isSearching = signal(false);
  readonly error = signal('');
  readonly results = signal<AcademicReference[]>([]);
  readonly style = signal<ReferenceStyle>('apa7');
  readonly rateLimited = signal(false);
  query = '';

  async search(): Promise<void> {
    const query = this.query.trim();
    if (!query || this.isSearching()) return;
    this.isSearching.set(true);
    this.error.set('');
    this.rateLimited.set(false);
    this.results.set([]);
    try {
      const result = await this.searchService.search(query, 12);
      this.results.set(result.items);
      this.rateLimited.set(result.rateLimited);
      if (!result.items.length) {
        this.error.set(result.rateLimited
          ? 'دابینکەر سنووری داواکاری داناوە؛ دواتر دووبارە هەوڵ بدەرەوە.'
          : result.unavailable
            ? 'پەیوەندی بە OpenAlex و Crossref نەکرا؛ هیچ سەرچاوەی ساختە دروست نەکرا.'
            : 'هیچ تۆمارێکی گونجاو نەدۆزرایەوە.');
      } else if (result.rateLimited) {
        this.error.set('هەندێک دابینکەر سنووری داواکاری داناوە؛ تەنها ئەنجامە بەردەستەکان نیشان دراون.');
      }
    } finally {
      this.isSearching.set(false);
    }
  }

  format(source: AcademicReference): string {
    return this.searchService.format(source, this.style());
  }

  insert(source: AcademicReference): void {
    const formatted = this.format(source);
    let deck = this.presentation.currentPresentation();
    if (!deck) {
      this.error.set('پێش زیادکردنی سەرچاوە، پێشکەشکردنێک دروست بکە یان بیکەرەوە.');
      return;
    }

    let index = deck.slides.findIndex(slide =>
      /سەرچاوە|reference|bibliography/i.test(slide.title)
    );
    if (index < 0) {
      this.presentation.addSlide();
      index = this.presentation.activeSlideIndex();
      deck = this.presentation.currentPresentation();
    }
    if (!deck || index < 0 || !deck.slides[index]) return;

    const slide = deck.slides[index];
    const previous = slide.points || [];
    const duplicate = previous.some(point => point.toLowerCase() === formatted.toLowerCase());
    const points = duplicate ? previous : [...previous, formatted];
    const link = source.doi
      ? `https://doi.org/${source.doi.replace(/^https?:\/\/doi\.org\//i, '')}`
      : source.url;
    const visualData = {
      ...(slide.visualData || { layout: 'bento-grid' as const, transition: 'fade' as const }),
      qrCode: { value: link, alt: 'کۆدی QR بۆ سەرچاوەی ئەکادیمی' }
    };

    this.presentation.updateSlide(index, {
      title: /سەرچاوە|reference|bibliography/i.test(slide.title) ? slide.title : 'سەرچاوەکان و بیبلیۆگرافیا',
      points,
      bulletPoints: points,
      sources: [...new Set([...(slide.sources || []), formatted])],
      visualData
    });
    this.presentation.setActiveSlide(index);
    this.changed.emit();
    this.error.set('سەرچاوەی ڕاستەقینە بە ناونیشان و لینکەکەی زیاد کرا.');
  }
}
