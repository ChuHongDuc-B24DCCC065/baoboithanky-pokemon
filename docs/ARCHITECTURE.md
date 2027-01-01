# Kiến trúc kỹ thuật Poké-Engine

### Tăng trưởng Gen 1

`public/js/engine/pokemon/evolutionRules.js` dùng chung cho trình duyệt và Node. Đồ thị có 72 cạnh từ 79 loài cơ bản. Loài còn nhánh dừng tại mốc 30 hoặc 60 cho tới khi xác nhận tiến hóa và trả 1 hoặc 2 viên đúng loại. Loài cuối chuỗi và năm loài huyền thoại có trần 100. Hai mươi loài độc lập có trần 50. Mega không tham gia đồ thị.

`pokemonInstance.js` tính EXP cần cho cấp kế tiếp bằng `50L + 2 max(0,L−20)²` theo mặc định. Khi bị khóa, không cộng hoặc tích trữ EXP mới. Không ghi đè dữ liệu cũ khi tải Party hoặc Box. Mốc và trạng thái khóa được tính khi đọc theo loài hiện tại. Pokémon cũ vượt mốc vẫn giữ nguyên cấp và EXP, có thể tiến hóa từng bước. HP tăng thêm theo chênh lệch HP tối đa nếu còn sống. Trong bí cảnh và sân luyện, HP bản đồ được bảo toàn.

`wildTurnService.js` ghi EXP trận chung theo kết quả lượt trên server cùng biên nhận theo cá thể hoang dã và người chơi. `trainingService.award` chia EXP trong sân luyện và bí cảnh. Chỉ các thành viên còn sống, tham chiến và chưa chạm trần mới được chia. `WILD_SHARED=0` vẫn là luồng cũ tính cục bộ. `pokemonPartyService.js` chặn thay đổi cấp và EXP từ thao tác lưu thông thường khi bật thế giới chung. Chiêu chưa học trong sân luyện, bí cảnh và tiến hóa được lưu theo instanceId trong pendingMoves của Party. API `POST /api/party/learn` xác nhận học hoặc bỏ qua theo revision.

`economyService.js` xử lý `quantity` từ 1–999 cho Kẹo EXP và trả `consumed` theo số viên cần dùng. Kẹo hiếm tăng một cấp tối đa đến 20. Khi dùng đá, máy chủ kiểm tra cấp, đá, số lượng, phiên hoạt động và phiên bản, ghi Party, túi, Pokédex, nhiệm vụ và biên nhận trong giao dịch. Client chỉ chạy hiệu ứng sau xác nhận.

`settingsSystem/battleCatalog` giữ các ghi đè evolution, growth và caps. Mỗi thay đổi lưu cấu hình trước đó ở versions và ghi adminAudit. Khôi phục tăng trưởng không ghi đè chiêu thức. Admin lưu nháp tại trình duyệt. Tải lại game sau khi xuất bản. Khi cần hoàn tác luật, chọn phiên bản cũ trong Admin và kiểm tra lại bằng Emulator. Khôi phục cấu hình không hoàn tác vật phẩm hay dạng đã nhận. Đối soát giao dịch bằng biên nhận trước khi điều chỉnh dữ liệu. Không quay về mã cũ trên dữ liệu mới nếu chưa xác minh tương thích với EXP và loài tiến hóa mới.

### Chiến đấu theo lượt và các chế độ luyện tập

Vàng bí cảnh được tính theo từng runId. `dungeonService.goldForKill` lấy chênh lệch giữa tổng được nhận và tổng đã trả để không làm tròn hụt từng trận. Các đoạn vàng gốc đến 1.500, 3.000, 4.800 và 7.800 tương ứng tỷ lệ 100%, 50%, 25% và 10%. Các mốc vàng đã nhận tương ứng là 1.500, 2.250, 2.700 và 3.000. Hết trần vẫn tích EXP và quay vật phẩm. Mở lại cùng phiên không đặt lại trần. Lượt mới bắt đầu từ 0.

- `public/js/engine/pokemon/battleRules.js` phân nhóm chiêu, chọn đòn thường và giảm hồi chiêu theo cá thể. PP trong bản lưu đội, Box và catalog cũ vẫn đọc được. Trận chung dùng `wild:turn` qua `wildTurnService.js`, kiểm tra chỗ, socket, khóa phiên và số lượt. Trạng thái trận đặc biệt lưu cùng người tham gia. Cấu hình tắt thế giới chung vẫn dùng luồng chiến đấu cũ. Ném bóng chỉ chạy hoạt cảnh sau khi có kết quả. Không tính lại xác suất trong hoạt cảnh.
- `server/services/battleTurnService.js` xử lý ưu tiên, Speed, hệ, hiệu ứng, AI và kết quả theo lượt. `battleCatalogService.js` giữ tùy chỉnh hồi chiêu tách khỏi chỉ số ORAS để giữ tương thích. `settingsService.js` bổ sung mặc định cho bản cài đặt cũ khi đọc và khôi phục. Dùng quyền và lịch sử phát hành Admin hiện có.
- Menu Luyện tập dùng `trainingUI.js`. GET `/api/battle/state` trả cả lựa chọn và phiên của tài khoản. POST `/api/battle/start`, `/action`, `/resume` và `/leave` yêu cầu xác thực và CSRF. Mỗi thao tác có actionId. Sau khi bắt đầu, client gửi thêm runId và expectedRevision. Tải lại trang rồi mở Luyện tập để tiếp tục. Đóng cửa sổ không hủy phiên. Dùng Rời sân hoặc Rời bí cảnh để kết thúc.
- `battleSessionService.js` ghi phiên tại `users/{uid}/gameState/activeBattle`, mốc ngày Việt Nam và thành tích tại `gameState/farmProgress`. Bộ đếm và chứng từ `battleRuns/{runId}/receipts/{actionId}` cập nhật cùng giao dịch đội, số dư, EXP và thư khi cần. Tiến độ luyện tập không đi qua thưởng thắng trận hoang dã. Không mở quyền ghi Firestore trực tiếp. Cần theo dõi dung lượng chứng từ nếu vận hành lâu dài.
- `trainingService.js` duy trì đội bản sao, chia EXP và trả vàng một lần khi hoàn tất đợt. `dungeonService.js` sử dụng lưới riêng trong phiên, không ghi vị trí hoặc phát tọa độ bí cảnh vào phòng bản đồ thế giới. Thời gian hồi quái, thời hạn vào lại và hết lượt dựa trên mốc server. Hết hạn được kiểm tra khi đọc hoặc thực hiện thao tác, không cần tác vụ ghi theo từng giây. Socket ghi nhận mất kết nối theo ID để socket cũ không kết thúc nhầm kết nối mới.
- `dungeonItems.js` xử lý thuốc và hồi chiêu. Max Ether và Max Elixir dùng lại khóa `ether` và `elixir`, áp dụng cả cho thư cũ. Việc đổi tên không tạo thêm bản sao hoặc làm tràn túi. Vé dùng `dungeon_ticket`, giá theo danh mục cửa hàng. Lượt mua và lượt dùng được tính riêng.

### Chiêu thức và điều kiện tiến hóa

Admin → Người chơi → Chi tiết dùng GET và PATCH /api/admin/players/:uid/progress. Đọc cần players.view. Đổi cấp 1–100 cần players.edit, đặt EXP về 0 khi cấp thay đổi. Hoàn thành nhiệm vụ cần thêm quests.edit, dùng ngày Việt Nam và revision của nhật ký. Giữ các nhiệm vụ đã nhận, hoàn thành danh mục đang bật ngoài nhiệm vụ ngày và danh sách ngày hiện tại. Người chơi tự lĩnh thưởng qua nhật ký. Các thay đổi và adminAudit được ghi cùng giao dịch.

Trong Admin → Pokémon, `GET /api/admin/pokemon/reference` trả dữ liệu ORAS và phiên bản chung. `PATCH` cùng đường dẫn nhận `kind, id, value, revision`. Dùng cùng API trên Firebase chính và Emulator. Middleware kiểm tra phiên Admin, nguồn và CSRF. `battleCatalogService` kiểm tra lại quyền `pokemon.edit` trong giao dịch ghi `settingsSystem/battleCatalog` và `adminAudit`. Khi hai người cùng sửa một phiên bản, yêu cầu đến sau nhận 409. Đóng rồi mở lại danh mục trước khi thử lại. Giá trị null khôi phục một mục về tệp gốc.

Server nạp lại cấu hình khi khởi động và áp dụng sau khi ghi thành công. Game nhận thông số mới qua `/api/economy/pokemon-catalog` khi tải lại trang. Phiên đang chơi có thể còn dùng dữ liệu cũ đến lúc tải lại, trong khi server kiểm tra tiến hóa theo điều kiện mới. Nên sửa ngoài giờ chơi. Giữ nguyên PP, mã chiêu, danh sách học chiêu, liên kết loài và cơ chế của chiêu trạng thái. Mã loài đích xác định duy nhất nhánh cần chỉnh. Các cấp trong chuỗi phải tăng dần và các nhánh cùng loài phải dùng đá khác nhau.

### Kiểm thử hành trình và dòng tiền

`npm run test:journey` chạy trên Emulator trống. Playwright đăng ký, mở nhật ký, thao tác nút nhận và gửi quà, gọi API để mua, dùng thuốc, nhận thưởng trận đấu và nhận thư. Kiểm tra số dư và số bóng sau từng bản đồ và từng nhóm ngày. Kiểm tra số mã nhiệm vụ duy nhất và số biên nhận cuối lượt. Nếu lỗi trong hành trình, ảnh ghi ở thư mục tạm của hệ điều hành với tên `journey-error.png`.

Tài khoản bắt đầu cấp 1, không có vàng hay vật phẩm. Bài thử cấp Pokémon đồng hành, dùng cấp hoang dã giữa khoảng của vùng, làm song song các nhiệm vụ đang mở và nhận thư theo lô. Khi thiếu vàng, bài thử tạo thêm giao dịch thắng trận. Dùng dịch vụ server để mô phỏng ghé vùng, nói chuyện, giao vật phẩm và bắt Pokémon thường bằng `Capture.submit` với bộ sinh số ngẫu nhiên mặc định của server. Mục tiêu còn khoảng 10% HP. Mỗi lần trượt tiêu hao một Bóng Poké và lượt tiếp theo dùng mã giao dịch mới. Đội được giải phóng chỗ sau mỗi lần bắt. Chia 50 mẫu ngày thành 10 nhóm, đặt lại bộ đếm ngày giữa các nhóm. Kết quả không đo thời gian di chuyển, AI trận đấu hay lịch ngẫu nhiên thực tế. Vàng và đồ rơi thay đổi theo lần chạy.

### Giá và thưởng trên Emulator

Trong `economyService.calculateBattleReward`, với cấp hoang dã L, vàng mỗi trận bằng `10 × min(L, 11) + max(0, 11 − L) + R`. R là số nguyên ngẫu nhiên từ 0 đến 5 × L, gồm hai đầu. Cấp 1–11 giữ nguyên thu nhập. Từ cấp 12, vàng trung bình tăng thêm 2,5 mỗi cấp thay vì 12,5. Cấp 30 nhận 110–260 vàng thay cho 300–450. Thay đổi chỉ áp dụng cho giao dịch mới. Giao dịch gửi lại dùng biên nhận đã lưu.

