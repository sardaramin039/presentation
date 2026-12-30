import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import {provideRouter} from '@angular/router';

import {routes} from './app.routes';
import { RESEARCH_SOURCE_PROVIDERS, EXTERNAL_VERIFICATION_PROVIDERS } from './core/services/academic/registry-provider-contracts';
import { CrossrefProviderService } from './core/services/academic/crossref-provider.service';
import { OpenAlexProviderService } from './core/services/academic/openalex-provider.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withFetch()),
    provideRouter(routes),
    { provide: RESEARCH_SOURCE_PROVIDERS, useExisting: CrossrefProviderService, multi: true },
    { provide: RESEARCH_SOURCE_PROVIDERS, useExisting: OpenAlexProviderService, multi: true },
    { provide: EXTERNAL_VERIFICATION_PROVIDERS, useExisting: CrossrefProviderService, multi: true },
    { provide: EXTERNAL_VERIFICATION_PROVIDERS, useExisting: OpenAlexProviderService, multi: true }
  ],
};
