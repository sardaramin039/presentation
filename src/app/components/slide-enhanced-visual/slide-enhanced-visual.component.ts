import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import {
  LucideDynamicIcon, LucideBookOpen, LucideLightbulb, LucideFlaskConical,
  LucideMic, LucideScale, LucideFileText
} from '@lucide/angular';
import { Slide, SlideTheme } from '../../core/models/presentation.model';
import { SlideDiagramComponent } from '../slide-diagram/slide-diagram.component';
import { SlideChartComponent } from '../slide-chart/slide-chart.component';
import { SlideFormulaComponent } from '../slide-formula/slide-formula.component';
import { SlideQrCodeComponent } from '../slide-qrcode/slide-qrcode.component';

@Component({
  selector: 'app-slide-enhanced-visual',
  standalone: true,
  imports: [CommonModule, LucideDynamicIcon, SlideDiagramComponent, SlideChartComponent, SlideFormulaComponent, SlideQrCodeComponent],
  templateUrl: './slide-enhanced-visual.component.html',
  styleUrl: './slide-enhanced-visual.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlideEnhancedVisualComponent {
  @Input() slide: Slide | null = null;
  @Input() theme: SlideTheme = 'cosmic';

  readonly iconMap = {
    'file-text': LucideFileText,
    'book-open': LucideBookOpen,
    lightbulb: LucideLightbulb,
    'flask-conical': LucideFlaskConical,
    mic: LucideMic,
    scale: LucideScale
  };

  get hasVisual(): boolean {
    const visual = this.slide?.visualData;
    return Boolean(
      visual?.diagram?.source || visual?.chart || visual?.formula?.latex ||
      visual?.qrCode?.value || visual?.icon?.name || visual?.illustration?.file
    );
  }

  get selectedIcon(): typeof LucideFileText {
    const name = this.slide?.visualData?.icon?.name as keyof typeof this.iconMap;
    return this.iconMap[name] || LucideFileText;
  }
}
