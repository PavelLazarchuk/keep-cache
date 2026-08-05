import { defineConfig } from 'tsup';

export default defineConfig({
    entry: ['src/index.ts', 'src/lru.ts', 'src/lfu.ts'],
    format: ['esm', 'cjs'],
    target: 'es2021',
    dts: true,
    clean: true,
    treeshake: true,
});
