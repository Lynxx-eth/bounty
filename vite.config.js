import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PAGES, head, chrome, footer, pager } from './site.partials.js';
import { icon } from './src/js/core/icons.js';
import { logoSVG } from './src/js/core/logo.js';

/* Injects shared partials into each page:
   <!-- @head -->, <!-- @chrome -->, <!-- @footer -->, <!-- @pager:next-id -->,
   {{icon:name}} and {{logo}} / {{logo:glow}}. */
function partials() {
  return {
    name: 'bnty-partials',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const file = ctx.filename.replace(/\\/g, '/').split('/').pop();
        const page = (PAGES.find((p) => p.file === file) || PAGES[0]).id;
        return html
          .replace('<!-- @head -->', head(page))
          .replace('<!-- @chrome -->', chrome(page))
          .replace('<!-- @footer -->', footer(page))
          .replace(/<!-- @pager:([a-z]+) -->/, (_, n) => pager(page, n))
          .replace(/\{\{icon:([a-z-]+)\}\}/g, (_, n) => icon(n))
          .replace(/\{\{logo(:glow)?\}\}/g, (_, g) => logoSVG({ size: 120, glow: !!g }));
      },
    },
  };
}

/* Runs the same API handler as the Vercel function inside the dev and preview servers.
   Local data lives in .data/pglite (git-ignored) unless DATABASE_URL is set. */
function api() {
  let handler = null;
  const load = async () => {
    if (!handler) {
      process.env.BNTY_PGLITE_DIR ||= resolve(import.meta.dirname, '.data/pglite');
      ({ handle: handler } = await import(pathToFileURL(resolve(import.meta.dirname, 'server/app.js')).href));
    }
    return handler;
  };
  const mw = async (req, res, next) => {
    if (!req.url.startsWith('/api/')) return next();
    try { (await load())(req, res); } catch (e) { next(e); }
  };
  return { name: 'bnty-api', configureServer(server) { server.middlewares.use(mw); }, configurePreviewServer(server) { server.middlewares.use(mw); } };
}

export default defineConfig({
  plugins: [partials(), api()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      input: Object.fromEntries(PAGES.map((p) => [p.id, resolve(import.meta.dirname, p.file)])),
    },
  },
  server: { port: 5173, host: true, watch: { ignored: ['**/.data/**', '**/server/**', '**/test/**'] } },
  optimizeDeps: {
    include: ['three', 'gsap', 'gsap/ScrollTrigger', 'gsap/SplitText', 'gsap/ScrambleTextPlugin', 'gsap/MotionPathPlugin', 'lenis',
      'three/addons/environments/RoomEnvironment.js', 'three/addons/geometries/RoundedBoxGeometry.js', 'three/addons/loaders/SVGLoader.js',
      'three/addons/postprocessing/EffectComposer.js', 'three/addons/postprocessing/OutputPass.js', 'three/addons/postprocessing/RenderPass.js', 'three/addons/postprocessing/UnrealBloomPass.js'],
  },
});
