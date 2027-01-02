import { Injectable } from '@angular/core';

export type LocalAiTask = 'keywords' | 'summary';
export interface LocalAiProgress {
  status: string;
  file?: string;
  loaded?: number;
  total?: number;
  progress?: number;
}
export interface LocalAiResult {
  text: string;
  keywords?: string[];
}

@Injectable({ providedIn: 'root' })
export class LocalAiService {
  private worker: Worker | null = null;
  private requestId = 0;
  private pending = new Map<number, {
    resolve: (value: LocalAiResult) => void;
    reject: (reason: Error) => void;
    onProgress?: (progress: LocalAiProgress) => void;
  }>();

  run(
    task: LocalAiTask,
    text: string,
    onProgress?: (progress: LocalAiProgress) => void
  ): Promise<LocalAiResult> {
    if (typeof Worker === 'undefined') return Promise.reject(new Error('ئەم وێبگەڕە Web Worker پشتگیری ناکات.'));
    if (!text.trim()) return Promise.reject(new Error('دەقی سلاید یان وتەی پێشکەشکار بەتاڵە.'));
    const worker = this.getWorker();
    const id = ++this.requestId;
    const promise = new Promise<LocalAiResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
    });
    worker.postMessage({ id, task, text: text.slice(0, 12000) });
    return promise;
  }

  cancel(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const request of this.pending.values()) request.reject(new Error('داگرتن یان جێبەجێکردنی مۆدێل وەستێنرا.'));
    this.pending.clear();
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../../workers/local-ai.worker', import.meta.url), { type: 'module' });
    worker.onmessage = event => {
      const message = event.data as {
        id: number; type: string; result?: LocalAiResult; error?: string; progress?: LocalAiProgress;
      };
      const request = this.pending.get(message.id);
      if (!request) return;
      if (message.type === 'progress' && message.progress) {
        request.onProgress?.(message.progress);
        return;
      }
      this.pending.delete(message.id);
      if (message.type === 'result' && message.result) request.resolve(message.result);
      else request.reject(new Error(message.error || 'یاریدەدەری ناوخۆیی کار نەکرد.'));
    };
    worker.onerror = () => this.cancel();
    this.worker = worker;
    return worker;
  }
}
