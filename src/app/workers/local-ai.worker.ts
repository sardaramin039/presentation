interface WorkerRequest {
  id: number;
  task: 'keywords' | 'summary';
  text: string;
}
interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: unknown): void;
}
const scope = self as unknown as WorkerScope;
const MODEL_ID = 'Xenova/LaMini-Flan-T5-77M';

function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    'لە', 'بۆ', 'بە', 'وە', 'ئەو', 'ئەم', 'ئەوە', 'کە', 'لەگەڵ', 'ئەگەر',
    'تەنها', 'هەروەها', 'بەڵام', 'بۆیە', 'هەموو', 'ئەمە', 'ئەوانە',
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was',
    'were', 'have', 'has', 'into', 'about', 'their', 'which'
  ]);
  const counts = new Map<string, number>();
  for (const raw of text.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []) {
    if (stopWords.has(raw)) continue;
    counts.set(raw, (counts.get(raw) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([word]) => word);
}

let generator: ((text: string, options: Record<string, unknown>) => Promise<unknown>) | null = null;

scope.onmessage = async event => {
  const { id, task, text } = event.data;
  if (task === 'keywords') {
    scope.postMessage({ id, type: 'result', result: { text: '', keywords: extractKeywords(text) } });
    return;
  }

  try {
    const transformers = await import('@huggingface/transformers');
    const pipeline = transformers.pipeline as unknown as (
      task: string,
      model: string,
      options: Record<string, unknown>
    ) => Promise<(input: string, options: Record<string, unknown>) => Promise<unknown>>;
    if (!generator) {
      generator = await pipeline('text2text-generation', MODEL_ID, {
        dtype: 'q4',
        progress_callback: (progress: Record<string, unknown>) => {
          scope.postMessage({ id, type: 'progress', progress });
        }
      });
    }
    const prompt = `Summarize the following academic slide text in clear Central Kurdish (Sorani). Preserve key terms and do not invent facts. Text: ${text}`;
    const output = await generator(prompt, { max_new_tokens: 140, do_sample: false });
    const first = Array.isArray(output) ? output[0] as Record<string, unknown> : {};
    const summary = typeof first['generated_text'] === 'string' ? first['generated_text'].trim() : '';
    if (!summary) throw new Error('مۆدێلی ناوخۆیی پوختەیەکی بەسوودی نەدروستکرد.');
    scope.postMessage({ id, type: 'result', result: { text: summary } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'بارکردنی مۆدێلی ناوخۆیی سەرکەوتوو نەبوو.';
    scope.postMessage({ id, type: 'error', error: message });
  }
};
