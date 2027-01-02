import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Slide, SlideTheme, SlideVisualData } from '../../core/models/presentation.model';
import { LocalAiProgress, LocalAiService, LocalAiTask } from '../../core/services/local-ai.service';
import { LocalIllustration } from '../../core/services/illustration-registry.service';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { SlideChartInput } from '../../core/services/slide-chart.service';
import { SlideIllustrationPickerComponent } from '../slide-illustration-picker/slide-illustration-picker.component';
import { SlideDiagramComponent } from '../slide-diagram/slide-diagram.component';
import { SlideChartComponent } from '../slide-chart/slide-chart.component';
import { SlideFormulaComponent } from '../slide-formula/slide-formula.component';
import { SlideQrCodeComponent } from '../slide-qrcode/slide-qrcode.component';

type DiagramKind = 'flowchart' | 'timeline' | 'mindmap';
type ChartKind = 'bar' | 'line' | 'pie' | 'doughnut';

@Component({
  selector: 'app-slide-authoring-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, SlideIllustrationPickerComponent, SlideDiagramComponent, SlideChartComponent, SlideFormulaComponent, SlideQrCodeComponent],
  templateUrl: './slide-authoring-panel.component.html',
  styleUrl: './slide-authoring-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlideAuthoringPanelComponent {
  @Input() slide: Slide | null = null;
  @Input() slideIndex = 0;
  @Input() theme: SlideTheme = 'cosmic';
  @Output() changed = new EventEmitter<void>();

  readonly diagramKind = signal<DiagramKind>('flowchart');
  readonly diagramSource = signal('flowchart TD\n A[دەستپێک] --> B[پشکنینی بەڵگە]\n B --> C[شیکردنەوە]\n C --> D[ئەنجام]');
  readonly chartKind = signal<ChartKind>('bar');
  readonly chartTitle = signal('نموونەی چارت');
  readonly chartLabels = signal('یەکەم، دووەم، سێیەم');
  readonly chartValues = signal('12, 18, 24');
  readonly formulaLatex = signal('E = mc^2');
  readonly formulaDisplay = signal(true);
  readonly qrValue = signal('');
  readonly iconMessage = signal('');
  readonly aiTask = signal<LocalAiTask>('keywords');
  readonly aiResult = signal('');
  readonly aiMessage = signal('');
  readonly aiProgress = signal<LocalAiProgress | null>(null);
  readonly aiBusy = signal(false);

  constructor(
    private readonly presentation: PresentationService,
    private readonly localAi: LocalAiService
  ) {}

  get visual(): SlideVisualData | null {
    return this.slide?.visualData || null;
  }

  setDiagramKind(kind: DiagramKind): void {
    this.diagramKind.set(kind);
    const templates: Record<DiagramKind, string> = {
      flowchart: 'flowchart TD\\n A[دەستپێک] --> B[پشکنینی بەڵگە]\\n B --> C[شیکردنەوە]\\n C --> D[ئەنجام]',
      timeline: 'timeline\\n title هێڵی کاتی توێژینەوە\\n گام ١ : پێناسە\\n گام ٢ : کۆکردنەوەی بەڵگە\\n گام ٣ : شیکردنەوە',
      mindmap: 'mindmap\\n root((بابەتی سەرەکی))\\n  تیۆری\\n   چەمکەکان\\n  میتۆدۆلۆژی\\n   بەڵگە\\n  ئەنجام'
    };
    this.diagramSource.set(templates[kind]);
  }

  saveDiagram(): void {
    this.patchVisual({
      diagram: { kind: this.diagramKind(), source: this.diagramSource().trim(), alt: this.slide?.title || 'هێڵکاریی زانستی' }
    });
  }

  saveChart(): void {
    const labels = this.chartLabels().split(/[،,;\n]+/).map(value => value.trim()).filter(Boolean).slice(0, 16);
    const values = this.chartValues().split(/[،,;\n]+/).map(value => Number(value.trim()));
    if (labels.length < 2 || values.length !== labels.length || values.some(value => !Number.isFinite(value))) {
      this.aiMessage.set('ژمارەی خانەکان دەبێت لەگەڵ ژمارەی بەهاکان یەکسان بێت و هەموو بەهاکان ژمارەیی بن.');
      return;
    }
    this.aiMessage.set('');
    this.patchVisual({
      chart: {
        type: this.chartKind(),
        title: this.chartTitle().trim() || 'چارتی زانستی',
        labels,
        datasets: [{ label: this.chartTitle().trim() || 'داتا', data: values }]
      }
    });
  }

  saveFormula(): void {
    this.patchVisual({ formula: { latex: this.formulaLatex().trim(), displayMode: this.formulaDisplay() } });
  }

  saveQrCode(): void {
    const value = this.qrValue().trim();
    if (!value) {
      this.aiMessage.set('بەستەر یان دەقی QR بنووسە.');
      return;
    }
    this.patchVisual({ qrCode: { value, alt: 'کۆدی QR بۆ سەرچاوە' } });
  }

  onIconSelected(name: string): void {
    this.patchVisual({ icon: { name, flipInRtl: /arrow|chevron|reply|undo|redo/.test(name) } });
    this.iconMessage.set('ئایکۆنەکە بۆ ئەم سلایدە دیاری کرا.');
  }

  onIllustrationSelected(item: LocalIllustration): void {
    this.patchVisual({ illustration: { file: item.file, alt: item.alt } });
    this.iconMessage.set('وێنەی ناوخۆیی زیاد کرا.');
  }

  async runLocalTask(): Promise<void> {
    const sourceText = [this.slide?.title, ...(this.slide?.points || []), this.slide?.speakerNotes]
      .filter(Boolean).join('\n');
    if (!sourceText.trim()) {
      this.aiMessage.set('دەقی سلاید یان وتەی پێشکەشکار نییە بۆ شیکردنەوە.');
      return;
    }

    if (this.aiTask() === 'summary') {
      const confirmed = typeof window !== 'undefined' && window.confirm(
        'مۆدێلی AI ناوخۆیی بۆ یەکەم جار نزیکەی 170 MB داتا داگرێت. لە مۆبایل یان کۆمپیوتەری کۆندا لەوانەیە خاو بێت و RAM ـی زیاتر بخوات. داگرتن تەنها دوای ئەم ڕەزامەندییە دەست پێدەکات. بەردەوام بیت؟'
      );
      if (!confirmed) return;
    }

    this.aiBusy.set(true);
    this.aiMessage.set(this.aiTask() === 'summary'
      ? 'مۆدێلی ناوخۆیی بار دەکرێت؛ ئەمە یەکەم داگرتنە و لەوانەیە کات بخایەنێت.'
      : 'وشە سەرەکییەکان لەسەر ئامێرەکەت دەردەهێنرێن.');
    this.aiResult.set('');
    this.aiProgress.set(null);
    try {
      const result = await this.localAi.run(this.aiTask(), sourceText, progress => this.aiProgress.set(progress));
      this.aiResult.set(result.keywords?.length
        ? result.keywords.join('، ')
        : result.text);
      this.aiMessage.set('پێشنیارەکە تەواو بوو. پێش بەکارهێنان دەقەکە بە دەستی پشکنە.');
    } catch (error: unknown) {
      this.aiMessage.set(error instanceof Error
        ? error.message
        : 'یاریدەدەری ناوخۆیی بەهۆی سنووری RAM یان وێبگەڕ کار نەکرد.');
    } finally {
      this.aiBusy.set(false);
    }
  }

  cancelLocalTask(): void {
    this.localAi.cancel();
    this.aiBusy.set(false);
    this.aiProgress.set(null);
    this.aiMessage.set('ئەرکی AI وەستێنرا.');
  }

  private patchVisual(patch: Partial<SlideVisualData>): void {
    if (!this.slide) return;
    this.presentation.updateSlide(this.slideIndex, {
      visualData: {
        ...(this.slide.visualData || { layout: 'bento-grid', transition: 'fade' }),
        ...patch
      }
    });
    this.changed.emit();
  }
}
