import { describe, expect, it } from 'vitest';
import { sanitizeSvgDiagram } from './safe-svg.util';

describe('sanitizeSvgDiagram', () => {
  it('keeps a basic static diagram and adds the SVG namespace', () => {
    const safe = sanitizeSvgDiagram('<svg viewBox="0 0 100 100"><rect x="1" y="2" width="20" height="30" fill="#123456"/></svg>');
    expect(safe).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(safe).toContain('<rect');
    expect(safe).toContain('fill="#123456"');
  });

  it('removes unknown but well-formed attributes such as event handlers and style', () => {
    const safe = sanitizeSvgDiagram('<svg onload="alert(1)" viewBox="0 0 10 10"><text style="background:url(https://bad)" x="1" y="2">Hi</text></svg>');
    expect(safe).not.toContain('onload');
    expect(safe).not.toContain('style=');
    expect(safe).toContain('>Hi</text>');
  });

  it('rejects script-capable tags, external links, and external URL paints', () => {
    expect(sanitizeSvgDiagram('<svg><script>alert(1)</script></svg>')).toBe('');
    expect(sanitizeSvgDiagram('<svg><image href="https://bad.example/x"/></svg>')).toBe('');
    expect(sanitizeSvgDiagram('<svg><rect fill="url(https://bad.example/x)"/></svg>')).toBe('');
  });

  it('allows local gradient references only', () => {
    const safe = sanitizeSvgDiagram('<svg><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect fill="url(#g)"/></svg>');
    expect(safe).toContain('url(#g)');
  });

  it('rejects malformed or unbalanced markup', () => {
    expect(sanitizeSvgDiagram('<svg><g></svg>')).toBe('');
    expect(sanitizeSvgDiagram('<svg><rect x=1></svg>')).toBe('');
    expect(sanitizeSvgDiagram('<svg><text><bad-tag></bad-tag></text></svg>')).toBe('');
  });
});
