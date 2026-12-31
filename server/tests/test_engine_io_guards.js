// Kiểm tra bản Engine.IO mà Socket.IO thực sự nạp. Không mở cổng hay kết nối mạng.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const { test } = require('node:test');
const fromSocket = createRequire(require.resolve('socket.io'));
const engine = fromSocket('engine.io');
const Polling = fromSocket('engine.io/lib/transports/polling');

test('Engine.IO xử lý lỗi socket trước xác minh và trong lúc chờ đóng upgrade', t => {
    const http = new EventEmitter();
    const server = new engine.Server();
    t.after(() => server.close());
    server.attach(http, { destroyUpgradeTimeout: 1 });
    const other = new EventEmitter();
    http.emit('upgrade', { url: '/other' }, other);
    assert.ok(other.listenerCount('error') > 0);

    const socket = new EventEmitter();
    let checked = false;
    server.verify = () => {
        assert.ok(socket.listenerCount('error') > 0);
        checked = true;
    };
    http.emit('upgrade', { url: '/engine.io/' }, socket);
    assert.ok(checked);
});

test('Polling giới hạn số phần dữ liệu độc lập với tổng số byte', t => {
    const server = new engine.Server();
    t.after(() => server.close());
    assert.ok(Number.isSafeInteger(server.maxBufferedChunks) && server.maxBufferedChunks > 0);
    const transport = new Polling({ _query: {} });
    transport.maxHttpBufferSize = server.maxHttpBufferSize;
    transport.maxBufferedChunks = 2;
    const req = Object.assign(new EventEmitter(), { headers: {}, destroy() { this.destroyed = true; } });
    const res = { writeHead(code) { this.status = code; return this; }, end() {} };
    transport.onDataRequest(req, res);
    req.emit('data', Buffer.from('a'));
    req.emit('data', Buffer.from('b'));
    assert.equal(res.status, undefined);
    req.emit('data', Buffer.from('c'));
    assert.equal(res.status, 413);
    assert.equal(req.destroyed, true);
    assert.equal(req.listenerCount('data'), 0);
    assert.equal(transport.dataReq, null);
});
