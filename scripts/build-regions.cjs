// Offline asset compiler. Rebuild the ten authored regions from a shared pixel atlas.
const {chromium} = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname,'../public');
const json = (url,obj) => fs.writeFileSync(path.join(root,url), JSON.stringify(obj,null,2)+'\n');
const world = require('../public/res/world.json');
const wild = require('../public/res/pokemon/wildPokemon.json');
// Mỗi dòng gồm mã map, tên hiển thị, tên NPC, lời thoại, bốn màu và danh sách loài. Thứ tự này cũng dùng khi ghép cổng bên dưới.
const regions = [
  ['crystal_cave','Động Pha Lê','Thợ đá An','Ánh xanh trên vách đá dẫn về phía thung lũng.', '413e63 8178a3 272643 50dfed','041 050 027'],
  ['wind_valley','Thung Lũng Gió','Người đưa thư Lam','Gió từ bờ hồ đưa hạt giống qua đèo.', '98ca71 e5cb85 296751 90bd55','016 019 043'],
  ['sun_city','Thành Phố Mặt Trời','Kiến trúc sư Hạ','Từ quảng trường, sáu con đường tỏa đi khắp miền.', 'bace87 f4d497 405969 e56445','016 004 019'],
  ['coral_beach','Bãi San Hô','Thợ lặn Hải','Qua dải cát phía đông là đảo Ngọc.', 'f4d59d ffe9bf 147f99 4ccbc1','007 019 016'],
  ['ancient_forest','Rừng Cổ Thụ','Kiểm lâm Trúc','Tán cây dày nhất ở phía bắc. Nhớ để ý lối mòn.', '70a578 c5ac77 174943 469d63','010 013 043'],
  ['emerald_island','Đảo Ngọc','Người giữ đèn Vân','Đứng trên đảo có thể nhìn thấy ánh đèn thành phố lúc chiều tà.', '7acf99 f4d394 10657c 2cbdad','007 043 016'],
  ['mist_mountain','Núi Sương','Người dẫn đường Sơn','Sương tan dần khi đến gần đỉnh băng.', '9eacb6 ccd1c8 485378 94b6ce','041 027 016'],
  ['frozen_peak','Đỉnh Băng','Nhà nghiên cứu Tuyết','Các cột băng giữ lại những bọt khí từ thời xa xưa.', 'd9efff f8ffff 5889ba 97e9ff','041 007 027'],
  ['sunset_city','Thành Phố Hoàng Hôn','Thủ thư Chi','Cổng vào thánh địa nằm ở cuối con đường lát gạch.', 'da9b83 f4c996 604263 b24f68','004 019 016'],
  ['ancient_sanctuary','Thánh Địa Cổ','Người giữ đền Minh','Những ngọn đèn này đã cháy suốt hàng trăm năm.', '839c88 d2c7a7 41445a e7ac56','041 043 004']
];
const ids = regions.map(r=>r[0]);
// Mỗi cổng gồm x, y của cổng, x, y của điểm xuất hiện và hướng nhìn khi quay về. Điểm xuất hiện nằm sâu hơn vào trong map.
const gates = [[1,13,3,13,'right'],[30,13,28,13,'left'],[16,1,16,3,'down'],
  [16,24,16,22,'up'],[8,1,8,3,'down'],[24,24,24,22,'up']];
