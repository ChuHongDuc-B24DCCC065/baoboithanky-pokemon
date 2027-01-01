const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
let now = 0;
const context = vm.createContext({ Game: function Game(){}, performance: { now: () => now } });
for (const name of ['camera', 'gameobjects', 'keyboard']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../public/js/engine', name+'.js'), 'utf8'), context);
}
const Player = vm.runInContext('Player', context);
{
  const moves=[];
  const g=Object.assign(new context.Game(),{
    savedData:{map:'test'},socket:{connected:true},mapData:{width:4,height:2},
    mapTiles:[[2,1,2,2],[2,2,2,2]],tileTypes:{1:{block:true},2:{block:false}},
    getNpcAt:()=>null,getOverworldPokemonAt:()=>null,movePacing:true,moveReadyAt:Infinity,
    player:{position:{x:0,y:0},walk(dir){moves.push(dir)}}
  });
  const destination={map:'test',x:3,y:0,marker:{remove(){}}};
  g.mapWalk=destination;
  g.followMapWalk();
  assert.equal(moves.length,0);
  g.moveReadyAt=0;
  g.followMapWalk();
  assert.deepEqual(moves,['down']);
  g.getOverworldPokemonAt=(x,y)=>x===1&&y===1?{id:'block'}:null;
  g.followMapWalk();
  assert.equal(g.mapWalk,null);
  g.mapWalk={...destination,wild:{id:'gone'}};
  g.getOverworldPokemonAt=()=>null;
  g.followMapWalk();
  assert.equal(g.mapWalk,null);
  assert.equal(moves.length,1);
  g.mapWalk=destination;
  new Player(g,0,0,'right').setTilePosition(0,1,'down');
  assert.equal(g.mapWalk,null);
  console.log('PASS tap movement pacing, detour, blocked path, missing target and reset');
}
for (const running of [false,true]) {
  // Mô phỏng cùng 100 bước ở ba tần số màn hình. Đồng hồ ảo giúp phát hiện lỗi tốc độ phụ thuộc số lần vẽ.
  for (const hz of [60,120,144]) {
    now = 0;
    let sent = 0, saved = 0, completed = 0;
    const game = Object.assign(new context.Game(), {
      tileSize:16, stepTime:90, mapTiles:[Array(200).fill(2)], tileTypes:{2:{block:false}},
      mapData:{width:200,height:1}, level:{scale:{x:80,y:80},size:{width:160,height:160}},
      $world:[{style:{}}], key:{isDown:k=> k===16 && running},
      inventoryService:{isEquipped:id=>id==='running_shoes'},
      scheduleSavePosition:()=>saved++, onPlayerStep:()=>completed++
    });
    const p = new Player(game, 0,0,'right');
    p.$el = {style:{},setAttribute(){}};
    p.sendWalk = () => sent++;
    p.walk('left');
    assert.equal(sent,0);
    for (let frame=0; completed<100 && frame<5000; frame++) {
      now=frame*1000/hz;
      p.renderStep(now);
      if (completed < 100) {
        p.walk('right');
        p.walk('left');
      }
    }
    // Một bước hợp lệ chỉ phát một sự kiện mạng, gọi một lần hẹn lưu và một lần báo hoàn tất dù giữ phím nhiều khung hình.
    assert.deepEqual([sent,saved,completed,p.position.x],[100,100,100,100]);
    assert.equal(p.$el.style.left,'1600px');
    assert.equal(game.$world[0].style.transform,'translate3d(-1520px,72px,0)');
    assert(Math.abs(now / (running ? 18000 : 27000) - 1) < .05);
    console.log('PASS',hz,'Hz',running?'run':'walk',now,'ms');
    p.walk('right');
    p.setTilePosition(5,0,'left');
    p.renderStep(now+5000);
    assert.equal(p.$el.style.left,'80px');
    assert.equal(saved,100);
  }
}

