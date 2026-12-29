import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Presentation, SampleTopic } from '../core/models/presentation.model';
import { SAMPLE_TOPICS } from '../core/constants/app.constants';
import { PresentationService } from '../core/services/presentation/presentation.service';
import { AuthService } from '../core/services/workspace/auth.service';
import { HistoryService } from '../core/services/workspace/history.service';

@Component({
  selector: 'app-sidebar-controls',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule],
  template: `
    <div id="controls-panel" class="w-full shrink-0 p-4 bg-slate-950 flex flex-col gap-5 font-sans">

      <!-- Core Creation Form (Single Clean Flow) -->
      <section class="flex flex-col gap-4">
        <div class="flex flex-col gap-1.5">
          <label for="topic-input" class="text-xs font-semibold text-slate-200">بابەتی سیمینار یان پرێزێنتەیشن</label>
          <textarea
            id="topic-input"
            [(ngModel)]="topic"
            (ngModelChange)="topicChange.emit($event)"
            rows="3"
            placeholder="نموونە: کاریگەریی ژیریی دەستکرد لەسەر پەروەردە..."
            class="w-full text-sm p-3 rounded-xl bg-slate-900 border border-slate-800 focus:border-indigo-500 transition-colors outline-none resize-none leading-relaxed text-slate-100 placeholder:text-slate-500"></textarea>
        </div>

        <!-- Compact 3-Option Level Segmented Control -->
        <div class="flex flex-col gap-1.5">
          <span class="text-xs font-semibold text-slate-300">ئاستی ئەکادیمی</span>
          <div class="grid grid-cols-3 gap-1 p-1 bg-slate-900 rounded-xl border border-slate-800">
            <button type="button" (click)="setAcademicLevel('qutabxana')"
              [class]="academicLevel === 'qutabxana' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'"
              class="py-1.5 px-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer truncate">
              قوتابخانە
            </button>
            <button type="button" (click)="setAcademicLevel('bachelor')"
              [class]="academicLevel === 'bachelor' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'"
              class="py-1.5 px-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer truncate">
              بەکالۆریۆس
            </button>
            <button type="button" (click)="setAcademicLevel('postgrad')"
              [class]="academicLevel === 'postgrad' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'"
              class="py-1.5 px-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer truncate">
              ماستەر/دکتۆرا
            </button>
          </div>
        </div>

        <!-- Slide Count -->
        <div class="flex flex-col gap-1.5">
          <div class="flex items-center justify-between text-xs text-slate-300">
            <label for="slide-count-range" class="font-semibold">ژمارەی سلایدەکان</label>
            <span class="font-mono tabular-nums text-indigo-300 font-bold">{{ slideCount }}</span>
          </div>
          <input
            id="slide-count-range"
            type="range"
            min="3"
            max="15"
            [(ngModel)]="slideCount"
            (ngModelChange)="slideCountChange.emit($event)"
            class="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer" />
        </div>

        <!-- Primary Gemini Generate Button -->
        <button
          type="button"
          (click)="onGenerate()"
          [disabled]="isLoading || !topic.trim()"
          class="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold py-2.5 px-4 rounded-xl text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed">
          <mat-icon class="text-base" [class.animate-spin]="isLoading">{{ isLoading ? 'sync' : 'auto_awesome' }}</mat-icon>
          <span>{{ isLoading ? 'دروستکردن بە Gemini...' : 'دروستکردن بە Gemini' }}</span>
        </button>

        <!-- Quiet Inline Quota Note -->
        <div class="flex items-center justify-between text-[11px] text-slate-500">
          @if (isPremiumUser) {
            <span>بەکارهێنانی بێسنوور (Pro)</span>
          } @else {
            <span>ئەمڕۆ: {{ dailyGenerationsCount }} لە {{ dailyLimit }}</span>
            <button type="button" (click)="openUpgradeModal.emit()" class="text-indigo-400 hover:text-indigo-300 cursor-pointer font-medium">
              زانیاریی هەژمار
            </button>
          }
        </div>
      </section>

      <!-- Collapsible Quick Samples -->
      <details class="border-t border-slate-800/80 pt-4 group">
        <summary class="text-xs font-semibold text-slate-300 hover:text-white cursor-pointer flex items-center justify-between list-none">
          <span>نموونەی ئامادە</span>
          <mat-icon class="text-base text-slate-500 transition-transform group-open:rotate-180">expand_more</mat-icon>
        </summary>
        <div class="flex flex-col gap-1.5 mt-3">
          @for (sample of sampleTopics; track sample.topic) {
            <button
              type="button"
              (click)="onSelectSample(sample)"
              class="text-start px-3 py-2 rounded-lg hover:bg-slate-900 text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer border border-transparent hover:border-slate-800">
              <span class="font-medium text-slate-200 truncate">{{ sample.labelName }}</span>
              <span class="text-[11px] text-slate-500 shrink-0">{{ sample.slideCount }} سلاید</span>
            </button>
          }
        </div>
      </details>

      <!-- Collapsible History -->
      @if (history.length > 0) {
        <details class="border-t border-slate-800/80 pt-4 group" open>
          <summary class="text-xs font-semibold text-slate-300 hover:text-white cursor-pointer flex items-center justify-between list-none">
            <span>پڕۆژەکانی پێشوو ({{ history.length }})</span>
            <mat-icon class="text-base text-slate-500 transition-transform group-open:rotate-180">expand_more</mat-icon>
          </summary>
          <div class="flex flex-col gap-1 mt-3 max-h-56 overflow-y-auto">
            @for (item of history; track item.id) {
              <div
                role="button"
                tabindex="0"
                (click)="onLoadHistory(item)"
                (keydown.enter)="onLoadHistory(item)"
                (keydown.space)="$event.preventDefault(); onLoadHistory(item)"
                [class]="currentPresentation?.id === item.id ? 'bg-slate-900 text-white border-slate-700' : 'text-slate-300 hover:bg-slate-900/60 border-transparent'"
                class="w-full text-start px-2.5 py-2 rounded-lg border cursor-pointer transition-colors flex items-center justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <h4 class="text-xs font-medium truncate">{{ item.title }}</h4>
                  <p class="text-[10px] text-slate-500 mt-0.5">
                    {{ getKurdishLevelName(item.academicLevel) }} · {{ item.slides?.length || 0 }} سلاید
                  </p>
                </div>
                <button
                  type="button"
                  (click)="onDeleteHistory(item.id, $event)"
                  title="سڕینەوە"
                  aria-label="سڕینەوە"
                  class="text-slate-500 hover:text-rose-400 p-1 rounded hover:bg-slate-800 transition-colors flex items-center justify-center cursor-pointer">
                  <mat-icon class="text-sm">delete_outline</mat-icon>
                </button>
              </div>
            }
          </div>
        </details>
      }

    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SidebarControlsComponent implements OnInit {
  private presentationService = inject(PresentationService);
  private authService = inject(AuthService);
  private historyService = inject(HistoryService);

  @Input() topic = '';
  @Output() topicChange = new EventEmitter<string>();

  @Input() academicLevel: 'qutabxana' | 'bachelor' | 'postgrad' = 'bachelor';
  @Output() academicLevelChange = new EventEmitter<'qutabxana' | 'bachelor' | 'postgrad'>();

  @Input() slideCount = 6;
  @Output() slideCountChange = new EventEmitter<number>();

  @Input() dailyGenerationsCount = 0;
  @Input() dailyLimit = 5;
  @Input() isPremiumUser = false;
  @Input() isLoading = false;
  @Input() sampleTopics: SampleTopic[] = [];
  @Input() history: Presentation[] = [];
  @Input() currentPresentation: Presentation | null = null;

  @Output() generate = new EventEmitter<void>();
  @Output() selectSample = new EventEmitter<SampleTopic>();
  @Output() loadHistoryItem = new EventEmitter<Presentation>();
  @Output() deleteHistoryItem = new EventEmitter<{ id: string; event: Event }>();
  @Output() openUpgradeModal = new EventEmitter<void>();

  ngOnInit(): void {
    if (this.sampleTopics.length === 0) {
      this.sampleTopics = SAMPLE_TOPICS;
    }
    if (!this.generate.observed) {
      const trial = this.authService.getTrialStatus();
      this.dailyGenerationsCount = trial.dailyGenerationsCount;
      this.isPremiumUser = trial.isPremiumUser;
    }
    if (this.history.length === 0) {
      this.history = this.historyService.loadHistory();
    }
    if (!this.currentPresentation) {
      this.currentPresentation = this.presentationService.currentPresentation();
    }
  }

  getQuotaPercentage(): number {
    if (!Number.isFinite(this.dailyLimit) || this.dailyLimit <= 0) return 0;
    const raw = (Math.max(0, this.dailyGenerationsCount) / this.dailyLimit) * 100;
    return Math.max(0, Math.min(100, raw));
  }

  setAcademicLevel(level: 'qutabxana' | 'bachelor' | 'postgrad'): void {
    this.academicLevel = level;
    this.academicLevelChange.emit(level);
  }

  async onGenerate(): Promise<void> {
    this.generate.emit();
    if (!this.generate.observed && this.topic.trim()) {
      this.isLoading = true;
      try {
        const pres = await this.presentationService.generatePresentation(
          this.topic.trim(),
          this.academicLevel,
          this.slideCount
        );
        this.currentPresentation = pres;
        this.history = this.historyService.saveToHistory(this.history, pres);
      } catch (e) {
        console.error('SidebarControls generation error:', e);
      } finally {
        this.isLoading = false;
      }
    }
  }

  onSelectSample(sample: SampleTopic): void {
    this.topic = sample.topic;
    this.academicLevel = sample.level;
    this.slideCount = sample.slideCount;
    this.topicChange.emit(this.topic);
    this.academicLevelChange.emit(this.academicLevel);
    this.slideCountChange.emit(this.slideCount);

    this.selectSample.emit(sample);
    if (!this.selectSample.observed) {
      this.onGenerate();
    }
  }

  onLoadHistory(item: Presentation): void {
    this.currentPresentation = item;
    this.presentationService.setPresentation(item);
    this.loadHistoryItem.emit(item);
  }

  onDeleteHistory(id: string, event: Event): void {
    event.stopPropagation();
    this.deleteHistoryItem.emit({ id, event });
    if (!this.deleteHistoryItem.observed) {
      this.history = this.historyService.deleteFromHistory(this.history, id);
    }
  }

  getKurdishLevelName(level: string): string {
    switch (level) {
      case 'qutabxana': return 'قوتابخانە';
      case 'bachelor': return 'بەکالۆریۆس';
      case 'postgrad': return 'ماستەر و دکتۆرا';
      default: return level;
    }
  }
}