Trong `test:journey`, `oldBalance` là số dư giả định nếu cùng các trận, lượt quay, vật phẩm và giao dịch mua bán được tính theo công thức cũ. Dùng số này để tách tác động của công thức khỏi biến động giữa hai lượt chơi. Không mô phỏng người chơi thay đổi cách mua đồ khi thu nhập thay đổi.

Giá mua/bán mặc định trong `itemCatalog.js` là 150/75, 200/100 và 300/150 vàng theo thứ tự Poké, Great, Ultra. Giá riêng do Admin lưu vẫn được ưu tiên. `story01` tặng thêm hai thuốc và ba bóng cơ bản. Bài thử nhận ngay thư này trước khi mua đồ, các thư khác nhận sau mỗi vùng hoặc nhóm ngày.

Bốn vùng đầu thưởng 150 vàng cho mỗi nhiệm vụ giao đồ và 75 vàng cho mỗi nhiệm vụ bắt. Nhiệm vụ ngày thưởng theo mục tiêu n, mua được 35 × n, bắt được 40 × n, còn lại được 25 + 5 × (n − 1). Một hành động có thể tính cho nhiều nhiệm vụ đang mở.

Khi khởi động, `questCatalogService.seed` đánh dấu `rewardRevision: 2` trên danh mục. Với schema 2 đã có, chỉ nâng các mục v1 khớp nguyên mẫu cũ và không có bản nháp, lưu bản trước vào `versions`. Nhiệm vụ đã nhận tiếp tục dùng quyền lợi tại lúc nhận, kể cả khi danh mục mới có thưởng cao hơn. Để hoàn tác riêng từng mục đã nâng, chọn phiên bản cũ trong Admin. Với danh mục mới tạo, khôi phục bản sao trước thay đổi cùng cấu hình giá nếu cần quay lại toàn bộ.

### Nhiệm vụ, tiến trình nhân vật và Admin

Khi khởi động, server nạp Cài đặt và danh mục chiến đấu từ dự án Firebase đã cấu hình, sau đó khởi tạo hoặc nâng cấp nhiệm vụ và chạy đối soát quà ngày. Lần đầu chạy có thể ghi danh mục vào Firestore và kích hoạt thế giới chung. Sao lưu dữ liệu trước khi nâng cấp. Mỗi dự án giữ dữ liệu riêng, không tự sao chép tài khoản, phân quyền hay nội dung từ Emulator.

Server nạp bản đồ đã xuất bản trước khi mở cổng HTTP, dù bật hay tắt `WILD_SHARED`. Các tệp JSON bản đồ và NPC được trả từ cùng bộ dữ liệu đang chạy. Duy trì một tiến trình điều phối Socket.IO cho mỗi cơ sở dữ liệu và lưu bền vững thư mục `public/img/maps` để giữ ảnh PNG Admin tải lên khi triển khai lại. Kiểm thử chỉ dùng Emulator riêng.

**Nhiệm vụ.** `server/data/quests/journey.js` cung cấp 80 bước chính tuyến, 128 bước NPC, 80 nhiệm vụ phụ và 50 mẫu ngày. `questCatalogService.seed` ghi bản gốc vào `questReleases/journey-v1/entries` và danh mục phục vụ game vào `questCatalog/published`. Bản cũ chưa tùy chỉnh được sao lưu ở `backups/legacy`. Khi phát hiện Admin đã chỉnh sửa hoặc có nháp, server giữ catalog cũ để đối soát. Hãy giữ danh mục và hồ sơ người chơi cùng phiên bản khi phục hồi.

Trong `users/{uid}/gameState/quests`, nhiệm vụ đã nhận giữ nguyên mục tiêu và quà. Mỗi lần đồng bộ, bảng ánh xạ cũ chỉ đánh dấu nhiệm vụ tương đương đã xong, không phát lại thưởng. Quyền vùng cũ dựa vào năm mã main cũ. Với tuyến mới, server đối chiếu story30/50/55/65/75 và cấp 10/15/18/22/25. Mốc mới áp dụng cho schema 2. Bốc thăm năm mẫu mỗi UID, bỏ vùng chưa mở. Ngày đổi theo UTC+7. Bộ xử lý `questDailyDue` chạy mỗi phút, tối đa 50 người một đợt. Khi đăng nhập lại, nhật ký cũng đối soát quà chưa gửi. Mã thư ngày chứa ngày thực hiện.

**Nhân vật.** Đăng ký tạo `users/{uid}/gameState/character` ở cấp 1. Hồ sơ cũ xác nhận bản lưu trực tiếp từ nhật ký. POST `/api/quests/character` kiểm tra cấp 1–100 và 0 ≤ EXP < cấp × 50, ở cấp 100 chỉ chấp nhận 0. Biên nhận nhập và dữ liệu nhân vật được ghi chung. Nếu chưa nhập mà thắng trận, phần EXP mới được giữ riêng. Thưởng sau đó theo giao dịch battleToken, không cộng hai lần trên client. Kiểm tra giá trị không xác minh được nguồn gốc EXP trước khi chuyển đổi.

**Quản trị.** `requireAdmin` kiểm tra phiên, claim và trạng thái tài khoản. Router kiểm tra quyền theo thao tác qua `adminPermissionService`. Quyền Owner do một tài liệu `adminSystem/owner` quyết định. Tài khoản có claim quản trị cũ chưa phân vai mặc định là Admin. Quyền riêng lưu ở `adminRoles/{uid}`. Chuyển Owner và phân vai dùng chung revision. Giữ quy tắc Firestore chặn client ghi trực tiếp. Khi dự án chưa có Owner, đặt POKE_OWNER_UID thành UID của một Admin đang hoạt động rồi dùng `node scripts/init-owner.js --project <project-id>` với đúng mã dự án đang cấu hình. Lệnh không tạo tài khoản hoặc thay thế Owner. Chỉ Owner hiện tại có thể chuyển quyền trong Admin. Với tài khoản thử, khởi tạo bằng `node scripts/init-emulator-owner.js` trong môi trường Emulator demo với UID do người vận hành đặt ở biến POKE_OWNER_UID. Cờ `--fixture` chỉ dành cho dữ liệu thử trống, không đặt mật khẩu.

**Thế giới.** Nháp riêng tại `worldDrafts/{uid}`. Mỗi lần xuất bản có thời điểm hiệu lực sau 30 giây tại `worldState/current`. Kiểm tra quyền, ảnh, đồ thị cổng, NPC, tính liên thông và Pokémon đang hoạt động trước khi đổi phiên bản. Các bản thay đổi lưu trong `worldReleases`, v0 lưu trạng thái gốc. Server khởi động lại áp dụng tuần tự từ lịch sử. Ảnh PNG tải lên nằm trong `public/img/maps` theo tên dựa trên nội dung. Sao lưu ảnh cùng dữ liệu Emulator. Client đang bận chờ về trạng thái NORMAL rồi lấy lại thế giới, giữ nguyên phiên và báo world:ready. Bản đồ đã thêm có thể cần đối soát cổng trước khi khôi phục bản cũ.

**Cài đặt.** `settingsSystem/current` lưu 14 thông số có kiểm tra giới hạn. Lịch sử ở `settingsReleases`, quyền và các lần xuất bản ở `adminAudit`. Tỷ lệ bắt thường và thời hạn khôi phục gắn với cá thể khi sinh. Không sửa luật bắt đặc biệt đang diễn ra. Cấu hình quà và catalog vẫn dùng các service chuyên trách.

### Pokémon hoang dã dùng chung

Mặc định `WILD_SHARED=1` trên cả hai môi trường để áp dụng cấu hình sinh Pokémon, bắt và khôi phục từ Admin. Đặt `WILD_SHARED=0` nếu cần duy trì luồng cũ dùng wildPokemon.json. Chỉ chạy một tiến trình điều phối cho mỗi cơ sở dữ liệu.

- public/res/pokemon/wildShared.json chứa 16 map và 79 mã loài dạng gốc. Mỗi mã trỏ đến chỉ số trong tiers. Mỗi hàng lần lượt ghi xác suất xuất hiện tính theo phần vạn, số giây mở suất, số người và ngưỡng bắt bằng Poké Ball, Great Ball, Ultra Ball nếu áp dụng. Hàng 0 lấp chỗ trống bằng các loài thường đồng trọng số. Nhóm 2–4 có 5 lần ném riêng mỗi người.
- Admin → Bản Đồ → Pokémon hoang dã chỉnh wild.species theo từng vùng. Mỗi loài chỉ ở một vùng, ba loài khởi đầu ở test, mỗi vùng có Pokémon cần giữ ít nhất một loài Thường. Nhóm 2–4 chỉ ở vùng có khóa nhiệm vụ. Thuộc tính tùy chọn wild.levels theo mã loài chứa min và max nguyên từ 1 đến 30, đi theo loài khi chuyển vùng. Nếu thiếu, nhóm 0–1 dùng cấp vùng và nhóm 2–4 dùng cấp 1. Thay đổi chỉ áp dụng cho lượt sinh mới sau khi kích hoạt bản đồ.
- server/services/wildSpawnService.js tính trước ô đặt hợp lệ và làm mới theo spawnSeconds (mặc định 30 giây) kể cả khi map trống. server/socket/wildSync.js gửi ảnh trạng thái qua wild:sync và thay đổi theo phiên bản qua wild:delta trên phòng map hiện có. Khi phiên bản bị nhảy, client tải lại trạng thái. Không truyền danh sách UID.
- Admin → Cài Đặt → Pokémon nhập phần trăm cho mỗi loài mỗi lượt, bước 0,01%. settingsService lưu số nguyên trên 10.000 và lấy mặc định từ wildShared.json (Hiếm 10%, Đặc biệt 2%, Huyền thoại 0,5%, Cực hiếm 0,1%). Khi tải cấu hình cũ thiếu special, rare bằng 500 được coi là mặc định cũ và chuyển thành 1000. Tỷ lệ đã xuất bản áp dụng từ lượt quay kế tiếp. Nhóm Thường lấp chỗ còn lại.
- wildEncounterService.js xếp yêu cầu theo mã cá thể, kiểm tra vị trí máy chủ và giữ suất theo UID. Nhiều người đứng cùng ô. Một người thất bại không trả lại suất. Hết thời hạn chỉ dừng cấp mới. Trận đã nhận tiếp tục cho tới khi có người bắt hoặc hết người tham gia. Socket.IO wild:join trả thông tin suất khi thành công hoặc (null, mã lý do) khi từ chối.
- POST /api/party/wild/throw kiểm tra phiên, CSRF và X-Expected-Uid. wildCaptureService.js xác nhận chủ, bóng, đội hình, Pokédex và tiến độ bắt trong giao dịch Firestore. Gửi lại cùng captureId trả biên nhận cũ. Mọi nhóm đều lưu kết quả giao dịch. Chiến đấu thường vẫn do trình duyệt mô phỏng, bao gồm báo HP khi ném bóng. Đây chưa phải cơ chế xác minh toàn bộ trận trên server.
- wildRecoveryService.js lưu 11 loài đặc biệt tại wildEncounters/{spawnId} và participants/{uid}. Mất kết nối có 300 giây để trở lại khi cá thể chưa có chủ. Sau sự cố tiến trình, dùng mốc gần nhất giữa checkpoint và wildRuntime/clock, sai số theo nhịp ghi 10 giây. Không xét bù trong lúc tắt server. Cá thể thường và hiếm tạo lại từ RAM.

