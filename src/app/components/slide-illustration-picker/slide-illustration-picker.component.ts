import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, OnInit, Output, inject, signal } from '@angular/core';
import {
  LucideDynamicIcon,
  LucideBookOpen,
  LucideLightbulb,
  LucideFlaskConical,
  LucideMic,
  LucideScale,
  LucideFileText
} from '@lucide/angular';
import { IllustrationRegistryService, LocalIllustration } from '../../core/services/illustration-registry.service';

@Component({
  selector: 'app-slide-illustration-picker',
  standalone: true,
  imports: [CommonModule, LucideDynamicIcon],
  templateUrl: './slide-illustration-picker.component.html',
  styleUrl: './slide-illustration-picker.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlideIllustrationPickerComponent implements OnInit {
  @Output() iconSelected = new EventEmitter<string>();
  @Output() illustrationSelected = new EventEmitter<LocalIllustration>();
  readonly localItems = signal<LocalIllustration[]>([]);
  readonly icons = [
    { id: 'file-text', label: 'دەق', icon: LucideFileText },
    { id: 'book-open', label: 'کتێب', icon: LucideBookOpen },
    { id: 'lightbulb', label: 'بیرۆکە', icon: LucideLightbulb },
    { id: 'flask-conical', label: 'تاقیگە', icon: LucideFlaskConical },
    { id: 'mic', label: 'وتار', icon: LucideMic },
    { id: 'scale', label: 'هاوسەنگی', icon: LucideScale }
  ];
  private readonly registry = inject(IllustrationRegistryService);

  async ngOnInit(): Promise<void> {
    this.localItems.set(await this.registry.list());
  }

  selectIcon(name: string): void {
    this.iconSelected.emit(name);
  }
}
