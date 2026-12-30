import { describe, expect, it } from 'vitest';
import { Presentation } from '../models/presentation.model';
import { buildPresenterScriptDocx } from './presenter-script-docx.util';

function readStoredZipEntries(zip: Uint8Array): Map<string, string> {
  const entries = new Map<string, string>();
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let offset = 0;

  while (offset + 30 <= zip.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    if (method !== 0) throw new Error('Test ZIP reader only supports stored entries.');

    const compressedSize = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = new TextDecoder().decode(zip.subarray(nameStart, nameStart + nameLength));
    const data = zip.subarray(dataStart, dataStart + compressedSize);

    entries.set(name, new TextDecoder().decode(data));
    offset = dataStart + compressedSize;
  }

  return entries;
}

function readDocumentText(documentXml: string): string {
  return [...documentXml.matchAll(/<w:t xml:space="preserve">(.*?)<\/w:t>/g)]
    .map(match => (match[1] || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&'))
    .join('');
}

function makePresentation(slides: Partial<Presentation['slides'][number]>[]): Presentation {
  return {
    id: 'docx-test',
    title: 'پێشکەشکردنی تاقیکردنەوە',
    topic: 'تاقیکردنەوەی وتەی پێشکەشکار',
    academicLevel: 'postgrad',
    createdAt: '2026-12-30T00:00:00.000Z',
    slides: slides.map((slide, index) => {
      const merged = {
        slideNumber: index + 1,
        title: `ناونیشانی سلایدی ${index + 1}`,
        points: ['خاڵی یەکەم', 'خاڵی دووەم'],
        speakerNotes: 'وتەی پێشکەشکار بۆ تاقیکردنەوەی ناوەڕۆکی سلاید.',
        visualSuggestion: '',
        ...slide
      };
      return {
        ...merged,
        slideNumber: merged.slideNumber ?? index + 1,
        title: merged.title ?? `ناونیشانی سلایدی ${index + 1}`,
        points: merged.points ?? ['خاڵی یەکەم', 'خاڵی دووەم'],
        speakerNotes: merged.speakerNotes ?? '',
        visualSuggestion: merged.visualSuggestion ?? ''
      };
    })
  };
}

describe('presenter script DOCX generator', () => {
  it('creates a DOCX package with each slide script separated onto its own page', () => {
    const presentation = makePresentation([
      { speakerNotes: 'وتەی یەکەم\nڕوونکردنەوەی دووەم.' },
      { speakerNotes: 'Presenter script for slide two.' },
      { speakerNotes: 'وتەی کۆتایی.' }
    ]);

    const bytes = buildPresenterScriptDocx(presentation);
    const entries = readStoredZipEntries(bytes);
    const document = entries.get('word/document.xml') || '';
    const documentText = readDocumentText(document);

    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(entries.has('[Content_Types].xml')).toBe(true);
    expect(entries.has('_rels/.rels')).toBe(true);
    expect(entries.has('word/styles.xml')).toBe(true);
    expect(documentText).toContain('ناونیشانی سلایدی 1');
    expect(documentText).toContain('وتەی یەکەم');
    expect(documentText).toContain('ڕوونکردنەوەی دووەم.');
    expect(documentText).toContain('Presenter script for slide two.');
    expect(documentText).toContain('وتەی کۆتایی.');
    expect(document.match(/w:type="page"/g)).toHaveLength(3);
  });

  it('escapes XML-sensitive characters and marks Sorani paragraphs as RTL', () => {
    const presentation = makePresentation([
      { title: 'Science & Society', speakerNotes: 'ئەمە A < B & C ـە.' }
    ]);
    const entries = readStoredZipEntries(buildPresenterScriptDocx(presentation));
    const document = entries.get('word/document.xml') || '';

    expect(document).toContain('Science &amp; Society');
    expect(document).toContain('A &lt; B &amp; C');
    expect(document).toContain('<w:bidi/>');
    expect(document).toContain('<w:rtl/>');
  });

  it('preserves speaker-note whitespace and keeps embedded English in an LTR run', () => {
    const presentation = makePresentation([{
      speakerNotes: '  دەقی کوردی و English 2026  \n\nکۆتایی  '
    }]);
    const entries = readStoredZipEntries(buildPresenterScriptDocx(presentation));
    const document = entries.get('word/document.xml') || '';
    const englishRun = [...document.matchAll(/<w:r>.*?<\/w:r>/g)
      .map(match => match[0])
      .find(run => run.includes('English 2026'));

    expect(document).toContain('<w:t xml:space="preserve">  دەقی کوردی و </w:t>');
    expect(englishRun).toBeTruthy();
    expect(englishRun).not.toContain('<w:rtl/>');
    expect(document).toContain('<w:t xml:space="preserve">کۆتایی  </w:t>');
  });

  it('includes each slide source and citation beside its presenter narration without duplicates', () => {
    const presentation = makePresentation([{
      speakerNotes: 'وتەی پێشکەشکار بۆ سلایدی سەرچاوەکان.',
      sources: ['DOI: 10.1000/example', 'کتێبی ڕێبازی توێژینەوە'],
      citations: ['DOI: 10.1000/example', 'Research methods, 2024']
    }]);
    const entries = readStoredZipEntries(buildPresenterScriptDocx(presentation));
    const document = entries.get('word/document.xml') || '';
    const documentText = readDocumentText(document);

    expect(documentText).toContain('سەرچاوە و ئاماژە زانستییەکان');
    expect(documentText).toContain('DOI: 10.1000/example');
    expect(documentText).toContain('کتێبی ڕێبازی توێژینەوە');
    expect(documentText).toContain('Research methods, 2024');
    expect(documentText.match(/DOI: 10\\.1000\\/example/g)).toHaveLength(1);
  });

  it('removes XML 1.0-illegal characters without damaging valid Unicode text', () => {
    const presentation = makePresentation([{
      speakerNotes: 'بەڵگە A' + String.fromCharCode(0x01) + 'B' + String.fromCharCode(0xfffe) + ' و 👩‍🔬'
    }]);
    const entries = readStoredZipEntries(buildPresenterScriptDocx(presentation));
    const document = entries.get('word/document.xml') || '';

    expect(document).toContain('AB');
    expect(document).toContain('👩‍🔬');
    expect(document).not.toContain(String.fromCharCode(0x01));
    expect(document).not.toContain(String.fromCharCode(0xfffe));
  });

  it('clearly flags missing speaker notes instead of inventing narration', () => {
    const presentation = makePresentation([{ speakerNotes: '   ' }]);
    const entries = readStoredZipEntries(buildPresenterScriptDocx(presentation));
    const document = entries.get('word/document.xml') || '';

    expect(document).toContain('وتەی پێشکەشکار بۆ ئەم سلایدە');
    expect(document).toContain('هیچ دەقێکی ساختە');
  });

  it('rejects an empty presentation', () => {
    const presentation = makePresentation([]);
    expect(() => buildPresenterScriptDocx(presentation)).toThrow(/لانیکەم یەک سلاید/);
  });
});
