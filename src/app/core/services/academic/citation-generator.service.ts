import { Injectable, inject } from '@angular/core';
import {
  Citation,
  CitationContext,
  CitationLocator,
  CitationStyle,
  Claim,
  Evidence,
  Source
} from '../../models/research.model';
import { CitationFormatter } from '../../formatters/citation-formatter.interface';
import { APA7Formatter } from '../../formatters/apa7-formatter';
import { MLA9Formatter } from '../../formatters/mla9-formatter';
import { ChicagoAuthorDateFormatter } from '../../formatters/chicago-author-date-formatter';
import { ChicagoNotesFormatter } from '../../formatters/chicago-notes-formatter';
import { HarvardFormatter } from '../../formatters/harvard-formatter';
import { IEEEFormatter } from '../../formatters/ieee-formatter';
import { CitationValidationService } from './citation-validation.service';

export interface GenerateCitationOptions {
  source: Source;
  claim?: Claim;
  evidence?: Evidence;
  style: CitationStyle;
  locator?: CitationLocator;
  citationNumber?: number;
}

@Injectable({
  providedIn: 'root'
})
export class CitationGeneratorService {
  private validationService = inject(CitationValidationService);

  private formatters = new Map<CitationStyle, CitationFormatter>([
    ['APA7', new APA7Formatter()],
    ['MLA9', new MLA9Formatter()],
    ['ChicagoAuthorDate', new ChicagoAuthorDateFormatter()],
    ['ChicagoNotes', new ChicagoNotesFormatter()],
    ['Harvard', new HarvardFormatter()],
    ['IEEE', new IEEEFormatter()]
  ]);

  getFormatter(style: CitationStyle): CitationFormatter {
    const formatter = this.formatters.get(style);
    if (!formatter) {
      throw new Error(`Unsupported citation style: ${style}`);
    }
    return formatter;
  }

  generateCitation(options: GenerateCitationOptions): Citation {
    const { source, claim, evidence, style, citationNumber } = options;
    const now = new Date().toISOString();

    // Determine locator
    let locator = options.locator;
    if (!locator && evidence?.location) {
      const pageVal = evidence.location.page && evidence.location.page !== 'unknown'
        ? evidence.location.page
        : undefined;
      locator = {
        page: pageVal,
        section: evidence.location.section,
        paragraph: evidence.location.paragraph
      };
    }
    if (!locator) {
      locator = {};
    }

    const context: CitationContext = {
      source,
      claim,
      evidence,
      locator,
      citationNumber
    };

    const formatter = this.getFormatter(style);

    const fullReferenceText = formatter.formatReference(context);
    const inTextParenthetical = formatter.formatInTextParenthetical(context);
    const inTextNarrative = formatter.formatInTextNarrative(context);
    const inTextNumeric = formatter.formatInTextNumeric
      ? formatter.formatInTextNumeric(context)
      : undefined;
    const footnoteText = formatter.formatFootnote
      ? formatter.formatFootnote(context)
      : undefined;

    const citationId = `cit_${source.id}_${style}_${Math.random().toString(36).substring(2, 9)}`;

    const draftCitation: Citation = {
      citationId,
      sourceId: source.id,
      claimId: claim?.id,
      evidenceId: evidence?.id,
      style,
      locator,
      inTextParenthetical,
      inTextNarrative,
      inTextNumeric,
      footnoteText,
      fullReferenceText,
      validationStatus: 'unverified',
      provenance: {
        sourceId: source.id,
        evidenceId: evidence?.id,
        claimId: claim?.id,
        citationStyle: style,
        generatedAt: now,
        formatterVersion: '1.0.0',
        transformationHistory: [
          {
            timestamp: now,
            action: 'CITATION_GENERATED',
            actor: 'CitationGeneratorService',
            details: `Generated ${style} citation from source metadata [${source.id}].`
          }
        ]
      }
    };

    // Run validation pipeline
    const valResult = this.validationService.validateCitation(draftCitation, source, claim, evidence);

    return {
      ...draftCitation,
      validationStatus: valResult.status
    };
  }
}
