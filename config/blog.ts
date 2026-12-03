export interface BlogConfig {
  subdomain: string
  title: string
  description: string
  postsPerPage: number
  enableComments: boolean
  enableRss: boolean
  enableSitemap: boolean
  enableSearch: boolean
  siteTitle?: string
  author?: string
  url?: string
  nav?: { text: string, link: string }[]
  themes?: ('colored' | 'light' | 'dark')[]
  defaultTheme?: 'colored' | 'light' | 'dark'
  colophon?: string
  social: {
    twitter?: string
    github?: string
  }
  theme: {
    primaryColor: string
    logo?: string
  }
}

const config: BlogConfig = {
  subdomain: 'blog',
  title: 'Scout Blog',
  description: 'Release notes and dispatches from building Scout, a native keyboard launcher for Mac.',
  postsPerPage: 10,
  enableComments: false,
  enableRss: true,
  enableSitemap: true,
  enableSearch: false,
  siteTitle: 'Scout',
  author: 'Chris Breuer',
  url: 'https://scout.stacksjs.com',
  nav: [
    { text: 'Home', link: '/' },
    { text: 'Blog', link: '/blog' },
    { text: 'GitHub', link: 'https://github.com/stacksjs/launchpad' },
    { text: 'Download', link: 'https://github.com/stacksjs/launchpad/releases/latest' },
  ],
  themes: ['light', 'dark'],
  defaultTheme: 'light',
  colophon: 'Scout · Built with <a href="https://stacksjs.com">Stacks</a> · <a href="/blog/feed.xml">RSS</a>',
  social: {
    github: 'stacksjs/launchpad',
  },
  theme: {
    primaryColor: '#215ccf',
    logo: '/images/scout.svg',
  },
}

export default config
