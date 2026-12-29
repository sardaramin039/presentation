import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { PresentationModalsComponent } from './presentation-modals';
import { PresentationService } from '../core/services/presentation/presentation.service';
import { Slide } from '../core/models/presentation.model';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('PresentationModalsComponent', () => {
  let component: PresentationModalsComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    TestBed.runInInjectionContext(() => {
      component = new PresentationModalsComponent();
    });
  });

  it('should return 0 خولەک when getReadTimeInMinutes receives null, undefined, or empty string', () => {
    expect(component.getReadTimeInMinutes(null)).toBe('0 خولەک');
    expect(component.getReadTimeInMinutes(undefined)).toBe('0 خولەک');
    expect(component.getReadTimeInMinutes('')).toBe('0 خولەک');
    expect(component.getReadTimeInMinutes('   ')).toBe('0 خولەک');
    expect(component.getReadTimeInMinutes('یەک دوو سێ')).toBe('1 خولەک');
  });

  it('should block picsum.photos URLs and have zero hardcoded fake stats', () => {
    const fakeSlide: Slide = {
      slideNumber: 1,
      title: 'سلایدی تاقیکاری',
      points: ['خاڵی یەکەم', 'خاڵی دووەم'],
      speakerNotes: '',
      visualSuggestion: 'هێڵکاری',
      imageUrl: 'https://picsum.photos/800/600'
    };

    expect(component.getSlideVisualUrl(fakeSlide)).toBeNull();
    expect(component.getVerifiedReferencesCount(fakeSlide, null)).toBe(0);
    expect(component.getSlideWordCount(fakeSlide)).toBeGreaterThan(0);

    const sourceText = readFileSync(
      resolve(process.cwd(), 'src/app/components/presentation-modals.ts'),
      'utf8'
    );
    expect(sourceText).not.toContain('https://picsum.photos');
    expect(sourceText).not.toContain('بایەخ و قووڵیی بابەت: 85%');
    expect(sourceText).not.toContain('upgradeToPremium');
  });

  it('should resolve effectivePresentation from PresentationService when input is null', () => {
    const presService = TestBed.inject(PresentationService);
    presService.setPresentation({
      id: 'modal_pres_1',
      title: 'سیمیناری تاقیکاری',
      topic: 'زانست',
      academicLevel: 'postgrad',
      createdAt: new Date().toISOString(),
      slides: [{
        slideNumber: 1,
        title: 'سەرەتا',
        points: ['خاڵ'],
        speakerNotes: 'وتە',
        visualSuggestion: 'چارت'
      }]
    });

    expect(component.effectivePresentation?.id).toBe('modal_pres_1');
  });
});
