import { CommonModule } from '@angular/common';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Input, OnChanges, OnDestroy, SimpleChanges, ViewChild, signal } from '@angular/core';
import { QrCodeService } from '../../core/services/qr-code.service';

@Component({
  selector: 'app-slide-qrcode',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './slide-qrcode.component.html',
  styleUrl: './slide-qrcode.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlideQrCodeComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() value = '';
  @Input() alt = 'کۆدی QR بۆ سەرچاوە';
  @ViewChild('canvas') private canvas?: ElementRef<HTMLCanvasElement>;
  readonly error = signal('');
  readonly loading = signal(false);
  private ready = false;
  private sequence = 0;

  constructor(private readonly qr: QrCodeService) {}
  ngAfterViewInit(): void { this.ready = true; void this.render(); }
  ngOnChanges(changes: SimpleChanges): void {
    if (this.ready && changes['value']) void this.render();
  }
  ngOnDestroy(): void { this.sequence++; }

  async toPngDataUrl(scale = 2): Promise<string> {
    return this.qr.toPngDataUrl(this.value, scale);
  }

  private async render(): Promise<void> {
    const canvas = this.canvas?.nativeElement;
    if (!canvas || !this.value.trim()) return;
    const sequence = ++this.sequence;
    this.error.set('');
    this.loading.set(true);
    try {
      await this.qr.renderToCanvas(canvas, this.value);
    } catch {
      if (sequence === this.sequence) this.error.set('کۆدی QR دروست نەکرا؛ بەستەرەکە بپشکنە.');
    } finally {
      if (sequence === this.sequence) this.loading.set(false);
    }
  }
}