const maps=world.maps;
for (const [id,displayName] of regions) {
  maps[id]={displayName,data:'/res/'+id+'_info.json',npcs:'/res/npcs/'+id+'_npc.json',
    assets:{background:'/img/maps/'+id+'.png',overlay:'/img/maps/'+id+'_overlay.png'},
    spawnPoints:{default:{x:16,y:13,facing:'down'}},transitions:[]};
}
// Tạo cả hai chiều. Cổng trên A trỏ đến điểm xuất hiện from_A trên B, chiều về dùng from_B trên A.
function connect(a,b) {
  for (const [id,target] of [[a,b],[b,a]]) {
    const m=maps[id];
    m.transitions=m.transitions.filter(t=>t.target.mapId!==target);
    const [x,y,sx,sy,facing] = id==='lake_route'?[20,2,20,4,'down']:
      id==='cave_entrance'?[19,12,19,14,'down']:gates[m.transitions.length];
    m.spawnPoints['from_'+target]={x:sx,y:sy,facing};
    m.transitions.push({id:id+'_to_'+target,tile:{x,y},target:{mapId:target,spawnId:'from_'+id},displayName:maps[target].displayName});
  }
}
connect('lake_route',ids[1]);
connect('cave_entrance',ids[0]);
for(const [a,b] of [[0,1],[1,2],[2,3],[2,4],[2,6],[2,8],[3,5],[5,8],[4,6],[6,7],[7,8],[8,9]]) connect(ids[a],ids[b]);

