const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const Encounters=require('../services/wildEncounterService');
(async()=>{
    for(const capacity of [1,2,4,8,16]){
        const spawn={id:'x',capacity,mapId:'test',x:3,y:4,until:Date.now()+5000};
        const e=new Encounters({world:{live:new Map([['x',spawn]])},publish(){}},async()=>true);
        const peers=Array.from({length:capacity+1},(_,i)=>({userId:'p'+i,mapId:'test',position:{x:2,y:4}}));
        const join=p=>e.join(p,{id:'x',facing:'right'});
        const seats=await Promise.all(peers.map(join));
        assert.equal(seats.filter(Boolean).length,capacity);
        assert.equal(await join({...peers[0]}),null);
        for(const p of peers){
            await e.leave(p.userId,'x',p);
            assert.equal(await join(peers.at(-1)),null);
        }
        assert.equal(e.users.size,0);
        assert.equal(e.rooms.size,0);
    }
    console.log('PASS 1/2/4/8/16, duplicate tab, no replacement');
    const socket=new EventEmitter();
    Object.assign(socket,{userId:'p',mapId:'test',position:{x:2,y:4}});
    const spawn={id:'x',capacity:1,mapId:'test',x:3,y:4,until:Date.now()+5000};
    const e=new Encounters({world:{live:new Map([['x',spawn]])},publish(){}},async(uid,deny)=>deny('BATTLE_BUSY'));
    e.connect(socket);
    const request=facing=>new Promise(resolve=>socket.emit('wild:join',{id:'x',facing},(...args)=>resolve(args)));
    assert.deepEqual(await request('left'),[null,'POSITION']);
    assert.deepEqual(await request('right'),[null,'BATTLE_BUSY']);
    assert.equal(e.used('x'),0);
    e.ready=async()=>{throw Error('mock');};
    assert.deepEqual(await request('right'),[null,'SERVER_ERROR']);
    e.ready=async()=>true;
    assert.ok((await request('right'))[0].key);
    spawn.until=0;
    assert.deepEqual(await request('right'),[null,'GONE']);
    console.log('PASS wild:join rejection reasons and retry');
})()
