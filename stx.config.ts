export default {
  root: 'resources',
  pagesDir: 'views/site',
  componentsDir: 'components',
  css: { config: 'config/css.ts' },
  router: { enabled: false },
  build: {
    outputDir: 'dist/site',
    domain: 'https://scout.stacksjs.com',
    sitemap: true,
    robots: true,
  },
}
