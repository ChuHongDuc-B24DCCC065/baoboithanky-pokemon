const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { randomUUID } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { getFirestore } = require('../../config/firebase');
const service = require('../../services/pokemonPartyService');
const PI = require('../../../public/js/engine/pokemon/pokemonInstance');
const { getEffectiveSpecies } = require('../../services/pokemonCatalogService');
const { getCatalogData } = require('../../services/pokemonMoveCatalogService');
const { createRewardCode } = require('../../services/adminService');

async function register(browser, base) {
  const p = await browser.newPage({ serviceWorkers: 'block' });
  p.setDefaultTimeout(10000);
  p.on('dialog', (d) => d.accept());
  p.on('pageerror', (e) => console.error('Browser:', e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') console.warn('Console:', m.text().slice(0, 160));
  });
  p.on('response', (r) => {
    if (r.status() >= 400) console.warn(r.status(), new URL(r.url()).pathname);
  });
  p.on('requestfailed', (r) => console.warn(r.failure().errorText, new URL(r.url()).pathname));
  p.on('websocket', (socket) =>
    socket.on('socketerror', (message) => console.error('Socket.IO:', message)),
  );
  const allowedScripts = new Set([
    'https://cdnjs.cloudflare.com/ajax/libs/jquery/3.1.1/jquery.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/async/2.6.2/async.min.js',
  ]);
  await p.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === base || allowedScripts.has(url.href) ? route.continue() : route.abort();
  });
  const name = 'qa' + randomUUID().replaceAll('-', '').slice(0, 10);
  const pass = randomUUID().slice(0, 14);
  await p.goto(base + '/register', { waitUntil: 'domcontentloaded' });
  await p.fill('#username', name);
  await p.fill('#password', pass);
  await p.fill('#confirm-password', pass);
  await p.click('#btn-register');
  await p.waitForURL('**/login**');
  async function login() {
    await p.fill('#username', name);
    await p.fill('#password', pass);
    await p.click('#btn-login');
    await p.waitForFunction(() => window._pokeGameInstance?.savedData?.userId);
  }
  await login();
  await p.waitForFunction(() => window._pokeGameInstance?.pokemonPartyService?.isReady);
  return { page: p, login };
}