const Move = require('../core/move');
const {activeSocketsByUid} = require('../socket/activeSockets');
const shoes = { equipment:{shoes:'running_shoes'}, items:{running_shoes:1} };
assert.equal(Move.hasRunningShoes({...shoes,items:{}}),false);
assert.equal(Move.hasRunningShoes({...shoes,equipment:{}}),false);
for (const interval of [270,180]) {
  const sent = [], corrections = [];
  const socket = {
    userId:'user', playerUid:'player', character:'red', mapId:'test',
    position:{x:1,y:1,facing:'right'}, canRun:Move.hasRunningShoes(interval===180 ? shoes : {}),
    emit:(event,data)=>corrections.push(data),
    broadcast:{to(room) {
      assert.equal(room,'map:test');
      return {emit:(event,data)=>sent.push(data)};
    }}
  };
  function step(at,x,direction='right') {
    new Move(socket,at).walk({x,y:1,direction,running:true,uid:'other'});
  }
  const otherTab = {userId:socket.userId};
  activeSocketsByUid.set(socket.userId,new Set([socket,otherTab]));
  step(0,4);
  step(0,2,'left');
  assert.equal(otherTab.positionStale,undefined);
  step(0,2);
  assert.equal(otherTab.positionStale,true);
  Move.markActive(otherTab);
  step(1,1,'left');
  assert.equal(socket.positionStale,true);
  assert.equal(sent.length,1);
  assert.equal(sent[0].uid,'player');
  assert.equal(corrections.at(-1).x,2);
  step(interval,3); // NPC
  step(interval-60,1,'left');
  assert.equal(socket.positionStale,false);
  step(2*interval-120,2); // Không cộng dồn dung sai.
  assert.equal(socket.position.x,1);
  step(2*interval,2);
  step(10000,1,'left');
  step(10001,2);
  assert.deepEqual(sent.map(p=>p.x),[2,1,2,1]);
  activeSocketsByUid.delete(socket.userId);
  console.log('PASS server movement',interval,'ms');
}

// Cùng một phòng có thể có tab dùng mã cũ cho đến khi người chơi tải lại trang.
vm.runInContext(fs.readFileSync(path.join(__dirname,'../../public/js/engine/online.js'),'utf8'),context);
const packets = [];
const peer = { userId:'other', playerUid:'other-tab', mapId:'test' };
const mover = {
  userId:'user', playerUid:'player', moveId:42, character:'red', mapId:'test',
  position:{x:1,y:1,facing:'right'},
  nsp:{adapter:{rooms:{'map:test':{sockets:{peer:true}}}},connected:{peer}},
  broadcast:{to:room=>{
    assert.equal(room,'map:test');
    return {emit:(event,data)=>packets.push(data)};
  }}
};
new Move(mover,0).walk({x:2,y:1,direction:'right'});
assert.equal(packets[0].uid,'player');
assert.equal(packets[0].character,'red');
peer.compactMoves = true;
new Move(mover,270).walk({x:1,y:1,direction:'left',moveId:99});
assert.deepEqual(packets[1],[42,1,1,2]);
assert.ok(JSON.stringify(packets[1]).length < JSON.stringify(packets[0]).length);
const steps = [];
const actor = {moveId:42,position:{},walk:direction=>steps.push(direction)};
const game = Object.assign(new context.Game(),{savedData:{map:'test'},onlinePlayers:{player:actor}});
for (const packet of packets) game.dispatchOnlinePlayer(packet);
assert.deepEqual(actor.position,{x:1,y:1,facing:'left'});
game.dispatchOnlinePlayer([42,1,0,0]);
game.dispatchOnlinePlayer([42,1,1,1]);
game.dispatchOnlinePlayer([42,2,1,3]);
actor.moveId = 43;
game.dispatchOnlinePlayer(packets[1]);
assert.deepEqual(steps,['right','left','up','down','right']);
assert.deepEqual(actor.position,{x:2,y:1,facing:'right'});
console.log('PASS legacy and compact movement, four directions and stale room id');

