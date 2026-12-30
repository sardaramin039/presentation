const ALLOWED_SVG_TAGS = new Set([
  'svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'path',
  'text', 'defs', 'lineargradient', 'stop', 'polygon', 'polyline'
]);

const ALLOWED_SVG_ATTRIBUTES = new Set([
  'xmlns', 'viewbox', 'preserveaspectratio', 'width', 'height',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'd', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'fill-rule', 'opacity', 'fill-opacity', 'stroke-opacity',
  'transform', 'font-size', 'font-family', 'font-weight', 'text-anchor',
  'dominant-baseline', 'offset', 'stop-color', 'stop-opacity', 'id',
  'vector-effect', 'shape-rendering'
]);

/**
 * Retains only a small, static SVG subset. Script-capable elements, CSS,
 * event handlers, links, external assets, and unrecognized attributes are rejected.
 */
export function sanitizeSvgDiagram(rawSvg: string): string {
  if (!rawSvg || typeof rawSvg !== 'string' || rawSvg.length > 120_000) return '';
  const input = rawSvg.trim();
  const svgStart = input.indexOf('<svg');
  const svgEnd = input.lastIndexOf('</svg>');
  if (svgStart === -1 || svgEnd <= svgStart) return '';

  const fragment = input.slice(svgStart, svgEnd + 6);
  if (/<!DOCTYPE|<!ENTITY|<\?|<!--|javascript:|vbscript:|data:/i.test(fragment)) return '';

  const tokens = fragment.match(/<[^>]*>|[^<]+/g) || [];
  if (tokens.length === 0 || tokens.join('') !== fragment) return '';

  const stack: string[] = [];
  const sanitizedTags: string[] = [];
  const tagPattern = /^<\s*(\/?)\s*([A-Za-z][A-Za-z0-9:-]*)([\s\S]*?)\s*(\/?)\s*>$/;

  for (const token of tokens) {
    if (!token.startsWith('<')) {
      if (stack[stack.length - 1] !== 'text') {
        if (token.trim()) return '';
        continue;
      }
      if (Array.from(token).some(character => {
        const code = character.charCodeAt(0);
        return code < 32 && code !== 9 && code !== 10 && code !== 13;
      })) return '';
      const safeText = token
        .replace(/&(?!(?:amp|lt|gt|quot|apos|#\\d+|#x[0-9a-f]+);)/gi, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      sanitizedTags.push(safeText);
      continue;
    }

    const match = token.match(tagPattern);
    if (!match) return '';
    const closing = match[1] === '/';
    const tagName = match[2];
    const normalizedTag = tagName.toLowerCase();
    const rawAttributes = match[3];
    const selfClosing = match[4] === '/';

    if (!ALLOWED_SVG_TAGS.has(normalizedTag)) return '';

    if (closing) {
      if (selfClosing || rawAttributes.trim() || stack.pop() !== normalizedTag) return '';
      sanitizedTags.push('</' + tagName + '>');
      continue;
    }

    const safeAttributes: string[] = [];
    const attributePattern = /([A-Za-z_:][A-Za-z0-9:_.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let attributeMatch: RegExpExecArray | null;

    while ((attributeMatch = attributePattern.exec(rawAttributes)) !== null) {
      const name = attributeMatch[1];
      const normalizedName = name.toLowerCase();
      const value = attributeMatch[3] ?? attributeMatch[4] ?? '';

      if (!ALLOWED_SVG_ATTRIBUTES.has(normalizedName)) continue;
      const isStandardNamespace =
        normalizedName === 'xmlns' && value === 'http://www.w3.org/2000/svg';
      const containsControlCharacter = Array.from(value).some(character => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      });
      if (
        (!isStandardNamespace && /javascript:|vbscript:|data:|https?:/i.test(value)) ||
        /<|>/.test(value) ||
        containsControlCharacter
      ) return '';
      if (/url\s*\(/i.test(value) && !/^url\(\s*#[A-Za-z0-9_.-]+\s*\)$/i.test(value)) return '';
      safeAttributes.push(name + '="' + value.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;') + '"');
    }

    // Malformed or unquoted attributes are rejected; disallowed but well-formed
    // attributes are omitted from the serialized safe tag.
    const remaining = rawAttributes.replace(attributePattern, '').split('').filter(character => character !== String.fromCharCode(47) && !/\s/.test(character)).join('');
    if (remaining) return '';

    sanitizedTags.push('<' + tagName + (safeAttributes.length ? ' ' + safeAttributes.join(' ') : '') + (selfClosing ? '/>' : '>'));
    if (!selfClosing) stack.push(normalizedTag);
  }

  if (stack.length !== 0) return '';
  const sanitized = sanitizedTags.join('');
  if (!/^<svg\b/i.test(sanitized) || !/<\/svg>$/i.test(sanitized)) return '';
  if (!/\sxmlns=/i.test(sanitized)) {
    return sanitized.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return sanitized;
}
