// node Tools/smoke.mjs : start the servers on random ports in a temp folder, walk the main flow, stop.
import { startTestApp } from '../tests/helpers.mjs';
import { runSmoke } from '../tests/smoke-flow.mjs';

const t = await startTestApp({ quiet: true });
let code = 0;
try {
  await runSmoke(t, (msg) => console.log(`ok  ${msg}`));
  console.log('smoke: all steps passed');
} catch (e) {
  code = 1;
  console.error('smoke: FAILED', e?.stack || e);
} finally {
  await t.close();
}
process.exit(code);
