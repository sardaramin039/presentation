import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, OnDestroy, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { Presentation, Slide, SlideTheme, PointTimingEntry } from '../core/models/presentation.model';
import { PresentationService } from '../core/services/presentation/presentation.service';
import { ExportService } from '../core/services/workspace/export.service';
import { AuthService } from '../core/services/workspace/auth.service';
import { PresenterPrepModalComponent } from './presenter-prep-modal/presenter-prep-modal.component';
import { isSafeMediaUrl } from '../core/utils/presentation-extras.util';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-presentation-modals',
  standalone: true,
  imports: [CommonModule, MatIconModule, PresenterPrepModalComponent],
  template: `
    <!-- Outline Navigator Modal -->
    @if ((modalType === 'outline' || showOutlineModal) && effectivePresentation) {
      <div class="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
        <div class="bg-slate-900/95 rounded-2xl max-w-lg w-full shadow-2xl border border-slate-800 overflow-hidden flex flex-col font-sans text-slate-100">
          <header class="bg-slate-950/90 border-b border-slate-800 px-5 py-4 flex items-center justify-between">
            <h3 class="font-black text-slate-100 flex items-center gap-2 text-sm">
              <span class="material-icons text-teal-400 text-sm">format_list_bulleted</span>
              نەخشە و پلانی پێشکەشکردنەکەت (Outline)
            </h3>
            <button type="button" (click)="onClose('outline')" class="text-slate-400 hover:text-white cursor-pointer">
              <span class="material-icons text-sm">close</span>
            </button>
          </header>
          
          <div class="p-5 flex flex-col gap-3 overflow-y-auto max-h-[60vh]">
            <p class="text-[11px] text-slate-400">لێرەوە دەتوانیت پلانی سلایدەکان بە ڕیزبەندی ببینیت و ڕاستەوخۆ بچیتە سەر هەر یەکێکیان:</p>
            
            <div class="flex flex-col gap-2">
              @for (slide of effectivePresentation.slides; track (slide.slideNumber || 0) + '-' + $index; let idx = $index) {
                <button type="button" (click)="selectSlide.emit(idx); onClose('outline')"
                  class="w-full text-start p-3 rounded-xl border border-slate-800 hover:border-indigo-500/40 bg-slate-950/70 hover:bg-slate-800/80 transition-all flex items-center justify-between group cursor-pointer">
                  <div class="flex items-center gap-3">
                    <span class="bg-slate-800 group-hover:bg-indigo-500/20 text-slate-300 group-hover:text-indigo-300 font-bold text-xs h-6 w-6 rounded-lg flex items-center justify-center border border-slate-700 group-hover:border-indigo-500/30">
                      {{ idx + 1 }}
                    </span>
                    <div>
                      <h5 class="text-xs font-black text-slate-100">{{ slide.title }}</h5>
                      <p class="text-[10px] text-slate-400 mt-0.5 font-mono tabular-nums">
                        {{ slide.points.length }} خاڵی سەرەکی
                        @if (getSlideTimingEntry(effectivePresentation, idx); as st) {
                          <span> · </span>
                          <span class="text-indigo-300 font-sans">{{ formatSuggestedMinutes(st.allocatedSeconds) }}</span>
                          <span dir="ltr"> ({{ st.formattedDuration }})</span>
                        }
                      </p>
                    </div>
                  </div>
                  <span class="material-icons text-slate-400 group-hover:text-indigo-400 text-sm rtl:rotate-180">chevron_right</span>
                </button>
              }
            </div>
          </div>

          <button type="button" (click)="onClose('outline')" class="bg-slate-950 hover:bg-slate-800 text-slate-200 border-t border-slate-800 font-bold text-xs p-3.5 text-center mt-auto cursor-pointer transition-colors">داخستنی ناوەرۆک</button>
        </div>
      </div>
    }

    <!-- Share Link Modal -->
    @if ((modalType === 'share' || showShareModal) && effectivePresentation) {
      <div class="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
        <div class="bg-slate-900/95 rounded-2xl max-w-md w-full shadow-2xl border border-slate-800 overflow-hidden flex flex-col font-sans text-slate-100">
          <header class="bg-slate-950/90 border-b border-slate-800 px-5 py-4 flex items-center justify-between">
            <h3 class="font-black text-slate-100 flex items-center gap-2 text-sm">
              <span class="material-icons text-rose-400 text-sm">share</span>
              بڵاوکردنەوەی بەستەر (Share Presentation)
            </h3>
            <button type="button" (click)="onClose('share')" class="text-slate-400 hover:text-white cursor-pointer">
              <span class="material-icons text-sm">close</span>
            </button>
          </header>

          <div class="p-5 flex flex-col gap-4">
            <div class="flex items-center gap-3 bg-rose-500/10 border border-rose-500/25 rounded-xl p-3">
              <span class="material-icons text-rose-400 text-2xl">cloud_done</span>
              <div>
                <h5 class="text-xs font-black text-rose-200">پرۆژەکەت بە فەرمی ئامادەیە بۆ بڵاوکردنەوە</h5>
                <p class="text-[10px] text-rose-300/80 mt-0.5">دەتوانیت بەستەری خوارەوە کۆپی بکەیت و بنێریت بۆ هاوڕێکانت یان مامۆستاکەت بۆ بینینی نایاب.</p>
              </div>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class="text-xs font-bold text-slate-300">بەستەری گشتی پرۆژە:</span>
              <div class="flex gap-2">
                <input type="text" readonly [value]="shareURL" class="flex-1 bg-slate-950 text-slate-200 text-[11px] p-3 rounded-xl border border-slate-800 outline-none select-all font-mono" dir="ltr">
                <button type="button" (click)="copyToClipboard.emit(shareURL)" class="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-3.5 py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center">
                  <span class="material-icons text-sm">content_copy</span>
                </button>
              </div>
            </div>
            <div class="pt-2 border-t border-slate-800 flex flex-col gap-2">
              <span class="text-xs font-bold text-slate-300">داگرتنی ڕاستەوخۆ بۆ گواستنەوەی ئاسان:</span>
              <button type="button" (click)="onExportPdf()" [disabled]="exportService.isExporting()" class="w-full bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold p-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-1.5 shadow-sm">
                <mat-icon class="text-sm text-white">picture_as_pdf</mat-icon>
                <span>داگرتنی پێشکەشکردن بە فۆرماتی PDF (.pdf)</span>
              </button>
            </div>
            <span class="text-[9px] text-slate-400 text-center">بەستەرەکە بۆ ماوەی هەمیشەیی خەزن کراوە لەگەڵ داتاکانی ئەم پرۆژەیە.</span>
          </div>

          <button type="button" (click)="onClose('share')" class="bg-slate-950 hover:bg-slate-800 text-slate-200 border-t border-slate-800 font-bold text-xs p-3.5 text-center mt-auto cursor-pointer transition-colors">داخستن</button>
        </div>
      </div>
    }

    <!-- Premium Upgrade Modal -->
    @if (modalType === 'upgrade' || showUpgradeModal) {
      <div class="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
        <div class="bg-slate-900/95 rounded-3xl max-w-md w-full shadow-2xl border border-slate-800 overflow-hidden flex flex-col font-sans relative text-slate-100">
          <button type="button" (click)="onClose('upgrade')" class="absolute top-4 end-4 text-slate-300 hover:text-white bg-slate-800/80 p-1.5 rounded-full hover:scale-105 transition-transform z-10 cursor-pointer">
            <span class="material-icons text-sm">close</span>
          </button>

          <div class="bg-gradient-to-br from-indigo-900 via-indigo-950 to-slate-950 text-white p-6 relative overflow-hidden flex flex-col items-center justify-center text-center border-b border-slate-800">
            <div class="absolute -right-10 -bottom-10 w-32 h-32 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none"></div>
            
            <div class="h-14 w-14 bg-amber-400/10 text-amber-400 rounded-full flex items-center justify-center border-2 border-amber-400/30 animate-pulse shadow-xl mb-3">
              <span class="material-icons text-3xl">star</span>
            </div>
            
            <h3 class="text-base font-black tracking-tight text-white mb-1">بەرزکردنەوە بۆ هەژماری پڕۆ (Premium Pro)</h3>
            <p class="text-[10px] text-indigo-200">کۆتایی بە لیمیتەکان بهێنە و سەرجەم تایبەتمەندییە زانستییەکان بەردەست بکە</p>
          </div>

          <div class="p-6 flex flex-col gap-4">
            <p class="text-xs text-slate-300 leading-relaxed text-start">بە هەبوونی هەژماری Premium Pro، دەتوانیت ڕۆژانە بەبێ هیچ جۆرە لیمیت یان ڕاگرتنێک سوودمەند بیت لەم تایبەتمەندییە نایابانە:</p>
            
            <div class="flex flex-col gap-2.5">
              <div class="flex items-center gap-2 text-start">
                <span class="material-icons text-emerald-400 text-base">check_circle</span>
                <span class="text-xs text-slate-200 font-bold">بێ سنوور دروستکردنی پێشکەشکردن بە ژیری دەستکردی پێشکەوتوو</span>
              </div>
              <div class="flex items-center gap-2 text-start">
                <span class="material-icons text-emerald-400 text-base">check_circle</span>
                <span class="text-xs text-slate-200 font-bold">دروستکردنی یەک چرکەیی کورتەی جێبەجێکار (Executive Summary)</span>
              </div>
              <div class="flex items-center gap-2 text-start">
                <span class="material-icons text-emerald-400 text-base">check_circle</span>
                <span class="text-xs text-slate-200 font-bold">هەناردەکردنی ڕاستەوخۆ بۆ پێکهاتەی بێوێنە و ئاڕاستەی پڕۆفیشناڵ</span>
              </div>
              <div class="flex items-center gap-2 text-start">
                <span class="material-icons text-emerald-400 text-base">check_circle</span>
                <span class="text-xs text-slate-200 font-bold">دەستپێڕاگەیشتن بە نوێترین مۆدێلەکانی Gemini پێش هەر کەسێکی تر</span>
              </div>
            </div>

            <div class="bg-indigo-950/60 border border-indigo-500/30 p-4 rounded-2xl flex items-center justify-between mt-1">
              <div class="text-start">
                <span class="block text-[10px] text-slate-400">دۆخی پشکی ڕۆژانە:</span>
                <span class="block text-xs font-black text-indigo-100">سنووری ڕۆژانە لەلایەن سێرڤەرەوە بەڕێوەدەبرێت</span>
              </div>
              <span class="text-xs bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-extrabold px-3 py-1 rounded-full">ئاستی سەرەکی</span>
            </div>

            <button type="button" (click)="onClose('upgrade')"
              class="w-full bg-slate-800 hover:bg-slate-700 text-slate-100 p-3.5 rounded-xl text-xs font-black border border-slate-700 transition-all flex items-center justify-center gap-2 cursor-pointer">
              <span class="material-icons text-sm">check_circle</span>
              <span>تێگەیشتم، داخستن</span>
            </button>
          </div>
        </div>
      </div>
    }

    <!-- Expanded Teleprompter / Presenter Notes Modal -->
    @if ((modalType === 'teleprompter' || showTeleprompterModal) && effectivePresentation) {
      <div class="fixed inset-0 bg-slate-950/95 backdrop-blur-md z-[100000] flex flex-col p-6 font-sans text-start">
        <header class="flex items-center justify-between pb-4 border-b border-slate-800">
          <div class="flex items-center gap-3">
            <span class="bg-indigo-600 text-white text-xs font-black px-3 py-1 rounded-lg flex items-center gap-1 shadow">
              <span class="material-icons text-sm">record_voice_over</span>
              دیمەنی دەق و وتەی پێشکەشکار (Teleprompter View)
            </span>
            <h3 class="text-white text-sm font-bold">
              سلایدی {{ activeSlideIndex + 1 }}: {{ getActiveSlide(effectivePresentation)?.title }}
            </h3>
          </div>

          <div class="flex items-center gap-3">
            <!-- Font Size Controls -->
            <div class="flex items-center bg-slate-800 rounded-xl p-1 border border-slate-700 text-white text-xs font-bold gap-2">
              <span class="text-slate-400 px-2 text-[11px]">قەبارەی دەق:</span>
              <button type="button" (click)="adjustTeleprompterFontSize(-2)" [disabled]="teleprompterFontSize <= 12" class="p-1 hover:bg-slate-700 disabled:opacity-35 rounded cursor-pointer">
                <span class="material-icons text-sm">remove</span>
              </button>
              <span class="font-mono text-indigo-400 px-1">{{ teleprompterFontSize }}px</span>
              <button type="button" (click)="adjustTeleprompterFontSize(2)" [disabled]="teleprompterFontSize >= 42" class="p-1 hover:bg-slate-700 disabled:opacity-35 rounded cursor-pointer">
                <span class="material-icons text-sm">add</span>
              </button>
            </div>

            <button type="button" (click)="copyToClipboard.emit(getActiveSlide(effectivePresentation)?.speakerNotes || '')"
              class="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3 py-2 rounded-xl flex items-center gap-1 cursor-pointer">
              <span class="material-icons text-sm">content_copy</span>
              <span>کۆپیکردنی دەقەکە</span>
            </button>

            <button type="button" (click)="onClose('teleprompter')"
              class="bg-slate-800 hover:bg-slate-700 text-white p-2 rounded-xl cursor-pointer">
              <span class="material-icons text-sm">close</span>
            </button>
          </div>
        </header>

        <main class="flex-1 overflow-y-auto py-8 px-4 max-w-4xl mx-auto w-full">
          <div class="bg-slate-900 border border-indigo-500/30 rounded-3xl p-8 sm:p-12 shadow-2xl flex flex-col gap-6">
            <div class="flex items-center justify-between pb-4 border-b border-slate-800 text-slate-400 text-xs flex-wrap gap-2">
              <span class="flex items-center gap-1 text-indigo-400 font-bold">
                <span class="material-icons text-sm">campaign</span>
                دەقی فەرمی وتاری دەمی بۆ پێشکەشکار:
              </span>
              <span class="font-mono tabular-nums text-slate-300">
                ماوەی خوێندنەوە: {{ getReadTimeInMinutes(getActiveSlide(effectivePresentation)?.speakerNotes) }}
                · کاتی پێشنیارکراوی سلاید: {{ getSlideTargetWindow(effectivePresentation, activeSlideIndex) }}
              </span>
            </div>

            @if (getSlidePointTimings(effectivePresentation, activeSlideIndex); as pointTimings) {
              @if (pointTimings.length > 0) {
                <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400 pb-3 border-b border-slate-800/80">
                  <span class="font-bold text-slate-300">کاتی هەر خاڵێک:</span>
                  @for (pt of pointTimings; track pt.index; let lastPt = $last) {
                    <span class="font-mono tabular-nums text-slate-300">
                      خاڵی {{ pt.index + 1 }}: <span class="text-indigo-300" dir="ltr">{{ pt.formattedDuration }}</span>
                    </span>
                    @if (!lastPt) {
                      <span class="text-slate-600">·</span>
                    }
                  }
                </div>
              }
            }

            <p [style.font-size.px]="teleprompterFontSize" class="text-slate-100 leading-loose whitespace-pre-line text-justify font-sans">
              {{ getActiveSlide(effectivePresentation)?.speakerNotes || 'هیچ وتەیەکی پێشکەشکار بۆ ئەم سلایدە نەنووسراوە.' }}
            </p>
          </div>
        </main>

        <footer class="pt-4 border-t border-slate-800 flex justify-between items-center max-w-4xl mx-auto w-full">
          <button type="button" (click)="prevSlide.emit()" [disabled]="activeSlideIndex === 0"
            class="bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer">
            <span class="material-icons text-sm rtl:rotate-180">arrow_back</span>
            <span>سلایدی پێشوو</span>
          </button>

          <span class="text-slate-400 text-xs font-bold">
            سلایدی {{ activeSlideIndex + 1 }} لە {{ effectivePresentation.slides.length }}
          </span>

          <button type="button" (click)="nextSlide.emit()" [disabled]="activeSlideIndex === effectivePresentation.slides.length - 1"
            class="bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer">
            <span>سلایدی داهاتوو</span>
            <span class="material-icons text-sm rtl:rotate-180">arrow_forward</span>
          </button>
        </footer>
      </div>
    }

    <!-- Fullscreen Presenter Mode Overlay -->
    @if (isFullscreenMode && currentPresentation) {
      <div class="fixed inset-0 bg-slate-950/98 z-[99999] flex flex-col justify-between p-4 sm:p-8 font-sans select-none">
        
        <!-- Top Action bar -->
        <div class="flex justify-between items-center pb-3 border-b border-white/10 gap-2 flex-wrap">
          <div class="flex items-center gap-3">
            <span class="bg-indigo-600 text-white text-[11px] font-black px-3 py-1 rounded-full uppercase tracking-wider flex items-center gap-1 shadow">
              <span class="material-icons text-xs animate-pulse">slideshow</span>
              پیشاندانی گەورەکراو (Presenter Mode)
            </span>
            <h2 class="text-white text-xs sm:text-sm font-bold truncate max-w-xs hidden md:block">
              {{ currentPresentation.title }}
            </h2>
          </div>

          <!-- Quick Actions & Theme Controls in Fullscreen Mode -->
          <div class="flex items-center gap-2 flex-wrap">
            
            <!-- Theme Selectors -->
            <div class="flex items-center bg-white/10 p-1 rounded-xl border border-white/10 gap-1">
              <button (click)="changeSlideTheme.emit('cosmic')" [class.ring-2]="slideTheme === 'cosmic'" class="h-6 w-6 rounded-lg bg-indigo-950 border border-indigo-500 cursor-pointer" title="Cosmic Dark"></button>
              <button (click)="changeSlideTheme.emit('sand')" [class.ring-2]="slideTheme === 'sand'" class="h-6 w-6 rounded-lg bg-amber-100 border border-amber-400 cursor-pointer" title="Sand Light"></button>
              <button (click)="changeSlideTheme.emit('emerald')" [class.ring-2]="slideTheme === 'emerald'" class="h-6 w-6 rounded-lg bg-emerald-950 border border-emerald-500 cursor-pointer" title="Emerald Dark"></button>
              <button (click)="changeSlideTheme.emit('charcoal')" [class.ring-2]="slideTheme === 'charcoal'" class="h-6 w-6 rounded-lg bg-stone-900 border border-stone-600 cursor-pointer" title="Charcoal Dark"></button>
            </div>

            <!-- Live Presentation Countdown Timer -->
            <div class="flex items-center gap-1 bg-white/10 px-2 py-1 rounded-xl border border-white/10 text-white text-xs font-mono tabular-nums">
              <button type="button" (click)="toggleLiveTimer(currentPresentation)"
                class="p-1 rounded-lg hover:bg-white/15 cursor-pointer flex items-center"
                [title]="isTimerRunning() ? 'وەستاندنی کاتژمێر' : 'دەستپێکردنی کاتژمێر'">
                <span class="material-icons text-sm text-emerald-300">{{ isTimerRunning() ? 'pause' : 'play_arrow' }}</span>
              </button>
              <span [class]="remainingSeconds() === 0 && timerInitialized() ? 'text-rose-300 font-black animate-pulse' : 'text-cyan-200 font-bold'" dir="ltr">
                {{ formatTimerClock(currentPresentation) }}
              </span>
              <button type="button" (click)="resetLiveTimer(currentPresentation)"
                class="p-1 rounded-lg hover:bg-white/15 cursor-pointer flex items-center"
                title="سفرکردنەوەی کاتژمێر">
                <span class="material-icons text-sm text-slate-300">restart_alt</span>
              </button>
            </div>

            <!-- Timing Schedule Overlay Toggle -->
            <button type="button" (click)="showTimingTableInFullscreen = !showTimingTableInFullscreen"
              [class]="showTimingTableInFullscreen ? 'bg-cyan-500 text-slate-950' : 'bg-white/10 hover:bg-white/20 text-white'"
              class="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow">
              <span class="material-icons text-sm">schedule</span>
              <span>خشتەی کات</span>
            </button>

            <!-- Speaker Notes Overlay Toggle -->
            <button (click)="showSpeakerNotesInFullscreen = !showSpeakerNotesInFullscreen"
              [class]="showSpeakerNotesInFullscreen ? 'bg-amber-500 text-slate-950' : 'bg-white/10 hover:bg-white/20 text-white'"
              class="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow">
              <span class="material-icons text-sm">record_voice_over</span>
              <span>تێبینی پێشکەشکار</span>
            </button>

            <!-- Download PNG -->
            <button (click)="downloadSlideAsImage.emit('fullscreen-projector-canvas')" 
              class="bg-emerald-600 hover:bg-emerald-500 text-white transition-all px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md cursor-pointer">
              <span class="material-icons text-sm">download</span>
              <span class="hidden sm:inline">داونلۆد (PNG)</span>
            </button>

            <!-- Download PDF -->
            <button (click)="onExportPdf()" [disabled]="exportService.isExporting()"
              class="bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white transition-all px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md cursor-pointer disabled:cursor-not-allowed">
              <mat-icon class="text-sm text-white">picture_as_pdf</mat-icon>
              <span class="hidden sm:inline">داونلۆد (PDF)</span>
            </button>

            <!-- Close Fullscreen -->
            <button (click)="toggleFullscreen.emit()" 
              class="bg-white/10 hover:bg-white/20 text-white transition-all p-2 rounded-xl flex items-center justify-center cursor-pointer" 
              title="داخستنی شاشە">
              <span class="material-icons text-base">close</span>
            </button>
          </div>
        </div>

        <!-- Main center content: Simulated 16:9 Slide Canvas -->
        <div class="my-auto flex flex-col justify-center items-center w-full max-w-6xl mx-auto py-4 min-h-0 relative">
          
          <div id="fullscreen-projector-canvas" [ngClass]="{
            'bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white border-indigo-800 shadow-indigo-950/50': slideTheme === 'cosmic',
            'bg-amber-50 text-slate-900 border-amber-300 shadow-amber-100': slideTheme === 'sand',
            'bg-gradient-to-br from-zinc-950 via-emerald-950 to-stone-950 text-white border-emerald-800 shadow-emerald-950/30': slideTheme === 'emerald',
            'bg-gradient-to-r from-stone-900 to-stone-950 text-white border-stone-700 shadow-stone-950/20': slideTheme === 'charcoal'
          }" class="relative w-full aspect-auto md:aspect-[16/9] min-h-[55vh] max-w-full rounded-2xl border-2 p-6 sm:p-10 md:p-12 flex flex-col justify-between shadow-2xl overflow-y-auto transition-all duration-300">
            
            <div class="absolute inset-0 bg-[radial-gradient(#ffffff0a_1px,transparent_1px)] [background-size:24px_24px] opacity-40 pointer-events-none"></div>

            <!-- Slide Header -->
            <div class="flex justify-between items-center z-10 pb-3 border-b border-white/10">
              <div class="flex items-center gap-3">
                <span class="text-xs uppercase tracking-wider font-black px-3 py-1 rounded shadow-sm" [ngClass]="{
                  'bg-indigo-950 text-indigo-200 border border-indigo-700/60': slideTheme === 'cosmic',
                  'bg-amber-200/80 text-amber-950 border border-amber-300': slideTheme === 'sand',
                  'bg-emerald-950 text-emerald-200 border border-emerald-700': slideTheme === 'emerald',
                  'bg-stone-800 text-stone-200 border border-stone-600': slideTheme === 'charcoal'
                }">
                  سلایدی {{ getActiveSlide(currentPresentation)?.slideNumber || (activeSlideIndex + 1) }}
                </span>
                @if (getSlideTimingEntry(currentPresentation, activeSlideIndex); as activeTiming) {
                  <span class="text-[11px] font-bold font-mono tabular-nums flex items-center gap-1" [ngClass]="{
                    'text-indigo-200': slideTheme === 'cosmic',
                    'text-amber-900': slideTheme === 'sand',
                    'text-emerald-200': slideTheme === 'emerald',
                    'text-stone-200': slideTheme === 'charcoal'
                  }">
                    <span class="material-icons text-sm">timer</span>
                    <span class="font-sans">{{ formatSuggestedMinutes(activeTiming.allocatedSeconds) }}</span>
                    <span dir="ltr">({{ activeTiming.startTime }}–{{ activeTiming.endTime }})</span>
                  </span>
                }
              </div>
              <div class="text-xs font-black uppercase flex items-center gap-1.5" [ngClass]="{
                'text-indigo-200': slideTheme === 'cosmic',
                'text-amber-950': slideTheme === 'sand',
                'text-emerald-200': slideTheme === 'emerald',
                'text-stone-200': slideTheme === 'charcoal'
              }">
                <span class="material-icons text-sm">school</span>
                <span>{{ getKurdishLevelName(currentPresentation.academicLevel) }}</span>
                <span class="material-icons text-sm text-blue-500">verified</span>
              </div>
            </div>

            <!-- Slide Body -->
            <div class="my-auto z-10 grid grid-cols-1 md:grid-cols-12 gap-8 w-full items-start text-start py-4">
              
              <div class="md:col-span-8 flex flex-col gap-4">
                <h2 class="text-lg sm:text-xl md:text-2xl lg:text-3xl font-black tracking-tight" [ngClass]="{
                  'text-indigo-100': slideTheme === 'cosmic',
                  'text-slate-900': slideTheme === 'sand',
                  'text-emerald-100': slideTheme === 'emerald',
                  'text-amber-200': slideTheme === 'charcoal'
                }">
                  {{ getActiveSlide(currentPresentation)?.title }}
                </h2>
                
                <ul class="flex flex-col gap-3 relative mt-2">
                  @for (bullet of (getActiveSlide(currentPresentation)?.points || []); track $index) {
                    <li class="flex items-start gap-2.5 text-xs sm:text-sm md:text-base leading-relaxed" [ngClass]="{
                      'text-slate-100 font-semibold': slideTheme === 'cosmic' || slideTheme === 'emerald',
                      'text-slate-800 font-bold': slideTheme === 'sand',
                      'text-stone-100 font-semibold': slideTheme === 'charcoal'
                    }">
                      <span class="text-base select-none shrink-0" [ngClass]="{
                        'text-indigo-300 font-black': slideTheme === 'cosmic',
                        'text-amber-700 font-black': slideTheme === 'sand',
                        'text-emerald-400 font-black': slideTheme === 'emerald',
                        'text-amber-400 font-black': slideTheme === 'charcoal'
                      }">◈</span>
                      <span class="leading-relaxed break-words">{{ bullet }}</span>
                    </li>
                  }
                </ul>
              </div>

              <!-- Graphic visual side preview -->
              <div class="md:col-span-4 flex flex-col gap-4 bg-slate-900/45 backdrop-blur p-4 rounded-xl border border-white/5 shadow-inner">
                <div class="relative w-full aspect-video rounded-lg overflow-hidden border border-white/10 shadow bg-slate-950/60">
                  @if (getSlideVisualUrl(getActiveSlide(currentPresentation)); as visualUrl) {
                    <img 
                      [src]="visualUrl"
                      [alt]="getActiveSlide(currentPresentation)?.visualData?.image?.alt || getActiveSlide(currentPresentation)?.title || ''" 
                      referrerpolicy="no-referrer"
                      class="object-cover w-full h-full">
                  } @else {
                    <div class="w-full h-full flex flex-col items-center justify-center p-3 text-center gap-2 text-slate-300">
                      <span class="material-icons text-2xl text-indigo-400">schema</span>
                      <span class="text-[11px] leading-snug">وێنە یان هێڵکاری نییە</span>
                      <button
                        type="button"
                        (click)="generateVisualForActiveSlide()"
                        [disabled]="isGeneratingModalVisual()"
                        class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[10px] font-bold transition cursor-pointer">
                        {{ isGeneratingModalVisual() ? 'دروستکردن...' : 'دروستکردنی هێڵکاری بە AI' }}
                      </button>
                    </div>
                  }
                </div>

                <div class="flex flex-col gap-2">
                  <div class="flex justify-between items-center text-[10px] font-bold opacity-80 uppercase leading-none">
                    <span class="flex items-center gap-0.5 text-white">
                      <span class="material-icons text-[11px] text-indigo-400">assessment</span>
                      زانیاریی ڕاستەقینەی سلاید
                    </span>
                    <span class="font-mono text-[9px] text-emerald-400">سلاید {{ activeSlideIndex + 1 }}</span>
                  </div>
                  <div class="grid grid-cols-3 gap-1.5 text-center text-white">
                    <div class="bg-black/40 rounded-lg p-1.5 border border-white/10">
                      <span class="block text-xs font-black text-indigo-300 font-mono">
                        {{ getActiveSlide(currentPresentation)?.points?.length || 0 }}
                      </span>
                      <span class="text-[9px] text-slate-300">خاڵ</span>
                    </div>
                    <div class="bg-black/40 rounded-lg p-1.5 border border-white/10">
                      <span class="block text-xs font-black text-cyan-300 font-mono">
                        {{ getSlideWordCount(getActiveSlide(currentPresentation)) }}
                      </span>
                      <span class="text-[9px] text-slate-300">وشە</span>
                    </div>
                    <div class="bg-black/40 rounded-lg p-1.5 border border-white/10">
                      <span class="block text-xs font-black text-emerald-300 font-mono">
                        {{ getVerifiedReferencesCount(getActiveSlide(currentPresentation), currentPresentation) }}
                      </span>
                      <span class="text-[9px] text-slate-300">مەرجەع</span>
                    </div>
                  </div>
                </div>
              </div>

            </div>

            <!-- Slide Footer -->
            <div class="flex justify-between items-end border-t pt-3 border-dashed z-10" [ngClass]="{
              'border-slate-800': slideTheme === 'cosmic',
              'border-amber-200': slideTheme === 'sand',
              'border-emerald-900': slideTheme === 'emerald',
              'border-stone-800': slideTheme === 'charcoal'
            }">
              <div>
                <span class="text-[10px] sm:text-xs font-bold block" [ngClass]="{
                  'text-indigo-400': slideTheme === 'cosmic',
                  'text-amber-800': slideTheme === 'sand',
                  'text-emerald-400': slideTheme === 'emerald',
                  'text-stone-400': slideTheme === 'charcoal'
                }">{{ currentPresentation.title }}</span>
              </div>
              <div class="text-xs sm:text-sm font-black">
                {{ activeSlideIndex + 1 }} / {{ currentPresentation.slides.length }}
              </div>
            </div>

          </div>

          <!-- Floating Timing Schedule Table inside Fullscreen Presenter Mode -->
          @if (showTimingTableInFullscreen) {
            <div class="w-full mt-3 bg-slate-900/95 border border-cyan-500/40 rounded-2xl p-4 shadow-2xl text-start animate-fade-in max-h-60 overflow-y-auto z-20">
              @if (getPresentationTimingSchedule(currentPresentation); as sched) {
                <div class="flex items-center justify-between pb-2 border-b border-slate-800 mb-2 gap-2 flex-wrap">
                  <span class="text-xs font-black text-cyan-300 flex items-center gap-1.5">
                    <span class="material-icons text-sm">schedule</span>
                    خشتەی کاتی پێشنیارکراو — کۆی گشتی: {{ sched.totalTargetMinutes }} خولەک
                    @if (sched.qaBufferMinutes > 0) {
                      <span class="text-amber-300 font-normal">(+{{ sched.qaBufferMinutes }} خولەک Q&amp;A)</span>
                    }
                  </span>
                  <button type="button" (click)="showTimingTableInFullscreen = false" class="text-slate-400 hover:text-white cursor-pointer">
                    <span class="material-icons text-xs">close</span>
                  </button>
                </div>
                <div class="overflow-x-auto">
                  <table class="w-full text-start border-collapse text-xs">
                    <thead>
                      <tr class="border-b border-slate-800 text-[10px] text-slate-400">
                        <th class="py-1.5 px-2 text-start">#</th>
                        <th class="py-1.5 px-2 text-start">ناونیشانی سلاید</th>
                        <th class="py-1.5 px-2 text-start whitespace-nowrap">پێشنیاری کات</th>
                        <th class="py-1.5 px-2 text-start whitespace-nowrap">پەنجەرەی کات</th>
                        <th class="py-1.5 px-2 text-start">خێرایی</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-800/70">
                      @for (entry of sched.entries; track entry.slideNumber; let rowIdx = $index) {
                        <tr
                          [class]="activeSlideIndex === rowIdx ? 'bg-indigo-950/60 text-white' : 'hover:bg-slate-800/60 text-slate-300'"
                          class="transition-colors">
                          <td class="py-1.5 px-2 font-mono tabular-nums">{{ entry.slideNumber }}</td>
                          <td class="py-1.5 px-2 font-bold truncate max-w-[260px]">
                            <button type="button" (click)="selectSlide.emit(rowIdx)" class="text-start hover:text-cyan-300 cursor-pointer truncate max-w-full">
                              {{ entry.title }}
                            </button>
                          </td>
                          <td class="py-1.5 px-2 font-mono tabular-nums text-cyan-300 whitespace-nowrap">
                            <span class="font-sans">{{ formatSuggestedMinutes(entry.allocatedSeconds) }}</span>
                            <span class="text-slate-400 text-[10px]" dir="ltr"> ({{ entry.formattedDuration }})</span>
                          </td>
                          <td class="py-1.5 px-2 font-mono tabular-nums whitespace-nowrap" dir="ltr">{{ entry.startTime }}–{{ entry.endTime }}</td>
                          <td class="py-1.5 px-2 whitespace-nowrap">{{ entry.pacing }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </div>
          }

          <!-- Floating Speaker Notes Box inside Fullscreen Presenter Mode -->
          @if (showSpeakerNotesInFullscreen) {
            <div class="w-full mt-3 bg-slate-900/95 border-2 border-amber-400/60 rounded-2xl p-4 shadow-2xl text-start animate-fade-in max-h-48 overflow-y-auto z-20">
              <div class="flex items-center justify-between pb-2 border-b border-slate-800 mb-2">
                <span class="text-xs font-black text-amber-300 flex items-center gap-1.5">
                  <span class="material-icons text-sm">campaign</span>
                  وتەی پێشکەشکار بۆ ئەم سلایدە (Speaker Notes):
                </span>
                <button (click)="showSpeakerNotesInFullscreen = false" class="text-slate-400 hover:text-white cursor-pointer">
                  <span class="material-icons text-xs">close</span>
                </button>
              </div>
              <p class="text-xs sm:text-sm text-slate-100 leading-relaxed font-normal whitespace-pre-line">
                {{ getActiveSlide(currentPresentation)?.speakerNotes || 'هیچ وتەیەک نەنووسراوە.' }}
              </p>
            </div>
          }
        </div>

        <!-- Bottom Controls Bar -->
        <div class="flex justify-between items-center pt-3 border-t border-white/10 gap-2 flex-wrap">
          
          <!-- Slide Jump Selector Pills -->
          <div class="flex items-center gap-1.5 overflow-x-auto max-w-md py-1 scrollbar-none">
            @for (s of currentPresentation.slides; track (s.slideNumber || 0) + '-' + $index; let idx = $index) {
              <button (click)="selectSlide.emit(idx)"
                [class]="activeSlideIndex === idx ? 'bg-indigo-600 text-white font-black scale-105 shadow' : 'bg-white/10 hover:bg-white/20 text-slate-300 font-bold'"
                class="px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer shrink-0">
                {{ idx + 1 }}
              </button>
            }
          </div>

          <!-- Slide Nav Buttons -->
          <div class="flex items-center gap-3">
            <button type="button" (click)="prevSlide.emit()" [disabled]="activeSlideIndex === 0"
              class="bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white transition-all px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer">
              <span class="material-icons text-sm rtl:rotate-180">arrow_back</span>
              <span>پێشوو</span>
            </button>

            <span class="text-white text-xs font-black bg-white/10 px-3 py-1.5 rounded-xl border border-white/10">
              {{ activeSlideIndex + 1 }} / {{ currentPresentation.slides.length }}
            </span>

            <button type="button" (click)="nextSlide.emit()" [disabled]="activeSlideIndex === currentPresentation.slides.length - 1"
              class="bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white transition-all px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer">
              <span>داهاتوو</span>
              <span class="material-icons text-sm rtl:rotate-180">arrow_forward</span>
            </button>
          </div>
        </div>

      </div>
    }

    <!-- Keyboard Shortcuts Help Modal -->
    @if (modalType === 'shortcuts') {
      <div class="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
        <div class="bg-slate-900/95 rounded-2xl max-w-md w-full shadow-2xl border border-slate-800 overflow-hidden flex flex-col font-sans text-slate-100">
          <header class="bg-slate-950/90 border-b border-slate-800 px-5 py-4 flex items-center justify-between">
            <h3 class="font-black text-slate-100 flex items-center gap-2 text-sm">
              <mat-icon class="text-indigo-400 text-base">keyboard</mat-icon>
              <span>کورتکراوەکانی کیبۆرد</span>
            </h3>
            <button type="button" (click)="onClose('shortcuts')" class="text-slate-400 hover:text-white cursor-pointer">
              <mat-icon class="text-sm">close</mat-icon>
            </button>
          </header>
          <div class="p-5 divide-y divide-slate-800 text-xs">
            @for (sc of shortcuts; track sc.keys) {
              <div class="py-2.5 flex items-center justify-between gap-3">
                <span class="text-slate-200">{{ sc.label }}</span>
                <kbd class="bg-slate-950 border border-slate-700 text-indigo-300 px-2 py-0.5 rounded-md font-mono text-[11px] shrink-0" dir="ltr">{{ sc.keys }}</kbd>
              </div>
            }
          </div>
          <button type="button" (click)="onClose('shortcuts')" class="bg-slate-950 hover:bg-slate-800 text-slate-200 border-t border-slate-800 font-bold text-xs p-3.5 text-center cursor-pointer transition-colors">
            داخستن
          </button>
        </div>
      </div>
    }

    <!-- Presenter Preparation Modal: Slide Timing Schedule & Tough Audience Q&A -->
    <app-presenter-prep-modal
      [isOpen]="modalType === 'prep' || modalType === 'prep-timing' || modalType === 'prep-qa'"
      [initialTab]="modalType === 'prep-qa' ? 'qa' : 'timing'"
      [presentation]="effectivePresentation"
      [activeSlideIndex]="activeSlideIndex"
      (closeModal)="onClose('prep')"
      (selectSlide)="selectSlide.emit($event)" />
  `
})
export class PresentationModalsComponent implements OnDestroy {
  private presentationService = inject(PresentationService);
  readonly exportService = inject(ExportService);
  private authService = inject(AuthService);

