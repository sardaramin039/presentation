import { describe, expect, it } from 'vitest';
import { Presentation } from '../../models/presentation.model';
import { EditablePptxObjectModelService } from './editable-pptx-object-model.service';

function makePresentation(): Presentation {
  return {
    id: 'presentation-export-visual-test',
    title: 'تاقیکردنەوەی پرێزێنتەیشن',
    topic: 'توێژینەوەی زانستی',
    academicLevel: 'bachelor',
    createdAt: '2026-12-30T00:00:00.000Z',
    slides: [{
      slideNumber: 1,
      title: 'ڕەوتی توێژینەوەکان',
      points: ['ژمارەی تۆمارە ئەکادیمییەکان بەپێی ساڵ زیاد دەبن.', 'ئەم ژمارانە تەنها تۆمارەکانی OpenAlex دەژمێرن.'],
      speakerNotes: 'ئەم چارتییە تەنها ژمارەی توێژینەوە تۆمارکراوەکان نیشان دەدات.',
      visualSuggestion: 'چارتی هێڵی ڕەوتی توێژینەوەکان',
      visualData: {
        layout: 'chart-insight',
        transition: 'fade',
        chart: {
          type: 'line',
          title: 'تۆمارەکانی OpenAlex بەپێی ساڵ',
          labels: ['2022', '2023', '2024'],
          datasets: [{ label: 'OpenAlex works', data: [14, 18, 23] }]
        }
      }
    }, {
      slideNumber: 2,
      title: 'وێنەی لابراتوار',
      points: ['وێنەی بە مۆڵەت و سەرچاوەی دیاریکراو.'],
      speakerNotes: 'ئەم وێنەیە بە مۆڵەتی CC BY-SA 4.0 بەکاردێت.',
      visualSuggestion: 'وێنەی لابراتوار',
      aiImage: 'data:image/jpeg;base64,ZmFrZQ==',
      visualData: {
        layout: 'hero-split-image',
        transition: 'fade',
        image: {
          url: 'https://upload.wikimedia.org/example.jpg',
          searchQuery: 'research',
          alt: 'Research photo',
          position: 'right',
          sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
          license: 'CC BY-SA 4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
          attribution: 'Example Photographer'
        }
      }
    }]
  };
}

describe('EditablePptxObjectModelService visual preservation', () => {
  it('creates an editable chart object with its real labels, values, and title', () => {
    const service = new EditablePptxObjectModelService();
    const model = service.buildEditableModel(makePresentation());
    const slide = model.slides.find(item => item.title === 'ڕەوتی توێژینەوەکان');
    const chart = slide?.objects.find(item => item.id === 'slide_0_research_chart');

    expect(chart?.type).toBe('chart');
    expect(chart?.properties.chartType).toBe('line');
    expect(chart?.properties.chartTitle).toBe('تۆمارەکانی OpenAlex بەپێی ساڵ');
    expect(chart?.properties.labels).toEqual(['2022', '2023', '2024']);
    expect(chart?.properties.series).toEqual([
      { name: 'OpenAlex works', values: [14, 18, 23] }
    ]);
  });

  it('embeds the actual photo bytes and preserves attribution, licence, and source link', () => {
    const service = new EditablePptxObjectModelService();
    const model = service.buildEditableModel(makePresentation());
    const slide = model.slides.find(item => item.title === 'وێنەی لابراتوار');
    const photo = slide?.objects.find(item => item.id === 'slide_1_image');
    const credit = slide?.objects.find(item => item.id === 'slide_1_image_credit');

    expect(photo?.type).toBe('image');
    expect(photo?.properties.base64Image).toBe('data:image/jpeg;base64,ZmFrZQ==');
    expect(credit?.type).toBe('citation');
    expect(credit?.properties.text).toContain('Example Photographer');
    expect(credit?.properties.text).toContain('CC BY-SA 4.0');
    expect(credit?.properties.text).toContain('https://commons.wikimedia.org/wiki/File:Example.jpg');
  });
});
