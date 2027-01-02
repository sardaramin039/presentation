import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  computed,
  inject,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Presentation } from '../../core/models/presentation.model';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { PresenterSpeechLanguage, SpeechToolsService } from '../../core/services/presenter/speech-tools.service';

@Component({
  selector: 'app-speaker-notes-voice',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="flex flex-col gap-4" dir="rtl">
      <div class="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4">
        <h4 class="text-sm font-black text-indigo-200">ئامرازە دەنگییەکانی پێشکەشکار</h4>
        <p class="mt-1 text-xs leading-7 text-slate-300">{{ support().note }}</p>
        <p class="mt-1 text-[10px] text-slate-400">تێبینی: ناسینەوەی دەنگ لە هەندێک وێبگەڕدا پێویستی بە ئینتەرنێت هەیە؛ ئەم ئامرازە هیچ API ـی تایبەتی ئەپ بەکارناهێنێت.</p>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label class="flex flex-col gap-1.5 text-xs font-bold text-slate-300">
          زمان
          <select [value]="language()" (change)="setLanguage($any($event.target).value)"
            class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100" dir="ltr">
            <option value="ckb">کوردیی ناوەندی (CKB)</option>
            <option value="ku">کوردی (KU)</option>
            <option value="ar-IQ">عەرەبیی عێراقی</option>
            <option value="ar-SA">عەرەبیی ستاندارد</option>
            <option value="en-US">ئینگلیزی</option>
          </select>
        </label>
        <label class="flex flex-col gap-1.5 text-xs font-bold text-slate-300">
          سلاید
          <select [value]="slideIndex()" (change)="selectSlide(+$any($event.target).value)"
            class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100">
            @for (slide of presentation?.slides || []; track $index) {
              <option [value]="$index">{{ $index + 1 }}. {{ slide.title }}</option>
            }
          </select>
        </label>
      </div>

      <div class="rounded-xl border border-slate-800 bg-slate-950/80 p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <h5 class="text-xs font-black text-white">دەستکاریکردنی وتەی پێشکەشکار</h5>
          <span class="text-[10px] text-slate-400">گۆڕانکارییەکان خۆکارانە پاشەکەوت دەکرێن</span>
        </div>
        <textarea [value]="draft()" (input)="updateDraft($any($event.target).value)"
          rows="7" class="w-full resize-y rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm leading-7 text-slate-100 outline-none focus:border-indigo-500"
          placeholder="وتەی پێشکەشکار لێرە بنووسە..." dir="rtl"></textarea>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" (click)="toggleDictation()" [disabled]="!support().recognition"
            class="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">
            <mat-icon class="align-middle text-sm">{{ listening() ? 'stop' : 'mic' }}</mat-icon>
            {{ listening() ? 'وەستاندنی دەنگ' : 'دەستپێکردنی دیکتەکردن' }}
          </button>
          <button type="button" (click)="play()" [disabled]="!support().synthesis || !draft().trim()"
            class="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">
            <mat-icon class="align-middle text-sm">play_arrow</mat-icon> خوێندنەوە
          </button>
          <button type="button" (click)="speech.pauseSpeaking()" class="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200">
            <mat-icon class="align-middle text-sm">pause</mat-icon> پشوودان
          </button>
          <button type="button" (click)="stop()" class="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200">
            <mat-icon class="align-middle text-sm">stop</mat-icon> وەستاندن
          </button>
        </div>
        @if (status()) {
          <p class="text-xs leading-6 text-amber-300" role="status" aria-live="polite">{{ status() }}</p>
        }
      </div>
    </section>
  `
})
export class SpeakerNotesVoiceComponent implements OnChanges, OnDestroy {
  @Input() presentation: Presentation | null = null;
  @Input() activeSlideIndex = 0;

  readonly language = signal<PresenterSpeechLanguage>('ckb');
  readonly slideIndex = signal(0);
  readonly draft = signal('');
  readonly status = signal('');
  readonly listening = signal(false);
  readonly support = computed(() => this.speech.getSupport(this.language()));
  readonly speech = inject(SpeechToolsService);
  private readonly presentations = inject(PresentationService);
  private stopRecognition: (() => void) | null = null;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['presentation'] || changes['activeSlideIndex']) {
      this.selectSlide(this.activeSlideIndex);
    }
  }

  ngOnDestroy(): void {
    this.stop();
  }

  setLanguage(value: string): void {
    const allowed: PresenterSpeechLanguage[] = ['ckb', 'ku', 'ar-IQ', 'ar-SA', 'en-US'];
    if (!allowed.includes(value as PresenterSpeechLanguage)) return;
    this.stop();
    this.language.set(value as PresenterSpeechLanguage);
    this.status.set(this.support().note);
  }

  selectSlide(index: number): void {
    const slides = this.presentation?.slides || [];
    if (!Number.isInteger(index) || index < 0 || index >= slides.length) return;
    this.stop();
    this.slideIndex.set(index);
    this.draft.set(slides[index].speakerNotes || '');
    this.status.set('');
  }

  updateDraft(value: string): void {
    this.draft.set(value);
    this.persist();
  }

  private persist(): void {
    const index = this.slideIndex();
    if (this.presentation?.slides[index]) {
      this.presentations.updateSlide(index, { speakerNotes: this.draft() });
    }
  }

  toggleDictation(): void {
    if (this.listening()) { this.stop(); return; }
    this.status.set('');
    this.stopRecognition = this.speech.startDictation(this.language(), text => {
      const current = this.draft().trim();
      this.draft.set(current ? current + ' ' + text : text);
      this.persist();
    }, message => {
      this.status.set(message);
      this.listening.set(false);
      this.stopRecognition = null;
    }, () => {
      this.listening.set(false);
      this.stopRecognition = null;
    });
    this.listening.set(true);
  }

  play(): void {
    const started = this.speech.speak(this.draft(), this.language());
    this.status.set(started ? '' : 'خوێندنەوەی دەنگ لەم وێبگەڕەدا بەردەست نییە.');
  }

  stop(): void {
    this.stopRecognition?.();
    this.stopRecognition = null;
    this.listening.set(false);
    this.speech.stopAll();
  }
}
