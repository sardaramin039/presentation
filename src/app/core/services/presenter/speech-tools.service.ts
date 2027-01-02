import { Injectable } from '@angular/core';

export type PresenterSpeechLanguage = 'en-US' | 'ar-IQ' | 'ar-SA' | 'ckb' | 'ku';

export interface SpeechToolSupport {
  recognition: boolean;
  synthesis: boolean;
  locale: string;
  note: string;
}

interface RecognitionAlternativeLike { transcript: string; }
interface RecognitionResultLike extends ArrayLike<RecognitionAlternativeLike> {
  isFinal: boolean;
}
interface RecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<RecognitionResultLike>;
}
interface RecognitionErrorLike { error: string; }
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: RecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognitionConstructorLike { new (): RecognitionLike; }
interface SpeechWindow extends Window {
  SpeechRecognition?: RecognitionConstructorLike;
  webkitSpeechRecognition?: RecognitionConstructorLike;
}

const LOCALES: Record<PresenterSpeechLanguage, string> = {
  'en-US': 'en-US',
  'ar-IQ': 'ar-IQ',
  'ar-SA': 'ar-SA',
  ckb: 'ckb-IQ',
  ku: 'ku-IQ'
};

@Injectable({ providedIn: 'root' })
export class SpeechToolsService {
  private recognition: RecognitionLike | null = null;

  getSupport(language: PresenterSpeechLanguage): SpeechToolSupport {
    if (typeof window === 'undefined') {
      return { recognition: false, synthesis: false, locale: LOCALES[language], note: 'ئەم ئامرازە تەنها لە وێبگەڕی پشتیوانیکراودا کار دەکات.' };
    }
    const speechWindow = window as SpeechWindow;
    const recognition = Boolean(speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition);
    const synthesis = Boolean(window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined');
    const isKurdish = language === 'ckb' || language === 'ku';
    const note = isKurdish
      ? 'پشتیوانی ناسینەوە و خوێندنەوەی دەنگی سۆرانی لە وێبگەڕەکاندا سنووردارە؛ ئەگەر دەنگ یان زمان بەردەست نەبوو، تێکستی دەستی بەکاربهێنە.'
      : 'پشتیوانی زمان و دەنگ بە وێبگەڕ و دەنگە دامەزراوەکان دەگۆڕێت.';
    return { recognition, synthesis, locale: LOCALES[language], note };
  }

  startDictation(
    language: PresenterSpeechLanguage,
    onTranscript: (text: string) => void,
    onError: (message: string) => void,
    onStopped: () => void = () => undefined
  ): () => void {
    if (typeof window === 'undefined') {
      onError('ناسینەوەی دەنگ لەم ژینگەیەدا بەردەست نییە.');
      return () => undefined;
    }

    const speechWindow = window as SpeechWindow;
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      onError('ئەم وێبگەڕە ناسینەوەی دەنگی پشتگیری ناکات. تکایە دەقەکە بە دەستی بنووسە.');
      return () => undefined;
    }

    this.stopDictation();
    const recognition = new Recognition();
    this.recognition = recognition;
    recognition.lang = LOCALES[language];
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = event => {
      const phrases: string[] = [];
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result?.isFinal && result[0]?.transcript.trim()) phrases.push(result[0].transcript.trim());
      }
      if (phrases.length) onTranscript(phrases.join(' '));
    };
    recognition.onerror = event => {
      const messages: Record<string, string> = {
        'not-allowed': 'ڕێگەپێدانی مایکڕۆفۆن ڕەتکرایەوە؛ مۆڵەتی وێبگەڕ بپشکنە.',
        'audio-capture': 'مایکڕۆفۆن نەدۆزرایەوە یان بەردەست نییە.',
        'network': 'پەیوەندیی ناسینەوەی دەنگ کێشەی هەیە؛ ئەم تایبەتمەندییە لە هەندێک وێبگەڕدا پێویستی بە ئینتەرنێت هەیە.',
        'language-not-supported': 'ئەم زمانە لەلایەن خزمەتگوزاریی دەنگی وێبگەڕەکەتەوە پشتگیری ناکرێت.',
        'no-speech': 'هیچ دەنگێک نەبیسترا؛ دووبارە هەوڵ بدەرەوە.'
      };
      onError(messages[event.error] || 'ناسینەوەی دەنگ وەستا؛ دەتوانیت دووبارە هەوڵ بدەیتەوە.');
    };
    recognition.onend = () => {
      if (this.recognition === recognition) {
        this.recognition = null;
        onStopped();
      }
    };

    try {
      recognition.start();
    } catch {
      this.recognition = null;
      onError('دەستپێکردنی مایکڕۆفۆن سەرکەوتوو نەبوو؛ مۆڵەت و دۆخی وێبگەڕ بپشکنە.');
    }

    return () => {
      if (this.recognition === recognition) this.stopDictation();
      else recognition.abort();
    };
  }

  stopDictation(): void {
    const current = this.recognition;
    this.recognition = null;
    if (!current) return;
    current.onresult = null;
    current.onerror = null;
    current.onend = null;
    try { current.stop(); } catch { current.abort(); }
  }

  speak(text: string, language: PresenterSpeechLanguage): boolean {
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      return false;
    }
    const content = text.trim();
    if (!content) return false;
    this.stopSpeaking();
    const utterance = new SpeechSynthesisUtterance(content);
    utterance.lang = LOCALES[language];
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
    return true;
  }

  pauseSpeaking(): void {
    if (typeof window !== 'undefined') window.speechSynthesis?.pause();
  }

  resumeSpeaking(): void {
    if (typeof window !== 'undefined') window.speechSynthesis?.resume();
  }

  stopSpeaking(): void {
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }

  stopAll(): void {
    this.stopDictation();
    this.stopSpeaking();
  }
}
