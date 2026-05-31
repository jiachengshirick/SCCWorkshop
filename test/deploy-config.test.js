import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const caddyfile = readFileSync(new URL('../deploy/Caddyfile', import.meta.url), 'utf8');
const setupScript = readFileSync(new URL('../deploy/setup.sh', import.meta.url), 'utf8');

test('deploy supports an explicit Caddy TLS hostname list', () => {
  assert.match(caddyfile, /__CADDY_DOMAINS__\s*\{/);
  assert.match(setupScript, /CADDY_DOMAINS="\$\{CADDY_DOMAINS:-\$DOMAIN\}"/);
  assert.match(setupScript, /s#__CADDY_DOMAINS__#\$CADDY_DOMAINS#g/);
});
