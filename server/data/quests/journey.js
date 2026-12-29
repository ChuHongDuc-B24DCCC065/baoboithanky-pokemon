// Mỗi dòng đi theo ID vùng cố định, không phụ thuộc thứ tự khóa trong world.json.
// Các cột lần lượt là bản đồ, câu chuyện NPC và năm mốc chính tuyến tại vùng đó.
const regions=[
    ['test','Bưu kiện của Leaf','Bức thư lúc bình minh|Dấu sáp bị vỡ|Dấu chân bên giếng|Tin từ đồng cỏ|Lời hẹn trước cổng'],
    ['forest_route','Đàn non lạc bầy','Vệt cỏ rạp|Cuộc đua với gió|Mẩu giấy thứ hai|Bản tin khẩn|Theo lối lá kim'],
    ['village_pine','Giếng nước cạn','Tiếng gõ dưới giếng|Sợi dây đứt|Lời đồn làng Thông|Chất nhựa lạ|Lối vào rừng sâu'],
    ['forest_path','Đường mòn mất dấu','Rừng ngừng hát|Vòng cây khuyết|Tín hiệu trong sương|Bản đồ vỏ cây|Dòng nước đổi màu'],
    ['lake_route','Chiếc lưới rách','Bến đò vắng|Vảy sáng trên hồ|Móc câu đồng|Tấm bia ngập nước|Bức thư gửi người gác'],
    ['cave_entrance','Ca trực cuối','Cánh cửa đá|Dấu đục cổ|Âm vang thứ ba|Bánh răng kẹt|Mở cửa động pha lê'],
    ['crystal_cave','Mạch đá nứt','Ánh tím thức giấc|Gương đá|Nhịp rung bất thường|Mảnh tinh thể nóng|Cơn gió dưới lòng đất'],
    ['wind_valley','Thư thất lạc','Cánh diều báo động|Tin trên cao|Vòng xoáy phương nam|Trạm thư gãy cánh|Bức điện đến thành phố'],
    ['sun_city','Tháp đón nắng','Bóng dài giữa trưa|Mái vòm cháy sém|Thấu kính lệch|Dòng nhiệt lạ|Đường ra biển'],
    ['coral_beach','Rạn san hô trắng','Nước triều nóng|Vết cắt dưới rạn|La bàn hổ phách|Lời nhắn của Trúc|Giấy phép vào rừng cổ'],
    ['ancient_forest','Vòng tuổi ngàn năm','Lời kể của rễ cây|Hạt giống ngủ quên|Vết tàu trên thân gỗ|Bến phà bí mật|Vé sang Đảo Ngọc'],
    ['emerald_island','Ngọn đèn tắt','Hải đăng im lặng|Mắt ngọc rạn nứt|Ánh đèn dưới sóng|Hướng bắc giả|Bức điện phủ sương'],
    ['mist_mountain','Đoàn leo núi mất liên lạc','Chân núi mờ xa|Tín hiệu cấp cứu|Dấu giày trên tuyết|Mỏ neo trên vách|Lối lên Đỉnh Băng'],
    ['frozen_peak','Lõi băng tan','Phòng nghiên cứu bỏ ngỏ|Băng cháy|Mẫu vật biết hát|Bản khắc nghìn năm|Tin gửi thư viện'],
    ['sunset_city','Trang sách bị xé','Thư viện lúc chiều tà|Ký tự ngược|Chìa khóa trong gáy sách|Bản dịch cuối|Ấn mở Thánh Địa'],
    ['ancient_sanctuary','Đài tế cổ','Bậc đá thứ nhất|Tiếng gọi trong đền|Mười sáu ngọn đuốc|Lời thề người giữ đền|Bình minh trở lại']
];
const steps=['Lời nhờ cậy','Tìm manh mối','Chuẩn bị thuốc','Kiểm tra hiện trường','Bạn đồng hành','Chuyến tiếp tế','Vượt thử thách','Lời cảm ơn'];
const leads=[
    ['Có người đã đổi dấu niêm phong trên gói hạt giống của làng.','Dấu chân bên giếng dẫn về phía đồng cỏ.'],
    ['Tôi đếm thiếu ba con non sau trận mưa đêm qua.','Cả đàn đã tìm về theo tiếng gọi từ bìa rừng.'],
    ['Từ khi giếng cạn, dưới lòng giếng cứ có tiếng gõ.','Một rễ cây chặn dòng nước. Giếng lại đầy rồi!'],
    ['Tôi đánh dấu lối về bằng vỏ cây, nhưng các dấu vừa biến mất.','Ta sẽ đổi sang cọc đá để không làm đau thân cây nữa.'],
    ['Thứ mắc vào lưới không phải cá. Nó phát sáng khi trời tối.','Đó là mảnh gương đá rơi từ chuyến đò cuối.'],
    ['Có ai đó vẫn gõ vào cánh cửa sau khi hết ca trực.','Tiếng gõ là tiếng vọng từ mạch đá bên trong.'],
    ['Vết nứt chạy thẳng qua mạch đá dùng để chống trần hang.','Những thanh chống mới đã giữ được trần hang.'],
    ['Gió cuốn mất túi thư gửi cho các gia đình dưới thung lũng.','Tôi đã giao hết thư. Lá cuối cùng là thư của mẹ tôi!'],
    ['Tháp không còn đổ bóng đúng giờ. Có người đã xoay kính.','Kim đồng hồ trên quảng trường lại khớp với bóng nắng.'],
    ['San hô dưới chân cầu cảng đang bạc màu rất nhanh.','Dòng nước mát đã trở lại, ta cần giữ bờ biển sạch.'],
    ['Vòng tuổi ngoài cùng của cây cổ thụ có một khoảng trống.','Khoảng trống trùng năm khu rừng từng bị cháy.'],
    ['Hải đăng tắt lúc thủy triều lên. Tàu cá chưa về hết.','Chiếc thuyền cuối đã cập bến an toàn.'],
    ['Tôi nhận được tín hiệu cầu cứu nhưng không thấy dấu trại.','Đoàn leo núi đã xuống theo con đường bạn đánh dấu.'],
    ['Lõi băng tan ngay trong hộp cách nhiệt của phòng thí nghiệm.','Mẫu đối chứng cho thấy luồng khí nóng đến từ lòng núi.'],
    ['Trang bị xé có ghi tên người cuối cùng từng mở cửa đền.','Nét mực hằn trên trang sau đã giúp tôi phục hồi cái tên.'],
    ['Đài tế không còn phản chiếu ánh sáng từ mười sáu ngọn đuốc.','Mỗi vùng giữ một phần ký ức. Giờ ngọn lửa đã sáng lại.']
];
const types=['talk','win','collect','visit','capture','deliver','win','talk'];
const side=['Thăm trạm gác','Tiếp tế thuốc','Tuần tra','Kết bạn','Túi cứu thương'];
const daily=[
    ['win','Mở màn|So tài|Rèn phản xạ|Giữ nhịp|Chuỗi thắng|Đột phá|Bền bỉ|Thử sức|Thử thách cao|Quán quân'],
    ['capture','Kết bạn|Gặp gỡ|Tìm đồng đội|Chào tân binh|Tập ném|Dã ngoại|Đón bạn mới|Nhà sưu tầm'],
    ['buy','Đi chợ|Gom hàng|Bổ sung hành trang|Chuẩn bị lên đường|Khách quen|Chuyến hàng|Mua sắm|Tiếp tế|Bổ sung túi|Ghé quầy'],
    ['use','Sơ cứu|Chăm sóc|Hồi sức|Hậu cần|Dùng đúng lúc|Thử vật phẩm'],
    ['visit','Hành trình']
];
const num=i=>String(i).padStart(2,'0');
function build(world,withStones=true){
    const result={};
    function add(id,kind,index,type,title,goal,extra={}){
        const map=regions[index][0],info=world.getMap(map);
        const npc=require('../../../public'+info.npcs).npcs[0];
        // Trợ cấp tập trung ở bốn vùng đầu. Các mục tiêu mua cùng tính một giao dịch nên chỉ hoàn một phần chi phí.
        let gold={main:25,npc:10,side:15,daily:25}[kind];
        if(kind==='daily')gold=type==='buy'?35*goal:type==='capture'?40*goal:25+5*(goal-1);
        else if(index<4)gold=type==='deliver'?150:type==='capture'?75:gold;
        // Nói chuyện đầu tiên không đòi hỏi vốn. Quà đủ giao thuốc hai lần và thử bắt ngay.
        const items=id==='story01'?{potion_standard:2,poke_ball:3}:
            kind==='main'&&index%2===1&&Number(id.slice(-2))%2===0?{poke_ball:1}:{};
        // Đảm bảo có đá trước mốc khóa và đủ cả 5 nhánh đặc thù qua tuyến truyện.
        if(withStones){
            if(['story05','story15','story20','day50'].includes(id)||/^npc\d+_8$/.test(id))items.evolution_stone=1;
            const branch=['story10','story25','story35','story45','story55'].indexOf(id);
            if(branch>=0)items[['fire','water','thunder','leaf','moon'][branch]+'_stone']=2;
        }
        if(result[id])throw new Error('Trùng nhiệm vụ '+id);
        result[id]={id,kind,title,type,map,npc:npc.id,goal,version:1,disabled:false,requires:[],
            giver:npc.name,hint:info.displayName,item:'potion_standard',
            reward:{gold,items},...extra};
    }
    regions.forEach(([map,topic,plot],i)=>{
        plot.split('|').forEach((title,j)=>{
            const n=i*5+j+1;
            const type=['talk','win',i%2?'capture':'collect','win','talk'][j];
            add('story'+num(n),'main',i,type,title,type==='win'?1+Math.floor(i/4):1,
                {chapter:Math.ceil(n/10),order:n,requires:n>1?['story'+num(n-1)]:[],
                    intro:topic+'. Hãy giúp tôi điều tra chuyện “'+title+'”.',outro:n===80?'Hành trình đã khép lại.':'Ta đã có thêm một đầu mối.'});
        });
        const chainId='npc'+num(i+1);
        const dialogue=[leads[i][0],'Hãy kiểm tra đường đi trước khi đoàn tìm kiếm xuất phát.',
            'Cho tôi xem thuốc bạn mang theo. Chúng ta có thể phải sơ cứu.',
            'Hãy rời vùng rồi trở lại kiểm tra hiện trường.',
            'Đội tìm kiếm cần thêm một người bạn đồng hành.',
            'Mang cho tôi một bình thuốc để tiếp tế cho đội.',
            'Giữ cho con đường an toàn trong lúc chúng tôi trở về.',
            'Tôi đã biết kết quả. Hãy đến gặp tôi.'];
        steps.forEach((step,j)=>add(chainId+'_'+(j+1),'npc',i,types[j],topic+' · '+step,j===6?3:1,
            {chainId,order:j+1,requires:j?[chainId+'_'+j]:[],intro:dialogue[j],outro:j===7?leads[i][1]:dialogue[j+1]}));
        side.forEach((title,j)=>add('local'+num(i+1)+'_'+(j+1),'side',i,
            ['visit','deliver','win','capture','collect'][j],title+' · '+world.getMap(map).displayName,[1,1,2,1,2][j],
            {intro:['Ghé lại trạm khi bạn tới vùng này.','Tôi cần thuốc cho đội trực đêm.',
                'Giúp đội tuần tra vượt qua hai trận đấu.','Tìm một bạn đồng hành mới cho chuyến đi.',
                'Cho tôi kiểm tra túi thuốc dự phòng của bạn.'][j],outro:'Cảm ơn bạn đã giúp đỡ người dân nơi đây.'}));
    });
    let n=0;
    for(const [type,titles] of daily){
        if(type==='visit')regions.forEach(([map],i)=>add('day'+num(++n),'daily',i,type,'Ghé '+world.getMap(map).displayName,1));
        else titles.split('|').forEach((title,i)=>add('day'+num(++n),'daily',0,type,title,i+1));
    }
    return result;
}
// Mỗi nhiệm vụ cũ chỉ ghi nhận đúng một mục tương ứng. Không tự hoàn thành các bước xen giữa.
const legacy={};
[1,6,11,17,21,30,31,36,41,50,51,47,56,61,65,66,71,75,76,80].forEach((n,i)=>legacy['main'+num(i+1)]='story'+num(n));
for(let i=1;i<=16;i++)legacy['side'+num(i)]='npc'+num(i)+'_1';
for(let i=1;i<=14;i++)legacy['side'+num(i+16)]='local'+num(i)+'_'+[5,3,2,4,3,5,3,2,2,4,2,3,5,3][i-1];
[1,2,3,11,12,19,21,29,30,4].forEach((n,i)=>legacy['daily'+num(i+1)]='day'+num(n));
module.exports={build,legacy};
