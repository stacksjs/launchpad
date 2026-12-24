import type { LogsmithOptions } from '@stacksjs/logsmith'

const config: LogsmithOptions = {
  repo: 'https://github.com/stacksjs/scout',
  hideAuthorEmail: true,
  excludeReleaseCommits: true,
  authors: [
    {
      name: 'Chris Breuer',
      github: 'chrisbbreuer',
      aliases: ['chris@stacksjs.com', 'chris@stacksjs.org', 'chrisbbreuer'],
    },
    {
      name: 'Glenn Michael Torregosa',
      github: 'glennmichael123',
      aliases: ['glennmichael123', 'gtorregosa@gmail.com'],
    },
  ],
  github: {
    repo: 'stacksjs/scout',
    resolveAuthors: true,
  },
}

export default config
