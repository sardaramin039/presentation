import { Injectable, inject } from '@angular/core';
import {
  PresentationPlan,
  PresentationDesignPlan,
  SlideDesignSpec,
  DesignFinding,
  ShapeSpec
} from '../../models/presentation.model';
import { SlideLayoutService } from './slide-layout.service';
import { ContentVisualMappingService } from './content-visual-mapping.service';
import { VisualHierarchyService } from './visual-hierarchy.service';
import { TypographyService } from './typography.service';
import { ColorSystemService } from './color-system.service';
import { LayoutGridService } from './layout-grid.service';
import { DataVisualizationService } from '../visualization/data-visualization.service';
import { ImagePlacementService } from '../visualization/image-placement.service';
import { SlideDesignValidationService } from '../validation/slide-design-validation.service';
import { DesignConsistencyService } from './design-consistency.service';

@Injectable({
  providedIn: 'root'
})
export class PresentationDesignEngineService {
  private layoutService = inject(SlideLayoutService, { optional: true }) ?? new SlideLayoutService();
  private mappingService = inject(ContentVisualMappingService, { optional: true }) ?? new ContentVisualMappingService();
  private hierarchyService = inject(VisualHierarchyService, { optional: true }) ?? new VisualHierarchyService();
  private typographyService = inject(TypographyService, { optional: true }) ?? new TypographyService();
  private colorService = inject(ColorSystemService, { optional: true }) ?? new ColorSystemService();
  private gridService = inject(LayoutGridService, { optional: true }) ?? new LayoutGridService();
  private dataVizService = inject(DataVisualizationService, { optional: true }) ?? new DataVisualizationService();
  private imagePlacementService = inject(ImagePlacementService, { optional: true }) ?? new ImagePlacementService();
  private validationService = inject(SlideDesignValidationService, { optional: true }) ?? new SlideDesignValidationService();
  private consistencyService = inject(DesignConsistencyService, { optional: true }) ?? new DesignConsistencyService();

  /**
   * Main design orchestration pipeline. Transforms a PresentationPlan into a complete PresentationDesignPlan.
   */
  generateDesignPlan(plan: PresentationPlan): PresentationDesignPlan {
    const isRtl = this.isRtlLanguage(plan.request.language);
    const themeName = plan.request.visualPreference?.theme || 'emerald';
    const paletteSpec = this.colorService.getPaletteForTheme(themeName);
    const typographySpec = this.typographyService.generateTypographySpec(plan.request, isRtl);

    const slideSpecs: SlideDesignSpec[] = [];
    const allFindings: DesignFinding[] = [];

    // Process each slide plan
    plan.slides.forEach(slidePlan => {
      // 1. Layout selection
      const layout = this.layoutService.generateLayoutSpec(slidePlan, isRtl);

      // 2. Content-visual mapping
      const contentMappings = this.mappingService.generateMappings(slidePlan);

      // 3. Visual hierarchy
      const visualHierarchy = this.hierarchyService.establishHierarchy(slidePlan, layout);

      // 4. Grid and spacing
      const grid = this.gridService.generateGridSpec(layout.columnCount);
      const spacing = this.gridService.generateSpacingSpec(1.0);

      // 5. Data visualization spec
      const dataVizSpec = this.dataVizService.generateDataVizSpec(slidePlan);

      // 6. Image placement spec
      const imageSpec = this.imagePlacementService.generateImageSpec(slidePlan);

      // 7. Decorative shapes / containers
      const shapes = this.generateDecorativeShapes(layout.zones, paletteSpec.border, paletteSpec.surface);

      // 8. Build base slide spec
      const slideSpecDraft: SlideDesignSpec = {
        slideNumber: slidePlan.slideNumber,
        slideType: slidePlan.slideType,
        layout,
        visualHierarchy,
        typography: typographySpec,
        colorPalette: paletteSpec,
        spacing,
        grid,
        contentMappings,
        dataVizSpec,
        imageSpec,
        shapes,
        validation: {
          slideNumber: slidePlan.slideNumber,
          status: 'pass',
          overflowRisk: false,
          densityStatus: slidePlan.densityStatus,
          contrastPass: true,
          hierarchyValid: true,
          citationVisible: true,
          provenanceIntact: true,
          findings: []
        }
      };

      // 9. Validation
      const validation = this.validationService.validateSlideDesign(slideSpecDraft, slidePlan);
      slideSpecDraft.validation = validation;

      allFindings.push(...validation.findings);
      slideSpecs.push(slideSpecDraft);
    });

    // 10. Design Consistency Evaluation across all slides
    const consistency = this.consistencyService.evaluateConsistency(slideSpecs);
    allFindings.push(...consistency.findings);

    // 11. Build Actionable Recommendations
    const recommendations = this.buildActionableRecommendations(allFindings);

    // 12. Overall status determination
    const hasCritical = allFindings.some(f => f.severity === 'critical');
    const hasMajor = allFindings.some(f => f.severity === 'major');

    let overallStatus: 'pass' | 'pass_with_warnings' | 'needs_revision' | 'critical_revision' = 'pass';
    if (hasCritical) {
      overallStatus = 'critical_revision';
    } else if (hasMajor) {
      overallStatus = 'needs_revision';
    } else if (allFindings.length > 0) {
      overallStatus = 'pass_with_warnings';
    }

    return {
      id: `design_${plan.id}`,
      presentationPlanId: plan.id,
      title: plan.title,
      slides: slideSpecs,
      overallConsistencyScore: consistency.consistencyScore,
      overallValidationStatus: overallStatus,
      findings: allFindings,
      recommendations,
      createdAt: new Date().toISOString()
    };
  }

  private isRtlLanguage(lang?: string): boolean {
    if (!lang) return true;
    const l = lang.toLowerCase();
    return l === 'ckb' || l === 'ar' || l === 'fa';
  }

  private generateDecorativeShapes(zones: SlideDesignSpec['layout']['zones'], borderColor: string, bgColor: string): ShapeSpec[] {
    const shapes: ShapeSpec[] = [];
    zones.forEach((zone, idx) => {
      if (zone.type === 'main_content' || zone.type === 'secondary_content') {
        shapes.push({
          id: `card_shape_${zone.id}_${idx}`,
          type: 'card',
          zoneId: zone.id,
          backgroundColor: bgColor,
          borderColor,
          borderRadiusPx: 12,
          opacity: 0.95
        });
      }
    });
    return shapes;
  }

  private buildActionableRecommendations(findings: DesignFinding[]): string[] {
    const recs: string[] = [];
    const seen = new Set<string>();

    findings.forEach(finding => {
      if (finding.recommendation && !seen.has(finding.recommendation)) {
        seen.add(finding.recommendation);
        recs.push(`[سڵایدی ${finding.slideNumber}] ${finding.recommendation}`);
      }
    });

    if (recs.length === 0) {
      recs.push('دیزاینی هەموو سڵایدەکان بە شێوەیەکی بەرز و بێ کەموکوڕی ستانداردی ئەکادیمی جێبەجێ کراوە.');
    }

    return recs;
  }
}