  @Input() modalType: string | null = null;
  @Input() showOutlineModal = false;
  @Input() showShareModal = false;
  @Input() showUpgradeModal = false;
  @Input() isFullscreenMode = false;
  @Input() showTeleprompterModal = false;
  @Input() currentPresentation: Presentation | null = null;
  @Input() activeSlideIndex = 0;
  @Input() slideTheme: SlideTheme = 'cosmic';
  @Input() shareURL = '';

  @Output() closeModal = new EventEmitter<void>();
  @Output() closeOutlineModal = new EventEmitter<void>();
  @Output() closeShareModal = new EventEmitter<void>();
  @Output() closeUpgradeModal = new EventEmitter<void>();
  @Output() closeTeleprompterModal = new EventEmitter<void>();
  @Output() toggleFullscreen = new EventEmitter<void>();
  @Output() selectSlide = new EventEmitter<number>();
  @Output() copyToClipboard = new EventEmitter<string>();
  @Output() prevSlide = new EventEmitter<void>();
  @Output() nextSlide = new EventEmitter<void>();
  @Output() downloadSlideAsImage = new EventEmitter<string>();
  @Output() exportPdf = new EventEmitter<void>();
  @Output() changeSlideTheme = new EventEmitter<SlideTheme>();

  showSpeakerNotesInFullscreen = false;
  showTimingTableInFullscreen = false;
  teleprompterFontSize = 18;
  readonly isGeneratingModalVisual = signal<boolean>(false);

