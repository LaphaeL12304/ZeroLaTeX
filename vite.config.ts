// The editor: index.html → src/main.ts. The dictionary review tool has its own config (pipeline/review/).
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    // The licenses of everything bundled (MathLive's MIT notice must travel with its code), served beside the
    // page and linked from the footer. A .txt name so browsers show it rather than download it.
    license: { fileName: 'licenses.txt' },
  },
});
