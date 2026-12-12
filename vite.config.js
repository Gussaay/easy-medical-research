import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';

// One id per build. The page carries it, and /version.json on the server says
// which build is live, so an open page can tell when a newer release is out.
function commitId() {
  try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'local'; }
}
const BUILD_ID = `${commitId()}-${Date.now().toString(36)}`;

const versionFile = () => ({
  name: 'era-version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({ build: BUILD_ID, builtAt: new Date().toISOString() }),
    });
  },
});

export default defineConfig({
  plugins: [react(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  build: { chunkSizeWarningLimit: 1200 },
});
