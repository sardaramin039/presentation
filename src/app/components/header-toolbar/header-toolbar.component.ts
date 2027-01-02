import { Component, ChangeDetectionStrategy, inject, input, output, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { ExportService } from '../../core/services/workspace/export.service';
import { AuthService } from '../../core/services/workspace/auth.service';
import { SlideSnapshotExportService } from '../../core/services/slide-snapshot-export.service';

@Component({
  selector: 'app-header-toolbar',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  templateUrl: './header-toolbar.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class HeaderToolbarComponent {
  readonly presentationService = inject(PresentationService);
  readonly exportService = inject(ExportService);
  readonly authService = inject(AuthService);
  readonly snapshotExport = inject(SlideSnapshotExportService);

  readonly activeTab = input<'design' | 'research' | 'review' | null>(null);
  readonly activeRightTab = input<'design' | 'research' | 'review' | null>(null);
  readonly currentDir = input<'rtl' | 'ltr'>('rtl');
  readonly moreMenuOpen = signal<boolean>(false);

  readonly currentTab = computed(() => {
    return this.activeTab() ?? this.activeRightTab() ?? null;
  });

  readonly toggleDirection = output<void>();
  readonly tabToggle = output<'design' | 'research' | 'review'>();
  readonly openModal = output<string>();
  readonly openOutline = output<void>();
  readonly openTeleprompter = output<void>();
  readonly triggerExportPPTX = output<void>();
  readonly triggerExportPDF = output<void>();
  readonly navigateToDashboard = output<void>();
  readonly undoTriggered = output<void>();
  readonly redoTriggered = output<void>();
  readonly statusMessage = output<string>();

  toggleMoreMenu(): void {
    this.moreMenuOpen.update(v => !v);
  }

  closeMoreMenu(): void {
    this.moreMenuOpen.set(false);
  }

  triggerOpenModal(type: string): void {
    this.closeMoreMenu();
    if (type === 'outline') this.openOutline.emit();
    if (type === 'teleprompter') this.openTeleprompter.emit();
    this.openModal.emit(type);
  }

  onToggleDirection(): void {
    this.closeMoreMenu();
    this.toggleDirection.emit();
  }

  onUndo(): void {
    if (this.presentationService.undo()) {
      this.undoTriggered.emit();
    }
  }

  onRedo(): void {
    if (this.presentationService.redo()) {
      this.redoTriggered.emit();
    }
  }

  openFullscreen(): void {
    if (!this.presentationService.currentPresentation()) return;
    this.presentationService.isFullscreenMode.set(true);
  }

  async onExportPPTX(): Promise<void> {
    if (this.exportService.isExporting()) return;
    this.triggerExportPPTX.emit();
    const pres = this.presentationService.currentPresentation();
    if (pres && !this.exportService.isExporting()) {
      try {
        const summary = this.presentationService.getAssociatedSummary(pres.id);
        await this.exportService.exportToPptx(pres, this.presentationService.exportTheme(), summary);
      } catch (e) {
        console.error('HeaderToolbar PPTX export failed:', e);
      }
    }
  }

  async onExportRasterPptx(): Promise<void> {
    const presentation = this.presentationService.currentPresentation();
    if (!presentation || this.snapshotExport.isExporting()) return;
    this.closeMoreMenu();
    try {
      await this.snapshotExport.exportRasterPptx(presentation);
      this.statusMessage.emit('هەناردەی وێنەیی PPTX بە سەرکەوتوویی دروست کرا؛ وتەی پێشکەشکار لە Notes پارێزرا.');
    } catch {
      this.statusMessage.emit(this.snapshotExport.warning() || 'هەناردەی وێنەیی سەرکەوتوو نەبوو.');
    }
  }

  async onExportPDF(): Promise<void> {
    if (this.exportService.isExporting()) return;
    this.triggerExportPDF.emit();
    const pres = this.presentationService.currentPresentation();
    if (pres && !this.exportService.isExporting()) {
      try {
        const summary = this.presentationService.getAssociatedSummary(pres.id);
        await this.exportService.exportToPdf(pres, this.presentationService.exportTheme(), summary);
      } catch (e) {
        console.error('HeaderToolbar PDF export failed:', e);
      }
    }
  }

  async onSignIn(): Promise<void> {
    this.closeMoreMenu();
    try {
      await this.authService.signInWithGoogle();
    } catch (err) {
      console.warn('Google sign-in canceled or failed:', err);
    }
  }

  async onSignOut(): Promise<void> {
    this.closeMoreMenu();
    await this.authService.signOutUser();
  }
}
