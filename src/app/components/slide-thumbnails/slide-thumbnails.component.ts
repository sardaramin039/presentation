import { Component, ChangeDetectionStrategy, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { Slide } from '../../core/models/presentation.model';

export interface IndexedSlide {
  slide: Slide;
  index: number;
}

@Component({
  selector: 'app-slide-thumbnails',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  templateUrl: './slide-thumbnails.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlideThumbnailsComponent {
  readonly presentationService = inject(PresentationService);
  readonly searchQuery = signal<string>('');

  readonly totalMinutes = computed(() =>
    this.presentationService.activeTimingSchedule?.()?.totalTargetMinutes ?? 0
  );

  readonly filteredSlides = computed<IndexedSlide[]>(() => {
    const slides = this.presentationService.slides?.() || [];
    const q = this.searchQuery().trim().toLowerCase();
    return slides
      .map((slide, index) => ({ slide, index }))
      .filter(({ slide }) => {
        if (!q) return true;
        const pts = (slide.points || slide.bulletPoints || []).join(' ').toLowerCase();
        return (
          (slide.title || '').toLowerCase().includes(q) ||
          (slide.subtitle || '').toLowerCase().includes(q) ||
          pts.includes(q)
        );
      });
  });

  getPointsCount(slide: Slide): number {
    return (slide.points || slide.bulletPoints || []).length;
  }

  duplicateSlide(index: number, event: Event): void {
    event.stopPropagation();
    this.presentationService.duplicateSlide(index);
  }

  getSlideDuration(index: number): string {
    return this.presentationService.activeTimingSchedule?.()?.entries?.[index]?.formattedDuration ?? '';
  }

  getSlideMinutes(index: number): string {
    const entry = this.presentationService.activeTimingSchedule?.()?.entries?.[index];
    if (!entry) return '';
    return this.presentationService.formatSuggestedMinutes(entry.allocatedSeconds);
  }
}
