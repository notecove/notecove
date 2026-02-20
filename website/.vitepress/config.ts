import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'NoteCove',
  description: 'Cross-platform notes with offline-first CRDT synchronization',
  base: '/',

  themeConfig: {
    nav: [
      { text: 'Home', link: '/' },
      { text: 'Getting Started', link: '/guide/getting-started' },
      { text: 'Features', link: '/features/' },
      { text: 'Architecture', link: '/architecture/' },
      { text: 'Terms of Service', link: '/termsofservice' },
      { text: 'Privacy Policy', link: '/privacypolicy' },
    ],

    sidebar: {
      '/guide/': [
        {
          text: 'Guide',
          items: [
            { text: 'Getting Started', link: '/guide/getting-started' },
            { text: 'Installation', link: '/guide/installation' },
            { text: 'Basic Usage', link: '/guide/basic-usage' },
          ],
        },
        {
          text: 'Advanced',
          items: [
            { text: 'Sync Configuration', link: '/guide/sync-configuration' },
            { text: 'Backup & Recovery', link: '/guide/backup-recovery' },
            { text: 'Keyboard Shortcuts', link: '/guide/keyboard-shortcuts' },
          ],
        },
      ],
      '/features/': [
        {
          text: 'Features',
          items: [
            { text: 'Overview', link: '/features/' },
            { text: 'Profiles & Privacy', link: '/features/profiles' },
            { text: 'Rich Text Editing', link: '/features/rich-text-editing' },
            { text: '@Mentions', link: '/features/mentions' },
            { text: 'Link Unfurling', link: '/features/link-unfurling' },
            { text: 'Comments & Collaboration', link: '/features/collaboration' },
            { text: 'Folders & Organization', link: '/features/folders-organization' },
            { text: 'Tasks & Projects', link: '/features/tasks-projects' },
            { text: 'Offline-First Sync', link: '/features/offline-sync' },
            { text: 'Search', link: '/features/search' },
            { text: 'Import & Export', link: '/features/import-export' },
            { text: 'CLI', link: '/features/cli' },
            { text: 'Developer Tools', link: '/features/developer-tools' },
          ],
        },
      ],
      '/architecture/': [
        {
          text: 'Architecture',
          items: [
            { text: 'Overview', link: '/architecture/' },
            { text: 'Storage Architecture', link: '/architecture/storage-architecture' },
            { text: 'Sync Mechanism', link: '/architecture/sync-mechanism' },
            { text: 'Data Models', link: '/architecture/data-models' },
            { text: 'Tech Stack', link: '/architecture/tech-stack' },
            { text: 'TLA+ Specification', link: '/architecture/tla-spec' },
          ],
        },
      ],
    },

    socialLinks: [],

    footer: {
      message:
        '© 2026 Drew Csillag. All rights reserved. | <a href="/termsofservice">Terms of Service</a> | <a href="/privacypolicy">Privacy Policy</a>',
      copyright: '',
    },
  },
});
