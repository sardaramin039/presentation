import { CommonModule, isPlatformBrowser } from '@angular/common';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Input, OnChanges, PLATFORM_ID, SimpleChanges, ViewChild, inject, signal } from '@angular/core';
import { MathRenderService } from '../../core/services/math-render.service';

@Component({
  selector: 'app-slide-formula',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './slide-formula.component.html',
  styleUrl: './slide-formula.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlideFormulaComponent implements AfterViewInit, OnChanges {
  @Input() latex = '';
  @Input() displayMode = true;
  @ViewChild('formulaHost') private host?: ElementRef<HTMLDivElement>;
  readonly error = signal('');
  readonly loading = signal(false);
  private readonly math = inject(MathRenderService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private ready = false;
  private sequence = 0;

  ngAfterViewInit(): void {
    this.ready = true;
    void this.render();
  }
  ngOnChanges(changes: SimpleChanges): void {
    if (this.ready && (changes['latex'] || changes['displayMode'])) void this.render();
  }

  private async render(): Promise<void> {
    const node = this.host?.nativeElement;
    if (!node || !this.isBrowser) return;
    const sequence = ++this.sequence;
    this.error.set('');
    this.loading.set(true);
    node.innerHTML = '';
    try {
      const html = await this.math.render(this.latex, this.displayMode);
      if (sequence === this.sequence) node.innerHTML = html;
    } catch {
      if (sequence === this.sequence) this.error.set('هاوکێشەکە ڕێزمانی LaTeX ـی دروستی نییە؛ تکایە هێماکان بپشکنە.');
    } finally {
      if (sequence === this.sequence) this.loading.set(false);
    }
  }
}
