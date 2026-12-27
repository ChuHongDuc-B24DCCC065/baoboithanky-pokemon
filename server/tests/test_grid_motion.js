const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
let now = 0;
const context = vm.createContext({ Game: function Game(){}, performance: { now: () => now } });
for (const name of ['camera', 'gameobjects']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../public/js/engine', name+'.js'), 'utf8'), context);
}
const Player = vm.runInContext('Player', context);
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
