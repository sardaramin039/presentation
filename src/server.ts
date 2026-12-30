import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import express from 'express';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// میدل-وێر و ڕێڕەوەکانی Gemini API
import { verifyServerAuth } from './server/middleware/auth.middleware';
import { promptGuardMiddleware } from './server/middleware/prompt-guard.middleware';
import { aiRouter } from './server/routes/ai.routes';

const serverDistFolder = dirname(fileURLToPath(import.meta.url));
const browserDistFolder = resolve(serverDistFolder, '../browser');

const app = express();
// Do not trust client-supplied X-Forwarded-For values for quota identity.
// If deployment requires proxy awareness, configure an explicit trusted proxy range.
app.set('trust proxy', false);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  // Apply safe framing/object/base-URI restrictions without breaking the
  // external Firebase/Google OAuth popup and API connections.
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
  next();
});
function resolveSsrAllowedHosts(): string[] {
  const allowedHosts = new Set(
    (process.env['NG_ALLOWED_HOSTS'] || '')
      .split(',')
      .map(host => host.trim())
      .filter(Boolean)
  );

  const appUrl = process.env['APP_URL']?.trim();
  if (appUrl) {
    let parsedAppUrl: URL;
    try {
      parsedAppUrl = new URL(appUrl);
    } catch {
      throw new Error('APP_URL must be a valid absolute HTTP(S) URL for SSR host validation.');
    }

    if (!['http:', 'https:'].includes(parsedAppUrl.protocol)) {
      throw new Error('APP_URL must use HTTP or HTTPS for SSR host validation.');
    }
    allowedHosts.add(parsedAppUrl.host);
  } else if (process.env['NODE_ENV'] !== 'production') {
    // Local development and automated E2E only. Production must explicitly
    // configure APP_URL or NG_ALLOWED_HOSTS; never accept arbitrary Host values.
    allowedHosts.add('localhost');
    allowedHosts.add('127.0.0.1');
  }

  if (allowedHosts.size === 0) {
    throw new Error('SSR host allowlist is empty. Configure APP_URL or NG_ALLOWED_HOSTS.');
  }

  return [...allowedHosts];
}

const angularApp = new AngularNodeAppEngine({
  allowedHosts: resolveSsrAllowedHosts()
});

// سنووردارکردنی قەبارەی JSON بۆ ڕێگری لە هێرشی DoS
app.use(express.json({ limit: '2mb' }));

// ١. تەنها ڕێڕەوەکانی Gemini AI بە پاراستنی Auth و Prompt Guard
app.use('/api/ai', verifyServerAuth, promptGuardMiddleware, aiRouter);

// بەردەوامی پشتگیری ڕێڕەوەکانی پێشوو لەسەر ئاستی /api
app.use('/api', verifyServerAuth, promptGuardMiddleware, aiRouter);

// ٢. خزمەتکردنی فایلە جێگیرەکان (Static Assets)
app.use(
  express.static(browserDistFolder, {
    // Stable public filenames must not be cached for a year or users can keep
    // seeing stale assets after a release. Content-hashed build assets are immutable.
    maxAge: '1h',
    index: false,
    redirect: false,
    setHeaders: (res, filePath) => {
      const fileName = filePath.split(/[\\/]/).pop() || '';
      const isContentHashed = /[-.][A-Za-z0-9_-]{8,}\./.test(fileName);
      res.setHeader(
        'Cache-Control',
        isContentHashed
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600'
      );
    }
  })
);

// ٣. ڕێندەرکردنی هەموو پەڕەکانی تری Angular SSR
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next()
    )
    .catch(next);
});

if (isMainModule(import.meta.url)) {
  const port = process.env['PORT'] || 3000;
  app.listen(port, () => {
    console.log(`Node Express SSR server listening on http://localhost:${port}`);
  });
}

export const reqHandler = createNodeRequestHandler(app);
