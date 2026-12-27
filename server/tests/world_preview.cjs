// Offline inspection only. No route or debug controls in the shipped game.
const fs = require('node:fs');
const path = require('node:path');
const world = require('../services/worldRegistryService');
const inspect = require('./test_world_map_validation');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'poke-grid-'));
// Nhúng ảnh và dữ liệu vào HTML tạm để xem lưới ngoại tuyến. Không cần mở thêm route gỡ lỗi trong game.
const maps = world.getMapIds().map(id => {
  const assets = world.getMap(id).assets;
  const image = url => 'data:image/png;base64,' +
    fs.readFileSync(path.join(__dirname, '../../public', url)).toString('base64');
  return { ...inspect(id), bg: image(assets.background), top: image(assets.overlay) };
});
const file = path.join(dir, 'index.html');
fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>World QA</title>
<style>body{background:#182534;color:white;font:16px system-ui}canvas{display:block;image-rendering:pixelated;cursor:crosshair}header{position:sticky;top:0;background:#182534;padding:8px}</style>
<header><select></select> <label><input type="checkbox" checked> Lưới · đỏ chặn · tím cô lập · N NPC · W quái · P cổng · S điểm xuất hiện</label> <output></output></header>
<canvas></canvas><script>
const maps = ${JSON.stringify(maps).replaceAll('<','\\u003c')};
const select=document.querySelector('select'), grid=document.querySelector('input');
const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
maps.forEach(m=>select.add(new Option(m.id)));
let version=0;
async function draw(){
  const current=++version, m=maps[select.selectedIndex];
  const layers=[m.bg,m.top].map(src=>Object.assign(new Image(),{src}));
  await Promise.all(layers.map(img=>img.decode()));
  if(current!==version)return;
  canvas.width=m.width*16; canvas.height=m.height*16;
  layers.forEach(img=>ctx.drawImage(img,0,0));
  if(grid.checked)m.data.forEach((tile,i)=>{
    const x=i%m.width*16,y=Math.floor(i/m.width)*16;
    ctx.strokeStyle='#ffffff55';ctx.strokeRect(x+.5,y+.5,16,16);
    ctx.fillStyle=tile===1?'#ef223966':m.isolated.includes(i)?'#bf00ff99':'transparent';
    ctx.fillRect(x,y,16,16);
    const mark=m.npcs.includes(i)?'N':m.monsters.includes(i)?'W':m.portals.includes(i)?'P':m.spawns.includes(i)?'S':'';
    if(mark){ctx.fillStyle='#102039';ctx.fillRect(x,y,16,16);ctx.fillStyle='cyan';ctx.font='bold 13px monospace';ctx.fillText(mark,x+4,y+13)}
  });
}
canvas.onmousemove=e=>document.querySelector('output').value=Math.floor(e.offsetX/16)+', '+Math.floor(e.offsetY/16);
select.onchange=grid.onchange=draw;draw();
</script>`);
console.log(file);
