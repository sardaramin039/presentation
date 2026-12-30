import { Presentation, Slide } from '../models/presentation.model';

const WORD_DOCUMENT_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const encoder = new TextEncoder();
const RTL_CHARACTERS = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

interface ZipEntry {
  name: string;
  content: Uint8Array;
}

interface ParagraphOptions {
  style?: string;
  bold?: boolean;
  fontSize?: number;
  rtl?: boolean;
  alignment?: 'left' | 'right' | 'center';
  keepNext?: boolean;
  spacingAfter?: number;
}

function cleanXmlText(value: string): string {
  let clean = '';
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const isValidXml10Character =
      codePoint === 0x09 ||
      codePoint === 0x0a ||
      codePoint === 0x0d ||
      (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
      (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
      (codePoint >= 0x10000 && codePoint <= 0x10ffff);
    if (isValidXml10Character) clean += character;
  }
  return clean;
}

function escapeXml(value: string): string {
  return cleanXmlText(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isRtl(value: string): boolean {
  return RTL_CHARACTERS.test(value);
}

function isStrongLtrCharacter(value: string): boolean {
  return /[A-Za-z0-9À-ʯḀ-ỿ]/.test(value);
}

/**
 * Keep Latin words and numbers in left-to-right runs inside RTL paragraphs.
 * This avoids forcing mixed Sorani/Arabic + English text into one direction.
 */
function buildTextRuns(text: string, baseRtl: boolean, options: ParagraphOptions): string {
  const segments: { text: string; rtl: boolean }[] = [];
  let activeRtl = baseRtl;
  let segmentText = '';

  for (const character of text) {
    const direction = RTL_CHARACTERS.test(character)
      ? true
      : isStrongLtrCharacter(character)
        ? false
        : activeRtl;

    if (direction !== activeRtl) {
      if (segmentText) segments.push({ text: segmentText, rtl: activeRtl });
      segmentText = '';
      activeRtl = direction;
    }
    segmentText += character;
  }

  if (segmentText) segments.push({ text: segmentText, rtl: activeRtl });

  return segments.map(segment => {
    const runProperties = [
      '<w:rFonts w:ascii="Aptos" w:hAnsi="Aptos" w:eastAsia="Arial" w:cs="Arial"/>',
      segment.rtl ? '<w:rtl/>' : '',
      options.bold ? '<w:b/><w:bCs/>' : '',
      `<w:sz w:val="${options.fontSize ?? 24}"/><w:szCs w:val="${options.fontSize ?? 24}"/>`
    ].filter(Boolean).join('');

    return `<w:r><w:rPr>${runProperties}</w:rPr><w:t xml:space="preserve">${escapeXml(segment.text)}</w:t></w:r>`;
  }).join('');
}

function paragraph(text: string, options: ParagraphOptions = {}): string {
  const rtl = options.rtl ?? isRtl(text);
  const paragraphProperties = [
    options.style ? `<w:pStyle w:val="${options.style}"/>` : '',
    options.keepNext ? '<w:keepNext/>' : '',
    rtl ? '<w:bidi/>' : '',
    `<w:spacing w:after="${options.spacingAfter ?? 160}" w:line="360" w:lineRule="auto"/>`,
    `<w:jc w:val="${options.alignment ?? (rtl ? 'right' : 'left')}"/>`
  ].filter(Boolean).join('');

  return `<w:p><w:pPr>${paragraphProperties}</w:pPr>${buildTextRuns(text, rtl, options)}</w:p>`;
}

function textBlock(value: string, fontSize = 24): string {
  return value.split(/\r\n|\r|\n/).map(line =>
    paragraph(line, { fontSize, spacingAfter: line.trim() ? 150 : 80 })
  ).join('');
}

function pageBreak(): string {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
}

function buildDocumentXml(presentation: Presentation): string {
  const slides = presentation.slides || [];
  const parts: string[] = [];

  parts.push(paragraph('وتەی پێشکەشکار', {
    style: 'Title',
    bold: true,
    fontSize: 36,
    rtl: true,
    alignment: 'center',
    spacingAfter: 260
  }));
  parts.push(paragraph(presentation.title?.trim() || 'پێشکەشکردنی ئەکادیمی', {
    bold: true,
    fontSize: 30,
    alignment: isRtl(presentation.title || '') ? 'right' : 'left',
    spacingAfter: 180
  }));
  parts.push(paragraph(`کۆی سلایدەکان: ${slides.length}`, {
    rtl: true,
    fontSize: 22,
    alignment: 'right',
    spacingAfter: 100
  }));
  parts.push(paragraph(
    'ئەم بەڵگەنامەیە وتەی پێشکەشکار بۆ هەر سلایدێک بە جیاوازی لەخۆدەگرێت. ناوەڕۆکەکە لە تێبینییەکانی هەر سلاید وەرگیراوە.',
    { rtl: true, fontSize: 21, spacingAfter: 240 }
  ));
  parts.push(pageBreak());

  slides.forEach((slide: Slide, index: number) => {
    const slideNumber = Number.isInteger(slide.slideNumber) && slide.slideNumber > 0
      ? slide.slideNumber
      : index + 1;
    const title = slide.title?.trim() || `سلایدی ${slideNumber}`;
    // Preserve the stored narration text; trim only to decide whether it is empty.
    const notes = typeof slide.speakerNotes === 'string' ? slide.speakerNotes : '';

    parts.push(paragraph(`سلایدی ${slideNumber}`, {
      style: 'Heading1',
      bold: true,
      fontSize: 30,
      rtl: true,
      alignment: 'right',
      keepNext: true,
      spacingAfter: 100
    }));
    parts.push(paragraph(title, {
      bold: true,
      fontSize: 27,
      alignment: isRtl(title) ? 'right' : 'left',
      keepNext: true,
      spacingAfter: 180
    }));

    if (slide.subtitle?.trim()) {
      parts.push(paragraph(slide.subtitle.trim(), {
        fontSize: 22,
        alignment: isRtl(slide.subtitle) ? 'right' : 'left',
        keepNext: true,
        spacingAfter: 220
      }));
    }

    parts.push(paragraph('وتەی پێشکەشکار', {
      style: 'Heading2',
      bold: true,
      fontSize: 25,
      rtl: true,
      alignment: 'right',
      keepNext: true,
      spacingAfter: 120
    }));

    if (notes.trim()) {
      parts.push(textBlock(notes));
    } else {
      parts.push(paragraph(
        'وتەی پێشکەشکار بۆ ئەم سلایدە لە داتای پێشکەشکردنەکەدا تۆمار نەکراوە. ئەم بەشە دەبێت لە تێبینییەکانی سلایدەکەدا پڕ بکرێتەوە؛ هیچ دەقێکی ساختە لە شوێنی وتەی ڕاستەقینە دانەنراوە.',
        { rtl: true, fontSize: 22 }
      ));
    }

    const slideReferences = [...new Set([
      ...(Array.isArray(slide.sources) ? slide.sources : []),
      ...(Array.isArray(slide.citations) ? slide.citations : [])
    ]
      .filter((reference): reference is string => typeof reference === 'string')
      .map(reference => reference.trim())
      .filter(Boolean))];

    if (slideReferences.length > 0) {
      parts.push(paragraph('سەرچاوە و ئاماژە زانستییەکان', {
        style: 'Heading2',
        bold: true,
        fontSize: 23,
        rtl: true,
        alignment: 'right',
        keepNext: true,
        spacingAfter: 100
      }));

      slideReferences.forEach((reference, referenceIndex) => {
        parts.push(paragraph(`${referenceIndex + 1}. ${reference}`, {
          fontSize: 20,
          alignment: isRtl(reference) ? 'right' : 'left',
          spacingAfter: 90
        }));
      });
    }

    if (index < slides.length - 1) parts.push(pageBreak());
  });

  parts.push(
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>' +
    '<w:bidi/></w:sectPr>'
  );

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${parts.join('')}</w:body></w:document>`;
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos" w:cs="Arial"/><w:lang w:val="en-US" w:bidi="ar-IQ"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:bCs/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:bCs/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:bCs/><w:sz w:val="25"/><w:szCs w:val="25"/></w:rPr></w:style>' +
    '</w:styles>';
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

function writeUint32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

/**
 * Creates a standards-based DOCX package using ZIP's store method.
 * Keeping the ZIP writer dependency-free avoids adding a large runtime library
 * solely for this download feature.
 */
function zipStore(entries: ZipEntry[]): Uint8Array {
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let localOffset = 0;
  let centralSize = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const content = entry.content;
    const checksum = crc32(content);
    const localHeader = new Uint8Array(30 + name.length);
    const localView = new DataView(localHeader.buffer);
    writeUint32(localView, 0, 0x04034b50);
    writeUint16(localView, 4, 20);
    writeUint16(localView, 6, 0x0800);
    writeUint16(localView, 8, 0);
    writeUint16(localView, 10, 0);
    writeUint16(localView, 12, 0x0021);
    writeUint32(localView, 14, checksum);
    writeUint32(localView, 18, content.length);
    writeUint32(localView, 22, content.length);
    writeUint16(localView, 26, name.length);
    writeUint16(localView, 28, 0);
    localHeader.set(name, 30);
    localChunks.push(localHeader, content);

    const centralHeader = new Uint8Array(46 + name.length);
    const centralView = new DataView(centralHeader.buffer);
    writeUint32(centralView, 0, 0x02014b50);
    writeUint16(centralView, 4, 20);
    writeUint16(centralView, 6, 20);
    writeUint16(centralView, 8, 0x0800);
    writeUint16(centralView, 10, 0);
    writeUint16(centralView, 12, 0);
    writeUint16(centralView, 14, 0x0021);
    writeUint32(centralView, 16, checksum);
    writeUint32(centralView, 20, content.length);
    writeUint32(centralView, 24, content.length);
    writeUint16(centralView, 28, name.length);
    writeUint16(centralView, 30, 0);
    writeUint16(centralView, 32, 0);
    writeUint16(centralView, 34, 0);
    writeUint16(centralView, 36, 0);
    writeUint32(centralView, 38, 0);
    writeUint32(centralView, 42, localOffset);
    centralHeader.set(name, 46);
    centralChunks.push(centralHeader);

    localOffset += localHeader.length + content.length;
    centralSize += centralHeader.length;
  }

  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  writeUint32(endView, 0, 0x06054b50);
  writeUint16(endView, 4, 0);
  writeUint16(endView, 6, 0);
  writeUint16(endView, 8, entries.length);
  writeUint16(endView, 10, entries.length);
  writeUint32(endView, 12, centralSize);
  writeUint32(endView, 16, localOffset);
  writeUint16(endView, 20, 0);

  const chunks = [...localChunks, ...centralChunks, endRecord];
  const totalLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const result = new Uint8Array(totalLength);
  let cursor = 0;
  for (const chunk of chunks) {
    result.set(chunk, cursor);
    cursor += chunk.length;
  }
  return result;
}

/**
 * Builds a slide-by-slide presenter script as a Word-compatible DOCX file.
 * Each slide starts on a new page; existing speakerNotes are preserved verbatim.
 * Missing notes are called out explicitly rather than invented.
 */
export function buildPresenterScriptDocx(presentation: Presentation): Uint8Array {
  if (!presentation || !Array.isArray(presentation.slides) || presentation.slides.length === 0) {
    throw new Error('بۆ دروستکردنی وتەی پێشکەشکار لانیکەم یەک سلاید پێویستە.');
  }

  const rootRelationships =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';
  const documentRelationships =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', content: encoder.encode(contentTypes) },
    { name: '_rels/.rels', content: encoder.encode(rootRelationships) },
    { name: 'word/document.xml', content: encoder.encode(buildDocumentXml(presentation)) },
    { name: 'word/_rels/document.xml.rels', content: encoder.encode(documentRelationships) },
    { name: 'word/styles.xml', content: encoder.encode(buildStylesXml()) }
  ];

  return zipStore(entries);
}

export const presenterScriptDocxMimeType = WORD_DOCUMENT_MIME;
