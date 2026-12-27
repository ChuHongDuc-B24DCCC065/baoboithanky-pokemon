// Fixture chỉ nạp trong tiến trình con của Playwright, không mở API ép kết quả.
const assert=require('node:assert/strict');
assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
const service=require('../../services/wildCaptureService');
service.Capture=class extends service.Capture {
    constructor(...args){
        super(...args);
        let first=true;
        this.roll=()=>{if(first){first=false;return 9999;}return 0;};
    }
};
require('../../../app');