  // Live Presentation Countdown Timer
  private liveTimerHandle: ReturnType<typeof setInterval> | null = null;
  readonly remainingSeconds = signal<number>(0);
  readonly isTimerRunning = signal<boolean>(false);
  readonly timerInitialized = signal<boolean>(false);

  readonly shortcuts = [
    { keys: 'Ctrl + S', label: 'داگرتنی پێشکەشکردن بە PowerPoint (.pptx)' },
    { keys: 'Ctrl + Z', label: 'گەڕانەوەی کۆتا گۆڕانکاری (Undo)' },
    { keys: 'Ctrl + Y', label: 'دووبارەکردنەوەی گۆڕانکاری (Redo)' },
    { keys: 'Ctrl + D', label: 'دووبارەکردنەوەی سلایدی چالاک' },
    { keys: '← / →', label: 'گۆڕینی سلاید (گونجاو لەگەڵ RTL/LTR)' },
    { keys: 'Shift + ?', label: 'کردنەوەی پەنجەرەی کورتکراوەکان' },
    { keys: 'Esc', label: 'داخستنی پەنجەرە و پیشاندانی پڕی شاشە' }
  ];

  ngOnDestroy(): void {
    this.stopLiveTimer();
  }

  get effectivePresentation(): Presentation | null {
    return this.currentPresentation || this.presentationService.currentPresentation();
  }

