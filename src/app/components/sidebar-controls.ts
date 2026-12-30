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
    <div id="controls-panel" class="creation-panel" dir="rtl">
      <div class="creation-panel-heading">
        <span class="creation-kicker">لە بیرۆکەوە بۆ پێشکەشکردن</span>
        <h2>دروستکردنی پێشکەشکردن</h2>
        <p>تەنها بابەتەکەت بنووسە و هەڵبژاردە سەرەکییەکان دیاری بکە.</p>
      </div>

      <section class="creation-form">
        <label for="topic-input" class="creation-label">١. بابەتی پێشکەشکردن</label>
        <textarea id="topic-input" [(ngModel)]="topic" (ngModelChange)="topicChange.emit($event)"
          rows="4" placeholder="بابەتەکەت بە ڕوونی بنووسە...&#10;نموونە: کاریگەریی ژیریی دەستکرد لەسەر پەروەردە"
          class="creation-topic-input"></textarea>
        <p class="creation-helper">بابەتێکی دیاریکراو بنووسە بۆ ئەنجامی وردتر و پەیوەستتر.</p>

        <fieldset class="creation-fieldset">
          <legend class="creation-label">٢. ئاستی ئەکادیمی</legend>
          <div class="creation-level-grid">
            <button type="button" (click)="setAcademicLevel('qutabxana')"
              class="creation-level-choice" [class.is-active]="academicLevel === 'qutabxana'"
              [attr.aria-pressed]="academicLevel === 'qutabxana'">
              <mat-icon>school</mat-icon><strong>قوتابخانە</strong><small>ئاسان و فێرکاری</small>
            </button>
            <button type="button" (click)="setAcademicLevel('bachelor')"
              class="creation-level-choice" [class.is-active]="academicLevel === 'bachelor'"
              [attr.aria-pressed]="academicLevel === 'bachelor'">
              <mat-icon>account_balance</mat-icon><strong>زانکۆ</strong><small>ئاستی بەکالۆریۆس</small>
            </button>
            <button type="button" (click)="setAcademicLevel('postgrad')"
              class="creation-level-choice" [class.is-active]="academicLevel === 'postgrad'"
              [attr.aria-pressed]="academicLevel === 'postgrad'">
              <mat-icon>workspace_premium</mat-icon><strong>ماستەر / دکتۆرا</strong><small>شیکاریی قووڵ</small>
            </button>
          </div>
        </fieldset>

        <div class="creation-slide-count">
          <div><label for="slide-count-range" class="creation-label">٣. ژمارەی سلایدەکان</label><span>{{ slideCount }} سلاید</span></div>
          <input id="slide-count-range" type="range" min="3" max="15"
            [(ngModel)]="slideCount" (ngModelChange)="slideCountChange.emit($event)" />
          <div class="creation-range-labels"><span>٣</span><span>١٥</span></div>
        </div>

        <button type="button" (click)="onGenerate()" [disabled]="isLoading || !topic.trim()"
          class="creation-generate-button">
          @if (isLoading) { <mat-icon class="spin-icon">sync</mat-icon><span>خەریکی دروستکردنە...</span> }
          @else { <mat-icon>auto_awesome</mat-icon><span>دروستکردن بە Gemini</span> }
        </button>

        <div class="creation-quota-card">
          <div class="creation-quota-heading">
            <span>{{ isPremiumUser ? 'پلانی Pro' : 'بەکارهێنانی ئەمڕۆ' }}</span>
            @if (!isPremiumUser) { <strong>{{ dailyGenerationsCount }} / {{ dailyLimit }}</strong> }
            @else { <strong>Pro</strong> }
          </div>
          @if (!isPremiumUser) {
            <div class="creation-quota-track" role="progressbar" [attr.aria-valuenow]="dailyGenerationsCount"
              [attr.aria-valuemin]="0" [attr.aria-valuemax]="dailyLimit">
              <span [style.width.%]="getQuotaPercentage()"></span>
            </div>
            <button type="button" (click)="openUpgradeModal.emit()" class="creation-quota-link">زانیاریی زیاتر لەسەر هەژمار</button>
          } @else {
            <p>بەکارهێنانی پلانی Pro چالاکە.</p>
          }
        </div>
      </section>

      <details class="creation-accordion">
        <summary><span><mat-icon>lightbulb</mat-icon> نموونەی ئامادە</span><mat-icon class="accordion-chevron">expand_more</mat-icon></summary>
        <div class="creation-sample-list">
          @for (sample of sampleTopics; track sample.topic) {
            <button type="button" (click)="onSelectSample(sample)">
              <span>{{ sample.labelName }}</span><small>{{ sample.slideCount }} سلاید</small>
            </button>
          }
        </div>
      </details>

      @if (history.length > 0) {
        <details class="creation-accordion">
          <summary><span><mat-icon>history</mat-icon> پڕۆژەکانی پێشوو <small>{{ history.length }}</small></span><mat-icon class="accordion-chevron">expand_more</mat-icon></summary>
          <div class="creation-history-list">
            @for (item of history; track item.id) {
              <div class="creation-history-item" [class.is-current]="currentPresentation?.id === item.id">
                <button type="button" class="creation-history-open" (click)="onLoadHistory(item)">
                  <strong>{{ item.title }}</strong>
                  <small>{{ getKurdishLevelName(item.academicLevel) }} · {{ item.slides.length || 0 }} سلاید</small>
                </button>
                <button type="button" (click)="onDeleteHistory(item.id, $event)" aria-label="سڕینەوەی پڕۆژە"
                  class="creation-history-delete"><mat-icon>delete_outline</mat-icon></button>
              </div>
            }
          </div>
        </details>
      }
    </div>`,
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