Khi quay lại bản cũ, ngừng nhận trận mới, đợi kết thúc hoặc đối soát các giao dịch, sau đó khởi động với WILD_SHARED=0 và tải lại client. Giữ dữ liệu Firestore và biên nhận để không mất Pokémon đã nhận.

### HUD và hộp thoại trong game

`boot.js` tính `--map-fit` theo vùng trống giữa các thanh HUD. Khi đổi breakpoint trong `rpg-theme.css`, cập nhật điều kiện tương ứng trong `applyGameScale`. Tỷ lệ thủ công chỉ là giới hạn trên để bản đồ không lấn vào menu.

`await window.gameDialog(message, title, action, danger)` trả về true khi người chơi bấm nút xác nhận. Hủy và Esc trả về false. Bỏ qua action để hiện thông báo một nút. Nội dung động dùng textContent.

### Khôi phục vị trí và di chuyển theo ô

Login, kiểm tra phiên và Socket.IO dùng chung `worldRegistryService.normalizeSavedPosition`. Server giữ lớp collision và ô NPC chặn trong bộ nhớ theo map. Xuất bản từ Admin cập nhật bộ nhớ ngay khi đến hạn. Nếu ô lưu cũ bị chặn, server tìm ô đất gần nhất theo chiều rộng, loại cổng ra khỏi các ô thay thế. Bộ kiểm tra bản đồ xác nhận các ô đi được nối với spawn mặc định. Tọa độ ngoài biên dùng spawn của map, map lạ dùng điểm đầu thế giới. Việc đọc không ghi đè bản lưu.

Client giữ vị trí logic theo ô. Mỗi bước hợp lệ phát một sự kiện di chuyển, nội suy nhân vật và camera trong cùng khung hình rồi gọi hook hoàn tất và hẹn lưu sau 2 giây. Shift khi trang bị giày chạy giảm thời lượng từ 270 xuống 180 ms. Người chơi từ xa tiếp tục dùng luồng Socket.IO cũ.

### Thế giới, nhiệm vụ và hộp thư

- `public/res/world.json` cung cấp liên kết hai chiều và tọa độ của 16 bản đồ. `scripts/build-regions.cjs` dùng Canvas trong trình duyệt Playwright để tạo atlas và tài nguyên cho 10 khu vực mới. Chỉ chạy lại khi cần tạo lại tài nguyên vì script ghi lại dữ liệu của 10 khu vực. Khi chơi, game đọc PNG và JSON trực tiếp. `worldAtlas.js` lưu các khu vực từng ghé theo UID trên trình duyệt, tìm đường qua các cổng đang mở và cập nhật vị trí trên bản đồ nhỏ. Quyền vào map do server kiểm tra độc lập.
- `questCatalog/published` chứa danh mục hiện hành và revision. Các collection con drafts, versions và audit lưu bản nháp, phiên bản đã thay thế và thao tác Admin. Khôi phục tạo phiên bản mới. Mã nhiệm vụ và loại nhiệm vụ đã xuất bản phải ổn định. Các nhiệm vụ mở cổng và phụ thuộc bắt buộc được kiểm tra trước khi xuất bản.
- Bộ đếm counts/total và counts/YYYY-MM-DD dùng mốc giờ Việt Nam. Cập nhật bộ đếm trong giao dịch nghiệp vụ sau khi kiểm tra trùng. Chiến thắng dựa trên giao dịch thưởng battle-reward, server không tái hiện trận đấu. Tương tác NPC và ghé map lấy vị trí từ Socket.IO. Giao vật phẩm trừ hàng và cập nhật nhiệm vụ trong cùng giao dịch. Các mã main06, main10, main12, main15 và main18 giữ quyền vào vùng đã mở trước khi chuyển đổi.
- `POST /api/quests` đồng bộ nhật ký, nhận, ghim và lĩnh thưởng. Giao diện dùng J, mặc định 3 ghim. Trình duyệt đang hoạt động hẹn đồng bộ lúc nửa đêm. Server xử lý tài khoản offline qua hàng đợi theo ngày và kiểm tra lại khi đăng nhập.
- `users/{uid}/mailbox/{id}` lưu thư. Mã quà tạo thư cùng giao dịch với biên nhận đổi mã cũ. Nhiệm vụ tạo thư cùng cập nhật tiến độ. Nhận thư kiểm tra revision, giới hạn từng loại trong quà (itemStack mặc định 99.999, Admin chỉnh từ 1 đến 99.999, không giới hạn tổng), cập nhật economy và tạo mailReceipts trong một giao dịch. GET /api/economy/limits cung cấp trần hiện hành cho túi. Hạ trần giữ nguyên lượng đã có. Nếu vượt, phản hồi 409 kèm blocked nêu loại, lượng hiện có, lượng nhận, giới hạn và số dư vượt trần. Nhận tất cả xử lý độc lập từng thư. Thư đã nhận bị ẩn sau 30 ngày và được dọn từng đợt khi mở hộp thư. Thư chưa nhận không hết hạn. Xóa thư không xóa biên nhận. Vàng và kinh nghiệm chiến đấu vẫn theo đường hiện hữu.
- `/api/admin/mail` và `/api/admin/quests` dùng quyền Admin và kiểm tra origin, CSRF cho các lệnh ghi. `mailCampaigns/{id}/recipients` lưu trạng thái phát theo UID. `mailAudit` lưu người thao tác. Chỉ thu hồi quà sự kiện và Admin chưa nhận. Đợt gửi đang dở có thể tiếp tục từ lịch sử với cùng ID.

*Cập nhật: 09-12-2026. Source code là căn cứ chính. DONE/PARTIAL mô tả implementation trong source, không xác nhận runtime.*

## Mục lục

1. Stack và kiến trúc tổng thể
2. Cấu trúc thư mục
3. Client modules
4. Server modules
5. HTTP API và Socket.IO
6. Firebase và data model
7. Data flows
8. Security và trust boundary
9. Known limitations và trạng thái xác minh
10. Tài liệu liên quan

## 1. Stack và kiến trúc tổng thể

| Lớp | Công nghệ và vai trò |
|---|---|
| Browser client | JavaScript ES6 dạng script globals/prototype, HTML, CSS; world/battle UI dựng DOM |
| Game engine | Game state/update loop, map/tile, character, keyboard, camera, overworld |
| Client networking | Fetch same-origin với session cookie/CSRF; Socket.IO client cho movement/presence |
| Backend | Node.js, Express 4.17.1, HTTP server, Socket.IO 2.3 |
| Identity | Firebase Authentication qua Admin SDK và auth flow; session cookie poke.sid |
| Persistence | Cloud Firestore qua Firebase Admin SDK server-side |
| Catalog | Static JSON trong public/res + Firestore metadata overrides cho species/items |
| External libraries | dotenv; jQuery 3.1.1 và Async.js 2.6.2 tải từ CDN |

Không thấy bundler/ES modules trong entry game. Script order trong public/index.html là một dependency của client. World dùng DOM/CSS và viewport gốc 272×240; không thấy Canvas renderer trong battle hiện tại. Runtime, port đang lắng nghe và browser rendering chưa xác minh.

~~~mermaid
flowchart LR
  B[Browser: HTML CSS DOM] --> G[Game engine and UI modules]
  G -->|HTTP session cookie and CSRF| R[Express routers]
  G <-->|Socket.IO| S[Socket.IO server]
  R --> C[Controllers]
  C --> V[Services]
  V --> A[Firebase Authentication]
  V --> F[(Cloud Firestore Admin SDK)]
  S --> W[World registry and map rooms]
  W --> S
  G -->|static JSON and assets| P[Express public files]
~~~

~~~mermaid
flowchart TB
  subgraph Client
    H[public/index.html] --> BOOT[boot.js]
    BOOT --> GAME[Game: index.js]
    GAME --> MAP[load/map/gamedata]
    GAME --> WORLD[gameobjects/keyboard/camera]
    GAME --> UI[HUD, party, pokedex, battle, inventory]
    GAME --> NET[online.js]
  end
  subgraph Server
    APP[app.js] --> AUTH[authRoutes/controller]
    APP --> ECON[economyRoutes/controller]
    APP --> PARTY[partyRoutes/controller]
    APP --> ADMIN[adminRoutes/controller]
    AUTH --> SERVICES[Firebase and domain services]
    ECON --> SERVICES
    PARTY --> SERVICES
    ADMIN --> SERVICES
    APP --> SOCKET[Socket Core and Move]
  end
  NET -->|fetch| APP
  NET <-->|Socket.IO| SOCKET
  SERVICES --> FB[Firebase Auth and Firestore]
~~~

## 2. Cấu trúc thư mục

| Path | Trách nhiệm |
|---|---|
| app.js | Express/HTTP/Socket.IO bootstrap, auth integration, routers, static public và graceful shutdown |
| public/index.html | Game DOM roots, stylesheet và ordered script loading |
| public/js/auth/ | Client register/login flows |
| public/js/engine/ | Game state, loading, map, movement, camera, characters, online, overworld |
| public/js/engine/pokemon/ | Pokémon instance và Party synchronization client |
| public/js/engine/ui/ | HUD, modal, starter, Party/Pokédex/battle, inventory/shop/equipment/character |
| public/res/ | World/map/NPC JSON, species/moves/learnsets/wild config và assets |
| server/routes/ | HTTP endpoints và middleware chain |
| server/controllers/ | HTTP request parsing/response/error mapping |
| server/services/ | Firebase auth, registration saga, party/economy/catalog/admin/world logic |
| server/middleware/ | Session/auth, admin authorization, origin/CSRF guards |
| server/config/firebase.js | Firebase Admin lifecycle, emulator/production validation |
| server/core/ | Socket event constants, room/movement/transition handlers |
| server/socket/ | Active socket registry, logout-all disconnect |
| server/tests/ | Source tests, simulation tests và emulator-oriented tests |
| docs/ | Game overview, architecture và detailed source audit |

Một số file hiện untracked/đã sửa tại thời điểm audit, gồm catalog JSON/service, assets và scratch artifacts. Xem phần Git trong PROJECT_TECHNICAL_AUDIT.md; không coi chúng là rác hoặc tự xóa.

## 3. Client modules

### Bootstrap và Game lifecycle

- public/index.html nạp jQuery, Async, Socket.IO, engine modules và UI modules; boot.js được nạp sau dependency.
- boot.js tạo Game, gọi load(), rồi start() và $release() khi load thành công; lỗi khởi tạo hiển thị fatal/init error.
- Game nằm trong public/js/engine/index.js; giữ state NORMAL/DIALOGUE/BATTLE, nối UI services và game loop.
- public/js/engine/load.js nạp player/auth, economy/party/catalog, world/map/NPC/assets; lỗi catalog/auth có thể ngăn game tiếp tục.
- public/js/engine/gamedata.js chứa constants và map/event configuration.

### Overworld

- map.js và load.js phân tích world registry/map JSON và dựng scene.
- gameobjects.js định nghĩa Character/Player/NPC; DOM/CSS biểu diễn nhân vật.
- keyboard.js xử lý WASD, phím mũi tên và chạm hoặc nhấp trên bản đồ. Tọa độ ô tính từ khung hiển thị của #map. Mỗi bước tìm đường theo chiều rộng, tránh ô chặn, NPC và Pokémon. Player.walk vẫn kiểm tra va chạm, nhịp server và gửi từng bước. Khi xác nhận giao đấu, nhân vật đến ô kề và quay về đúng cá thể. Chuyển map hoặc sửa vị trí sẽ hủy đường đi.
- camera.js bám player bằng jQuery scroll/animation.
- NPC dialogue do engine/UI xử lý ở client. Không có backend quest state trong code path khảo sát.
- movement.js vẫn có trong repository nhưng không nằm trong script list được nạp ở public/index.html đã khảo sát. Không kết luận file phải bị xóa.