module.exports = async function run(browser, base) {
  const { page: p } = await register(browser, base);
  const peer = await register(browser, base);
  const db = getFirestore();
  const species = await getEffectiveSpecies(db);
  const catalog = getCatalogData(species);
  PI.configureMoveCatalog(catalog.moves, catalog.learnsets, PI.MOVE_VERSION_GROUP);
  const uid = await p.evaluate(() => window._pokeGameInstance.savedData.userId);
  assert.ok(uid, 'Missing test UID');
  const party = service.getPartyDocumentRef(db, uid);
  const eco = db.collection('users').doc(uid).collection('gameState').doc('economy');
  const read = async (r) => (await r.get()).data();

  const code = 'QA' + Date.now();
  await createRewardCode(
    { code, gold: 500, items: { potion_standard: 5, running_shoes: 1, poke_ball: 5 } },
    db,
  );
  function pokemon(id, level, key) {
    const mon = new PI(
      species.find((s) => s.id === id),
      level,
    );
    mon.instanceId = 'ui_fixture_' + key;
    return mon.toJSON();
  }
  async function seedTeam(members) {
    await party.set({
      ...service.createInitialPartyData(),
      pokemon: members,
      activePokemonId: members[0].instanceId,
      starterChosen: true,
      migration: { status: 'completed', result: 'imported' },
    });
  }
  const mons = [pokemon('004', 16, 0), pokemon('007', 5, 1), pokemon('019', 5, 2)];
  mons[0].currentHp = 2;
  await seedTeam(mons);
  await eco.update({ balance: 100 });
  async function reload() {
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForFunction(
      () =>
        window._pokeGameInstance?.state === 'NORMAL' &&
        window._pokeGameInstance.pokemonPartyService?.party?.length &&
        window._pokeGameInstance.pokemonPartyService.isSynchronized,
    );
  }
  await reload();

  const passed = new Set();
  // Cases share a party and economy. Stop on failure instead of testing a corrupt fixture.
  async function test(name, fn) {
    assert.ok(!passed.has(name), 'Duplicate case: ' + name);
    try {
      await fn();
      passed.add(name);
      console.log('PASS', name);
    } catch (error) {
      const path = join(tmpdir(), 'poke-' + name + '-' + Date.now() + '.png');
      console.error('FAIL', name, 'after', passed.size, 'passes');
      await p
        .screenshot({ path, mask: [p.locator('input'), p.locator('#username')] })
        .then(() => console.error(path))
        .catch(() => {});
      throw error;
    }
  }
  async function check(fn) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (await fn()) return;
      await delay(150);
    }
    throw new Error('Expected game or Firestore state was not reached');
  }
  const open = (title) => p.click('[title="Mở ' + title + '"]');
  const btn = (name) => p.getByRole('button', { name, exact: true }).first().click();
  const close = async () => {
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => window._pokeGameInstance.state === 'NORMAL');
  };
  const online = () => p.evaluate(() => Object.keys(window._pokeGameInstance.onlinePlayers).length);

  // 2 multiplayer cases, with a second isolated account.
  await test('logout', async () => {
    await check(async () => (await online()) === 1);
    await peer.page.click('#btn-logout');
    await peer.page.waitForURL('**/login**');
    await check(async () => (await online()) === 0);
  });

  await test('disconnect', async () => {
    await peer.login();
    await check(async () => (await online()) === 1);
    await peer.page.close();
    await check(async () => (await online()) === 0);
  });

  // 5 economy and inventory cases.
  await test('reward', async () => {
    await open('Túi đồ');
    await p.fill('#rpg-reward-code', code);
    await btn('Nhận thưởng');
    await check(async () => {
      const e = await read(eco);
      return e.balance === 600 && e.items.running_shoes === 1;
    });
    await p.locator('#rpg-reward-code-status').filter({ hasText: 'Đã nhận' }).waitFor();
    await close();
  });
  await test('duplicate', async () => {
    await open('Túi đồ');
    await p.fill('#rpg-reward-code', code);
    await btn('Nhận thưởng');
    await p.locator('#rpg-reward-code-status').filter({ hasText: 'đã được ghi nhận' }).waitFor();
    const e = await read(eco);
    assert.equal(e.balance, 600);
    assert.equal(e.items.running_shoes, 1);
    await close();
  });
  await test('heal', async () => {
    await open('Túi đồ');
    await p.click('[data-item-id="potion_standard"]');
    await p.click('#rpg-btn-use-item');
    await check(async () => (await read(party)).pokemon[0].currentHp > 2);
    await close();
  });
  await test('sell', async () => {
    await open('Cửa hàng');
    await p.locator('.rpg-shop-tab').last().click();
    await p.locator('.rpg-shop-sell:enabled').filter({ hasText: 'Bán' }).last().click();
    await check(async () => (await read(eco)).balance > 600);
    await close();
  });
  await test('equip', async () => {
    await open('Trang bị');
    await p.click('[data-slot="shoes"]');
    await btn('Trang Bị');
    await check(async () => (await read(eco)).equipment.shoes === 'running_shoes');
    await p.click('#rpg-btn-unequip');
    await check(async () => (await read(eco)).equipment.shoes === null);
    await close();
  });

  // 4 party and Pokédex cases.
  await test('box', async () => {
    await open('Pokémon');
    await p.click('[data-open-pokemon-box]');
    await p.getByText('Gửi', { exact: true }).last().click();
    const box = party.parent.doc('pokemonBox');
    await check(async () => (await read(party)).pokemon.length === 2);
    assert.equal((await read(box)).pokemon[0].instanceId, mons[2].instanceId);
    await p.getByRole('button', { name: /^Rút / }).first().click();
    await check(async () => (await read(party)).pokemon.length === 3);
    assert.equal((await read(box)).pokemon.length, 0);
    assert.equal((await read(party)).pokemon[2].instanceId, mons[2].instanceId);
    await p.click('[data-box-back]');
    await close();
  });
  await test('release', async () => {
    await open('Pokémon');
    await p.click('[data-pokemon-release-index="2"]');
    await check(async () => (await read(party)).pokemon.length === 2);
    assert.deepEqual(
      (await read(party)).pokemon.map((m) => m.instanceId),
      mons.slice(0, 2).map((m) => m.instanceId),
    );
    await close();
  });
  await test('evolve', async () => {
    await open('Pokémon');
    await p.click('[data-pokemon-status-index="0"]');
    await p.getByRole('button', { name: /Tiến hóa thành/ }).click();
    await check(async () => (await read(party)).pokemon[0].speciesId === '005');
    await close();
  });
  await test('switchParty', async () => {
    await open('Pokémon');
    await p.click('[data-party-index="1"]');
    await check(async () => (await read(party)).activePokemonId === mons[1].instanceId);
    await p.click('[data-party-index="0"]');
    await check(async () => (await read(party)).activePokemonId === mons[0].instanceId);
    await p.click('.rpg-pokedex-open-btn');
    await p.waitForSelector('#rpg-pokedex-modal .entry');
    await p.locator('#rpg-pokedex-modal .entry').first().click();
    await p.waitForSelector('#rpg-pokedex-modal .detail');
    await reload();
    assert.deepEqual(
      await p.evaluate(() => window._pokeGameInstance.pokemonPartyService.party.map((m) => m.speciesId)),
      ['005', '007'],
    );
  });
  // 5 battle cases. Fixture the encounter only. The game still processes Space and every battle action.
  async function encounter(speciesId, level) {
    await p.waitForFunction(
      (id) => window._pokeGameInstance.overworldPokemon?.some((m) => m.speciesId === id),
      speciesId,
    );
    await p.evaluate(
      ({ speciesId, level }) => {
        const game = window._pokeGameInstance;
        const wild = game.overworldPokemon.find((m) => m.speciesId === speciesId);
        wild.level = level;
        Object.assign(game.player.position, { x: wild.x - 1, y: wild.y, facing: 'right' });
      },
      { speciesId, level },
    );
    await p.keyboard.press('Space');
    await p.waitForSelector('#rpg-btn-run');
  }
  async function fight(result, move) {
    for (let turn = 0; turn < 7; turn++) {
      await p.waitForSelector('.btn-finish, .rpg-move-action:enabled');
      if (await p.locator('.btn-finish').count()) break;
      await move.click();
    }
    await p.waitForSelector('.btn-finish');
    assert.equal(await p.evaluate(() => window._pokeGameInstance.miniBattleUI.pendingResult), result);
    await p.click('.btn-finish');
    await p.waitForFunction(() => window._pokeGameInstance.state === 'NORMAL');
  }
  await test('battleHeal', async () => {
    const data = await read(party);
    data.pokemon[0].currentHp = 3;
    await party.set({ ...data, revision: data.revision + 1 });
    await reload();
    await encounter('010', 1);
    await p.click('#rpg-btn-toggle-bag');
    await p.click('.rpg-battle-bag-use-btn[data-item-id="potion_standard"]');

    await p.waitForSelector('#rpg-btn-switch:enabled');
    await p.waitForFunction(() => window._pokeGameInstance.pokemonPartyService.party[0].currentHp > 3);
  });
  await test('battleSwitch', async () => {
    await p.click('#rpg-btn-switch');
    const reserve = p.locator('[data-battle-switch]').first();
    const targetId = await reserve.getAttribute('data-battle-switch');
    await reserve.click();
    await p.waitForFunction(
      (id) => window._pokeGameInstance.miniBattleUI._participantPokemon?.instanceId === id,
      targetId,
    );
    await p.waitForSelector('#rpg-btn-run:enabled');
  });
  await test('escape', async () => {
    await p.click('#rpg-btn-run');
    await p.waitForFunction(() => window._pokeGameInstance.state === 'NORMAL');
  });
  await test('win', async () => {
    const beforeFight = (await read(eco)).balance;
    await encounter('010', 1);
    await fight('WIN', p.locator('.rpg-move-action:enabled').first());
    assert.ok((await read(eco)).balance > beforeFight, 'Missing battle reward');
  });

  await test('defeat', async () => {
    const lead = pokemon('010', 1, 'defeat');
    lead.currentHp = 1;
    await seedTeam([lead]);
    await reload();
    await encounter('019', 3);
    await fight('LOSE', p.locator('.rpg-move-action:enabled').last());
    const saved = (await read(party)).pokemon[0];
    assert.ok(saved.faintedAt > 0);
    assert.equal(saved.currentHp, 0);
  });
  // Two more cases use a separate Eevee fixture for stone evolution and cancelled release.
  const eevee = pokemon('133', 16, 'eevee');
  await seedTeam([eevee, pokemon('007', 5, 'reserve'), pokemon('019', 5, 'cancel')]);
  await eco.update({ 'items.fire_stone': 1 });
  await reload();
  await test('stone', async () => {
    await open('Túi đồ');
    await p.click('[data-cat="other"]');
    await p.click('[data-item-id="fire_stone"]');
    await p.selectOption('select[aria-label*="Đá Lửa"]', eevee.instanceId);
    await p.getByRole('button', { name: /Dùng 1 Đá Lửa/i }).click();
    await check(async () => (await read(party)).pokemon[0].speciesId === '136');
    assert.equal((await read(eco)).items.fire_stone || 0, 0);
    await reload();
    assert.equal(
      await p.evaluate(() => window._pokeGameInstance.pokemonPartyService.party[0].speciesId),
      '136',
    );
  });
  await test('releaseCancel', async () => {
    await open('Pokémon');
    p.removeAllListeners('dialog');
    const cancelled = p.waitForEvent('dialog');
    p.once('dialog', (d) => d.dismiss());
    await p.click('[data-pokemon-release-index="2"]');
    assert.equal((await cancelled).type(), 'confirm');
    await p.waitForSelector('[data-party-index="2"]');
    await p.waitForFunction(
      () => Object.keys(window._pokeGameInstance.pokedexProgressService._pendingMap).length === 0,
    );
    assert.deepEqual(
      (await read(party)).pokemon.map((mon) => mon.instanceId),
      [eevee.instanceId, 'ui_fixture_reserve', 'ui_fixture_cancel'],
    );
    assert.equal(await p.locator('[data-party-index]').count(), 3);
  });
  assert.equal(passed.size, 18);
  console.log('PASS 18/18');
};
