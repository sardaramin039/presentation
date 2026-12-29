import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { AppComponent, App } from './app';
import { environment } from '../environments/environment';

describe('AppComponent', () => {
  it('should be defined', () => {
    expect(AppComponent).toBeDefined();
  });

  it('should export App alias matching AppComponent', () => {
    expect(App).toBe(AppComponent);
  });

  it('should toggle mobile design drawer and dynamic RTL/LTR state', () => {
    const app = TestBed.runInInjectionContext(() => new AppComponent());

    expect(app.isRtl()).toBe(true);
    expect(app.currentDir()).toBe('rtl');
    app.toggleDirection();
    expect(app.isRtl()).toBe(false);
    expect(app.currentDir()).toBe('ltr');
    app.toggleDirection();
    expect(app.isRtl()).toBe(true);

    expect(app.isMobileControlsOpen()).toBe(false);
    app.openMobileDesignControls();
    expect(app.isMobileControlsOpen()).toBe(true);
    expect(app.mobileDrawerMode()).toBe('design');

    app.toggleMobileControls();
    expect(app.isMobileControlsOpen()).toBe(true);
    expect(app.mobileDrawerMode()).toBe('controls');

    app.closeMobileControls();
    expect(app.isMobileControlsOpen()).toBe(false);
  });

  it('should not expose client-side quota reset or premium self-upgrade bypass methods', () => {
    const app = TestBed.runInInjectionContext(() => new AppComponent());
    const raw = app as unknown as Record<string, unknown>;

    expect(raw['upgradeToPremium']).toBeUndefined();
    expect(raw['resetTrialGenerations']).toBeUndefined();
    expect(app.canExportSourceCode).toBe(!environment.production);
  });
});
