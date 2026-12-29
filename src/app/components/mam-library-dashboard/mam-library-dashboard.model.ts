import { AcademicLevel } from '../../core/models/presentation.model';
import { Source } from '../../core/models/research.model';

export interface ResearchArticle {
  id: string;
  title: string;
  author: string;
  authors: string[];
  journal?: string;
  year?: number;
  academicLevel: AcademicLevel;
  abstract: string;
  doi?: string;
  url?: string;
  source: Source;
}

export interface NavItem {
  id: 'presentations' | 'sources';
  label: string;
  icon: string;
}