// Một bước đã vẽ xong vẫn phải chờ nếu gói trước tới server muộn.
const handlers = {};
const paced = Object.assign(new context.Game(), {
  socket:{connected:false,on:(event,fn)=>{handlers[event]=fn},emit(){}},
  movePacing:true, key:{isDown:()=>false}, stepTime:90,
  mapTiles:[[2,2,2]], tileTypes:{2:{block:false}},mapData:{width:3,height:1}
});
context.clearTimeout = () => {};
context.Game.EVENTS = {PLAYER_MOVE:'move',PLAYER_JOIN:'join',PLAYER_LEAVE:'leave'};
const source=fs.readFileSync(path.join(__dirname,'../../public/js/engine/index.js'),'utf8');
vm.runInContext(source.slice(source.indexOf('Game.prototype._savePositionTimer = null;')),context);
let writes=0,delay;
context.setTimeout=(_,ms)=>{delay=ms;return 1};
paced.socketListener();
paced.socket.connected=true;
const player=new Player(paced,0,0,'right');
paced.player=player;
player.switchStep=()=>{};
player.walk('right');
assert.equal(player.position.x,1);
now+=300;
player.walkInProgress=false;
player.walk('right');
assert.equal(player.position.x,1);
now+=900;
player.walk('right');
assert.equal(player.position.x,1,'Không đi trước phản hồi khi server trễ hơn 1 giây');
paced.scheduleSavePosition();
assert.equal(paced._savePositionTimer,null);
handlers['move:pace'](270);
assert.equal(paced._savePositionTimer,1);
now+=199;
player.walk('right');
assert.equal(player.position.x,1);
now++;
player.walk('right');
assert.equal(player.position.x,2);
handlers.disconnect();
assert.equal(paced.moveReadyAt,0);
assert.equal(paced.awaitingPosition,true);
console.log('PASS delayed pace and disconnect');

// Ép lần tự lưu phải chờ rồi đổi socket hoặc ô trước khi hàng đợi chạy.
context.document={cookie:''};
context.fetch=async()=>{writes++;return {ok:true}};
Object.assign(paced,{player,savedData:{map:'test'},awaitingPosition:false});
player.walkInProgress=false;
paced.scheduleSavePosition();
assert.equal(delay,2000);
const syncHandlers=[];
paced.socket.emit=(event,ack)=>{if(typeof ack==='function')syncHandlers.push(ack)};
paced.correctPosition=()=>{};
paced.onlinePlayers={};
paced.awaitingPosition=true;
paced.socket.id='interrupted';
paced.requestMapSnapshot();
paced.socket.id='newer';
paced.requestMapSnapshot();
const snapshot={ok:true,movePacing:true,mapId:'test',players:[]};
syncHandlers.shift()(snapshot);
assert.equal(paced.awaitingPosition,true,'Không nhận snapshot của socket cũ');
syncHandlers.shift()(snapshot);
assert.equal(paced.awaitingPosition,false);
assert.ok(delay>=900 && delay<1500,'Đồng bộ xong phải dùng lịch nhanh của server mới');
handlers.disconnect();
assert.equal(paced._savePositionTimer,null);
paced.requestMapSnapshot();
syncHandlers.shift()({...snapshot,positionStale:true});
assert.equal(paced.awaitingPosition,false);
assert.equal(paced._savePositionTimer,null,'Tab mất quyền không tự ghi checkpoint');
console.log('PASS reconnect snapshot and timer cleanup');
paced.movePacing=true;
paced.scheduleSavePosition();
assert.ok(delay>=900 && delay<1500);
(async()=>{
  paced.socket.id='old';
  const stale=paced.savePosition(undefined,true);
  paced.socket.id='new';
  assert.equal(await stale,null);
  const moved=paced.savePosition(undefined,true);
  player.position.x++;
  assert.equal(await moved,null);
  assert.equal(writes,0);
  await paced.savePosition(undefined,true);
  assert.equal(writes,1);
  console.log('PASS queued autosave and debounce');
  paced.scheduleSavePosition();
  assert.ok(delay>=12000 && delay<12600);
  paced.socket.id='resumed';
  paced.scheduleSavePosition();
  assert.ok(delay>=900 && delay<1500);
  await paced.savePosition(undefined,true);
  assert.equal(writes,2);
  now+=25000;
  paced.scheduleSavePosition();
  assert.ok(delay>=900 && delay<1500);
  await paced.savePosition(undefined,true);
  assert.equal(writes,2);
  // Quay về ô cũ trong khi lần lưu khác chưa hoàn tất.
  player.position.x++;
  const first=paced.savePosition();
  player.position.x--;
  let loggedOut=false;
  const last=paced.savePosition(()=>{loggedOut=true});
  await Promise.all([first,last]);
  assert.equal(writes,4);
  assert.equal(loggedOut,true);
  assert.equal(paced._lastSavedPosition.x,player.position.x);
  paced.savedData.map='other';
  paced.scheduleSavePosition();
  assert.ok(delay>=900 && delay<1500);
  console.log('PASS coalescing, reconnect, map change and queued logout');
})().catch(error=>{console.error(error);process.exitCode=1});
