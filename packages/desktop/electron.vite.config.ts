import { resolve } from 'path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['bonjour-service'] })],
    build: {
      outDir: 'dist-electron/main',
      rollupOptions: {
        input: {
          // Use bootstrap as entry point to fix cwd issues on macOS Finder launch
          index: resolve(__dirname, 'src/main/bootstrap.ts'),
        },
      },
    },
    resolve: {
      alias: {
        '@': resolve('src/main'),
        '@shared': resolve('../shared/src'),
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'dist-electron/preload',
      rollupOptions: {
        input: {
          // Main app preload
          index: resolve(__dirname, 'src/preload/index.ts'),
          // Profile picker preload
          'profile-picker': resolve(__dirname, 'src/preload/profile-picker.ts'),
          // Legal dialog preload
          'legal-dialog': resolve(__dirname, 'src/preload/legal-dialog.ts'),
          // Splash window preload
          splash: resolve(__dirname, 'src/preload/splash.ts'),
        },
      },
    },
  },
  renderer: {
    publicDir: resolve(__dirname, 'public'),
    build: {
      outDir: 'dist-electron/renderer',
      rollupOptions: {
        input: {
          // Main app window
          index: resolve(__dirname, 'src/renderer/index.html'),
          // Profile picker window (separate entry point)
          'profile-picker': resolve(__dirname, 'src/renderer/profile-picker/index.html'),
          // Legal dialog window (separate entry point)
          'legal-dialog': resolve(__dirname, 'src/renderer/legal-dialog/index.html'),
          // Splash window (separate entry point)
          splash: resolve(__dirname, 'src/renderer/splash/index.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': resolve('src/renderer'),
        '@shared': resolve('../shared/src'),
        // js-yaml is used by @shared/markdown/frontmatter.ts - resolve from shared's node_modules
        'js-yaml': resolve(__dirname, '../shared/node_modules/js-yaml'),
      },
    },
    plugins: [react()],
  },
});
