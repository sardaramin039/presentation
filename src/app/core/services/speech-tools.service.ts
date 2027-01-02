import { Injectable } from '@angular/core';

export type SpeechLanguage = 'en-US' | 'ar-IQ' | 'ar-SA' | 'ckb' | 'ku';

interface RecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<RecognitionResultLike>;
}
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionConstructor = new () => RecognitionLike;

@Injectable({ providedIn: 'root' })
export class SpeechToolsService {
  getRecognitionAvailability(): { available: boolean; reason: string } {
    if (typeof window === 'undefined') return { available: false, reason: 'ئەم تایبەتمەندییە لەم ژینگەیەدا بەردەست نییە.' };
    const host = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    return host.SpeechRecognition || host.webkitSpeechRecognition
      ? { available: true, reason: '' }
      : { available: false, reason: 'ئەم وێبگەڕە دەنگگۆڕینی بۆ نووسین پشتگیری ناکات. Chrome یان Edge نوێ بەکاربهێنە.' };
  }

  startRecognition(
    language: SpeechLanguage,
    onText: (text: string) => void,
    onError: (message: string) => void,
    onEnd: () => void
  ): () => void {
    const host = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const Constructor = host.SpeechRecognition || host.webkitSpeechRecognition;
    if (!Constructor) {
      onError('دەنگگۆڕینی بۆ نووسین لەم وێبگەڕەدا بەردەست نییە.');
      return () => undefined;
    }

    const recognition = new Constructor();
    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = event => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i]?.[0]?.transcript || '';
      }
      if (transcript.trim()) onText(transcript.trim());
    };
    recognition.onerror = event => {
      const reason = event.error === 'not-allowed'
        ? 'مۆڵەتی مایکڕۆفۆن پێنەدراوە؛ لە ڕێکخستنەکانی وێبگەڕ مۆڵەت بدە.'
        : event.error === 'language-not-supported'
          ? 'ئەم زمانە لەلایەن خزمەتگوزاریی ناسینەوەی دەنگەوە پشتگیری ناکرێت.'
          : 'ناسینەوەی دەنگ سەرکەوتوو نەبوو؛ دووبارە هەوڵ بدەرەوە.';
      onError(reason);
    };
    recognition.onend = onEnd;
    try {
      recognition.start();
    } catch {
      onError('دەستپێکردنی مایکڕۆفۆن سەرکەوتوو نەبوو.');
    }
    return () => {
      try { recognition.abort(); } catch { recognition.stop(); }
    };
  }

  speak(text: string, language: SpeechLanguage, onEnd: () => void, onError: (message: string) => void): boolean {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onError('خوێندنەوەی دەنگی لەم وێبگەڕەدا بەردەست نییە.');
      return false;
    }
    const clean = text.trim();
    if (!clean) {
      onError('هیچ وتەیەکی پێشکەشکار نییە بۆ خوێندنەوە.');
      return false;
    }

    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find(item => item.lang.toLowerCase() === language.toLowerCase())
      || (language.startsWith('ar-') ? voices.find(item => item.lang.toLowerCase().startsWith('ar')) : undefined)
      || (language.startsWith('en-') ? voices.find(item => item.lang.toLowerCase().startsWith('en')) : undefined);

    if (!voice) {
      const note = language === 'ckb' || language === 'ku'
        ? 'خوێندنەوەی دەنگی کوردیی سۆرانی لە زۆربەی وێبگەڕەکاندا پشتگیریی تەواوی نییە؛ هیچ دەنگێکی گونجاو لە ئامێرەکەت نەدۆزرایەوە.'
        : 'هیچ دەنگێکی گونجاوی ئەم زمانە لە ئامێرەکەتدا نەدۆزرایەوە.';
      onError(note);
      return false;
    }

    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = language;
    utterance.voice = voice;
    utterance.onend = onEnd;
    utterance.onerror = () => onError('خوێندنەوەی دەنگی وەستا؛ تکایە دووبارە هەوڵ بدەرەوە.');
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    return true;
  }

  pause(): void { if (typeof window !== 'undefined') window.speechSynthesis?.pause(); }
  resume(): void { if (typeof window !== 'undefined') window.speechSynthesis?.resume(); }
  stop(): void { if (typeof window !== 'undefined') window.speechSynthesis?.cancel(); }
}
