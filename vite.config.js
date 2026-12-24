import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The site's public address, used for the canonical link, social previews,
// robots.txt and sitemap.xml. In order of preference:
//   1. VITE_SITE_URL, if you set it (e.g. https://sign.example.com)
//   2. On Vercel, the project's production domain (your custom subdomain
//      once it's added, otherwise the *.vercel.app address)
//   3. localhost for local builds
function resolveSiteUrl(env) {
  const explicit = env.VITE_SITE_URL || process.env.VITE_SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return 'http://localhost:4173';
}

// Only the production deployment should be indexed. Vercel preview
// deployments (one per branch / pull request) are told to stay out of search.
function resolveIndexable() {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV === 'production';
  return true;
}

function seoPlugin({ siteUrl, indexable }) {
  return {
    name: 'seo-files',
    transformIndexHtml(html) {
      return html
        .replaceAll('__SITE_URL__', siteUrl)
        .replaceAll('__ROBOTS__', indexable ? 'index, follow' : 'noindex, nofollow');
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: indexable
          ? `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`
          : 'User-agent: *\nDisallow: /\n',
      });
      const today = new Date().toISOString().slice(0, 10);
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source:
          '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
          `  <url>\n    <loc>${siteUrl}/</loc>\n    <lastmod>${today}</lastmod>\n  </url>\n` +
          `  <url>\n    <loc>${siteUrl}/privacy.html</loc>\n    <lastmod>${today}</lastmod>\n  </url>\n` +
          '</urlset>\n',
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const siteUrl = resolveSiteUrl(env);
  const indexable = resolveIndexable();
  console.log(`[seo] site URL: ${siteUrl} · indexable: ${indexable}`);
  return {
    plugins: [react(), seoPlugin({ siteUrl, indexable })],
  };
});