### Pokémon data và instance

| File | Vai trò |
|---|---|
| public/res/pokemon/species.json | 164 record: 151 base Gen 1 và 13 Mega; types, six base stats, assets/metadata |
| public/res/pokemon/moves.json | 445 moves, metadata X/Y và ORAS |
| public/res/pokemon/learnsets.gen1.json | Learnset metadata Generation 6, X/Y và ORAS; Mega records kế thừa species gốc |
| server/services/pokemonCatalogService.js | Base species + Firestore override, validation/effective catalog |
| server/services/pokemonMoveCatalogService.js | Schema, duplicate/reference/version-group/learnset validation |
| public/js/engine/pokemon/pokemonInstance.js | Instance, calculated stats/HP, moves/PP, EXP/level, serialization |

Growth tier chọn từ legendary và BST; stat được tính từ species base stats mỗi lần tạo/recalculate. EXP threshold hiện dùng level × 50, tối đa level 100. Moves giới hạn 4; learnset/PP dùng ORAS metadata. Không tìm thấy IV/EV/Nature hoặc evolution engine trong module đã khảo sát. Tên learnsets.gen1.json không phản ánh generation metadata.

### Starter, Party và UI

- starterSelectionUI.js tạo starter level 5, gọi Party service và ghi starterChosen.
- Client Party service restore snapshot, serialize mutation, retry pending operation, xử lý revision conflict và legacy migration; API là nguồn authoritative cho Party.
- Server party service giữ validation và Firestore transaction; route/controller tách HTTP khỏi domain logic.
- pokemonUI.js/modalManager.js và status UI cho xem/quản lý Party; Pokédex UI là module riêng.
- Party giới hạn 6, moves tối đa 4; server validate species metadata, stats/HP, learnset, duplicate move, PP và active ID.
- Firestore Party path: users/{uid}/gameState/pokemonParty; operation records nằm subcollection.
- PokemonPartyService chạy passive recovery mỗi giây ngoài state BATTLE: Pokémon còn sống hồi max(1, floor(maxHp × 0.01)) HP mỗi giây; Pokémon fainted được revive sau 120000 ms với lượng hồi ban đầu. FaintedAt được serialize trong Pokémon record và thay đổi HP/faint/revive gọi notifyChange để Party được lưu. Hành vi nằm ở public/js/engine/pokemon/pokemonPartyService.js; runtime chưa xác minh.
- PokemonInstance hỗ trợ legacy base stat field special làm fallback cho specialAttack và specialDefense nếu các field mới không có. Đây là tương thích dữ liệu, không phải hai stats chiến đấu hiện hành.

### Overworld Pokémon, battle, capture

- overworldPokemon.js đọc public/res/pokemon/wildPokemon.json, spawn theo config/map và hook interaction để mở battle với Pokémon ở tile kế cận.
- Không thấy encounter random theo bước chân trong hook này.
- miniBattleUI.js quản lý battle state/turn, move selection, attack/wild response, HP, accuracy/damage, item bag, run, result/end sync.
- Capture roll hiện được thực hiện phía client với Math.random() và HP ratio. Economy endpoint server quản lý consume/refund Poké Ball; Party endpoint lưu Pokémon sau capture. Server không xác nhận capture probability/result.
- Thắng trận: economy reward gọi server; Pokémon tham chiến được cấp EXP ở client; Party cuối trận sync lên server.
- Battle UI render DOM; không thấy Canvas battle scene trong code hiện tại.

### Pokédex

- pokedexProgressService.js định nghĩa UNKNOWN/SEEN/CAUGHT; CAUGHT imply SEEN.
- Battle start gọi markSeen; Party add thành công gọi markCaught.
- Progress dùng localStorage theo user ID. Không có Pokédex API/Firestore path trong source hiện tại.
- pokedexUI.js render list/detail dựa trên species catalog và local status.

### Inventory/economy UI

- itemCatalog.js nắm item IDs/gameplay metadata; itemEffectRegistry.js ánh xạ effects.
- inventoryService.js gọi /api/economy; inventoryUI.js, itemEncyclopediaUI.js, shopUI.js, equipmentUI.js và hud.js hiển thị/điều khiển.
- Item use effects có phần client-side. Currency/items/equipment/reward/ball mutations có server transactions.

## 4. Server modules