  getActiveSlide(pres: Presentation | null): Slide | undefined {
    if (!pres || !Array.isArray(pres.slides) || pres.slides.length === 0) return undefined;
    const idx = Math.max(0, Math.min(Math.trunc(this.activeSlideIndex), pres.slides.length - 1));
    return pres.slides[idx];
  }

  adjustTeleprompterFontSize(delta: number): void {
    this.teleprompterFontSize = Math.max(12, Math.min(42, this.teleprompterFontSize + delta));
  }

  private getInitialTimerSeconds(pres: Presentation | null): number {
    if (!pres) return 0;
    const schedule = this.presentationService.buildPresentationTimingSchedule(pres);
    return Math.max(60, schedule.totalTargetMinutes * 60);
  }

  formatTimerClock(pres: Presentation | null): string {
    const secs = this.timerInitialized() ? this.remainingSeconds() : this.getInitialTimerSeconds(pres);
    return this.presentationService.formatSecondsToClock(secs);
  }

  toggleLiveTimer(pres: Presentation | null): void {
    if (this.isTimerRunning()) {
      this.stopLiveTimer();
      return;
    }
    if (!this.timerInitialized()) {
      this.remainingSeconds.set(this.getInitialTimerSeconds(pres));
      this.timerInitialized.set(true);
    }
    if (this.remainingSeconds() <= 0) {
      this.remainingSeconds.set(this.getInitialTimerSeconds(pres));
    }
    this.isTimerRunning.set(true);
    this.liveTimerHandle = setInterval(() => {
      const next = this.remainingSeconds() - 1;
      if (next <= 0) {
        this.remainingSeconds.set(0);
        this.stopLiveTimer();
      } else {
        this.remainingSeconds.set(next);
      }
    }, 1000);
  }

