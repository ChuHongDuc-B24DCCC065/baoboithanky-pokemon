const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test, afterEach } = require('node:test');
const registry = require('../socket/activeSockets');
const Move = require('../core/move');

function player(userId='user', tab='a') {
    const s = Object.assign(new EventEmitter(), {
        userId, playerUid:'player', character:'red', mapId:'test',
        handshake:{query:{tabId:tab.repeat(32)}},
        position:{x:1,y:1,facing:'down'},
        disconnect(){ this.emit('disconnect','server namespace disconnect'); }
    });
    s.resume = registry.takePosition(s);
    registry.registerSocket(userId,s);
    return s;
}

afterEach(registry.clearAllSockets);

test('Khôi phục đúng tab, giữ nhịp bước GAME-01 và chỉ dùng một lần',()=>{
    const a = player();
    a.nextMoveAt = 270;
    Move.markActive(a);
    a.emit('disconnect','transport close');
    assert.equal(registry.getActiveSocketCount('user'),0);
    assert.equal(player('other').resume,undefined);
    const b = player('user','b');
    assert.equal(b.resume,undefined);
    assert.equal(b.positionStale,true);
    const resumed = player();
    assert.deepEqual(resumed.resume,{x:1,y:1,facing:'down',map:'test'});
    new Move(resumed,100).walk({x:2,y:1,direction:'right'});
    assert.equal(resumed.position.x,1);
    resumed.disconnect();
    assert.equal(player().resume,undefined);
});

test('Tab khác di chuyển thì không khôi phục ô cũ',()=>{
    const a = player(), b = player('user','b');
    Move.markActive(a);
    a.emit('disconnect','ping timeout');
    Move.markActive(b);
    const returned = player();
    assert.equal(returned.resume,undefined);
    assert.equal(returned.positionStale,true);
});

test('Thu hồi và hết hạn xóa ô chờ',t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    for(const revoke of [false,true]){
        const a = player();
        Move.markActive(a);
        a.emit('disconnect','transport error');
        if(revoke) registry.disconnectAllSocketsForUser('user');
        else t.mock.timers.tick(60001);
        const returned = player();
        assert.equal(returned.resume,undefined);
        returned.disconnect();
    }
});

test('Kết nối cùng tab thay socket chưa hết ping timeout',()=>{
    const a=player();
    Move.markActive(a);
    const b=player();
    assert.equal(b.resume.x,1);
    assert.equal(registry.getActiveSocketCount('user'),1);
});

test('Handshake dở dang không làm mất ô chờ trước khi đăng ký socket',()=>{
    const a=player();
    Move.markActive(a);
    a.nextMoveAt=270;
    a.emit('disconnect','transport close');
    const interrupted={userId:a.userId,handshake:a.handshake};
    assert.equal(registry.takePosition(interrupted).x,1);
    // Mất mạng trong lúc kiểm tra quyền map, chưa vào io.connection.
    const next=player();
    assert.equal(next.resume?.x,1);
    assert.equal(next.nextMoveAt,270);
    assert.equal(next.positionStale,false);
    assert.equal(registry.registerSocket(a.userId,interrupted),false);
    assert.equal(registry.getActiveSocketCount(a.userId),1);
    next.disconnect();
    assert.equal(player().resume,undefined);
});

test('Thu hồi giữa hai bước của handshake không cho nhận lại vị trí',()=>{
    const a=player();
    Move.markActive(a);
    a.emit('disconnect','transport error');
    const waiting={userId:a.userId,handshake:a.handshake};
    assert.ok(registry.takePosition(waiting));
    registry.disconnectAllSocketsForUser(a.userId);
    assert.equal(registry.registerSocket(a.userId,waiting),false);
    assert.equal(registry.getActiveSocketCount(a.userId),0);
});

test('Chờ cập nhật map vẫn trả nhịp, không chấp nhận bước hoặc chuyển quyền',()=>{
    const Core=require('../core');
    const events=require('../core/events.json');
    const a=player(), b=player('user','b');
    Move.markActive(b);
    a.join=()=>{};
    a.nsp={adapter:{rooms:{}}};
    new Core().conn(a);
    a.waitWorld=10;
    const replies=[];
    a.on('move:pace',ms=>replies.push(ms));
    a.emit('move:v1',true);
    a.emit(events.PLAYER_MOVE,{x:2,y:1,direction:'right'});
    assert.deepEqual(replies,[0]);
    assert.equal(a.position.x,1);
    assert.equal(a.positionStale,true);
    let snapshot;
    a.emit(events.MAP_SYNC,value=>{snapshot=value});
    assert.equal(snapshot.positionStale,true);
});
