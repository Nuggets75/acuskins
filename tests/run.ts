import { libTests } from './lib.test';
import { bakeTests } from './bake.test';

let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
};

const suites: Record<string, (c: typeof check) => Promise<void>> = { lib: libTests, bake: bakeTests };
const only = process.argv[2];
for (const [name, fn] of Object.entries(suites)) {
  if (only && only !== name) continue;
  console.log(`== ${name}`);
  await fn(check);
}
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('all passed');
