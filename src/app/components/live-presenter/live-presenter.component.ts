import { CommonModule } from '@angular/common';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild, ViewEncapsulation, signal } from '@angular/core';
import { Presentation, SlideTheme } from '../../core/models/presentation.model';
import { SlideEnhancedVisualComponent } from '../slide-enhanced-visual/slide-enhanced-visual.component';

interface RevealIndices { h: number; v: number; }
interface RevealApi {
  initialize(): Promise<void>;
  destroy(): void;
  on(event: string, callback: (event: { indexh?: number; indexv?: number }) => void): void;
  off(event: string, callback: (event: { indexh?: number; indexv?: number }) => void): void;
  getIndices(): RevealIndices;
  slide(indexh: number, indexv?: number): void;
  isReady(): boolean;
}
type RevealConstructor = new (element: HTMLElement, options: Record<string, unknown>) => RevealApi;

@Component({
  selector: 'app-live-presenter',
  standalone: true,
  imports: [CommonModule, SlideEnhancedVisualComponent],
  templateUrl: './live-presenter.component.html',
  styleUrl: './live-presenter.component.css',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LivePresenterComponent implements AfterViewInit, OnDestroy {
  @Input() presentation: Presentation | null = null;
  @Input() theme: SlideTheme = 'cosmic';
  @Output() close = new EventEmitter<void>();
  @ViewChild('revealRoot') private revealRoot?: ElementRef<HTMLDivElement>;

  readonly isReady = signal(false);
  readonly error = signal('');
  readonly notesOpen = signal(false);
  readonly activeIndex = signal(0);
  readonly elapsedSeconds = signal(0);
  private reveal: RevealApi | null = null;
  private timerId: ReturnType<typeof setInterval> | null = null;
  private readonly startedAt = Date.now();
  private readonly slideChanged = (event: { indexh?: number }): void => {
    this.activeIndex.set(Math.max(0, event.indexh || 0));
  };

  async ngAfterViewInit(): Promise<void> {
    if (!this.presentation?.slides?.length) {
      this.error.set('هیچ پێشکەشکردنێک بۆ دۆخی پێشکەشکردنی ڕاستەوخۆ نییە.');
      return;
    }
    try {
      const module = await import('reveal.js');
      const Constructor = module.default as unknown as RevealConstructor;
      const root = this.revealRoot?.nativeElement;
      if (!root) throw new Error('شوێنی پێشکەشکردن ئامادە نییە.');
      const reveal = new Constructor(root, {
        embedded: true,
        rtl: true,
        direction: 'rtl',
        controls: true,
        progress: true,
        slideNumber: true,
        center: true,
        hash: false,
        keyboard: true,
        touch: true,
        overview: true,
        loop: false,
        transition: 'fade',
        width: 1280,
        height: 720,
        margin: 0.04,
        minScale: 0.2,
        maxScale: 1.5
      });
      this.reveal = reveal;
      reveal.on('slidechanged', this.slideChanged);
      await reveal.initialize();
      this.isReady.set(true);
      this.activeIndex.set(reveal.getIndices().h || 0);
      this.timerId = setInterval(() => {
        this.elapsedSeconds.set(Math.max(0, Math.floor((Date.now() - this.startedAt) / 1000)));
      }, 1000);
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'دۆخی پێشکەشکردن بارنەکرا.');
    }
  }

  ngOnDestroy(): void {
    if (this.timerId) clearInterval(this.timerId);
    this.timerId = null;
    this.reveal?.off('slidechanged', this.slideChanged);
    this.reveal?.destroy();
    this.reveal = null;
  }

  closePresenter(): void {
    this.close.emit();
  }

  toggleNotes(): void {
    this.notesOpen.update(value => !value);
  }

  jumpTo(index: number): void {
    this.reveal?.slide(index, 0);
    this.activeIndex.set(index);
  }

  formatElapsed(): string {
    const hours = Math.floor(this.elapsedSeconds() / 3600);
    const minutes = Math.floor((this.elapsedSeconds() % 3600) / 60);
    const seconds = this.elapsedSeconds() % 60;
    return [hours, minutes, seconds].map(value => String(value).padStart(2, '0')).join(':');
  }
}