function paint(regions) {
  function context(w,h){
    const canvas=document.createElement('canvas');
    canvas.width=w*16;canvas.height=h*16;
    return canvas.getContext('2d');
  }
  // Atlas là ảnh chứa các ô mẫu 16 × 16 pixel. Mỗi hàng ứng với một khu vực, mỗi cột là một loại địa hình hoặc ký hiệu.
  const atlas=context(10,10);
  const images=[];
  const png=c=>c.canvas.toDataURL().split(',')[1];
  regions.forEach(([, , , ,palette],n)=>{
    const [ground,path,dark,light]=palette.split(' ').map(s=>'#'+s);
    const town=[2,8,9].includes(n), sea=[3,5].includes(n), woods=[1,4].includes(n);
    for(let t=0;t<10;t++){
      const box=(x,y,w,h,c)=>{atlas.fillStyle=c;atlas.fillRect(t*16+x,n*16+y,w,h)};
      if(t!==9)box(0,0,16,16,t===2?path:ground);
      if(t<3){
        box(2,3,3,1,'#ffffff40');box(10,12,2,1,'#16153122');
        if(t===1){box(6,7,1,4,dark);box(4,8,2,1,light);box(5,5,3,3,'#fff7a1');box(6,6,1,1,'#fb954b')}
      }else if(t===3){
        box(0,0,16,16,dark);box(1,1,14,11,light);box(2,2,12,2,'#ffffff44');
        box(7,11,8,2,'#00000033');box(0,14,8,1,'#ffffff33');
      }else if(t===4){
        box(0,0,16,16,light);box(1,5,6,1,'#ffffff77');box(7,4,2,1,'#ffffff55');box(10,13,4,1,dark);
      }else if(t===5){
        box(6,9,4,7,'#6f4636');
        for(let y=0;y<12;y++){const r=Math.min(7,2+y%5+Math.floor(y/3));box(8-r,y,r*2,1,dark);box(9-r,y,r,1,light)}
      }else if(t===6){
        for(let y=1;y<15;y++){const r=Math.min(y,6,17-y);box(8-r,y,r*2,1,dark);box(8-r+1,y,r,1,light)}
        box(6,4,1,6,'#e1ffff');box(4,6,5,1,'#ffffff');
      }else if(t===7){
        box(0,0,16,16,'#f9dfb7');box(0,0,16,3,'#996143');box(3,4,10,10,dark);box(4,5,8,8,'#ffc964');box(7,5,2,8,dark);
      }else if(t===8){
        box(0,0,16,16,dark);for(let y=0;y<15;y+=5){box(0,y,16,4,light);box(y%8,y,1,4,'#00000033')}
      }else{box(4,2,8,2,'#fff8c4');box(2,4,2,8,'#fff8c4');box(12,4,2,8,'#fff8c4');box(4,12,8,2,'#fff8c4')}
    }
    const bg=context(32,26),top=context(32,26),data=[];
    const stamp=(ctx,t,x,y)=>ctx.drawImage(atlas.canvas,t*16,n*16,16,16,x*16,y*16,16,16);
    for(let y=0;y<26;y++)for(let x=0;x<32;x++){
      // Dùng tọa độ và số thứ tự khu vực để tạo biến thể có thể lặp lại. Chạy lại công cụ với cùng dữ liệu sẽ không làm cây cỏ đổi chỗ ngẫu nhiên.
      const hash=(x*31+y*17+x*y*11+n*13)%101;
      const edge=x===0||y===0||x===31||y===25;
      const road=(y===13||y===14||x===16||x===15||x===8&&y<14||x===24&&y>13);
      let t=hash<9?1:0;
      if(road)t=2;
      else if(town){
        const bx=[3,10,20,26].find(left=>x>=left&&x<left+3);
        const by=[5,17].find(row=>y>=row&&y<row+4);
        if(bx&&by)t=y<by+2?8:7;
        else if((y===9||y===21)&&x>2&&x<30)t=2;
      }else if(sea){
        if(n===3?y>18+Math.round(2*Math.sin(x/3)):Math.hypot((x-16)*.8,y-13)>11)t=4;
        else if(hash%31===0)t=5;
      }else if((Math.sin((x+n)*.48)+Math.cos((y-n)*.65)>1.25)&&x>2&&x<29&&y>2&&y<23)t=woods?5:hash%3?3:6;
      if(edge)t=sea?4:woods?5:3;
      // Chừa nền đi được tại vị trí NPC và ba quái ban đầu trước khi xuất cả ảnh lẫn lớp va chạm.
      if([[14,12],[6,10],[21,10],[17,20]].some(([a,b])=>a===x&&b===y))t=0;
      // Dùng chung chỉ số ô t để vẽ và tạo collision. Ô mẫu 0–2 đi được (mã 2), các vật cản dùng mã 1.
      stamp(bg,t,x,y);data.push(t<3?2:1);
    }
    for(const gate of regions[n][6]) stamp(top,9,gate.tile.x,gate.tile.y);
    images.push({bg:png(bg),top:png(top),data});
  });
  return {images,atlas:png(atlas)};
}
async function main(){
  const browser=await chromium.launch({channel:process.env.POKE_BROWSER_CHANNEL||'chrome'});
  let result;
  try{result=await (await browser.newPage()).evaluate(paint,regions.map(r=>[...r,maps[r[0]].transitions]))}
  finally{await browser.close()}
  const save=(url,b64)=>fs.writeFileSync(path.join(root,url),Buffer.from(b64,'base64'));
  save('/img/maps/region_tiles.png',result.atlas);
  regions.forEach(([id,,name,line,,species],n)=>{
    const m=maps[id],{bg,top,data}=result.images[n];
    save(m.assets.background,bg);save(m.assets.overlay,top);
    const size={width:32,height:26};
    json(m.data,{...size,tilewidth:16,tileheight:16,layers:[{name:'collision',type:'tilelayer',...size,data}]});
    json(m.npcs,{version:1,mapId:id,npcs:[{id:'guide-'+id,name,position:{x:14,y:12},sprite:'leaf',facing:'down',collision:true,dialogue:[line],questIds:[]}]});
    const list=species.split(' ');
    wild.maps[id]={maxActive:4,initialSpawns:list.map((speciesId,i)=>({id:'ow-'+id+'-'+i,speciesId,
      position:[{x:6,y:10},{x:21,y:10},{x:17,y:20}][i],facing:'down'})),
      species:list.map(speciesId=>({speciesId,weight:1,levelRange:{min:5+n,max:8+n},highLevelChancePercent:10,highLevelRange:{min:9+n,max:11+n}}))};
  });
  json('/res/world.json',world);json('/res/pokemon/wildPokemon.json',wild);
}
main().catch(e=>{console.error(e);process.exitCode=1});
