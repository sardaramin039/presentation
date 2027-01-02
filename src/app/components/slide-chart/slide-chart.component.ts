import { CommonModule } from '@angular/common';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Input, OnChanges, OnDestroy, SimpleChanges, ViewChild, signal } from '@angular/core';
import type { Chart } from 'chart.js';
import { SlideChartInput, SlideChartService } from '../../core/services/slide-chart.service';

@Component({
  selector: 'app-slide-chart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './slide-chart.component.html',
  styleUrl: './slide-chart.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlideChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() chart: SlideChartInput | null = null;
  @Input() theme: 'cosmic' | 'sand' | 'emerald' | 'charcoal' = 'cosmic';
  @ViewChild('canvas') private canvas?: ElementRef<HTMLCanvasElement>;
  readonly error = signal('');
  readonly loading = signal(false);
  private instance: Chart | null = null;
  private initialized = false;

  constructor(private readonly charts: SlideChartService) {}

  ngAfterViewInit(): void {
    this.initialized = true;
    void this.render();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (this.initialized && (changes['chart'] || changes['theme'])) void this.render();
  }

  ngOnDestroy(): void {
    this.instance?.destroy();
    this.instance = null;
  }

  async toPngDataUrl(scale = 2): Promise<string> {
    if (!this.instance) throw new Error('چارت پێش هەناردەکردن دەبێت دروست بکرێت.');
    return this.charts.toPngDataUrl(this.instance, scale);
  }

  private async render(): Promise<void> {
    const canvas = this.canvas?.nativeElement;
    this.instance?.destroy();
    this.instance = null;
    this.error.set('');
    if (!canvas || !this.chart?.labels?.length || !this.chart.datasets?.length) { this.loading.set(false); return; }
    this.loading.set(true);
    try {
      this.instance = await this.charts.create(canvas, this.chart, this.theme);
    } catch {
      this.error.set('چارتەکە دروست نەکرا؛ تکایە داتای خانەکان بپشکنە.');
    } finally {
      this.loading.set(false);
    }
  }
}
