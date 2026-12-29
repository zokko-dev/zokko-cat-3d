import { mergeConfig } from 'vite';
import base from '../vite.config.ts';

/** 動きの確認台（5292）。ほかの開発サーバーと同時に動かせるよう、まとめた依存の置き場を分ける */
export default mergeConfig(base, { root: new URL('..', import.meta.url).pathname, cacheDir: 'node_modules/.vite-motion' });
