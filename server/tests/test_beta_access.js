const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');

// Chỉ gọi middleware bằng request giả, không kết nối mạng hoặc chuyển mật khẩu đến Firebase.
process.env.NODE_ENV = 'production';
const file = require.resolve('../middleware/betaAccess');
function load(users) {
    delete require.cache[file];
    if (users === undefined) delete process.env.BETA_USERS;
    else process.env.BETA_USERS = users;
    return require(file);
}
const code = randomUUID();
const members = n => JSON.stringify(Object.fromEntries(Array.from({length:n}, (_,i)=>['qa'+i,null])));
for (const invalid of [undefined, '', '{', '[]', '{}', members(11),
    JSON.stringify({abc:code,ABC:null}), JSON.stringify({abc:code,def:code}), '{"abc":true}']) {
    assert.throws(()=>load(invalid), /BETA_USERS/);
}
assert.ok(load(members(10)).allows('qa9'));
process.env.NODE_ENV = 'test';
process.env.RENDER = 'true';
assert.throws(()=>load(), /BETA_USERS/);
const beta = load(JSON.stringify({qaone:code, qatwo:null}));
console.log('PASS production and Render deny missing/invalid config, 10 member limit');

function request(guard, username, ip, status, inviteCode) {
    const res = new EventEmitter();
    res.status = value => {res.statusCode=value;return res};
    res.setHeader = (key,value) => {res[key]=value};
    res.json = data => {res.data=data;res.emit('finish')};
    guard({body:{username,inviteCode}, socket:{remoteAddress:ip}, headers:{'x-forwarded-for':randomUUID()}},res,()=>{
        res.reached=true;
        if (status) res.status(status).emit('finish');
    });
    return res;
}
const realNow = Date.now;
let now = realNow();
Date.now = ()=>now;
try {
    const login=beta.guard('login'), register=beta.guard('register');
    for(let i=0;i<5;i++) {
        assert.equal(request(login,'qaone','a',200).reached,true);
        assert.equal(request(login,'qaone','a',503).reached,true);
    }
    for(let i=0;i<4;i++) assert.equal(request(login,' QAOne ','peer'+i,401).reached,true);
    const pending=request(login,'qaone','b');
    const blocked=request(login,'qaone','c');
    assert.equal(blocked.statusCode,429);
    assert.equal(blocked['Retry-After'],'300');
    assert.equal(blocked.reached,undefined);
    assert.equal(request(login,'qatwo','c',200).reached,true);
    assert.equal(request(register,'qaone','c',201,code).reached,true);
    pending.status(401).emit('finish');
    now+=299000;
    assert.equal(request(login,'qaone','c')['Retry-After'],'1');
    now+=1000;
    assert.equal(request(login,'qaone','c',200).reached,true);
    for(let i=0;i<5;i++) assert.equal(request(register,'qaone','a').statusCode,403);
    assert.equal(request(register,'qaone','a',201,code).statusCode,429);
    for(let i=0;i<60;i++) assert.ok(request(login,'qatwo','proxy',200).reached);
    assert.equal(request(login,'qatwo','proxy',200).statusCode,429);
    now+=60000;
    assert.ok(request(login,'qatwo','proxy',200).reached);
    console.log('PASS normalized account, independent routes, pending requests, peer limit and cooldown');
} finally {
    Date.now=realNow;
}