  resetLiveTimer(pres: Presentation | null): void {
    this.stopLiveTimer();
    this.remainingSeconds.set(this.getInitialTimerSeconds(pres));
    this.timerInitialized.set(true);
  }

  private stopLiveTimer(): void {
    this.isTimerRunning.set(false);
    if (this.liveTimerHandle) {
      clearInterval(this.liveTimerHandle);
      this.liveTimerHandle = null;
    }
  }

  getSlideVisualUrl(slide: Slide | undefined): string | null {
    if (!slide) return null;
    if (isSafeMediaUrl(slide.imageUrl)) {
      return slide.imageUrl as string;
    }
    if (slide.aiImage) {
      const candidate = slide.aiImage.startsWith('data:') ? slide.aiImage : `data:image/jpeg;base64,${slide.aiImage}`;
      return isSafeMediaUrl(candidate) ? candidate : null;
    }
    if (isSafeMediaUrl(slide.visualData?.image?.url)) {
      return slide.visualData!.image!.url;
    }
    if (slide.svgDiagram && slide.svgDiagram.includes('<svg')) {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(slide.svgDiagram)}`;
    }
    return null;
  }

  getSlideWordCount(slide: Slide | undefined): number {
    if (!slide) return 0;
    const text = [slide.title, slide.subtitle || '', ...(slide.points || []), slide.speakerNotes || '']
      .join(' ')
      .trim();
    return text ? text.split(/\s+/).length : 0;
  }

  getVerifiedReferencesCount(slide: Slide | undefined, pres: Presentation | null): number {
    const slideRefs = (slide?.citations?.length || 0) + (slide?.sources?.length || 0);
    const presRefs = pres?.verifiedReferences?.length || 0;
    return slideRefs > 0 ? slideRefs : presRefs;
  }

  async generateVisualForActiveSlide(): Promise<void> {
    const pres = this.effectivePresentation;
    const slide = pres?.slides[this.activeSlideIndex];
    if (!pres || !slide || this.isGeneratingModalVisual()) return;

    try {
      this.isGeneratingModalVisual.set(true);
      const idToken = await this.authService.getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }
      const response = await fetch('/api/ai/generate-image', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: slide.title,
          points: slide.points || [],
          visualSuggestion: slide.visualSuggestion,
          academicLevel: pres.academicLevel
        })
      });
      if (!response.ok) return;
      const data = (await response.json()) as { svgDiagram?: string; imageUrl?: string; alt?: string };
      const imageUrl = data.imageUrl || (data.svgDiagram
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.svgDiagram)}`
        : '');
      if (!imageUrl && !data.svgDiagram) return;

