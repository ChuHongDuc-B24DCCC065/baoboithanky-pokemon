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
    if (m.text().startsWith('Quest update failed')) console.warn(m.text());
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
  if(process.argv.includes('--training')){
    const {page}=await register(browser,base);
    const uid=await page.evaluate(()=>window._pokeGameInstance.savedData.userId);
    const db=getFirestore(),species=await getEffectiveSpecies();
    const catalog=getCatalogData(species);
    PI.configureMoveCatalog(catalog.moves,catalog.learnsets,PI.MOVE_VERSION_GROUP);
    const mon=new PI(species[8],90).toJSON();
    await service.getPartyDocumentRef(db,uid).set({...service.createInitialPartyData(),revision:1,starterChosen:true,
      activePokemonId:mon.instanceId,pokemon:[mon],migration:{status:'completed',result:'imported'}});
    await page.reload();
    const open=async()=>{
      await page.waitForFunction(()=>window._pokeGameInstance?.pokemonPartyService?.isReady);
      await page.locator('#load_layer').waitFor({state:'hidden'});
      await page.click('[data-modal-target=training]');
    };
    try{
      await open();
      const click=name=>page.getByRole('button',{name,exact:true}).click();
      await click('Bắt đầu luyện tập');
      await click('Đánh thường');
      await page.locator('#training .rpg-modal-body:not([inert])').waitFor();
      await page.reload();
      await open();
      await page.getByText(/Đối thủ [12]\/5/).waitFor();
      for(let n=0;n<35;n++){
        await page.locator('#training .rpg-modal-body:not([inert])').waitFor();
        if(await page.getByText('Hoàn thành đợt',{exact:true}).count())break;
        await click('Đánh thường');
      }
      await page.getByText('Hoàn thành đợt',{exact:true}).waitFor();
      await page.screenshot({path:join(tmpdir(),'poke-training.png')});
      await click('Rời sân');
      await page.getByText(/Đợt 2 ·/).waitFor();
      console.log('PASS training UI random opponents, F5, wave, exit');
      const state=db.collection('users').doc(uid).collection('gameState');
      await state.doc('character').update({level:60,exp:0});
      await state.doc('quests').set({done:{story05:1,story15:1,story25:1,story40:1,story60:1}},{merge:true});
      const clears={};
      for(let i=0;i<5;i++)for(let j=0;j<4;j++)clears[i+'_'+j]=true;
      await state.doc('farmProgress').set({clears},{merge:true});
      await page.reload();
      await open();
      await page.locator('#training summary').click();
      for(let i=0;i<5;i++){
        await page.selectOption('#training select',String(i));
        assert.equal(await page.locator('#training details button:enabled').count(),5);
      }
      await page.selectOption('#training select','0');
      await page.locator('#training details button').first().click();
      await click('Xác nhận vào');
      await click('↑');
      await page.locator('#training .rpg-modal-body:not([inert])').waitFor();
      await page.reload();
      await open();
      await click('↑');
      await page.getByRole('button',{name:/Giao chiến ·/}).click();
      await click('Đánh thường');
      await page.getByText(/1\/5 thường/).waitFor();
      await page.screenshot({path:join(tmpdir(),'poke-dungeon.png')});
      await click('Rời bí cảnh');
      await page.locator('#training summary').filter({hasText:'Bí cảnh cá nhân'}).waitFor();
      assert.equal((await state.doc('farmProgress').get()).get('freeUsed'),1);
      console.log('PASS 25 unlocks, solo movement, F5, kill, reward and exit');
      // Tách kiểm thử hiển thị khỏi giới hạn vé. Chỉ đặt lại bộ đếm trong tài khoản QA.
      for(let map=0;map<5;map++){
        await state.doc('farmProgress').update({freeUsed:0});
        await page.reload();
        await open();
        for(let difficulty=0;difficulty<5;difficulty++){
          await page.locator('#training summary').click();
          await page.selectOption('#training select',String(map));
          await page.locator('#training details button').nth(difficulty).click();
          await click('Xác nhận vào');
          await page.getByText(/◆ Bạn/).waitFor();
          const current=(await state.doc('activeBattle').get()).data();
          assert.deepEqual([current.id,current.difficulty],[map,difficulty]);
          assert.equal(current.expiresAt-current.startedAt,(10+5*difficulty)*60000);
          assert.equal(await page.locator('#training #rpg-btn-throw-ball').count(),0);
          await click('Rời bí cảnh');
          await page.locator('#training summary').filter({hasText:'Bí cảnh cá nhân'}).waitFor();
        }
        assert.equal((await state.doc('farmProgress').get()).get('freeUsed'),5);
      }
      console.log('PASS 25 UI entries, data and duration');
    }catch(e){
      console.error(await page.locator('#training').allTextContents().then(a=>a.join('').slice(-280)));
      await page.screenshot({path:join(tmpdir(),'poke-training-error.png')});
      throw e;
    }
    return;
  }
  if(process.argv.includes('--journey'))return require('./journey.cjs')(browser,base,register);
  if(process.argv.includes('--admin'))return require('./admin.cjs')(browser,base,register);
  if(process.argv.includes('--wild')) return require('./wild.cjs')(browser,base,register);
  const { page: p } = await register(browser, base);
  const peer = await register(browser, base);
  const db = getFirestore();
  // Chạy sau test_world_publish_emulator.js trong cùng phiên Emulator, với server mới.
  if (process.argv.includes('--position')) {
    async function walk(page,key,x,y) {
      await page.keyboard.down(key);
      try {
        await page.waitForFunction(([x,y]) => {
          const player = window._pokeGameInstance.player;
          return player.walkInProgress && player.position.x === x && player.position.y === y;
        },[x,y]);
      } finally { await page.keyboard.up(key); }
      await page.waitForFunction(() => !window._pokeGameInstance.player.walkInProgress);
    }
    for (const page of [p,peer.page]) {
      await walk(page,'ArrowUp',1,0);
      await walk(page,'ArrowRight',2,0);
      await page.keyboard.press('Space');
      await page.waitForFunction(() => {
        const g=window._pokeGameInstance;
        return g.state==='NORMAL' && g.savedData.map==='map_qa';
      });
    }
    await walk(peer.page,'ArrowRight',2,1);
    const seePeer=()=>p.waitForFunction(()=>{
      const players=Object.values(window._pokeGameInstance.onlinePlayers);
      return players.length===1 && players[0].position.x===2 && players[0].position.y===1;
    });
    await seePeer();
    const uid=await peer.page.evaluate(()=>window._pokeGameInstance.savedData.userId);
    await peer.page.click('#btn-logout');
    await peer.page.click('#game-dialog [value="accept"]');
    await peer.page.waitForURL('**/login**');
    const expected={map:'map_qa',x:2,y:1,facing:'right'};
    assert.deepEqual((await db.doc('users/'+uid).get()).get('position'),expected);
    await peer.login();
    await peer.page.waitForFunction(()=>window._pokeGameInstance?.player?.$el);
    assert.deepEqual(await peer.page.evaluate(()=>{
      const g=window._pokeGameInstance;
      const {x,y,facing}=g.player.position;
      return {map:g.savedData.map,x,y,facing};
    }),expected);
    await seePeer();
    console.log('PASS POS-01 cold boot, two players, logout, login and peer restore');
    return;
  }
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
  const mons = [pokemon('004', 30, 0), pokemon('007', 5, 1), pokemon('019', 5, 2)];
  mons[0].currentHp = 2;
  await seedTeam(mons);
  await eco.update({ balance: 100 });
  async function reload() {
    // Let outstanding Pokédex transactions finish before destroying this document.
    await p.evaluate(async () => {
      await window._pokeGameInstance.pokedexProgressService?._mergeQueue;
    });
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForFunction(
      () =>
        window._pokeGameInstance?.state === 'NORMAL' &&
        window._pokeGameInstance.pokemonPartyService?.party?.length &&
        window._pokeGameInstance.pokemonPartyService.isSynchronized,
    );
  }
  await reload();

  if (process.env.POKE_PROFILE_WORLD === '1') {
    const requests = [];
    const record = (r) => requests.push(new URL(r.url()).pathname);
    p.on('request', record);
    const profile = await p.evaluate(async (duration) => {
      const game = window._pokeGameInstance;
      const frames = [];
      let last = performance.now();
      const start = last;
      const player = game.player;
      const startX = player.position.x;
      let steps = 0;
      const original = game.onPlayerStep;
      game.onPlayerStep = function (direction) {
        steps++;
        original.call(this, direction);
        if (performance.now() - start < duration || player.position.x !== startX) {
          player.walk(player.position.x === startX ? 'right' : 'left');
        }
      };
      player.walk('right');
      await new Promise((resolve) => {
        function sample(now) {
          if (now > last) frames.push(now - last);
          last = now;
          if (now - start < duration || player.walkInProgress) requestAnimationFrame(sample);
          else resolve();
        }
        requestAnimationFrame(sample);
      });
      game.onPlayerStep = original;
      // Sắp thời gian khung hình từ ngắn tới dài. p95 là mốc mà khoảng 95% khung hình có thời gian không vượt quá nó.
      frames.sort((a, b) => a - b);
      const preparationMs = {};
      for (const id of Object.keys(game.worldRegistry.maps)) {
        const before = performance.now();
        await game.prepareMap(id);
        preparationMs[id] = Math.round(performance.now() - before);
      }
      return { frames: frames.length, steps, medianFPS: 1000 / frames[Math.floor(frames.length / 2)],
        p95: frames[Math.floor(frames.length * .95)], preparationMs };
    }, Number(process.env.POKE_PROFILE_MS || 3000));
    p.off('request', record);
    console.log('World profile', profile, requests.length, requests.filter(r => r.startsWith('/api/')));
    assert(profile.steps >= Math.floor(Number(process.env.POKE_PROFILE_MS || 3000) / 285));
    assert(profile.medianFPS >= 58 && profile.p95 <= 20);
    // Passive recovery during profiling can fill the lead's HP before the potion case.
    await seedTeam(mons);
    await reload();
  }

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
  async function captureUI(name) {
    const dir = process.env.POKE_UI_DIR;
    if (!dir) return;
    await p.locator('#load_layer').waitFor({state:'hidden'});
    await p.locator('.rpg-toast.show').first().waitFor({state:'hidden'});
    for (const [width,height] of [[1280,720],[390,844],[844,390],[1024,768]]) {
      await p.setViewportSize({width,height});
      await delay(220);
      await p.screenshot({path:join(dir,name+'-'+width+'.png'),animations:'disabled'});
      const overflow=await p.evaluate(()=>[...document.querySelectorAll('button,.rpg-modal-body,.rpg-modal-container,dialog[open]')]
        .filter(el=>el.offsetWidth && el.scrollWidth>el.clientWidth+2).map(el=>el.className));
      assert.deepEqual(overflow, [], name + ' overflow @' + width);
      if (name === 'hud') {
        const map = await p.locator('#level').boundingBox();
        for (const selector of ['.rpg-sidebar', '#rpg-bottom-toolbar']) {
          const bar = await p.locator(selector).boundingBox();
          assert(bar.x + bar.width <= map.x || map.x + map.width <= bar.x ||
            bar.y + bar.height <= map.y || map.y + map.height <= bar.y, selector + ' overlaps map @' + width);
        }
      }
    }
    await p.setViewportSize({width:1280,height:720});
  }
  await captureUI('hud');

  if (process.env.POKE_WORLD_UI === '1') try {
    await check(async () => (await online()) === 1);
    await p.keyboard.press('j');
    await btn('Hằng ngày');
    assert.equal(await p.locator('article.rpg-map-info-card').count(),5);
    await btn('Cốt truyện');
    await btn('Nhận nhiệm vụ');
    await btn('Ghim');
    await p.locator('.quest-tracker').filter({hasText:'Bức thư lúc bình minh'}).waitFor();
    await close();
    await p.waitForSelector('.mini-terrain span[title="Bạn"]');
    for(const width of [390,1024,1280]){
      await p.setViewportSize({width,height:720});
      // Hai hình chữ nhật chỉ chồng nhau khi phần chiếu của chúng giao nhau trên cả trục ngang và trục dọc.
      const overlap=await p.evaluate(()=>{
        const [a,b]=['.rpg-status-panel','.world-mini'].map(s=>document.querySelector(s).getBoundingClientRect());
        return a.left<b.right && b.left<a.right && a.top<b.bottom && b.top<a.bottom;
      });
      assert.equal(overlap,false,'Status overlaps minimap at '+width);
    }
    await open('Bản đồ');
    assert.equal(await p.locator('.atlas-grid button').count(),16);
    assert.equal(await p.locator('.atlas-grid polyline').count(),19);
    await p.locator('.atlas-grid button').filter({hasText:'Thung Lũng Gió'}).click();
    await p.locator('.atlas-grid + p').filter({hasText:'Thung Lũng Gió'}).waitFor();
    const travel = p.getByRole('button',{name:'Dịch chuyển đến Thung Lũng Gió'});
    await travel.waitFor();
    await p.screenshot({path:join(tmpdir(),'poke-world-ui.png'),mask:[p.locator('#username')]});
    await p.locator('.atlas-grid button[aria-current="true"]').click();
    assert.equal(await p.getByRole('button',{name:/^Dịch chuyển đến /}).count(),0);
    await close();
    await p.locator('.world-mini summary').click();
    assert.equal(await p.locator('.mini-terrain').isVisible(),false);
    await p.locator('.world-mini summary').click();
    const step = async (key, x, y) => {
      await p.keyboard.down(key);
      try {
        await p.waitForFunction(([x,y]) => {
          const player = window._pokeGameInstance.player;
          return player.walkInProgress && player.position.x === x && player.position.y === y;
        }, [x,y]);
      } finally {
        await p.keyboard.up(key);
      }
      await p.waitForFunction(() => !window._pokeGameInstance.player.walkInProgress);
      await peer.page.waitForFunction(([x,y]) => {
        const other = Object.values(window._pokeGameInstance.onlinePlayers)[0];
        return other?.position.x === x && other.position.y === y;
      }, [x,y]);
    };
    await step('ArrowRight',2,1);
    const otherSocket = await peer.page.evaluate(() => window._pokeGameInstance.socket.id);
    const saves = await p.evaluate(async other => {
      const game = window._pokeGameInstance;
      const csrf = decodeURIComponent(document.cookie.match(/(?:^|;\s*)poke\.csrf=([^;]+)/)[1]);
      async function save(id,x) {
        const response = await fetch('/api/auth/position',{
          method:'POST', headers:{'content-type':'application/json','x-csrf-token':csrf,'x-socket-id':id},
          body:JSON.stringify({map:game.savedData.map,x,y:1,facing:'right'})
        });
        return response.status;
      }
      return [await save(game.socket.id,1),await save(other,2),await save(game.socket.id,2)];
    },otherSocket);
    assert.deepEqual(saves,[409,409,200]);
    await step('ArrowUp',2,0);
    await p.evaluate(() => {
      const socket = window._pokeGameInstance.socket;
      // Ngắt transport để Socket.IO tự nối lại như khi mất mạng.
      socket.io.engine.close();
    });
    await p.waitForFunction(() => {
      const game = window._pokeGameInstance;
      return game.socket.connected && !game.awaitingPosition && Object.keys(game.onlinePlayers).length === 1 &&
        game.player.position.x === 2 && game.player.position.y === 0;
    });
    await peer.page.waitForFunction(() => {
      const peers = Object.values(window._pokeGameInstance.onlinePlayers);
      return peers.length === 1 && peers[0].position.x === 2 && peers[0].position.y === 0;
    });
    await check(async () => (await db.doc('users/'+uid).get()).get('position.y') === 0);
    await step('ArrowDown',2,1);
    await p.keyboard.down('ArrowRight');
    await p.waitForFunction(()=>window._pokeGameInstance.player.position.facing==='right');
    await p.keyboard.up('ArrowRight');
    console.log('PASS position binding, reconnect before save and durable checkpoint');
    await p.keyboard.press('Space');
    await p.waitForFunction(()=>window._pokeGameInstance.state==='DIALOGUE');
    for(let i=0;i<3;i++)await p.keyboard.press('Space');
    await p.waitForFunction(()=>window._pokeGameInstance.quests.data.done.story01===1);
    await open('Nhiệm vụ');
    await btn('Gửi quà vào thư');
    await check(async()=> (await db.doc('users/'+uid+'/mailbox/quest:story01').get()).exists);
    await close();
    console.log('PASS daily 5, journal, pin, NPC, quest mail');
    await p.keyboard.down('ArrowRight');
    await delay(350);
    await p.keyboard.up('ArrowRight');
    assert.equal(await p.evaluate(() => window._pokeGameInstance.player.position.x),2);
    await step('ArrowUp',2,0);
    for (let x=3;x<=7;x++) await step('ArrowRight',x,0);
    await step('ArrowDown',7,1);
    const enter = async (map) => {
      const start = Date.now();
      await p.keyboard.press('Space');
      await p.waitForFunction(id => {
        const g = window._pokeGameInstance;
        return g.savedData.map === id && g.state === 'NORMAL';
      },map);
      console.log('PASS transition',map,Date.now()-start,'ms');
    };
    await enter('forest_route');
    await p.locator('.world-mini summary').filter({hasText:'Đồng Cỏ Xanh'}).waitFor();
    await check(async () => (await online()) === 0);
    await p.keyboard.down('ArrowLeft');
    await p.waitForFunction(() => window._pokeGameInstance.player.position.x === 0);
    await p.keyboard.up('ArrowLeft');
    await p.waitForFunction(() => !window._pokeGameInstance.player.walkInProgress);
    await enter('test');
    await check(async () => (await online()) === 1);
    await reload();
    assert.deepEqual(await p.evaluate(() => {
      const { x,y } = window._pokeGameInstance.player.position;
      return [x,y];
    }),[25,28]);
  } catch(error) {
    await p.screenshot({path:join(tmpdir(),'poke-world-failure.png'),mask:[p.locator('input'),p.locator('#username')]});
    throw error;
  }

  // 2 multiplayer cases, with a second isolated account.
  await test('logout', async () => {
    await check(async () => (await online()) === 1);
    await peer.page.click('#btn-logout');
    await peer.page.click('#game-dialog [value="accept"]');
    await peer.page.waitForURL('**/login**');
    await check(async () => (await online()) === 0);
  });

  await test('disconnect', async () => {
    await peer.login();
    await check(async () => (await online()) === 1);
    await peer.page.close();
    await check(async () => (await online()) === 0);
  });
  if(process.env.POKE_WORLD_UI==='1'){
    const admin=await register(browser,base);
    const page=admin.page;
    try{
      const adminUid=await page.evaluate(()=>window._pokeGameInstance.savedData.userId);
      await page.click('#btn-logout');
      await page.click('#game-dialog [value="accept"]');
      await page.waitForURL('**/login**');
      await require('../../config/firebase').getAuth().setCustomUserClaims(adminUid,{admin:true});
      await admin.login();
      await page.goto(base+'/admin',{waitUntil:'domcontentloaded'});
      await page.click('[data-tab="maps"]');
      await page.waitForSelector('.map-grid i');
      await page.selectOption('#world-tool','1');
      await page.click('.map-grid [data-i="53"]');
      assert.ok(await page.locator('.map-grid [data-i="53"].blocked').count());
      await page.click('#world-editor [data-action="undo"]');
      assert.equal(await page.locator('.map-grid [data-i="53"].blocked').count(),0);
      await page.click('#world-editor [data-action="validate"]');
      await page.getByText('Bản đồ hợp lệ',{exact:true}).waitFor();
      await page.click('#world-editor [data-action="draft"]');
      await page.getByText('Đã lưu nháp',{exact:true}).waitFor();
      console.log('PASS map editor paint, undo, validate, draft');
      await page.click('[data-tab="settings"]');
      await page.waitForSelector('.settings-grid input');
      // 14 nhóm gốc vẫn còn đủ, mỗi nhóm nay có thể chứa nhiều thông số.
      const fields=await page.locator('.settings-grid input').evaluateAll(nodes=>nodes.map(n=>n.name));
      const groups=await page.locator('.settings-grid strong').allTextContents();
      assert.equal(new Set(groups).size,14);
      const expected=['title','roster','rare','special','legendary','ultraRare','spawnSeconds','commonLifetime','catchPercent','grace',
        'itemStack','purchaseLimit','pins','mailPage','campaignBatch','rolePage','auditPage',
        'ticketBuy','ticketUse'];
      for(const prefix of ['boss','elite'])for(const suffix of ['sleep','confusion','residual','debuff','grace'])
        expected.push(prefix+suffix);
      for(let i=0;i<4;i++)expected.push('trainingXp'+i,'trainingGold'+i);
      for(let i=0;i<5;i++){
        expected.push('ether'+i,'elixir'+i);
        for(const stat of ['Level','Story','Xp','Char','Gold','Loot'])expected.push('dungeon'+stat+i);
      }
      assert.deepEqual(fields.sort(),expected.sort());
      for(const [key,rate] of Object.entries({rare:'10',special:'2',legendary:'0.5',ultraRare:'0.1'}))
        assert.equal(await page.inputValue('.settings-grid [name="'+key+'"]'),rate);
      await page.fill('.settings-grid [name="legendary"]','0.75');
      const stack=page.locator('.settings-grid [name="itemStack"]');
      assert.equal(await stack.inputValue(),'99999');
      await stack.fill('1234');
      await page.fill('.settings-grid [name="pins"]','4');
      await page.click('#settings-workspace [data-act="publish"]');
      await page.click('.admin-confirm [value="yes"]');
      await page.getByText('Đang áp dụng v1',{exact:true}).waitFor();
      assert.equal(await page.inputValue('.settings-grid [name="legendary"]'),'0.75');
      assert.equal(await page.evaluate(async()=> (await (await fetch('/api/economy/limits')).json()).data.itemStack),1234);
      await page.selectOption('#settings-workspace select','0');
      await page.click('#settings-workspace [data-act="restore"]');
      await page.click('.admin-confirm [value="yes"]');
      await page.getByText('Đang áp dụng v2',{exact:true}).waitFor();
      assert.equal(await page.inputValue('.settings-grid [name="pins"]'),'3');
      assert.equal(await page.inputValue('.settings-grid [name="legendary"]'),'0.5');
      assert.equal(await stack.inputValue(),'99999');
      console.log('PASS settings 14 groups, publish and restore');
      await page.click('[data-tab="quests"]');
      await page.waitForFunction(()=>document.querySelector('#quest-list').options.length===339);
      const ids=await page.locator('#quest-list option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean));
      assert.deepEqual(ids.sort(),Object.keys(require('../../data/quests/journey').build(require('../../services/worldRegistryService'))).sort());
      await page.selectOption('#quest-list','local01_1');
      await page.fill('#quest-form [name="title"]','QA phiên bản mới');
      await page.click('#quest-form [value="draft"]');
      await page.waitForFunction(()=>document.querySelector('#quest-list').selectedOptions[0].text.includes('(nháp)'));
      await page.click('#quest-form [value="publish"]');
      await page.click('.admin-confirm [value="yes"]');
      await page.waitForFunction(()=>document.querySelector('#quest-list').selectedOptions[0].text.endsWith('v2'));
      await page.fill('#quest-form [name="version"]','1');
      await page.click('#quest-form [value="rollback"]');
      await page.click('.admin-confirm [value="yes"]');
      await page.waitForFunction(()=>document.querySelector('#quest-list').selectedOptions[0].text.endsWith('v3'));
      await page.click('[data-tab="mail"]');
      await page.fill('#mail-create [name="targets"]',uid);
      await page.fill('#mail-create [name="title"]','QA quà thử');
      await page.fill('#mail-create [name="gold"]','50');
      await page.click('#mail-create .btn-primary');
      await page.click('.admin-confirm [value="yes"]');
      const campaign=page.locator('#mail-history tr').filter({hasText:'QA quà thử'});
      await campaign.getByText('Thu hồi quà chưa nhận').click();
      await page.click('.admin-confirm [value="yes"]');
      await campaign.getByText('0 / 0 / 1').waitFor();
      console.log('PASS Admin 338 quests, draft, publish, rollback, send, revoke');
    }catch(e){
      await page.screenshot({path:join(tmpdir(),'poke-admin-failure.png'),mask:[page.locator('input')]});
      throw e;
    }finally{await page.close()}
  }

  // 5 economy and inventory cases.
  await test('reward', async () => {
    await open('Túi đồ');
    await p.fill('#rpg-reward-code', code);
    await btn('Nhận thưởng');
    await p.locator('#rpg-reward-code-status').filter({ hasText: 'Đã gửi vào Hộp thư' }).waitFor();
    assert.equal((await read(eco)).balance,100);
    await close();
    await open('Hộp thư');
    await p.locator('article').filter({hasText:code}).getByRole('button',{name:'Nhận quà'}).click();
    await check(async () => {
      const e = await read(eco);
      return e.balance === 600 && e.items.running_shoes === 1;
    });
    await p.getByText('Đã nhận quà',{exact:true}).waitFor();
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
    const before = (await read(eco)).items.potion_standard;
    await open('Túi đồ');
    await p.click('[data-item-id="potion_standard"]');
    await captureUI('bag');
    await p.click('#rpg-btn-use-item');
    await check(async () => (await read(party)).pokemon[0].currentHp > 2);
    assert.equal((await read(eco)).items.potion_standard,before-1);
    await close();
  });
  await test('sell', async () => {
    await open('Cửa hàng');
    await captureUI('shop');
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
    if(process.env.POKE_WORLD_UI==='1'){
      await close();
      await p.keyboard.down('Shift');
      await p.keyboard.down('ArrowRight');
      await p.waitForFunction(()=>window._pokeGameInstance.player.motion?.duration===180);
      await p.keyboard.up('ArrowRight');
      await p.keyboard.up('Shift');
      await p.waitForFunction(()=>!window._pokeGameInstance.player.walkInProgress);
      assert.equal(await p.evaluate(()=>window._pokeGameInstance.player.position.x),26);
      await open('Trang bị');
      await p.click('[data-slot="shoes"]');
    }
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
    await captureUI('party');
    await p.click('[data-pokemon-release-index="2"]');
    await p.getByRole('dialog').getByText('Hủy').waitFor();
    await captureUI('confirm');
    await p.click('#game-dialog [value="accept"]');
    await check(async () => (await read(party)).pokemon.length === 2);
    assert.deepEqual(
      (await read(party)).pokemon.map((m) => m.instanceId),
      mons.slice(0, 2).map((m) => m.instanceId),
    );
    await close();
  });
  await test('evolve', async () => {
    await eco.update({'items.evolution_stone':1});
    await reload();
    await open('Pokémon');
    await p.click('[data-pokemon-status-index="0"]');
    await p.getByRole('button', { name: /Tiến hóa thành/ }).click();
    await p.click('#game-dialog [value="accept"]');
    await check(async () => (await read(party)).pokemon[0].speciesId === '005');
    await p.click('.growth-scene button');
    assert.equal((await read(eco)).items.evolution_stone||0,0);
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
    if(process.env.WILD_SHARED!=='0'){
      // Cùng tọa độ trên cả socket lẫn trình duyệt. Không ghi đè cấp của cá thể máy chủ.
      for(let attempt=0;attempt<3;attempt++){
        await p.waitForFunction(()=>window._pokeGameInstance.overworldPokemon?.length>0);
        const target=await p.evaluate(()=>window._pokeGameInstance.overworldPokemon
          .filter(s=>s.until-Date.now()>3500).map(({id,x,y})=>({id,x,y}))[0]);
        if(!target){await delay(4000);continue;}
        await db.doc('users/'+uid).update({position:{map:'test',x:target.x,y:target.y+1,facing:'up'}});
        await reload();
        await p.locator('#load_layer').waitFor({state:'hidden'});
        if(!await p.evaluate(id=>window._pokeGameInstance.overworldPokemon?.some(s=>s.id===id),target.id))continue;
        await p.keyboard.press('Space');
        await p.waitForSelector('#rpg-btn-run');
        return;
      }
      throw Error('No shared encounter');
    }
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
    // Starter ở Làng Bình Minh có nhiều HP hơn Caterpie cấp 1 trong fixture cũ.
    for (let turn = 0; turn < 25; turn++) {
      await p.waitForSelector('.btn-finish, .rpg-move-action:enabled');
      if (await p.locator('.btn-finish').count()) break;
      const previous = await p.evaluate(() => window._pokeGameInstance.miniBattleUI.wildPokemon?.shared?.turn ?? null);
      await move.click();
      // Nút có thể vẫn hiện trong lúc chờ Socket.IO. Chỉ đếm lượt đã được máy chủ xử lý.
      const finished = await p.waitForFunction(last => {
        const ui = window._pokeGameInstance.miniBattleUI;
        if (ui.pendingResult) return 'finished';
        return !ui.isProcessing && (last === null || ui.wildPokemon?.shared?.turn > last) && 'ready';
      }, previous);
      // Kết quả đã có trước khi giao dịch thưởng thay các nút chiêu bằng nút Tiếp tục.
      if (await finished.jsonValue() === 'finished') break;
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
    await captureUI('battle');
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
  const activeSpawn = () => p.evaluate(()=>window._pokeGameInstance.miniBattleUI.wildPokemon.overworldSpawnInstanceId);
  async function assertNoWin(spawnId) {
    if (process.env.WILD_SHARED==='0') return;
    assert.ok(spawnId);
    assert.equal(await read(party.collection('operations').doc('wildGrowth:'+spawnId)),undefined);
    assert.equal(await read(eco.collection('operations').doc('battle_reward_'+spawnId)),undefined);
  }
  await test('escape', async () => {
    const spawnId=await activeSpawn();
    await p.click('#rpg-btn-run');
    await p.waitForFunction(() => window._pokeGameInstance.state === 'NORMAL');
    await assertNoWin(spawnId);
  });
  await test('win', async () => {
    // Tách khỏi HP và Pokémon dự bị của ca đổi đội, kể cả khi gặp đối thủ kháng hệ.
    await seedTeam([pokemon('005', 25, 'win')]);
    await reload();
    const beforeFight = (await read(eco)).balance;
    await encounter('010', 1);
    const spawnId=await activeSpawn();
    await assertNoWin(spawnId);
    await fight('WIN', p.locator('.rpg-move-action:enabled').first());
    assert.ok((await read(eco)).balance > beforeFight, 'Missing battle reward');
    if(process.env.WILD_SHARED!=='0'){
      const win=await read(party.collection('operations').doc('wildGrowth:'+spawnId));
      const receipt=await read(eco.collection('operations').doc('battle_reward_'+spawnId));
      assert.equal(receipt.battleReward.wildLevel,win.wildLevel);
      assert.equal((await read(eco)).balance,beforeFight+receipt.battleReward.gold);
      const saved=(await read(party)).pokemon[0];
      assert(saved.exp>0,'EXP trận hoang dã phải được ghi trên server');
      assert.equal(await p.evaluate(()=>window._pokeGameInstance.pokemonPartyService.party[0].exp),saved.exp);
    }
  });

  await test('defeat', async () => {
    const lead = pokemon('010', 1, 'defeat');
    lead.currentHp = 1;
    await seedTeam([lead]);
    await reload();
    await encounter('019', 3);
    const spawnId=await activeSpawn();
    await fight('LOSE', p.locator('.rpg-move-action:enabled').last());
    await assertNoWin(spawnId);
    const saved = (await read(party)).pokemon[0];
    assert.ok(saved.faintedAt > 0);
    assert.equal(saved.currentHp, 0);
  });
  // Two more cases use a separate Eevee fixture for stone evolution and cancelled release.
  const eevee = pokemon('133', 30, 'eevee');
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
    await p.click('[data-pokemon-release-index="2"]');
    const dialog=p.getByRole('dialog',{name:'Thả Pokémon'});
    await dialog.waitFor();
    assert.equal(await dialog.locator('[value="cancel"]').evaluate(el=>document.activeElement===el),true);
    await p.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await p.click('[data-pokemon-release-index="2"]');
    await dialog.getByRole('button',{name:'Hủy'}).click();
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
  if(process.env.POKE_WORLD_UI==='1'){
    const fullCode='FULL'+Date.now();
    await createRewardCode({code:fullCode,gold:7,items:{potion_standard:10000,poke_ball:6000}},db);
    await eco.update({'items.potion_standard':90000});
    await reload();
    const balance=(await read(eco)).balance;
    try{
      await open('Túi đồ');
      await p.fill('#rpg-reward-code',fullCode);
      await btn('Nhận thưởng');
      await p.locator('#rpg-reward-code-status').filter({hasText:'Đã gửi vào Hộp thư'}).waitFor();
      await p.locator('#rpg-inventory-total-items').filter({hasText:'99.999/loại'}).waitFor();
      await btn('Mở Hộp thư');
      const card=p.locator('article').filter({hasText:fullCode});
      const balls=(await read(eco)).items.poke_ball||0;
      await card.getByText('Đánh dấu đã đọc').click();
      await card.getByText('Đánh dấu đã đọc').waitFor({state:'hidden'});
      await card.getByText('Nhận quà').click();
      await p.getByText(/Túi đầy.*90\.000.*99\.999.*10\.000.*dùng bớt 1\./).waitFor();
      assert.equal((await read(eco)).balance,balance);
      await close();
      await open('Cửa hàng');
      await p.locator('.rpg-shop-tab').last().click();
      await p.locator('.rpg-shop-entry').filter({hasText:'Đang có: 90000'}).locator('.rpg-shop-sell').click();
      await check(async()=> (await read(eco)).items.potion_standard===89999);
      // Bán đồ cũng làm tăng vàng. Lấy số dư sau khi bán làm mốc để kiểm tra đúng phần vàng do lá thư cấp.
      const afterSale=(await read(eco)).balance;
      await close();
      await open('Hộp thư');
      await card.getByText('Nhận quà').click();
      await p.getByText('Đã nhận quà',{exact:true}).waitFor();
      assert.equal((await read(eco)).balance,afterSale+7);
      assert.equal((await read(eco)).items.potion_standard,99999);
      assert.equal((await read(eco)).items.poke_ball,balls+6000);
      await card.getByText('Xóa thư đã nhận').click();
      await card.waitFor({state:'hidden'});
      assert((await db.doc('users/'+uid+'/mailReceipts/code:'+fullCode).get()).exists);
      await close();
      console.log('PASS full bag, read, sell, retry claim, delete retaining receipt');
    }catch(e){
      await p.screenshot({path:join(tmpdir(),'poke-mail-failure.png'),mask:[p.locator('input')]});
      throw e;
    }
  }
  if(process.env.POKE_ALL_PORTALS==='1'){
    const {maps}=require('../../../public/res/world.json');
    const {gates}=require('../../services/questService');
    const user=db.collection('users').doc(uid);
    const state=user.collection('gameState').doc('quests');
    // Đặt vị trí thử trên Emulator rồi tải lại để cả trình duyệt và socket bắt đầu từ cùng tọa độ. Sau đó dùng phím Space thật để thử cổng.
    const place=async(map,tile)=>{
      await user.update({position:{map,...tile,facing:'down'}});
      await reload();
      await p.waitForFunction(()=>window._pokeGameInstance.socket.connected && window._pokeGameInstance.quests.data);
    };
    try{
      await place('crystal_cave',maps.crystal_cave.spawnPoints.default);
      assert.equal(await p.evaluate(()=>window._pokeGameInstance.savedData.map),'test');
      const locked=maps.cave_entrance.transitions.find(t=>t.target.mapId==='crystal_cave');
      await place('cave_entrance',locked.tile);
      assert.equal(await p.evaluate(id=>window._pokeGameInstance.transitionMap(id),locked.id),false);
      await state.update({done:Object.fromEntries(Object.values(gates).map(id=>[id,1]))});
      let total=0;
      for(const [id,m] of Object.entries(maps)){
        for(const t of m.transitions){
          await place(id,t.tile);
          assert.equal(await p.evaluate(()=>window._pokeGameInstance.savedData.map),id);
          await p.keyboard.press('Space');
          await p.waitForFunction(map=>window._pokeGameInstance.savedData.map===map && window._pokeGameInstance.state==='NORMAL',t.target.mapId);
          const expected=maps[t.target.mapId].spawnPoints[t.target.spawnId];
          await check(async()=>{
            const pos=(await read(user)).position;
            return pos.map===t.target.mapId && pos.x===expected.x && pos.y===expected.y;
          });
          total++;
        }
      }
      assert.equal(total,38);
      console.log('PASS locked restore, locked transition, 38 portals with saved spawns');
    }catch(error){
      await p.screenshot({path:join(tmpdir(),'poke-portal-failure.png'),mask:[p.locator('#username')]});
      throw error;
    }
  }
};

module.exports.register=register;
