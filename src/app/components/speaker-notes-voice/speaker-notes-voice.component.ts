import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnDestroy, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SpeechLanguage, SpeechToolsService } from '../../core/services/speech-tools.service';

@Component({
  selector: 'app-speaker-notes-voice',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './speaker-notes-voice.component.html',
  styleUrl: './speaker-notes-voice.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SpeakerNotesVoiceComponent implements OnDestroy {
  @Input() text = '';
  @Output() textChange = new EventEmitter<string>();
  language: SpeechLanguage = 'ckb';
  readonly recording = signal(false);
  readonly speaking = signal(false);
  readonly paused = signal(false);
  readonly message = signal('');
  private stopRecognition: (() => void) | null = null;
  private dictationBase = '';

  constructor(private readonly speech: SpeechToolsService) {}

  startDictation(): void {
    if (this.recording()) return;
    const availability = this.speech.getRecognitionAvailability();
    if (!availability.available) {
      this.message.set(availability.reason);
      return;
    }
    this.message.set(this.language === 'ckb' || this.language === 'ku'
      ? 'ناسینەوەی دەنگی کوردی سۆرانی لە هەموو وێبگەڕێکدا پشتگیری ناکرێت؛ ئەگەر نەکارا، زمانێکی تر هەڵبژێرە.'
      : 'قسە بکە؛ دەقەکە بە نووسینی تێبینییەکان زیاد دەبێت.');
    this.dictationBase = this.text.trim();
    this.recording.set(true);
    this.stopRecognition = this.speech.startRecognition(
      this.language,
      transcript => this.textChange.emit([this.dictationBase, transcript].filter(Boolean).join(' ')),
      error => { this.message.set(error); this.recording.set(false); },
      () => { this.recording.set(false); this.stopRecognition = null; }
    );
  }

  stopDictation(): void {
    this.stopRecognition?.();
    this.stopRecognition = null;
    this.recording.set(false);
  }

  readNotes(): void {
    if (this.speaking()) return;
    this.message.set('');
    const started = this.speech.speak(this.text, this.language, () => {
      this.speaking.set(false);
      this.paused.set(false);
    }, error => {
      this.message.set(error);
      this.speaking.set(false);
      this.paused.set(false);
    });
    if (started) {
      this.speaking.set(true);
      this.paused.set(false);
    }
  }

  pauseOrResume(): void {
    if (!this.speaking()) return;
    if (this.paused()) {
      this.speech.resume();
      this.paused.set(false);
    } else {
      this.speech.pause();
      this.paused.set(true);
    }
  }

  stopReading(): void {
    this.speech.stop();
    this.speaking.set(false);
    this.paused.set(false);
  }

  ngOnDestroy(): void {
    this.stopDictation();
    this.stopReading();
  }
}
