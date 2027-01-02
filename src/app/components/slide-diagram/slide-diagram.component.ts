import { CommonModule, isPlatformBrowser } from '@angular/common';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Input, OnChanges, PLATFORM_ID, SimpleChanges, ViewChild, inject, signal } from '@angular/core';
import { DiagramsService } from '../../core/services/diagrams.service';

@Component({
  selector: 'app-slide-diagram',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './slide-diagram.component.html',
  styleUrl: './slide-diagram.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlideDiagramComponent implements AfterViewInit, OnChanges {
  @Input() source = '';
  @Input() alt = 'هێڵکاریی زانستی';
  @ViewChild('diagramHost') private diagramHost?: ElementRef<HTMLDivElement>;
  readonly error = signal('');
  readonly loading = signal(false);
  private readonly diagrams = inject(DiagramsService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private renderSequence = 0;
  private initialized = false;

  ngAfterViewInit(): void {
    this.initialized = true;
    void this.render();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (this.initialized && changes['source']) void this.render();
  }

  private async render(): Promise<void> {
    const host = this.diagramHost?.nativeElement;
    if (!host || !this.isBrowser) return;
    const sequence = ++this.renderSequence;
    this.error.set('');
    this.loading.set(true);
    host.innerHTML = '';
    try {
      await document.fonts?.ready;
      const result = await this.diagrams.render(this.source);
      if (sequence !== this.renderSequence) return;
      host.innerHTML = result.svg;
      host.setAttribute('dir', 'rtl');
      result.bindFunctions?.(host);
    } catch (error: unknown) {
      if (sequence !== this.renderSequence) return;
      host.innerHTML = '';
      this.error.set(error instanceof Error
        ? error.message
        : 'هێڵکارییەکە دروست نەکرا؛ تکایە کۆدی Mermaid بپشکنە.');
    } finally {
      if (sequence === this.renderSequence) this.loading.set(false);
    }
  }
}
