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
      { text: 'Technical Docs', link: '/technical_documents/' },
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
            { text: 'Offline-First Sync', link: '/features/offline-sync' },
            { text: 'Search', link: '/features/search' },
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
      '/technical_documents/': [
        {
          text: 'Technical Documents',
          items: [{ text: 'Overview', link: '/technical_documents/' }],
        },
        {
          text: 'Storage System',
          items: [
            { text: 'Storage Format Design', link: '/technical_documents/STORAGE-FORMAT-DESIGN' },
            { text: 'Storage Supplemental', link: '/technical_documents/STORAGE-SUPPLEMENTAL' },
          ],
        },
        {
          text: 'Architecture',
          items: [
            {
              text: 'Cross-SD Move State Machine',
              link: '/technical_documents/cross-sd-move-state-machine',
            },
          ],
        },
        {
          text: 'Integration',
          items: [
            { text: 'IPC Protocol', link: '/technical_documents/ipc-protocol' },
            {
              text: 'TipTap-Yjs Compatibility',
              link: '/technical_documents/tiptap-yjs-compatibility',
            },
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
