/** GLB を Khronos の検査器にかける。誤りがあれば止まる。node tools/validate.ts FILE.glb */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

interface Report { issues: { numErrors: number; numWarnings: number; numInfos: number; messages: { code: string; message: string; pointer: string; severity: number }[] }; info: { animationCount: number; totalTriangleCount: number } }
const validator = createRequire(import.meta.url)('gltf-validator') as { validateBytes(b: Uint8Array, o: object): Promise<Report> };
const r = await validator.validateBytes(new Uint8Array(readFileSync(process.argv[2])), { maxIssues: 2000 });
const kinds = new Map<string, { n: number; sample: string; severity: number }>();
for (const m of r.issues.messages) kinds.set(m.code, { n: (kinds.get(m.code)?.n ?? 0) + 1, sample: `${m.message} ${m.pointer}`, severity: m.severity });
console.log(`GLB の検査: 誤り ${r.issues.numErrors} 警告 ${r.issues.numWarnings} 情報 ${r.issues.numInfos} ／ 動き ${r.info.animationCount} 三角形 ${r.info.totalTriangleCount}`);
for (const [k, v] of kinds) console.log(`  ${['誤り', '警告', '情報', '助言'][v.severity]} ${k} ×${v.n} 例: ${v.sample.slice(0, 160)}`);
process.exit(r.issues.numErrors ? 1 : 0);
