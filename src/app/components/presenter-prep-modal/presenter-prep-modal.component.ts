import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import {
  AudienceQaBundle,
  AudienceQuestionCategory,
  Presentation,
  PresentationTimingSchedule
} from '../../core/models/presentation.model';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { ExportService } from '../../core/services/workspace/export.service';
import { SpeakerNotesVoiceComponent } from '../speaker-notes-voice/speaker-notes-voice.component';

export type PrepModalTab = 'timing' | 'qa' | 'voice';

@Component({
  selector: 'app-presenter-prep-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, SpeakerNotesVoiceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (isOpen && presentation) {
      <div
        class="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 z-50 animate-fade-in"
        tabindex="-1"
        (click)="onBackdropClick($event)"
        (keydown.escape)="closeModal.emit()">
        <div
          class="bg-slate-900/95 border border-slate-800 rounded-2xl max-w-5xl w-full max-h-[90vh] shadow-2xl overflow-hidden flex flex-col font-sans text-slate-100"
          role="dialog"
          aria-modal="true"
          aria-labelledby="presenter-prep-title">

          <!-- Modal Header -->
          <header class="bg-slate-950/90 border-b border-slate-800 px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div class="flex items-center gap-3 min-w-0">
              <div class="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 flex items-center justify-center shrink-0">
                <mat-icon class="text-lg">schedule</mat-icon>
              </div>
              <div class="min-w-0">
                <h3 id="presenter-prep-title" class="text-sm sm:text-base font-black text-white truncate">
                  ئامادەکاری پێشکەشکار: کۆنتڕۆڵی کات و پرسیارە قورسەکان
                </h3>
                <p class="text-[11px] text-slate-400 truncate">
                  {{ presentation.title }} · {{ presentation.slides.length }} سلاید
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <button
                type="button"
                (click)="closeModal.emit()"
                class="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
                aria-label="داخستن">
                <mat-icon class="text-base">close</mat-icon>
              </button>
            </div>
          </header>

          <!-- Segmented Tab Navigation -->
          <div class="bg-slate-950/70 border-b border-slate-800 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div class="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                (click)="activeTab.set('timing')"
                [class]="activeTab() === 'timing' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'"
                class="px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                <mat-icon class="text-sm">timer</mat-icon>
                <span>خشتەی کاتی سلایدەکان</span>
              </button>
              <button
                type="button"
                (click)="activeTab.set('qa')"
                [class]="activeTab() === 'qa' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'"
                class="px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                <mat-icon class="text-sm">quiz</mat-icon>
                <span>پرسیارە قورسەکان و وەڵامی زانستی</span>
              </button>
              <button
                type="button"
                (click)="activeTab.set('voice')"
                [class]="activeTab() === 'voice' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'"
                class="px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                <mat-icon class="text-sm">record_voice_over</mat-icon>
                <span>ئامرازە دەنگییەکان</span>
              </button>
            </div>

            <div class="flex items-center gap-2">
              <button
                type="button"
                (click)="downloadSpeakerScriptDocx()"
                [disabled]="!presentation.slides.length"
                class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                aria-label="داگرتنی وتەی پێشکەشکار بە فۆرماتی Word">
                <mat-icon class="text-sm">description</mat-icon>
                <span>وتەی پێشکەشکار (.DOCX)</span>
              </button>
              <button
                type="button"
                (click)="downloadPrepGuide()"
                class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                <mat-icon class="text-sm text-emerald-400">description</mat-icon>
                <span>داگرتنی ڕێبەر (.txt)</span>
              </button>
            </div>
          </div>

          <!-- Modal Body -->
          <div class="flex-1 overflow-y-auto p-4 sm:p-6">

            <!-- TAB 1: SLIDE TIMING SCHEDULE -->
            @if (activeTab() === 'timing') {
              <div class="flex flex-col gap-5">

                <!-- Duration Controls -->
                <div class="bg-slate-950/80 border border-slate-800 rounded-xl p-4 flex flex-col gap-4">
                  <div class="flex flex-wrap items-center justify-between gap-4">
                    <div class="flex flex-col gap-1.5">
                      <span class="text-xs font-black text-slate-200">کۆی کاتی تەرخانکراو بۆ سیمینار (خولەک)</span>
                      <div class="flex flex-wrap items-center gap-1.5">
                        @for (preset of durationPresets; track preset) {
                          <button
                            type="button"
                            (click)="setTargetMinutes(preset)"
                            [class]="targetMinutes() === preset ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'"
                            class="px-2.5 py-1 rounded-lg border text-xs font-bold font-mono tabular-nums transition-colors cursor-pointer">
                            {{ preset }} خولەک
                          </button>
                        }
                        <label class="flex items-center gap-1.5 ms-1">
                          <span class="text-[11px] text-slate-400">دەستکرد:</span>
                          <input
                            type="number"
                            min="3"
                            max="120"
                            [ngModel]="targetMinutes()"
                            (ngModelChange)="onCustomMinutesChange($event)"
                            class="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono tabular-nums text-white text-center focus:border-indigo-500 outline-none" />
                        </label>
                      </div>
                    </div>

                    <div class="flex flex-col gap-1.5">
                      <span class="text-xs font-black text-slate-200">کاتی تەرخانکراو بۆ پرسیار و گفتوگۆ (Q&A)</span>
                      <div class="flex flex-wrap items-center gap-1.5">
                        @for (buf of qaBufferPresets; track buf) {
                          <button
                            type="button"
                            (click)="setQaBufferMinutes(buf)"
                            [class]="qaBufferMinutes() === buf ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'"
                            class="px-2.5 py-1 rounded-lg border text-xs font-bold font-mono tabular-nums transition-colors cursor-pointer">
                            {{ buf === 0 ? 'بێ پشووی پرسیار' : buf + ' خولەک' }}
                          </button>
                        }
                      </div>
                    </div>
                  </div>

                  <!-- Unboxed Tabular Summary Strip -->
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-800">
                    <div class="flex flex-col gap-0.5">
                      <span class="text-[11px] text-slate-400">کۆی کاتی سیمینار</span>
                      <span class="text-lg font-black text-white font-mono tabular-nums">
                        {{ schedule().totalTargetMinutes }}:00
                        <span class="text-[11px] font-sans font-normal text-slate-400">خولەک</span>
                      </span>
                    </div>
                    <div class="flex flex-col gap-0.5 sm:border-s sm:border-slate-800 sm:ps-4">
                      <span class="text-[11px] text-slate-400">کاتی قسەکردن لەسەر سلایدەکان</span>
                      <span class="text-lg font-black text-indigo-300 font-mono tabular-nums">
                        {{ presentationService.formatSecondsToClock(schedule().totalAllocatedSeconds) }}
                        <span class="text-[11px] font-sans font-normal text-slate-400">دەقە:چرکە</span>
                      </span>
                    </div>
                    <div class="flex flex-col gap-0.5 sm:border-s sm:border-slate-800 sm:ps-4">
                      <span class="text-[11px] text-slate-400">تێکڕای کات بۆ هەر سلایدێک</span>
                      <span class="text-lg font-black text-emerald-300 font-mono tabular-nums">
                        {{ averageSlideClock() }}
                        @if (schedule().qaBufferMinutes > 0) {
                          <span class="text-[11px] font-sans font-normal text-amber-300">
                            · +{{ schedule().qaBufferMinutes }} خولەک بۆ Q&amp;A
                          </span>
                        }
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Timing Table -->
                <div class="border border-slate-800 rounded-xl overflow-hidden bg-slate-950/60">
                  <div class="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <span class="text-xs font-bold text-slate-300">
                      دابەشکردنی کات بەپێی قورسایی زانیاری، ژمارەی وشە، تێبینی و هێڵکارییەکانی هەر سلایدێک:
                    </span>
                    <div class="flex items-center gap-3 flex-wrap">
                      <button
                        type="button"
                        (click)="insertTimingScheduleSlide()"
                        class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap">
                        <mat-icon class="text-sm">post_add</mat-icon>
                        <span>{{ presentationService.hasTimingScheduleSlide() ? 'نوێکردنەوەی سلایدی خشتەی کات' : 'زیادکردنی وەک سلاید لە پرێزێنتەیشن' }}</span>
                      </button>
                      <button
                        type="button"
                        (click)="copyTimingSchedule()"
                        class="text-xs font-bold text-indigo-300 hover:text-indigo-200 flex items-center gap-1 cursor-pointer whitespace-nowrap">
                        <mat-icon class="text-sm">content_copy</mat-icon>
                        <span>{{ timingCopied() ? 'کۆپی کرا ✓' : 'کۆپیکردنی خشتە' }}</span>
                      </button>
                    </div>
                  </div>

                  <div class="overflow-x-auto">
                    <table class="w-full text-start border-collapse">
                      <thead>
                        <tr class="border-b border-slate-800 bg-slate-950 text-[11px] font-bold text-slate-400">
                          <th class="py-2.5 px-3 text-start w-12">#</th>
                          <th class="py-2.5 px-3 text-start">ناونیشانی سلاید</th>
                          <th class="py-2.5 px-3 text-start whitespace-nowrap">ماوەی سلاید</th>
                          <th class="py-2.5 px-3 text-start whitespace-nowrap">پەنجەرەی کات</th>
                          <th class="py-2.5 px-3 text-start">خێرایی و ڕێنمایی</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-800/80 text-xs">
                        @for (entry of schedule().entries; track entry.slideNumber; let idx = $index) {
                          <tr
                            (click)="jumpToSlide(idx)"
                            [class]="activeSlideIndex === idx ? 'bg-indigo-950/45' : 'hover:bg-slate-800/40'"
                            class="transition-colors cursor-pointer">
                            <td class="py-3 px-3 font-mono tabular-nums font-bold text-slate-300">
                              {{ entry.slideNumber }}
                            </td>
                            <td class="py-3 px-3">
                              <div class="font-bold text-slate-100 leading-snug">{{ entry.title }}</div>
                              <div class="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                                {{ entry.pointsCount }} خاڵ · {{ entry.wordCount }} وشە
                                @if (entry.hasVisualData) {
                                  <span> · خاوەن هێڵکاری/خشتە</span>
                                }
                              </div>
                              @if (entry.pointTimings.length > 0) {
                                <div class="text-[11px] text-slate-400 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-relaxed">
                                  @for (pt of entry.pointTimings; track pt.index; let lastPt = $last) {
                                    <span class="font-mono tabular-nums text-slate-300">
                                      خاڵی {{ pt.index + 1 }}: <span class="text-indigo-300" dir="ltr">{{ pt.formattedDuration }}</span>
                                    </span>
                                    @if (!lastPt) {
                                      <span class="text-slate-600">·</span>
                                    }
                                  }
                                </div>
                              }
                            </td>
                            <td class="py-3 px-3 whitespace-nowrap">
                              <div class="font-black text-indigo-300 text-xs">
                                {{ presentationService.formatSuggestedMinutes(entry.allocatedSeconds) }}
                              </div>
                              <div class="font-mono tabular-nums text-[10px] text-slate-400" dir="ltr">
                                {{ entry.formattedDuration }}
                              </div>
                            </td>
                            <td class="py-3 px-3 font-mono tabular-nums text-slate-300 whitespace-nowrap" dir="ltr">
                              {{ entry.startTime }} – {{ entry.endTime }}
                            </td>
                            <td class="py-3 px-3">
                              <span
                                [class]="getPacingColorClass(entry.pacing)"
                                class="text-[11px] font-black block">
                                {{ entry.pacing }}
                              </span>
                              <span class="text-[11px] text-slate-400 leading-snug block mt-0.5">
                                {{ entry.pacingNote }}
                              </span>
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            }

            <!-- TAB 2: TOUGH AUDIENCE Q&A -->
            @if (activeTab() === 'qa') {
              <div class="flex flex-col gap-4">

                <!-- Generator Controls -->
                <div class="bg-slate-950/80 border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
                  <div class="flex flex-col sm:flex-row gap-2.5">
                    <input
                      [(ngModel)]="focusAreaInput"
                      placeholder="بواری تەرکیز (ئیختیاری): بۆ نموونە میتۆدۆلۆژی، لایەنی کرداری، ڕەخنەی تیۆری..."
                      class="flex-1 min-w-0 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 outline-none" />
                    <button
                      type="button"
                      (click)="generateQa()"
                      [disabled]="isGeneratingQa()"
                      class="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0">
                      <mat-icon class="text-sm" [class.animate-spin]="isGeneratingQa()">
                        {{ isGeneratingQa() ? 'sync' : 'psychology' }}
                      </mat-icon>
                      <span>
                        {{ isGeneratingQa() ? 'ئامادەکردنی پرسیارەکان...' : (qaBundle() ? 'نوێکردنەوەی پرسیار و وەڵامەکان' : 'دروستکردنی پرسیارە قورسەکان') }}
                      </span>
                    </button>
                  </div>

                  @if (qaBundle(); as bundle) {
                    <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                      <div class="flex flex-wrap items-center gap-1.5">
                        @for (cat of qaCategories; track cat) {
                          <button
                            type="button"
                            (click)="selectedCategory.set(cat)"
                            [class]="selectedCategory() === cat ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'"
                            class="px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer">
                            {{ cat }}
                          </button>
                        }
                      </div>

                      <div class="flex flex-wrap items-center gap-2">
                        <input
                          [(ngModel)]="qaSearchQuery"
                          placeholder="گەڕان لە پرسیارەکاندا..."
                          class="w-44 sm:w-56 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 outline-none" />
                        <button
                          type="button"
                          (click)="insertAudienceQaSlide(bundle)"
                          class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap">
                          <mat-icon class="text-sm">post_add</mat-icon>
                          <span>{{ presentationService.hasAudienceQaSlide() ? 'نوێکردنەوەی سلایدی ٥ پرسیار و وەڵام' : 'زیادکردنی ٥ پرسیار و وەڵام وەک سلاید' }}</span>
                        </button>
                        <button
                          type="button"
                          (click)="copyAllQa(bundle)"
                          class="text-[11px] font-bold text-indigo-300 hover:text-indigo-200 flex items-center gap-1 cursor-pointer whitespace-nowrap">
                          <mat-icon class="text-sm">content_copy</mat-icon>
                          <span>{{ allQaCopied() ? 'کۆپی کرا ✓' : 'کۆپیکردنی هەمووی' }}</span>
                        </button>
                      </div>
                    </div>
                  }
                </div>

                @if (qaError()) {
                  <div class="bg-rose-950/70 border border-rose-700/50 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs text-rose-200">
                    <div class="flex items-center gap-2">
                      <mat-icon class="text-base text-rose-400 shrink-0">error_outline</mat-icon>
                      <span>{{ qaError() }}</span>
                    </div>
                    <button
                      type="button"
                      (click)="generateQa()"
                      class="px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold text-[11px] cursor-pointer shrink-0">
                      دووبارە هەوڵبدە
                    </button>
                  </div>
                }

                <!-- Loading Skeleton State -->
                @if (isGeneratingQa()) {
                  <div class="flex flex-col gap-3" aria-busy="true">
                    @for (sk of [1, 2, 3]; track sk) {
                      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex flex-col gap-2.5 animate-pulse">
                        <div class="h-3 w-32 bg-slate-800 rounded"></div>
                        <div class="h-4 w-3/4 bg-slate-800 rounded"></div>
                        <div class="h-12 w-full bg-slate-900 rounded"></div>
                      </div>
                    }
                  </div>
                } @else if (qaBundle(); as bundle) {
                  @if (bundle.preparationAdvice) {
                    <div class="bg-slate-950/80 border border-slate-800 rounded-xl p-4 flex items-start gap-3">
                      <mat-icon class="text-amber-400 text-lg shrink-0 mt-0.5">tips_and_updates</mat-icon>
                      <div>
                        <h4 class="text-xs font-black text-amber-300">ڕێنمایی ستراتیژی بۆ بەڕێوەبردنی گفتوگۆ</h4>
                        <p class="text-xs text-slate-300 leading-relaxed mt-1">{{ bundle.preparationAdvice }}</p>
                      </div>
                    </div>
                  }

                  @if (filteredQuestions().length === 0) {
                    <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-400">
                      هیچ پرسیارێک لەم پۆلە یان گەڕانەدا نەدۆزرایەوە.
                    </div>
                  } @else {
                    <div class="flex flex-col gap-3">
                      @for (item of filteredQuestions(); track item.id; let qIdx = $index) {
                        <article class="bg-slate-950/80 border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
                          <div class="flex items-start justify-between gap-3">
                            <div class="flex-1 min-w-0">
                              <div class="text-[11px] font-bold text-slate-400 flex flex-wrap items-center gap-1.5">
                                <span class="font-mono tabular-nums text-indigo-300">پرسیاری {{ qIdx + 1 }}</span>
                                <span>·</span>
                                <span [class]="getCategoryTextClass(item.category)">{{ item.category }}</span>
                                @if (item.relatedSlideNumber) {
                                  <span>·</span>
                                  <button
                                    type="button"
                                    (click)="jumpToSlide(item.relatedSlideNumber - 1)"
                                    class="text-cyan-300 hover:underline cursor-pointer font-mono tabular-nums">
                                    سلایدی {{ item.relatedSlideNumber }}
                                  </button>
                                }
                              </div>
                              <h4 class="text-sm font-black text-white leading-snug mt-1">
                                {{ item.question }}
                              </h4>
                              @if (item.intent) {
                                <p class="text-[11px] text-slate-400 mt-1">
                                  مەبەستی پرسیارکار: {{ item.intent }}
                                </p>
                              }
                            </div>

                            <button
                              type="button"
                              (click)="copySingleQa(item.id, item.question + '\n\nوەڵامی زانستی:\n' + item.scientificAnswer)"
                              class="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
                              title="کۆپیکردنی پرسیار و وەڵام">
                              <mat-icon class="text-sm">{{ copiedQuestionId() === item.id ? 'check' : 'content_copy' }}</mat-icon>
                            </button>
                          </div>

                          <div class="pt-3 border-t border-slate-800/80 flex flex-col gap-2">
                            <span class="text-[11px] font-black text-emerald-300">وەڵامی زانستی و ئامادە:</span>
                            <p class="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                              {{ item.scientificAnswer }}
                            </p>
                          </div>

                          @if (item.evidenceTip) {
                            <div class="bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2 text-[11px] text-slate-300 flex items-start gap-2">
                              <mat-icon class="text-sm text-indigo-400 shrink-0 mt-0.5">verified_user</mat-icon>
                              <div>
                                <span class="font-bold text-indigo-300">خاڵی بەرگری و بەڵگە: </span>
                                <span>{{ item.evidenceTip }}</span>
                              </div>
                            </div>
                          }
                        </article>
                      }
                    </div>
                  }
                } @else {
                  <!-- Empty State -->
                  <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-8 flex flex-col items-center justify-center text-center gap-3">
                    <div class="h-12 w-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 flex items-center justify-center">
                      <mat-icon class="text-2xl">record_voice_over</mat-icon>
                    </div>
                    <h4 class="text-sm font-black text-white">پێرستی پرسیارە قورسەکانی بینەران و لیژنە</h4>
                    <p class="text-xs text-slate-400 max-w-md leading-relaxed">
                      بەپێی ئاستی ئەکادیمی و ناوەڕۆکی سلایدەکانت، پرسیارە ڕەخنەگرانە و چاوەڕواننەکراوەکان لەگەڵ وەڵامە زانستییەکانیان ئامادە دەکرێت بۆ ئەوەی بە متمانەوە بەرگری بکەیت.
                    </p>
                    <button
                      type="button"
                      (click)="generateQa()"
                      class="mt-1 bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer">
                      <mat-icon class="text-sm">auto_awesome</mat-icon>
                      <span>دروستکردنی پرسیار و وەڵامە زانستییەکان</span>
                    </button>
                  </div>
                }
              </div>
            }

            @if (activeTab() === 'voice') {
              <app-speaker-notes-voice
                [presentation]="presentation"
                [activeSlideIndex]="activeSlideIndex" />
            }
          </div>
        </div>
      </div>
    }
  `
})
export class PresenterPrepModalComponent implements OnChanges, OnDestroy {
  readonly presentationService = inject(PresentationService);
  private readonly exportService = inject(ExportService);
  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  @Input() isOpen = false;
  @Input() initialTab: PrepModalTab = 'timing';
  @Input() presentation: Presentation | null = null;
  @Input() activeSlideIndex = 0;

  @Output() closeModal = new EventEmitter<void>();
  @Output() selectSlide = new EventEmitter<number>();

  readonly activeTab = signal<PrepModalTab>('timing');
  readonly targetMinutes = signal<number>(15);
  readonly qaBufferMinutes = signal<number>(0);

  readonly qaBundle = signal<AudienceQaBundle | null>(null);
  readonly isGeneratingQa = signal<boolean>(false);
  readonly qaError = signal<string>('');
  readonly selectedCategory = signal<'هەموو' | AudienceQuestionCategory>('هەموو');
  readonly timingCopied = signal<boolean>(false);
  readonly allQaCopied = signal<boolean>(false);
  readonly copiedQuestionId = signal<string | null>(null);

  focusAreaInput = '';
  qaSearchQuery = '';

  readonly durationPresets = [10, 15, 20, 30, 45];
  readonly qaBufferPresets = [0, 3, 5, 10];
  readonly qaCategories: ('هەموو' | AudienceQuestionCategory)[] = [
    'هەموو',
    'قورس',
    'شیکاری',
    'میتۆدۆلۆژی',
    'ڕەخنەگرانە'
  ];

  readonly schedule = computed<PresentationTimingSchedule>(() =>
    this.presentationService.buildPresentationTimingSchedule(
      this.presentation,
      this.targetMinutes(),
      this.qaBufferMinutes()
    )
  );

  readonly averageSlideClock = computed<string>(() => {
    const s = this.schedule();
    if (s.entries.length === 0) return '00:00';
    return this.presentationService.formatSecondsToClock(s.totalAllocatedSeconds / s.entries.length);
  });

  readonly filteredQuestions = computed(() => {
    const bundle = this.qaBundle();
    if (!bundle) return [];
    const cat = this.selectedCategory();
    const q = this.qaSearchQuery.trim().toLowerCase();
    return bundle.questions.filter(item => {
      const catOk = cat === 'هەموو' || item.category === cat;
      const queryOk =
        !q ||
        item.question.toLowerCase().includes(q) ||
        item.scientificAnswer.toLowerCase().includes(q) ||
        item.intent.toLowerCase().includes(q);
      return catOk && queryOk;
    });
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['initialTab'] && this.initialTab) {
      this.activeTab.set(this.initialTab);
    }
    if (changes['presentation'] || changes['isOpen']) {
      if (this.presentation) {
        const saved = this.presentationService.getSavedTimingSettings(this.presentation);
        this.targetMinutes.set(saved.totalMinutes);
        this.qaBufferMinutes.set(saved.qaBufferMinutes);
        this.qaBundle.set(this.presentationService.getAssociatedAudienceQa(this.presentation.id));
        this.qaError.set('');
      } else {
        this.qaBundle.set(null);
      }
    }
  }

  ngOnDestroy(): void {
    this.timers.forEach(t => clearTimeout(t));
    this.timers.length = 0;
  }

  @HostListener('window:keydown.escape')
  onEscapeKey(): void {
    if (this.isOpen) {
      this.closeModal.emit();
    }
  }

  private scheduleTimer(fn: () => void, delayMs: number): void {
    this.timers.push(setTimeout(fn, delayMs));
  }

  setTargetMinutes(mins: number): void {
    const clamped = Math.max(3, Math.min(120, Math.round(mins)));
    this.targetMinutes.set(clamped);
    if (this.qaBufferMinutes() >= clamped) {
      this.qaBufferMinutes.set(Math.max(0, clamped - 2));
    }
    if (this.presentation?.id) {
      this.presentationService.saveTimingSettings(this.presentation.id, clamped, this.qaBufferMinutes());
    }
  }

  onCustomMinutesChange(raw: number | string): void {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 3) return;
    this.setTargetMinutes(parsed);
  }

  setQaBufferMinutes(buffer: number): void {
    const safeBuffer = Math.max(0, Math.min(this.targetMinutes() - 1, Math.round(buffer)));
    this.qaBufferMinutes.set(safeBuffer);
    if (this.presentation?.id) {
      this.presentationService.saveTimingSettings(this.presentation.id, this.targetMinutes(), safeBuffer);
    }
  }

  jumpToSlide(index: number): void {
    const count = this.presentation?.slides?.length || 0;
    if (count === 0) return;
    const clamped = Math.max(0, Math.min(index, count - 1));
    this.selectSlide.emit(clamped);
    this.closeModal.emit();
  }

  async generateQa(): Promise<void> {
    if (!this.presentation || this.isGeneratingQa()) return;
    try {
      this.isGeneratingQa.set(true);
      this.qaError.set('');
      const result = await this.presentationService.generateAudienceQa(this.presentation, this.focusAreaInput);
      this.qaBundle.set(result);
    } catch (err: unknown) {
      this.qaError.set(
        err instanceof Error ? err.message : 'هەڵەیەک لە دروستکردنی پرسیار و وەڵامەکان ڕوویدا.'
      );
    } finally {
      this.isGeneratingQa.set(false);
    }
  }

  insertTimingScheduleSlide(): void {
    this.presentationService.addTimingScheduleSlide();
    this.closeModal.emit();
  }

  insertAudienceQaSlide(bundle: AudienceQaBundle): void {
    this.presentationService.addAudienceQaSlide(bundle);
    this.closeModal.emit();
  }

  copyTimingSchedule(): void {
    const formatted = this.exportService.formatTimingScheduleText(this.schedule());
    this.exportService.copyToClipboard(formatted);
    this.timingCopied.set(true);
    this.scheduleTimer(() => this.timingCopied.set(false), 2000);
  }

  copyAllQa(bundle: AudienceQaBundle): void {
    const formatted = this.exportService.formatAudienceQaText(bundle);
    this.exportService.copyToClipboard(formatted);
    this.allQaCopied.set(true);
    this.scheduleTimer(() => this.allQaCopied.set(false), 2000);
  }

  copySingleQa(id: string, text: string): void {
    this.exportService.copyToClipboard(text);
    this.copiedQuestionId.set(id);
    this.scheduleTimer(() => this.copiedQuestionId.set(null), 1800);
  }

  downloadSpeakerScriptDocx(): void {
    if (!this.presentation?.slides?.length) return;
    this.exportService.exportSpeakerNotesToDocx(this.presentation);
  }

  downloadPrepGuide(): void {
    if (!this.presentation) return;
    this.exportService.exportPrepGuideToTextFile(
      this.presentation,
      this.schedule(),
      this.qaBundle()
    );
  }

  getPacingColorClass(pacing: string): string {
    switch (pacing) {
      case 'خێرا': return 'text-cyan-300';
      case 'قووڵ': return 'text-amber-300';
      default: return 'text-emerald-300';
    }
  }

  getCategoryTextClass(category: string): string {
    switch (category) {
      case 'قورس': return 'text-rose-300';
      case 'میتۆدۆلۆژی': return 'text-amber-300';
      case 'ڕەخنەگرانە': return 'text-cyan-300';
      default: return 'text-emerald-300';
    }
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeModal.emit();
    }
  }
}
