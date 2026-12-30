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
const angularApp = new AngularNodeAppEngine();

// سنووردارکردنی قەبارەی JSON بۆ ڕێگری لە هێرشی DoS
app.use(express.json({ limit: '2mb' }));

// ١. تەنها ڕێڕەوەکانی Gemini AI بە پاراستنی Auth و Prompt Guard
app.use('/api/ai', verifyServerAuth, promptGuardMiddleware, aiRouter);

// بەردەوامی پشتگیری ڕێڕەوەکانی پێشوو لەسەر ئاستی /api
app.use('/api', verifyServerAuth, promptGuardMiddleware, aiRouter);

// ٢. خزمەتکردنی فایلە جێگیرەکان (Static Assets)
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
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