| Layer | Files | Vai trò |
|---|---|---|
| App | app.js | Tạo Express/HTTP/Socket.IO, request parsing, static files, auth/session/socket handshake và router mount |
| Routes | server/routes/authRoutes.js, economyRoutes.js, pokemonPartyRoutes.js, adminRoutes.js | Khai báo path, auth/admin/CSRF/origin middleware |
| Controllers | server/controllers/*Controller.js | Đọc request, gọi service, map kết quả/lỗi HTTP |
| Services | server/services/*Service.js | Validation, orchestration, Firebase reads/writes và nghiệp vụ |
| Middleware | server/middleware/authMiddleware.js, adminMiddleware.js, csrfMiddleware.js | Session verification, role/status check, origin/CSRF |
| Firebase config | server/config/firebase.js | Admin singleton, mode detection, credentials/endpoints |
| Socket | server/core/index.js, move.js, events.json, server/socket/activeSockets.js | Map rooms, move relay, transition/snapshot, revocation |

Auth registration dùng registrationSagaService để reserve username, tạo Firebase Auth user, tạo profile/economy và xử lý compensation/reconciliation. Login xác thực Firebase rồi phát session cookie. Auth middleware giải mã cookie, kiểm tra user; Party/economy routes lấy UID từ authenticated session.

## 5. HTTP API và Socket.IO

### 5.1 HTTP endpoint inventory

Tất cả path dưới đây lấy từ routers mount trong app.js. Các mutation yêu cầu authentication và CSRF, trừ endpoint bootstrap token; admin routes có requireAdmin. Request/response schema chi tiết của từng controller là căn cứ cuối cùng.

| Method | Endpoint | Bảo vệ | Mục đích |
|---|---|---|---|
| GET | /api/auth/csrf-token | CSRF cookie bootstrap | Lấy CSRF token |
| POST | /api/auth/register | CSRF | Đăng ký qua registration saga |
| POST | /api/auth/login | CSRF | Firebase sign-in/session cookie |
| POST | /api/auth/logout | Auth + CSRF | Logout session |
| POST | /api/auth/logout-all | Auth + CSRF | Revoke sessions/disconnect sockets |
| POST | /api/auth/position | Auth + CSRF | Ghi player position vào profile |
| GET | /api/auth/me | Auth | Lấy user/player data |
| GET | /api/economy/ | Auth | Economy snapshot |
| GET | /api/economy/item-catalog | Auth | Item catalog effective |
| GET | /api/economy/pokemon-catalog | Auth | Species, moves và learnsets |
| POST | /api/economy/migrate-inventory | Auth + CSRF | Import legacy inventory |
| POST | /api/economy/use-item | Auth + CSRF | Item mutation |
| POST | /api/economy/equip, /unequip | Auth + CSRF | Equipment mutation |
| POST | /api/economy/buy-item, /sell-item | Auth + CSRF | Shop transactions |
| POST | /api/economy/battle-reward | Auth + CSRF | Battle reward |
| POST | /api/economy/capture-ball | Auth + CSRF | Consume/refund ball theo captureId/action |
| GET | /api/party/ | Auth | Party snapshot |
| GET | /api/party/capture/:captureId | Auth | Trạng thái lượt bắt và receipt theo UID session |
| POST | /api/party/mutation | Auth + CSRF | Party update hoặc nhận Pokémon theo captureId |
| POST | /api/party/migration | Auth + CSRF | Legacy Party migration |
| GET | /api/admin/me, /overview, /pokemon, /items, /players, /players/:uid | Admin | Admin identity, dashboard, catalogs, players |
| PATCH | /api/admin/pokemon/:speciesId, /items/:itemId, /players/:uid/status | Admin + Origin + CSRF | Admin update |

Party mutation nhận operationId, expectedRevision, pokemon[], activePokemonId, starterChosen. Response dùng success/message/data pattern; service/controller có error codes như validation failures, REVISION_CONFLICT, PARTY_DATA_INVALID và ECONOMY_DATA_INVALID. Không thấy route Pokédex.

### 5.2 Socket.IO events

| Event | Hướng | Payload/ack | Ý nghĩa |
|---|---|---|---|
| PLAYER_MOVE | Client → server → cùng map peers | x,y,direction; server lấy uid/character/map từ socket | Di chuyển |
| PLAYER_JOIN | Server → peers | player state | Người chơi vào room |
| PLAYER_LEAVE | Server → peers | uid,mapId | Rời room/disconnect |
| MAP_SYNC | Client → server ack | ack {ok,mapId,players} | Snapshot |
| MAP_TRANSITION | Client → server ack | transitionId hoặc fastTravelMapId | Kiểm tra cổng khi đi bộ hoặc dùng điểm default khi dịch chuyển nhanh. Server kiểm tra quyền vào map trước khi đổi phòng. |
| AUTH_REVOKED | Server → client | revoke notification | Logout-all |

move.js kiểm tra socket auth state, tọa độ, hướng, bước kế tiếp và worldRegistryService.isWalkable trước broadcast. Server duy trì map room/socket position; đây không chỉ là broadcast nguyên payload client. Không thấy battle multiplayer.

## 6. Firebase và data model

### 6.1 Authentication và session

- Firebase Auth tạo/xác minh tài khoản; auth service xử lý identity/session.
- Session cookie tên poke.sid được backend phát sau login và kiểm tra trong middleware.
- Request game API có UID từ session đã xác thực; admin API thêm role/status authorization.
- Logout xóa session hiện tại; logout-all thu hồi phiên và disconnect active sockets theo in-memory registry.

### 6.2 Firestore documents

| Path | Fields chính theo source | Chức năng |
|---|---|---|
| users/{uid} | uid, username, character, isActive, position{x,y,map,facing}, timestamps/profile fields | User profile và vị trí |
| users/{uid}/gameState/pokemonParty | schemaVersion, pokemon[], activePokemonId, starterChosen, migration, revision, updatedAt | Party |
| .../pokemonParty/operations/{operationId} | operationId, payloadHash, revision, result snapshot/timestamp | Party idempotency |
| users/{uid}/gameState/economy | schemaVersion, balance, items, equipment, migration, updatedAt | Economy |
| .../economy/operations/{operationId} | operation result/idempotency metadata | Economy retries |
| .../economy/captureAttempts/{captureId} | status/timestamps | Consume/refund ball tracking |
| usernames/{normalizedUsername} | reservation/ownership/status metadata | Unique username |
| registrationOperations/{key} | saga status, UID, compensation/reconciliation state | Registration workflow |
| systemCatalogs/pokemonSpecies | species metadata overrides/schema/timestamps | Pokémon admin catalog |
| systemCatalogs/itemCatalog | name/description/shop overrides | Item admin catalog |

Economy khởi tạo balance=0, items object và equipment slots armor/shoes/accessory/held_item. Catalog static files giữ nguồn gốc ID/gameplay; Firestore lưu editable metadata overrides. Party/economy service dùng transaction và server timestamps.

~~~mermaid
erDiagram
  USERS ||--o{ GAME_STATE : owns
  GAME_STATE ||--|| PARTY : contains
  GAME_STATE ||--|| ECONOMY : contains
  PARTY ||--o{ PARTY_OPERATIONS : records
  ECONOMY ||--o{ ECONOMY_OPERATIONS : records
  ECONOMY ||--o{ CAPTURE_ATTEMPTS : records
  USERNAMES }o--|| USERS : reserves
  SYSTEM_CATALOGS ||--o{ CATALOG_OVERRIDES : stores
~~~

### 6.3 Catalogs và local state

- Species base: public/res/pokemon/species.json; moves/learnsets là static JSON được server đọc/validate.
- Species override document: systemCatalogs/pokemonSpecies; item override: systemCatalogs/itemCatalog.
- Pokédex localStorage key pattern: poke_proto_{userId}_pokedex.
- Legacy Party/inventory keys phục vụ migration; economy pending-operation keys hỗ trợ retry.
- In-memory state gồm battle/game transient state và activeSocketsByUid; không được coi là persistence.

### 6.4 Firestore Rules và Admin SDK

firestore.rules từ chối client read/write. Server dùng Firebase Admin SDK. firebase.json khai báo Auth emulator 127.0.0.1:9099, Firestore 127.0.0.1:8080 và emulator UI 127.0.0.1:4000. Emulator/runtime chưa chạy trong lần cập nhật.

~~~mermaid
sequenceDiagram
  actor U as Người chơi
  participant C as Browser client
  participant R as Express auth route
  participant S as Auth service/controller
  participant A as Firebase Auth
  participant F as Firestore
  U->>C: Login form và CSRF
  C->>R: POST /api/auth/login
  R->>S: Xác thực request
  S->>A: Verify credentials / create session
  S->>F: Đọc user profile
  S-->>C: Response và session cookie
  C->>R: API request có cookie
  R->>S: Middleware xác minh session và UID
~~~

## 7. Data flows

### 7.1 Game initialization/load

1. boot.js tạo Game và gọi load().
2. Client lấy /api/auth/me; server kiểm tra session và đọc profile/position.
3. Client tải economy/item catalog, Party snapshot và Pokémon catalog.
4. Server đọc/tạo Party/economy qua Firestore; move/learnset JSON được đọc/validate từ files.
5. Client nạp world registry/map/NPC/assets; sau đó Game bắt đầu loop.
6. Load/catalog/auth failure có thể chặn game init.

### 7.2 Starter và Party

Guide dialogue mở starter UI → client tạo instance → Party client POST mutation → auth/CSRF middleware → controller/service validate → Firestore transaction → snapshot quay về client. StarterChosen được ghi qua Party mutation. Caught status của starter được ghi local sau Party success.

### 7.3 Encounter và battle

Overworld interaction kiểm tra tile kế bên → tìm record/config/species → tạo wild PokemonInstance → MiniBattleUI startBattle → markSeen local. Không có bước random step/grass encounter trong path này.

**Fixture hành vi lượt.** `node server/tests/test_battle_turn.js` chạy MiniBattleUI và Pokémon instance thật trong Node với catalog ORAS thử nghiệm, RNG cố định và timer giả. Fixture kiểm tra Speed và đồng tốc, accuracy, tiêu PP, damage physical/special và STAB, chọn chiêu wild và fallback, knockout, khóa lượt và callback cũ. Kết quả được đối chiếu qua HP, PP, thứ tự và trạng thái, độc lập với câu chữ giao diện.

Hai lệnh hồi quy là `node server/tests/test_mini_battle_economy.js` và `node server/tests/test_pokemon_party_client_integration.js`. Chúng kiểm tra reward, lưu Party, Capture recovery và receipt. Ba script chạy cục bộ bằng Node. Kiểm chứng hai tab thật và dữ liệu Firestore thuộc mốc PE-001D.

**Battle lát 2 — tương khắc ORAS.** Mini Battle dùng bảng 18 hệ Gen VI cho các chiêu Physical và Special có sát thương. Với hệ kép, nhân hệ số của từng hệ phòng thủ phân biệt. Một hệ miễn nhiễm đưa tích về 0. Hệ phòng thủ thiếu hoặc ngoài bảng có hệ số trung tính.

Chiêu hợp lệ tiêu một PP, sau đó kiểm tra miễn nhiễm trước độ chính xác. Miễn nhiễm giữ nguyên HP, bỏ qua RNG độ chính xác và biến thiên sát thương. Với hệ số dương, nhân tương khắc vào công thức trước khi làm tròn, giữ STAB `1,5×` một lần và sàn `1 HP`. Cả lượt thường và wild phản công sau khi dùng vật phẩm đều hiển thị kết quả tương khắc. Đòn fallback của wild giữ công thức riêng. Công thức Capture vẫn tính trên tỷ lệ HP hiện tại. Ability, hiệu ứng sân và chiêu có ngoại lệ theo hệ nằm ngoài lát 2.

**Checkpoint Battle lát 2 — chờ review.** Ba script Node trong mục này và `git diff --check` đều trả exit code `0`. Fixture mới kiểm tra 324 lượt tra cặp hệ, các mốc Gen VI, hệ kép, thứ tự PP/miễn nhiễm/accuracy, HP và thông báo ở hai đường xử lý. Thứ tự nạp script và biến toàn cục được kiểm tra trong Node VM. Xác minh trên trình duyệt thật chưa nằm trong đợt chạy này. Khi rollback, gỡ module tương khắc cùng thẻ nạp và hoàn nguyên các thay đổi lát 2 trong Mini Battle, fixture và tài liệu. Giữ phần fixture lát 1 và các thay đổi đã có từ PE-001B/C.

**Checkpoint Battle lát 3A — đã nghiệm thu.** Growl giảm Attack và Tail Whip giảm Defense của đối thủ một bậc, tối đa đến `−6`. Chiêu hợp lệ đã thực hiện tiêu một PP kể cả khi trượt hoặc chạm sàn. Hiệu ứng áp dụng ngay theo thứ tự Speed, giữ đến hết trận và không gây sát thương trực tiếp. Hai chiêu dùng accuracy trong catalog ORAS và có thể giảm chỉ số của Pokémon hệ Ghost.

Bậc chỉ số chỉ tồn tại trong Mini Battle, theo `instanceId`. Cùng Pokémon sau đối soát hoàn bóng giữ bậc đang có. Pokémon khác bắt đầu ở bậc 0. Sát thương vật lý và fallback dùng Attack/Defense hiệu lực theo hệ số `2 / (2 − bậc)`. Sát thương Special, công thức STAB và tương khắc hệ giữ quy tắc hiện có. Wild chọn được Growl và Tail Whip trong lượt thường lẫn lượt phản công sau dùng vật phẩm. Chuyển Pokémon và các trạng thái kéo dài như độc hoặc ngủ thuộc phạm vi riêng.

Ba script Node ở trên và `git diff --check` đều trả exit code `0`. Fixture kiểm tra thứ tự, PP, trượt, sàn bậc, fallback, KO trước lượt, phản công, reset trận và đổi đối tượng Pokémon sau hoàn bóng. Kiểm tra giao diện trên trình duyệt thật chưa thực hiện ở mốc này.

**Checkpoint Battle lát 3B — đã nghiệm thu.** Mini Battle cho chọn Pokémon dự bị còn HP. Đổi chủ động tiêu lượt và wild phản công đúng một lần lên Pokémon mới. Khi Pokémon người chơi faint, ghi thời điểm faint và hủy hành động chưa thực hiện. Nếu còn Pokémon khỏe, người chơi chọn Pokémon thay rồi bắt đầu lượt mới. Khi cả đội không còn Pokémon có thể chiến đấu, kết quả là LOSE. Pokémon rời sân mất bậc chỉ số của lát 3A.

Đổi Pokémon trong trận cập nhật active ID trong bộ nhớ Party. Các đường lưu cuối trận và Capture tiếp tục lưu active ID cùng HP, PP và trạng thái faint. Khi hoàn bóng, Party hiện hành từ server có thể thay thế thay đổi trong trận chưa lưu. Luồng này ưu tiên snapshot đã tải.

Khi thắng, quỹ EXP Pokémon là `floor(cấp wild × 20)`, chia cho các ID từng ra sân, còn trong Party, còn HP và dưới cấp tối đa. Mỗi ID nhận một suất. Phần dư chia theo thứ tự ra sân lần đầu. Học chiêu được xử lý lần lượt trước khi đồng bộ cuối trận. Đã bổ sung fixture lượt và Party client. Người dùng xác nhận đã tự kiểm thử và nghiệm thu lát 3B.

**Checkpoint Battle lát 4 — đã nghiệm thu.** Wild chấm điểm các chiêu còn PP và đã được Battle hỗ trợ. Với chiêu gây sát thương, lấy công thức hiện có với hệ số biến thiên trung bình `0,925`, giới hạn điểm sát thương theo HP còn lại của mục tiêu rồi nhân xác suất trúng. STAB, tương khắc hệ, miễn nhiễm và bậc chỉ số đều tham gia ước tính. Điểm dùng để chọn chiêu. Khi thi triển, Battle vẫn rút RNG accuracy và damage theo các luật hiện có.

Growl được tính điểm nếu đối thủ còn chiêu vật lý có thể gây sát thương lên wild. Tail Whip được tính điểm nếu wild còn chiêu vật lý có thể gây sát thương lên đối thủ. Mức điểm cơ sở là `12% × HP`, dùng HP nhỏ hơn của hai bên cho Growl và HP đối thủ cho Tail Whip, rồi nhân xác suất trúng và giảm dần theo bậc đã hạ. Đạt sàn bậc thì chiêu có điểm 0. Wild chọn ngẫu nhiên giữa các chiêu đồng điểm cao nhất, kể cả khi tất cả cùng bằng 0. Nếu không có chiêu hợp lệ, wild giữ đòn fallback.

Luồng lượt thường đánh giá Pokémon đang ra sân. Luồng phản công sau dùng vật phẩm hoặc đổi chủ động đánh giá Pokémon hiện đang nhận đòn. Đã bổ sung fixture chọn chiêu theo hệ, accuracy, HP, PP và bậc.

Giảm thời gian khóa thao tác sau lượt từ `450 ms` xuống `325 ms`. Wild bắt đầu phản công sau dùng vật phẩm hoặc đổi chủ động sau `400 ms` thay vì `600 ms`, rồi áp dụng khóa sau lượt như bình thường. Thay bắt buộc sau faint vẫn mở lượt mới ngay sau khi chọn Pokémon. Thời gian chạy thoát và luồng xác nhận Capture giữ cấu hình hiện có.

Server cộng thêm `max(0, 11 − cấp wild)` vàng vào quỹ thắng trận hiện tại và dùng tỷ lệ rơi đồ `min(65, 25 + floor((cấp wild − 1) / 2))%`. Thắng wild cấp 1 nhận `20–25` vàng, tỷ lệ rơi `25%`. Cấp 5 nhận `56–81` vàng, tỷ lệ rơi `27%`. Kho vật phẩm, tỷ lệ hiếm sau khi đã rơi, EXP và quy tắc chỉ cấp thưởng khi thắng giữ cấu hình hiện tại. Retry dùng chứng từ Economy đã ghi, kể cả chứng từ từ trước đợt cân bằng.

Đã cập nhật fixture thời gian và biên vàng/rơi đồ. Người dùng xác nhận đã tự kiểm thử và nghiệm thu lát 4 cùng lát 3B. Các fixture cập nhật ở hai lát này chưa được chạy lại trong phiên triển khai.

### 7.4 Capture

**Mốc PE-001B.** Đoạn mô tả sau là trạng thái client trước PE-001C.

Client hiện tại kiểm tra HP, chỗ trống trong Party và số bóng, gọi Economy consume, tự roll, rồi dùng Party mutation thông thường để thêm Pokémon. Luồng này vẫn hoạt động theo contract cũ và chưa được nối với cơ chế đối soát PE-001B.

PE-001B thêm nhánh Capture cho `POST /api/party/mutation`. Request gửi `captureId`, `expectedRevision`, `pokemon`, `activePokemonId` và `starterChosen`. Body chứa cả `captureId` và `operationId` bị từ chối. Server suy ra Party operation ID `capture:<captureId>` và dùng UID từ session cho cả Party operation lẫn Economy attempt. Fingerprint dựa trên payload Capture với các khóa đối tượng được sắp xếp và thứ tự mảng được giữ nguyên. Retry cùng payload lấy lại receipt mà không đọc lại catalog hoặc tăng revision.

Transaction Party yêu cầu attempt đang `consumed` và danh sách Pokémon giữ nguyên các cặp instance/species hiện có theo thứ tự, rồi nối đúng một instance mới. Attempt đã hoàn bị từ chối với `CAPTURE_ALREADY_REFUNDED`. Transaction refund đọc Party operation tương ứng và từ chối với `CAPTURE_ALREADY_ACQUIRED` nếu receipt đã commit. Hai transaction dùng lại `captureAttempts` và `pokemonParty/operations` với các trường Firestore hiện có.

Capture POST trả `data: { receipt, alreadyProcessed }`. `GET /api/party/capture/:captureId` trả `data: { captureId, status, receipt }`, với `status` là `acquired`, `consumed` hoặc `refunded`. `consumed` chỉ cho biết đã trừ bóng và chưa thấy Party operation tại lần đọc. Một mutation vẫn có thể đang xử lý. Receipt có `captureId`, `instanceId`, `speciesId` và `committedRevision`, trích từ operation đã commit. Dùng `GET /api/party` để lấy Party hiện hành, kể cả khi Pokémon trong receipt đã được release. Xác suất bắt và phục hồi phía trình duyệt nằm ngoài PE-001B.

PE-001C-0 hỗ trợ header tùy chọn `X-Expected-Uid` trên `/api/auth/me`, `/api/auth/csrf-token` và các nhóm API Economy, Party, Pokédex. Sau khi xác minh session cookie, server đối chiếu header với UID đã xác thực trước khi làm mới CSRF cookie và trước khi route có thể truy cập dữ liệu gameplay. Header sai định dạng hoặc lặp trả `400 INVALID_EXPECTED_UID`. UID khác nhau trả `409 EXPECTED_UID_MISMATCH`. Phiên thiếu hoặc không hợp lệ trả `401 UNAUTHORIZED`. Lỗi hạ tầng xác thực đã nhận diện trả `503 AUTH_UNAVAILABLE`. Request có header nhận `Cache-Control: no-store`. Request thiếu header vẫn dùng contract hiện tại.

Client recovery dùng UID bất biến của bản ghi pending cho cả lượt đọc CSRF, receipt, snapshot và các mutation, kể cả retry sau đổi phiên. Header là điều kiện đối chiếu. Server lấy UID từ session, đồng thời giữ kiểm tra auth và CSRF của các route. Bootstrap Economy/Party và migration cũng gắn UID nhận được từ `/api/auth/me`. Nếu UID lệch, client giữ pending của tài khoản ban đầu và dừng áp dụng kết quả vào giao diện của tài khoản đang mở.

**Client PE-001C.** Nhánh bắt Pokémon bây giờ dùng Capture API. Starter và mutation Party thông thường tiếp tục dùng contract riêng của chúng. Client lưu lượt ném theo UID và capture ID trong `localStorage`. Kết quả roll và payload Party được cố định trước khi consume. Client dùng Web Locks theo UID để tránh hai tab xử lý đồng thời cùng hàng đợi. Trình duyệt thiếu storage hoặc Web Locks sẽ báo lỗi khi bắt đầu Capture. Những hành động thông thường vẫn dùng luồng hiện tại.

Sau timeout hoặc reload, client tra trạng thái theo ID đã lưu. GET 404 không xác nhận thất bại. Nếu chưa rõ kết quả consume, người chơi có thể yêu cầu tiếp tục đúng lượt, kể cả khi cache báo hết bóng. Khi Party trả revision conflict xác định, client tra receipt trước khi lưu ý định refund rồi yêu cầu hoàn bóng bằng cùng ID. Một receipt `acquired` chuyển lượt sang đồng bộ Party hiện hành và Pokédex. Client không gửi lại roster hoặc yêu cầu refund sau khi đã xác nhận receipt. Nếu chỉ còn Pokédex chưa xác nhận, người chơi có thể tiếp tục chơi và thử merge lại từ lượt đã lưu.

Trong cùng battle, client kết thúc Capture sau khi đồng bộ snapshot hiện hành, bỏ qua lần ghi Party cuối trận dành cho các kết quả khác. Sau reload, HUD phục hồi bằng ID đã lưu và không dựng lại trận cũ. Test client mô phỏng reload, đổi UID, mất phản hồi và tranh khóa. Xác minh hai tab thật trên Firebase Emulator thuộc PE-001D.

### 7.5 EXP và level-up

Battle win → Economy API award reward → client cấp EXP cho participant → PokemonInstance tính levels gained, stat recalculation và moves unlocked → UI chọn thay/bỏ move khi đã đủ bốn → Party mutation đồng bộ state cuối battle.

### 7.6 Persistence/logout/relogin

Profile/position, Party và economy đi qua authenticated API đến Firestore. Party/economy transactions có revision/idempotency. Pokédex chỉ localStorage, nên không có cloud restoration. Logout UI gọi savePosition trước logout; logout-all revoke session/disconnect sockets. Runtime chưa kiểm chứng các luồng.

~~~mermaid
flowchart LR
  GAME[Game client] --> AUTH[Auth and profile API]
  GAME --> PARTY[Party API]
  GAME --> ECON[Economy API]
  AUTH --> USER[(users/{uid})]
  PARTY --> PDB[(gameState/pokemonParty)]
  ECON --> EDB[(gameState/economy)]
  GAME --> LS[(localStorage: Pokedex)]
  LS -. no Firestore sync in current source .-> GAME
~~~

~~~mermaid
sequenceDiagram
  participant O as Overworld
  participant B as MiniBattleUI
  participant E as Economy API
  participant P as Party API
  participant D as Local Pokédex
  O->>B: interaction opens wild battle
  B->>D: markSeen
  B->>E: battle reward or capture-ball operation
  B->>P: capture/party state and battle-end sync
  P-->>B: confirmed Party snapshot
  B->>D: markCaught after confirmed capture
~~~

## 8. Security và trust boundary

- Auth: verify Firebase session cookie; profile UID được suy ra từ verified session.
- Authorization: admin routes qua requireAdmin; status/claim checks trong middleware/service.
- CSRF/origin: mutation routes dùng csrfProtection; admin PATCH routes thêm validateOrigin.
- User isolation: Party/economy ref dùng users/{authenticated uid}; Firestore rules deny direct client access.
- Firebase config: emulator endpoints phải là loopback và đầy đủ; production cấm emulator endpoints và cần explicit project/credentials.
- Socket: handshake identity gắn socket; server tái tạo UID/character/map fields thay vì tin các trường này từ movement payload; kiểm tra next tile/walkability.
- Trust limitation: capture probability, battle flow và Pokémon EXP được client điều khiển trước khi Party sync. Economy transaction bảo vệ số dư/item mutation, nhưng không biến battle result thành server-authoritative.
- Security claims là đọc source; không có penetration/runtime test trong lần cập nhật.

## 9. Known limitations và trạng thái xác minh

| Khu vực | Source status | Giới hạn |
|---|---|---|
| Game/rendering | DOM/CSS implementation | Browser rendering chưa xác minh; jQuery/Async CDN |
| Random encounter | Chưa thấy step/grass RNG | Wild spawn là config + interaction |
| Battle | Mini battle implementation | Không kết luận đủ mọi mechanic Pokémon chuẩn |
| Capture | Partial | Random roll ở client |
| EXP | Basic implementation | Client grant, công thức đơn giản |
| Pokédex | Local implementation | Không Firestore/cross-device restore |
| Party/Economy | Firestore-backed source | Emulator/API runtime chưa chạy |
| Evolution/PC box/quest | Chưa tìm thấy trong phạm vi khảo sát | Không suy ra từ asset/item names |
| Multiplayer | Movement/presence/map transitions | Chưa thấy battle/Pokémon synchronization |
| Offline | Unverified | CDN dependencies |
| Data catalog | 151 base + 13 Mega; 445 moves; ORAS | learnsets.gen1.json misleading filename |

Project tests nằm trong server/tests; test tồn tại không đồng nghĩa pass. Không chạy test/build/emulator/server trong lần cập nhật.

### 9.1 API mã thưởng

Admin tạo mã với `POST /api/admin/reward-codes`. Body gồm `code` và ít nhất một phần thưởng trong `gold` hoặc `items`. `items` ánh xạ ID vật phẩm sang số lượng nguyên dương. Có thể thêm `maxRedemptions` là số nguyên dương và `expiresAt` là thời điểm UTC ISO có mili giây, như `2030-01-01T00:00:00.000Z`. Bỏ qua hai trường này hoặc gửi `null` để dùng mã không giới hạn tương ứng. Mã được chuẩn hóa thành chữ hoa, bỏ khoảng trắng hai đầu và có 3–40 ký tự ASCII gồm chữ cái, chữ số hoặc dấu gạch ngang. Ký tự đầu là chữ cái hoặc chữ số.

`GET /api/admin/reward-codes` trả tối đa 50 mã, với `nextCursor` để gửi vào query `after` ở trang kế tiếp. `PATCH /api/admin/reward-codes/:code/status` nhận duy nhất trường boolean `active`. Gửi `false` để tắt hoặc `true` để bật lại. Thao tác chỉ cập nhật `active`. Hạn dùng, tổng lượt nhận, số lượt đã dùng, phần thưởng và chứng từ nhận thưởng tiếp tục có hiệu lực. Để thay phần thưởng, admin tạo mã mới. Các thao tác ghi của admin dùng kiểm tra quyền, origin và CSRF hiện có.

Người chơi gửi `{ "code": "CHAO-MUNG" }` vào `POST /api/economy/redeem-code` bằng phiên đăng nhập và CSRF hợp lệ. Transaction đọc `rewardCodes/{code}`, Economy của UID từ phiên và operation `reward-code:{code}`. Khi đủ điều kiện, transaction cộng vàng và vật phẩm, tăng lượt đã nhận và ghi chứng từ trong cùng lần commit. Response chứa snapshot Economy, `reward` và `alreadyProcessed`. Khi thử lại cùng mã, response trả chứng từ của lần cấp đầu cùng snapshot Economy hiện hành, kể cả sau khi mã bị tắt. Túi đầy hoặc số dư vượt giới hạn làm transaction dừng trước khi ghi.

**Checkpoint mã thưởng — đã nghiệm thu.** Phạm vi gồm quản lý mã trong trang Admin và đổi mã trong Túi đồ. Người dùng đã xác nhận trên giao diện rằng mã hoạt động sau khi bấm **Bật lại** và số lượt đã nhận được giữ nguyên.

Kiểm thử HTTP trên Firebase Auth và Firestore Emulator project `demo-poke-engine` đã PASS cho các ca phân quyền, CSRF, nhận một lần theo UID, tranh lượt cuối, tắt và bật lại mã, giữ nguyên hạn dùng, giới hạn và chứng từ, cùng ca túi đầy. Hai script hồi quy Economy và Capture Expected UID đã PASS ở mốc API ban đầu.

### 9.2 Hồi PP bằng Ether và Elixir

**Checkpoint hồi PP — đã nghiệm thu.** Người dùng xác nhận đã tự kiểm thử Ether và Elixir. Trong Túi đồ ngoài trận, Ether cho chọn một Pokémon và một chiêu. Elixir cho chọn một Pokémon để hồi cho tất cả chiêu đã học. Cả hai hồi tối đa 10 PP mỗi chiêu, giới hạn theo catalog ORAS. Khi mọi chiêu được chọn đã đầy PP, vật phẩm giữ nguyên.

`POST /api/party/restore-pp` dùng session UID, CSRF và kiểm tra UID mong đợi khi client gửi header. Body gồm `operationId`, `expectedRevision`, `itemId`, `instanceId` và `moveId`. Ether yêu cầu ID chiêu, Elixir gửi `moveId: null`. Transaction trừ một vật phẩm, lưu PP và tăng Party revision, đồng thời ghi operation `restore-pp:{operationId}` trong Economy. Retry đúng payload trả chứng từ cũ cùng snapshot Party và Economy hiện hành. API dùng vật phẩm chung từ chối Ether/Elixir để tránh chỉ trừ vật phẩm.

Túi đồ giữ payload đang chờ theo UID trong `sessionStorage` nếu có, rồi hiện nút **Xác nhận lại lượt hồi PP**. Phục hồi dùng lại operation và payload đã lưu. Nếu trình duyệt chặn sessionStorage, payload còn trong bộ nhớ đến khi tải lại trang. Party và Capture chờ xác nhận lượt hồi PP trước khi thay đổi tiếp trong cùng phiên. Giới hạn ngoài trận được áp dụng trong client hiện tại.

Lát này giữ cách phân phối Ether/Elixir hiện có. Có thể cấp hai vật phẩm qua mã thưởng admin để tự kiểm thử. Chưa chạy test trong lượt triển khai.

### 9.3 Lucky Egg

**Checkpoint trang bị Lucky Egg — chờ người dùng kiểm thử.** Mini Battle đọc Lucky Egg đã đeo ở ô `held_item` lúc bắt đầu trận. Khi thắng, cộng `floor(quỹ EXP Pokémon × 5 / 100)` trước khi chia theo luật lát 3B. Ví dụ, quỹ 100 EXP thành 105 EXP và ba Pokémon đủ điều kiện nhận 35 EXP mỗi con. EXP nhân vật, vàng và vật phẩm rơi giữ công thức hiện tại. Đã cập nhật mô tả Lucky Egg và fixture có hoặc thiếu trang bị. Chưa chạy test trong lượt này.

### 9.4 Tiếng Việt trong game

**Checkpoint giao diện tiếng Việt — chờ kiểm tra trên trình duyệt.** Việt hóa tên 445 chiêu, mô tả 164 mục Pokédex, tên hệ, vật phẩm và các thông báo trong trận. Giao diện Túi đồ, Cửa hàng, Trang bị, Nhân vật, Đội hình và các mục thường dùng trong trang quản trị dùng nhãn tiếng Việt. Tên Pokémon, mã chiêu, mã vật phẩm, trạng thái lưu và công thức gameplay giữ nguyên. Dữ liệu do quản trị viên nhập vẫn hiển thị theo nội dung đã lưu.

### 9.5 Ném nhiều loại bóng

**Checkpoint Capture đa loại bóng bước 1 — đã nghiệm thu.** Người dùng đã tự kiểm thử ném, thử lại và hoàn bóng. Trong trận có thể ném Bóng Poké, Bóng cao cấp hoặc Bóng siêu cấp. Nút **Ném bóng** dùng loại duy nhất đang có hoặc mở Túi đồ khi có nhiều loại.

Client lưu `ballId` cùng `captureId` và kết quả roll trước khi gửi yêu cầu trừ bóng. `POST /api/economy/capture-ball` nhận thêm `ballId` tùy chọn. Server lưu loại bóng cùng Capture attempt và chỉ trừ loại đó một lần. Hoàn bóng dùng loại đã lưu. Yêu cầu gửi lại với loại khác bị từ chối. API tra cứu trả `ballId` nếu attempt đã lưu trường này. Bản ghi server và journal cũ thiếu trường được hiểu là Bóng Poké. Luật chặn hoàn sau khi Pokémon đã được nhận vẫn áp dụng.

Đã bổ sung ca kiểm thử nguồn cho hai bóng mới, thử lại, loại không khớp và hoàn bóng. Khi cần tắt tính năng, có thể ẩn lựa chọn bóng mới trước và giữ backend hiểu `ballId` cho các lượt còn chờ.

**Checkpoint Capture đa loại bóng bước 2 — đã nghiệm thu.** Người dùng xác nhận đã tự kiểm thử. Tỷ lệ của lượt ném mới lấy `0,15 + 0,70 × (1 − HP hiện tại / HP tối đa)`, nhân hệ số loài và hệ số bóng, rồi giới hạn từ 1% đến 95%. Hệ số loài mặc định là `1,00×`, riêng Oddish là `0,85×` và Bulbasaur, Charmander, Squirtle, Mew là `0,75×`. Bóng Poké, Bóng cao cấp và Bóng siêu cấp lần lượt dùng `1,00×`, `1,25×` và `1,50×`.

Túi đồ trong trận hiển thị tỷ lệ của từng bóng có thể ném. Giao diện và lượt ném dùng cùng hàm tính. Kết quả quay tiếp tục được lưu trước khi trừ bóng và dùng lại khi phục hồi, kể cả với lượt bắt đã mở trước khi thay đổi công thức. Xác suất xuất hiện của Mew giữ cấu hình riêng. Chưa chạy test trong lượt triển khai.

### 9.6 Hộp Pokémon

**Checkpoint Hộp Pokémon — đã nghiệm thu.** Người dùng xác nhận đã tự kiểm thử. Mở **Đội hình → Hộp Pokémon** ngoài trận. Người chơi gửi và rút từng Pokémon trong một hộp 30 ô. Không gửi được nếu hộp đầy hoặc đội hình sẽ hết Pokémon còn HP. Khi gửi Pokémon dẫn đầu, chọn Pokémon còn HP đầu tiên trong đội hình. Rút Pokémon cần một chỗ trống trong đội hình. Hộp giữ dữ liệu cá thể và không tự hồi HP hoặc PP. Khi đội hình đầy, người chơi cần tự gửi Pokémon để tạo chỗ trước khi bắt thêm.

`GET /api/party/box` trả snapshot đội hình và hộp. `POST /api/party/box/transfer` nhận `operationId`, hai revision, hướng chuyển và `instanceId`. Firestore ghi đội hình, `gameState/pokemonBox` và chứng từ cùng transaction. Thử lại đúng payload trả chứng từ cũ cùng trạng thái hiện hành, còn payload cũ từ tab khác bị từ chối theo revision. Các đường ghi đội hình kiểm tra ID đã lưu trong hộp. Cả hai API dùng UID từ phiên đăng nhập, yêu cầu đổi dùng CSRF.

Trong cùng tab, một lượt chuyển chưa xác nhận giữ lại payload để thử lại và tạm chặn vào trận, Capture và ghi đội hình khác. Khi trình duyệt cho phép sessionStorage, nút **Xác nhận lại** còn dùng được sau tải lại. Đã thêm nguồn kiểm thử API Emulator và kiểm thử client. Chưa chạy các bộ test theo yêu cầu.

### 9.7 Tiến hóa theo cấp

**Checkpoint Charmander → Charmeleon — chờ người dùng kiểm thử.** Từ cấp 16, Charmander trong đội hình có nút **Tiến hóa thành Charmeleon** ở màn thông tin ngoài trận. Người chơi xác nhận khi đã lưu đội hình. Tiến hóa giữ ID cá thể, cấp, EXP, vị trí, Pokémon dẫn đầu, chiêu và PP. Server tính lại chỉ số từ Charmeleon, giữ lượng HP đã mất và giữ trạng thái ngất nếu HP bằng 0.

Chiêu đã học từ Charmander được giữ lại, kể cả Cơn giận rồng ở cấp 16. Khi ghi đội hình về sau, Charmeleon có thể giữ chiêu cũ hoặc học theo danh sách của chính nó. Chiêu chỉ hợp lệ ở dạng trước không được thêm mới qua mutation thông thường.

`POST /api/party/evolve` nhận `instanceId`, `expectedRevision` và `operationId`. Một transaction cập nhật đội hình và chứng từ. Thử lại dùng payload cũ, nhận lại chứng từ cùng đội hình hiện hành. Client ghi nhận cả hai loài trong Pokédex qua luồng đồng bộ sẵn có sau khi server xác nhận. Nếu lượt tiến hóa mất phản hồi, dùng **Xác nhận lại lượt tiến hóa** trong Đội hình.

Đã thêm nguồn kiểm thử Emulator cho ngưỡng cấp, HP, giữ chiêu và PP, gửi/rút qua hộp và thử lại. Chưa chạy bộ test theo yêu cầu.

**Checkpoint ba dòng khởi đầu — đã nghiệm thu.** Người dùng xác nhận đã tự kiểm thử. Bulbasaur → Ivysaur → Venusaur ở cấp 16 và 32, Charmander → Charmeleon → Charizard ở cấp 16 và 36, Squirtle → Wartortle → Blastoise ở cấp 16 và 36. Mỗi bước cần một xác nhận ngoài trận, kể cả khi Pokémon đã đủ cấp cho cả hai bước. Giao diện lấy tên đích từ danh mục. Client gắn xác nhận với loài và revision đang hiển thị để lượt bấm cũ không chuyển tiếp sang bước sau. API và chứng từ tiến hóa giữ định dạng hiện tại.

Chiêu và PP được giữ qua cả hai bước. Đội hình chấp nhận các chiêu đã học từ mọi dạng trước trong cùng dòng. Người chơi học chiêu mới theo danh sách của dạng hiện tại. Tiến hóa giữ cấp, EXP, HP đã mất, trạng thái ngất và dữ liệu cá thể, đồng thời đổi hệ và chỉ số theo loài đích.

Đã bổ sung nguồn kiểm thử ở dưới ngưỡng và đúng ngưỡng cả sáu bước, tên đích trên giao diện, retry bước đầu sau khi đã sang dạng cuối và giữ chiêu qua Hộp Pokémon. Tự kiểm thử bằng Squirtle học `IRON_DEFENSE` ở cấp 34, chờ đến cấp 36 rồi xác nhận hai lần. Sau khi thành Blastoise, gửi và rút khỏi Hộp Pokémon để đối chiếu chiêu và PP. Chưa chạy test theo yêu cầu. Nếu tạm tắt các bước mới, giữ logic nhận diện dạng trước để đội hình đã tiến hóa vẫn lưu được.

### 9.8 Kẹo hiếm ngoài trận

**Checkpoint Kẹo hiếm — đã nghiệm thu.** Người dùng xác nhận đã tự kiểm thử. Mở **Túi đồ → Kẹo hiếm**, chọn Pokémon trong đội hình rồi xác nhận. Một kẹo tăng đúng một cấp và giữ EXP hiện có, kể cả khi lên cấp 100. Pokémon đã ở cấp 100 không thể dùng kẹo. Chiêu mở khóa tại cấp mới tự học khi còn ô. Khi đủ bốn chiêu, người chơi có thể chọn ô thay hoặc bỏ qua. PP của các chiêu giữ lại không đổi. Có thể cấp kẹo bằng mã thưởng chứa `rare_candy`.

`POST /api/party/rare-candy` nhận `operationId`, `expectedRevision`, `itemId: "rare_candy"`, `instanceId` và `moveChoices` (ID chiêu mới ánh xạ đến vị trí thay từ 0 đến 3, hoặc `{}` nếu không chọn thay). API dùng UID phiên đăng nhập và CSRF. Client gửi UID mong đợi và giới hạn thao tác ngoài trận. Server xác minh revision, vật phẩm, Pokémon và lựa chọn chiêu. Cùng một transaction trừ một kẹo, lưu đội hình và ghi chứng từ `rare-candy:{operationId}` trong Economy. Retry đúng payload trả chứng từ cũ cùng snapshot hiện hành. Đường dùng vật phẩm chung từ chối Kẹo hiếm.

Kẹo hiếm dùng chung hàng đợi và vùng lưu yêu cầu đang chờ theo UID trong `sessionStorage` với Ether/Elixir. Khi mất phản hồi, **Xác nhận lượt dùng Kẹo hiếm** gửi lại yêu cầu đã lưu, kể cả khi túi đã hết kẹo. Nếu trình duyệt chặn `sessionStorage`, yêu cầu đang chờ chỉ còn trong bộ nhớ của trang.

Tự kiểm thử với Charmander cấp 15 có EXP khác 0 và ít nhất một chiêu đã mất PP. Xác nhận lên cấp 16, EXP giữ nguyên, giảm một kẹo và có lựa chọn học Cơn giận rồng. Thử cả khi còn ô, khi thay chiêu và khi bỏ qua. Để kiểm tra phục hồi, ngắt phản hồi lúc dùng viên cuối rồi kết nối lại, tải lại cùng tab và xác nhận. Kiểm tra lần nữa khi Pokémon đã đạt cấp 100 và kiểm tra hồi PP bằng Ether/Elixir. Chưa chạy test theo yêu cầu.

Khi cần tạm tắt, ẩn thao tác dùng kẹo mới và giữ API cùng nút xác nhận cho đến khi xử lý xong các lượt đang chờ. Giữ khả năng đọc và ghi EXP đã lưu ở cấp 100 khi hoàn tác phần còn lại.

### 9.9 Kẹo EXP ngoài trận

**Checkpoint Kẹo EXP — đã nghiệm thu.** Người dùng xác nhận đã tự kiểm thử. Cấp vật phẩm `exp_candy` qua mã thưởng admin. Ngoài trận, mở **Túi đồ → Kẹo EXP**, chọn Pokémon trong đội hình và xem cấp, EXP cùng các chiêu sẽ mở khóa. Mỗi viên cộng 200 EXP theo công thức lên cấp hiện tại. EXP dư chuyển sang cấp tiếp theo cho đến cấp 100. Giao diện báo phần vượt cấp 100 sẽ bị bỏ và chặn dùng với Pokémon đã ở cấp 100. Chiêu mở khóa tự học khi còn ô. Nếu đủ bốn chiêu, có thể chọn chiêu để thay hoặc bỏ qua. Tiến hóa vẫn cần xác nhận riêng.

`POST /api/party/exp-candy` nhận `operationId`, `expectedRevision`, `itemId: "exp_candy"`, `instanceId` và `moveChoices` theo cùng định dạng với Kẹo hiếm. Mức EXP đến từ danh mục server. Server kiểm tra số kẹo, revision và lựa chọn chiêu, rồi trừ một viên, lưu đội hình và ghi chứng từ `exp-candy:{operationId}` trong một transaction. Chứng từ chứa mức EXP của viên kẹo, cấp và EXP trước và sau, chiêu đã học và revision đã ghi. Nếu mất phản hồi, **Xác nhận lượt dùng Kẹo EXP** gửi lại đúng payload đang chờ trong cùng tab. API trả chứng từ cũ cùng snapshot hiện hành, kể cả khi đã dùng hết kẹo.

Tự kiểm thử với Charmander cấp 15 có 600/750 EXP. Một viên đưa Charmander lên cấp 16 với 50/800 EXP và mở khóa Cơn giận rồng. Thử thêm trường hợp vẫn cùng cấp, vượt nhiều cấp, đủ bốn chiêu, chạm giới hạn cấp 100 và hai tab gửi yêu cầu từ cùng revision. Khi kiểm tra mất phản hồi sau khi dùng viên cuối, xác nhận lại ở cùng tab và đối chiếu cả cấp, EXP lẫn số kẹo. Thử lại Kẹo hiếm và Ether/Elixir vì các vật phẩm dùng chung đường xác nhận. Chưa chạy test theo yêu cầu.

Khi cần tạm tắt, dừng cấp mã mới và ẩn thao tác dùng mới. Duy trì API xác nhận và mục danh mục trong khi còn lượt đang chờ hoặc kẹo trong túi.

### 9.10 Tiến hóa bằng Đá Sấm ngoài trận

**Checkpoint Pikachu → Raichu — đã nghiệm thu.** Người dùng xác nhận đã tự kiểm thử. Cấp vật phẩm `thunder_stone` qua mã thưởng admin. Mở **Túi đồ → Đá Sấm**, chọn Pikachu trong đội hình rồi bấm **Dùng 1 Đá Sấm** ngoài trận. Không có ngưỡng cấp. Raichu giữ ID cá thể, cấp, EXP, HP đã mất, trạng thái ngất, chiêu và PP. Pokédex dùng luồng đồng bộ hiện có sau khi client xác nhận chứng từ.

`POST /api/party/evolve-with-stone` nhận `operationId`, `expectedRevision`, `instanceId` và `itemId: "thunder_stone"`. API dùng session UID, CSRF và kiểm tra UID mong đợi khi client gửi header. Transaction kiểm tra revision, cá thể, luật tiến hóa và số đá, sau đó ghi đội hình mới, trừ một đá và tạo chứng từ `evolve-with-stone:{operationId}` trong Economy. API tiến hóa theo cấp từ chối Pikachu. API vật phẩm chung từ chối trừ Đá Sấm.

Sau lỗi mạng, **Xác nhận lượt dùng Đá Sấm** gửi lại payload đã lưu theo UID trong cùng tab, kể cả khi số đá về 0. Receipt lịch sử xác nhận lượt dùng, còn hai snapshot trong phản hồi dùng để cập nhật trạng thái đội hình và túi đồ. Khi trình duyệt không cho lưu sessionStorage, lượt đang chờ chỉ còn trong bộ nhớ đến khi tải lại.

Tự kiểm thử bằng Pikachu cấp 13 đã học `ELECTRO_BALL` và đã mất PP. Dùng viên đá cuối, xác nhận Raichu giữ chiêu cùng PP, vẫn giữ dữ liệu sau khi gửi/rút qua Hộp Pokémon, và Pokédex ghi nhận Raichu. Thử mất phản hồi, xác nhận lại cùng tab và tranh chấp giữa hai tab. Đã bổ sung nguồn kiểm thử Emulator và Túi đồ. Chưa chạy test theo yêu cầu.

Nếu cần tạm tắt, dừng cấp mã mới và ẩn thao tác dùng đá mới. Giữ API xác nhận cho lượt đang chờ và quan hệ Pikachu → Raichu trong bộ xác thực để Raichu đã tiến hóa vẫn lưu được các chiêu giữ lại.

### 9.11 Mở rộng bốn loại đá tiến hóa

**Checkpoint Đá Lửa, Đá Nước, Đá Lá và Đá Mặt Trăng — chờ người dùng kiểm thử.** Cấp đá qua mã thưởng admin. Ngoài trận, chọn đá trong Túi đồ để xem Pokémon tương thích và dạng đích trước khi dùng một viên.

| Đá | Các nhánh |
|---|---|
| Đá Lửa | Vulpix → Ninetales, Growlithe → Arcanine, Eevee → Flareon |
| Đá Nước | Poliwhirl → Poliwrath, Shellder → Cloyster, Staryu → Starmie, Eevee → Vaporeon |
| Đá Lá | Gloom → Vileplume, Weepinbell → Victreebel, Exeggcute → Exeggutor |
| Đá Mặt Trăng | Nidorina → Nidoqueen, Nidorino → Nidoking, Clefairy → Clefable, Jigglypuff → Wigglytuff |

API giữ nguyên contract `POST /api/party/evolve-with-stone`. Server xác định dạng đích theo loài hiện tại và ID đá. Trừ đá, lưu tiến hóa và ghi chứng từ vẫn dùng một transaction. Gửi lại lượt đã ghi trả chứng từ cùng hai snapshot hiện hành kể cả khi hết đá. Gửi lại cùng mã với loại đá khác bị từ chối. Chiêu và PP đã học, ID cá thể, cấp, EXP và HP đã mất được giữ.

Suite Evolution trên Firebase Emulator demo đã pass cho 14 nhánh, thử lại viên cuối và hai yêu cầu đồng thời chọn hai loại đá cho cùng Eevee. Fixture Túi đồ pass ca lọc Pokémon tương thích và hiển thị dạng đích. Còn kiểm thử trình duyệt với Eevee có `COVET` đã mất PP. Mở hai tab, dùng hai loại đá khác nhau, kiểm tra chỉ một yêu cầu thành công và chỉ viên đá tương ứng bị trừ. Gửi và rút Pokémon qua Hộp Pokémon rồi đối chiếu chiêu và PP. Dùng đội hình mẫu trên Emulator cho các loài chưa có trong cấu hình hoang dã.

Nếu cần tạm tắt, dừng cấp mã mới và ẩn thao tác dùng đá mới. Giữ API xác nhận, danh mục đá và quan hệ dạng trước để các lượt đang chờ và Pokémon đã tiến hóa vẫn lưu được.

## 10. Tài liệu liên quan

- GAME_OVERVIEW.md: tổng quan gameplay và trải nghiệm.
- PROJECT_TECHNICAL_AUDIT.md: chi tiết file/function, inventory Git và audit evidence.
- README.md: dependencies, env configuration và hướng dẫn được khai báo.

## Modern Pixel RPG UI

Giao diện game dùng CSS hiện có trong `style.game.css` và `hud.modern.css`. Khung bản đồ giữ tỷ lệ và cơ chế scale của engine. Trên màn hình rộng, HUD và thanh công cụ sử dụng khoảng trống hai bên. Trên màn hình hẹp, các bảng chuyển về bố cục gọn và cửa sổ tự cuộn. Các màu trạng thái, nút và cửa sổ dùng chung biến CSS.