      this.presentationService.updateSlide(this.activeSlideIndex, {
        svgDiagram: data.svgDiagram,
        imageUrl,
        visualData: {
          ...(slide.visualData ?? { transition: 'fade', layout: 'hero-split-image' }),
          layout: slide.visualData?.layout || 'hero-split-image',
          image: {
            url: imageUrl,
            searchQuery: slide.title,
            alt: data.alt || slide.title,
            position: 'right'
          }
        }
      });
    } catch (err) {
      console.error('Modal visual generation failed:', err);
    } finally {
      this.isGeneratingModalVisual.set(false);
    }
  }

  async onExportPdf(): Promise<void> {
    if (this.exportService.isExporting()) return;
    this.exportPdf.emit();
    const pres = this.effectivePresentation;
    if (pres && !this.exportService.isExporting()) {
      try {
        const summary = this.presentationService.getAssociatedSummary(pres.id);
        await this.exportService.exportToPdf(pres, this.presentationService.exportTheme(), summary);
      } catch (err) {
        console.error('Modal PDF export failed:', err);
      }
    }
  }

  onClose(type?: string): void {
    this.closeModal.emit();
    if (type === 'outline') this.closeOutlineModal.emit();
    if (type === 'share') this.closeShareModal.emit();
    if (type === 'upgrade') this.closeUpgradeModal.emit();
    if (type === 'teleprompter') this.closeTeleprompterModal.emit();
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyDown(event: KeyboardEvent) {
    const anyModalOpen =
      this.isFullscreenMode ||
      this.showTeleprompterModal ||
      this.showOutlineModal ||
      this.showShareModal ||
      this.showUpgradeModal ||
      Boolean(this.modalType);
    if (!anyModalOpen) return;

    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }

    if (event.key === 'Escape') {
      if (this.isFullscreenMode) {
        this.stopLiveTimer();
        this.toggleFullscreen.emit();
      }
      if (this.showTeleprompterModal) this.closeTeleprompterModal.emit();
      if (this.showOutlineModal) this.closeOutlineModal.emit();
      if (this.showShareModal) this.closeShareModal.emit();
      if (this.showUpgradeModal) this.closeUpgradeModal.emit();
      if (this.modalType) this.onClose(this.modalType);
      return;
    }

    if (!this.isFullscreenMode && !this.showTeleprompterModal) return;

    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown' || event.key === 'PageDown' || event.key === ' ') {
      event.preventDefault();
      this.nextSlide.emit();
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'PageUp') {
      event.preventDefault();
      this.prevSlide.emit();
    }
  }

  getKurdishLevelName(level: string): string {
    switch (level) {
      case 'qutabxana': return '🎒 قوتابخانە';
      case 'bachelor': return '🎓 زانکۆ (بەکالۆریۆس)';
      case 'postgrad': return '🧠 ماستەر و دکتۆرا';
      default: return level;
    }
  }

  getReadTimeInMinutes(text: string | null | undefined): string {
    if (!text || !text.trim()) return '0 خولەک';
    const words = text.trim().split(/\s+/).length;
    const mins = Math.max(1, Math.ceil(words / 100));
    return `${mins} خولەک`;
  }

  getSlideTargetWindow(pres: Presentation, index: number): string {
    const schedule = this.presentationService.buildPresentationTimingSchedule(pres);
    const entry = schedule.entries[index];
    if (!entry) return '—';
    return `${entry.formattedDuration} (${entry.startTime}–${entry.endTime})`;
  }

  getSlidePointTimings(pres: Presentation, index: number): PointTimingEntry[] {
    const schedule = this.presentationService.buildPresentationTimingSchedule(pres);
    return schedule.entries[index]?.pointTimings || [];
  }

  getPresentationTimingSchedule(pres: Presentation) {
    return this.presentationService.buildPresentationTimingSchedule(pres);
  }

  getSlideTimingEntry(pres: Presentation, index: number) {
    return this.presentationService.buildPresentationTimingSchedule(pres).entries[index] || null;
  }

  formatSuggestedMinutes(totalSeconds: number): string {
    return this.presentationService.formatSuggestedMinutes(totalSeconds);
  }
}

