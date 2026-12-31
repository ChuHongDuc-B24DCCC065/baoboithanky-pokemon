const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { fork } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { createInterface } = require('node:readline');
const { chromium } = require('playwright');

const project = 'demo-poke-engine';
const port = Number(process.env.POKE_TEST_PORT || 3000);
assert(Number.isInteger(port) && port > 0 && port < 65536);
const base = 'http://127.0.0.1:' + port;

async function verifyEmulators() {
  const endpoints = { auth: '127.0.0.1:9099', firestore: '127.0.0.1:8080' };
  assert.equal(
    process.env.GCLOUD_PROJECT,
    project,
    'Run npm run test:playwright with the local demo project',
  );
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, endpoints.auth);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, endpoints.firestore);
  const hub = process.env.FIREBASE_EMULATOR_HUB;
  assert.match(hub || '', /^(localhost|127\.0\.0\.1):\d+$/);
  const response = await fetch('http://' + hub + '/emulators', { redirect: 'error' });
  assert.equal(response.status, 200);
  const services = await response.json();
  for (const [name, address] of Object.entries(endpoints)) {
    assert.ok(services[name], name + ' emulator missing from local hub');
    assert.equal(services[name].host + ':' + services[name].port, address);
  }
  const config = await fetch(
    'http://' + endpoints.auth + '/emulator/v1/projects/' + project + '/config',
    { redirect: 'error' },
  );
  assert.equal(config.status, 200);
}

async function main() {
  await verifyEmulators();
  // Chỉ bật các luồng mở rộng sau khi đã xác minh đúng Emulator demo. Lệnh kiểm thử thông thường vẫn dùng 18 ca gốc.
  if(process.argv.includes('--world')){
    process.env.POKE_WORLD_UI='1';
    process.env.POKE_ALL_PORTALS='1';
  }
  Object.assign(process.env, {
    FIREBASE_ENV: 'emulator',
    FIREBASE_PROJECT_ID: project,
    PORT: String(port),
    ALLOWED_ORIGINS: base,
    NODE_ENV: 'test',
    CSRF_SECRET: randomBytes(32).toString('hex'),
    IDEMPOTENCY_SECRET: randomBytes(32).toString('hex'),
  });
  if(process.argv.includes('--wild')){
    process.env.WILD_SHARED='1';
    await require('./wild.cjs').seed();
  }
  // Không dùng danh sách mời thật trong các suite demo.
  delete process.env.BETA_USERS;
  const beta=process.argv.includes('--beta');
  if(beta){
    process.env.RENDER='true';
    process.env.BETA_USERS=JSON.stringify({
      qaone:randomBytes(24).toString('hex'),qatwo:randomBytes(24).toString('hex'),qareturn:null
    });
  }
  const server = fork(process.argv.includes('--wild')?'server/tests/playwright/wild-server.cjs':'app.js', [], { stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
  const stopped = new Promise((resolve) => server.once('close', resolve));
  let browser;
  try {
    // Wait for our own listener before allowing registration or fixture writes.
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out starting app.js')), 15000);
      const lines = createInterface({ input: server.stdout });
      server.once('error', reject);
      server.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error('app.js exited with ' + code));
      });
      lines.on('line', (line) => {
        console.log(line);
        if (line === 'Server listening on :' + port) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    const login = await fetch(base + '/login', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    assert.equal(login.status, 200);
    const channel =
      process.env.POKE_BROWSER_CHANNEL || (existsSync(chromium.executablePath()) ? undefined : 'chrome');
    browser = await chromium.launch({ channel });
    await require(beta?'./beta.cjs':process.argv.includes('--growth')?'./growth.cjs':'./flows.cjs')(browser, base);
  } finally {
    try {
      await browser?.close();
    } finally {
      if (server.exitCode === null && !server.signalCode) server.kill();
      await stopped;
      await require('../../config/firebase').cleanupFirebase();
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
