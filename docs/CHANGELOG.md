# Changelog

## Pokémon hoang dã trên 16 map

- M1–M2. Thêm public/res/pokemon/wildShared.json và server/services/wildSpawnService.js. Danh mục 79 ID, giới hạn 3–10 cá thể, vòng xét 30 giây trên toàn thế giới. Giữ wildPokemon.json cho chế độ cũ.
- M3–M4. app.js, server/socket/wildSync.js, server/core/move.js và wildEncounterService.js quản lý thay đổi theo phòng, vị trí, suất và việc đứng cùng ô. Sửa lỗi đọc sai số phiên bản khiến client bỏ qua cập nhật sau phiên bản đầu tiên.
- M5–M6. wildCaptureService.js, wildRecoveryService.js, pokemonPartyRoutes/Controller/Service, economyService.js và registrationSagaService.js xử lý quyền sở hữu, trừ bóng, cập nhật đội, Pokédex, nhiệm vụ và phục hồi trận. Xóa loại bóng khỏi túi khi dùng hết quả cuối. Khởi tạo đội rỗng đã chuyển đổi đối với tài khoản mới trong chế độ chung.
- M7. public/index.html, css/overworld.pokemon.css, gameobjects.js, online.js, overworldPokemon.js, captureChance.js, miniBattleUI.js và wildBattle.js hiển thị mật độ, thời hạn, tỷ lệ và số lượt. Đặt lại trạng thái khi người khác bắt được.
- M8. Thêm server/tests/test_wild_*.js, playwright/wild.cjs, wild-server.cjs và lệnh npm run test:wild. Cập nhật flows.cjs, run.cjs để kiểm tra đúng vị trí server. Ca thắng trận cho phép đến 25 lượt vì starter hiện có nhiều HP hơn fixture Caterpie cũ. Vẫn kiểm tra kết quả thắng và tiền nhận được.
- PASS npm run test:wild trên Firebase Emulator demo-poke-engine. Mô phỏng 24 giờ, 17 phiên tranh 16 suất, 2/4/8 suất, một chủ, 5 lần trượt, F5 và nhận Mewtwo. Tỷ lệ trúng được điều khiển riêng trong tiến trình test. Dùng trình duyệt đầy đủ cho luồng chính và các phiên Playwright chỉ tải Socket.IO cho đối thủ tranh suất.
- PASS npm run test:world gồm 18/18 ca và 38 cổng. PASS test_capture_expected_uid_emulator, test_pokemon_party_api_emulator, test_battle_turn, test_mini_battle_economy, test_pokemon_party_client_integration và test_pokemon_party_release. Đo 3 giây trên Chrome cùng máy với POKE_PROFILE_WORLD=1 cho trung vị 144,9 FPS ở cả hai chế độ, p95 cũ 7,2 ms và mới 7,1 ms. Đây là mẫu ngắn, không dùng để suy ra tải production.
- Trong môi trường kiểm thử, đặt POKE_TEST_PORT=3109 và cung cấp Playwright bằng NODE_PATH do node_modules của checkout thiếu devDependency. Dự án khai báo Playwright trong package.json. Đối chiếu hoặc quay lại luồng cũ theo docs/ARCHITECTURE.md.
- Giới hạn kiểm chứng. Mô phỏng khởi động lại bằng dựng dịch vụ mới trên cùng Emulator. Chưa thử ngắt tiến trình thật giữa giao dịch hay chạy liên tục 24 giờ thực. Chưa triển khai nhiều máy chủ hoặc kiểm thử bên ngoài local.

## Giao diện RPG trên máy tính và điện thoại

- `public/index.html`, `css/rpg-theme.css`, `img/hud-tools.svg`, `boot.js` và `ui/hud.js` bố trí HUD ngoài bản đồ, thống nhất menu, túi đồ, cửa hàng, đội hình và chiến đấu.
- `ui/gameDialog.js` thay hộp thoại trình duyệt trong boot, pokemonUI, quests và starterSelectionUI. Cập nhật mock của hai test đội hình và trạng thái.
- Playwright `run.cjs` và `flows.cjs` hỗ trợ cổng local qua `POKE_TEST_PORT`. Đặt `POKE_UI_DIR` để chụp ảnh và kiểm tra tràn ngang, HUD đè bản đồ ở bốn kích thước.
- Firebase demo local chạy `npm run test:world` PASS, gồm 38 cổng. Chrome báo ERR_NO_BUFFER_SPACE một lần với icon.game.css. Chạy lại `npm run test:playwright` PASS 18/18, không lặp lại lỗi. Các test Node HUD/túi đồ (78), thả Pokémon (8), trạng thái, kinh tế chiến đấu và lượt đánh đều PASS.
- Ảnh di động dùng viewport Chrome. Chưa kiểm tra thiết bị cảm ứng thật.

## Kiểm tra trước khi đưa lên main

- Sau khi bổ sung chú thích, chạy lại `npm run test:world` trên Firebase Emulator `demo-poke-engine` với Playwright 1.62.1. Lệnh trả mã 0. Đạt 18/18 ca hồi quy, 38/38 lượt qua cổng và các kiểm tra mở rộng về nhiệm vụ, Admin, hộp thư và mã thưởng. HTTP 409 khi túi đầy là kết quả dự kiến. Sau khi bán bớt đồ, nhận quà thành công.

## Chú thích thuật toán bằng tiếng Việt

- Thêm 128 cụm chú thích trong 39 file mã nguồn và kiểm thử. Các ví dụ giải thích nội suy bước đi, chỉ số ô, BFS tìm đường, DFS kiểm tra nhiệm vụ, chọn nhiệm vụ ngày, đồng bộ nhiều tab và chống nhận thưởng trùng.
- Đối chiếu nội dung trước và sau khi loại các chú thích mới, giữ nguyên mã thực thi. Kiểm tra cú pháp JS/CJS và `git diff --check` đạt. Chạy bằng Node các file `server/tests/test_grid_motion.js` (6/6), `test_world_map_validation.js` (16 map), `test_shop_purchase_service.js` và `test_hud_inventory_system.js` (78/78) đều đạt. Không chạy lại Playwright hoặc Emulator trong lượt chỉ thêm chú thích này.

## M0–M3 · Kiểm tra thế giới và di chuyển

- M0. Lần đầu `npm run test:playwright` trên demo-poke-engine đạt 17/18. Ca releaseCancel chờ Pokédex, Emulator báo transaction lock timeout. Xếp hàng ghi trong pokedexProgressService.js và chờ trước reload ở flows.cjs. Chạy lại đạt 18/18. Playwright 1.62.1 lấy qua NODE_PATH từ runtime local.
- M1. `node server/tests/world_preview.cjs` tạo HTML tạm có lưới 16 px, NPC, quái ban đầu, cổng và spawn. Đã mở 6 map bằng Chrome Playwright. `node server/tests/test_world_map_validation.js` kiểm tra ảnh, liên thông và đường về.
- M2. Giữ PNG, sửa forest_route_info.json, thống nhất authController.js và worldRegistryService.js. Kiểm tra 7.690 tọa độ đạt, Playwright đạt 18/18. Bốn ô cô lập phát hiện trong lần sửa đầu đã được xử lý.
- M3. gameobjects.js, camera.js, index.js, keyboard.js chuyển nhân vật chính sang nội suy theo thời gian. `node server/tests/test_grid_motion.js` đạt 6 tổ hợp 60/120/144 Hz mô phỏng. Chạy riêng với POKE_PROFILE_WORLD=1 và POKE_PROFILE_MS=300000 để đo 5 phút hoặc POKE_WORLD_UI=1 để thử di chuyển hai phiên.
- Đo 5 phút ở M3 đạt 1.112 bước, p95 7,2 ms. Sửa fixture dùng thuốc do Pokémon tự hồi đầy HP trong lúc đo. Kiểm tra số thuốc giảm đúng một. Ca hai phiên xác nhận chặn NPC, đồng bộ vị trí, chuyển map hai chiều và khôi phục.

## M4–M11 · 16 khu vực, nhiệm vụ RPG và thư thưởng

- M4–M5. Thêm `scripts/build-regions.cjs`, atlas, PNG và JSON cho 10 khu vực, giữ ảnh cũ. `worldAtlas.js` và HUD có bản đồ thế giới, lộ trình, điểm đã ghé, cổng khóa, bản đồ nhỏ thu gọn. Kiểm tra liên thông, NPC, ảnh nền, spawn, quái và 38 cổng. Chỉnh tổng cộng 95 ô tại forest_route sau đối chiếu lưới.
- M6–M8. Thêm mailboxService, mailCampaignService, tuyến hộp thư, giao diện Admin và người chơi. Mã thưởng chuyển sang thư, giữ lịch sử đổi mã và giao dịch thưởng chiến đấu. Emulator kiểm tra phân trang, nhận đồng thời, túi đầy, bán và thử lại, xóa thư giữ biên nhận, mốc 30 ngày, gửi một/nhiều/toàn bộ, quyền và thu hồi đồng thời.
- M9–M10. Thêm questService, questCatalogService, route, form Admin và nhật ký J. Kết nối auth, Socket.IO, economyService và pokemonPartyService. Xử lý đồng bộ nhật ký tuần tự, sửa trường item trong form Admin. Kiểm tra 50 nhiệm vụ chính/phụ bằng fixture dịch vụ, 5 nhiệm vụ ngày cá nhân, chuyển ngày, bản cũ, mở cổng và chống cấp quà trùng.
- M11. `npm run test:playwright` giữ 18 ca hồi quy với luồng đổi mã mới. `npm run test:world` bật thêm kiểm tra Node, Admin, nhật ký, bản đồ, hộp thư, Shift và 38 cổng trên demo-poke-engine. Dùng `$env:POKE_PROFILE_WORLD='1'` và `$env:POKE_PROFILE_MS='300000'` trước lệnh để đo 5 phút. Cần npm ci ở checkout mới, Firebase CLI, Java và Chrome hoặc Chromium. Lần chạy profile dùng nhân vật đi qua lại tự động hai ô. Thử từng cổng dùng fixture vị trí và quyền mở cổng, thao tác Space và đối chiếu bản lưu trên Emulator.
- Các suite kiểm tra riêng đã đạt gồm HUD 78/78, Auth phase 2 27/27, Auth tích hợp 11/11, di chuyển mô phỏng, cửa hàng, di chuyển dữ liệu túi và đội, chiến đấu, API economy, party, evolution, box, capture, Pokédex, mã quà, hộp thư và nhiệm vụ. Chỉ dùng dữ liệu demo.
- Lượt tích hợp cuối `npm run test:world` kèm profile 300.000 ms trả mã 0. Đạt 18/18 ca cũ và 38/38 lượt qua cổng. Chrome ghi 43.137 khung hình, 1.112 bước, trung vị khoảng 145 FPS, p95 7,1 ms. HTTP 409 ở thao tác nhận khi túi đầy là phản hồi dự kiến. Kiểm tra giao diện ở chiều rộng 390, 1.024 và 1.280 px xác nhận minimap không đè bảng trạng thái. Chưa đo hiệu năng thiết bị di động thật hay thử tải đông người.
- Hoàn tác theo thứ tự giao diện và route mới, hook nghiệp vụ, thay đổi world và tài nguyên mới, cuối cùng là di chuyển. Khôi phục đồng bộ luồng mã quà với UI. Giữ nguyên biên nhận, thư và tiến độ đã ghi để tránh phát thưởng hai lần. Nếu từng lưu tại khu vực mới cần đưa người chơi về map cũ hợp lệ trước khi gỡ registry mới. Không dùng reset toàn repo.

## Chạy lại 18 ca Playwright bằng một lệnh

- Chạy `npm ci` một lần trên checkout mới. Từ thư mục gốc, dùng `npm run test:playwright` để bật Auth, Firestore, server game và trình duyệt. Cần Firebase CLI, Java và Chrome hoặc Chromium. Xem .agents/skills/poke-engine-test/SKILL.md để chuẩn bị môi trường.
- package.json và package-lock.json khai báo Playwright cho phát triển. server/tests/playwright/run.cjs xác minh Emulator demo và quản lý server, trình duyệt. flows.cjs chạy 18 ca tuần tự trong hai phiên và đối chiếu trạng thái game với Firestore. Các fixture đặt sẵn đội hình, vật phẩm, cấp quái hoang dã và vị trí trước trận đấu.
- Đã chạy npm ci và npm run test:playwright trên checkout riêng, cả hai trả 0, PASS 18/18. Khi thử cấu hình trình duyệt không tồn tại, lệnh trả 1 và dừng Emulator. Bước tiếp theo khi có lỗi là xem tên ca và ảnh tạm được in trong log rồi chạy lại cả bộ sau khi sửa.

## Tự đồng bộ Túi đồ sau xung đột tiến hóa

- Khi máy chủ báo xung đột revision trong lượt dùng đá tiến hóa, client cập nhật đội hình rồi đọc lại Túi đồ theo UID hiện tại, bỏ qua cache HTTP. Túi đồ cập nhật trong chính lượt xử lý xung đột.
- **Hai tab trên Firebase Emulator — PASS.** Hai tab cùng thấy 2 viên và chọn hai nhánh Eevee. Lượt Đá Nước thắng, Eevee thành Vaporeon. Tab Đá Lửa báo xung đột và tự đổi từ 2 viên xuống 1 Đá Lửa ngay trong Túi đồ, không tải lại trang. Firestore xác nhận đội hình tăng một revision, chỉ có một chứng từ tiến hóa, chỉ trừ Đá Nước và Vaporeon giữ `COVET` ở 3 PP.
- `node server/tests/test_pokemon_party_client_integration.js` pass với ca hồi quy mới. `node server/tests/test_hud_inventory_system.js` đạt 78 PASS, 0 FAIL.

## Nghiệm thu trình duyệt cho bốn loại đá tiến hóa

- **Cấp và nhận qua mã thưởng — PASS.** Trên Auth/Firestore Emulator `demo-poke-engine`, tạo mã trong trang quản trị, rồi nhập mã ở Túi đồ. Game xác nhận nhận đúng 2 Đá Lửa, 2 Đá Nước, 1 Đá Lá và 1 Đá Mặt Trăng. Firestore ghi nhận mã được đổi một lần.
- **Dùng đá trong Túi đồ — PASS.** Giao diện hiển thị đúng dạng đích trước khi xác nhận. Đã dùng cả bốn loại đá qua trình duyệt với kết quả Vulpix → Ninetales, Shellder → Cloyster, Gloom → Vileplume và Clefairy → Clefable.
- **Hai tab cùng chọn Eevee — PASS về nhất quán dữ liệu.** Hai tab của cùng tài khoản chọn Flareon bằng Đá Lửa và Vaporeon bằng Đá Nước rồi gửi cả hai lượt. Tab Đá Lửa thành công. Tab Đá Nước báo “Đội hình đã thay đổi. Hãy chọn lại Pokémon cần tiến hóa.” Đối chiếu Firestore thấy revision đội hình từ 0 lên 5 sau toàn bộ lượt chạy, đúng 5 chứng từ tiến hóa, chỉ còn 1 Đá Nước và Flareon giữ ID cá thể cùng chiêu `COVET` còn 3 PP.
- Ngay sau xung đột, tab thua vẫn hiển thị số lượng túi cũ (2 món). Sau tải lại, tab này hiển thị đúng 1 Đá Nước và nút dùng đá bị khóa vì không còn Pokémon tương thích. Phiên này kiểm thử một cặp nhánh trên trình duyệt. Cả 14 nhánh đã được kiểm tra trong suite Emulator ở mục bên dưới. Bước tiếp theo nếu xử lý độ trễ hiển thị là đối chiếu việc đồng bộ Túi đồ ở tab thua ngay sau phản hồi xung đột.

## Kiểm thử lượt đổi Pokémon

- `server/tests/test_battle_turn.js` dùng chung hàm ghi nhận sát thương của fixture cho `Incoming`. Ca đổi Pokémon xác nhận đòn phản công gây 24 sát thương đúng một lần. `node server/tests/test_battle_turn.js` pass (exit 0).

## Autopilot và kiểm thử checkpoint đá tiến hóa

- `AGENTS.md` và `.agents/skills/poke-engine-{dev,test}/SKILL.md` ghi quyền Autopilot local, các điểm cần duyệt và quy trình kiểm thử tiếp nối. Đã kiểm tra frontmatter YAML và liên kết từ `AGENTS.md`.
- `server/tests/test_pokemon_party_client_integration.js` trả fixture về trạng thái `NORMAL` trước khi thử xung đột revision. Các assertion khóa biến động đội hình khi đang đồng bộ và xử lý revision vẫn được thực thi.
- `server/controllers/pokemonPartyController.js` dùng thông báo lỗi chung cho đá tiến hóa. Kiểm tra controller với lỗi dịch vụ mô phỏng khi dùng Đá Lửa đã pass và giữ mã HTTP 500 cùng `INTERNAL_ERROR`.
- `node server/tests/test_hud_inventory_system.js` đạt 78 PASS, 0 FAIL. `node server/tests/test_pokemon_party_client_integration.js` pass (exit 0) sau khi sửa fixture.
- `firebase emulators:exec --project demo-poke-engine --only auth,firestore "node server/tests/test_pokemon_evolution_api_emulator.js"` pass (exit 0) trên Auth/Firestore Emulator cục bộ. Suite gọi service, bao phủ 14 nhánh mới, gửi lại lượt dùng viên cuối và tranh chấp giữa hai yêu cầu tiến hóa Eevee.
- Tiếp theo là nghiệm thu checkpoint tại `docs/ARCHITECTURE.md` mục 9.11 trên trình duyệt, qua luồng HTTP, cấp đá từ admin và thao tác hai tab. Các đường này chưa được kiểm thử trong phiên. Sau checkpoint, tiếp tục theo mục roadmap có căn cứ phê duyệt. Roadmap trong tài liệu audit đang được ghi là đề xuất.

## Modern Pixel RPG UI

- Đồng bộ màu, viền, chữ và trạng thái tương tác cho HUD và cửa sổ.
- Bổ sung khung bản đồ và bố cục thanh công cụ cho màn hình rộng.
- Điều chỉnh túi đồ, cửa hàng và trang bị trên màn hình hẹp.
- Giữ nguyên gameplay, API và tài nguyên game.

## Pokédex và Hộp Pokémon

- Đồng bộ màu, chữ và nút Pokédex với HUD.
- Làm rõ các vùng đội hình, kho và trạng thái tải.

## Giao diện quản trị

- Đồng bộ màu và biểu mẫu với HUD game.
- Cải thiện điều hướng trên màn hình nhỏ và cuộn ngang bảng dữ liệu.

## Chọn Pokémon và chiến đấu

- Đồng bộ màu, chữ, thẻ lựa chọn và bảng chiến đấu với HUD.
- Bổ sung cuộn dọc cho bảng chiến đấu trên màn hình thấp.

## Đăng nhập và đăng ký

- Đồng bộ biểu mẫu, thẻ chọn nhân vật và trạng thái với HUD.

## Hồ sơ và trạng thái game

- Đồng bộ thẻ hồ sơ, trang bị, thông số Pokémon và thông báo với HUD.

## Hồi quy Playwright trên demo-poke-engine

- Cập nhật .agents/skills/poke-engine-test/SKILL.md. Sửa fixture trong server/tests/test_{admin_overview,client_species_catalog,pokemon_box_api_emulator,pokemon_party_release,pokemon_status_ui}.js cho truy vấn, catalog Gen 6, CSRF, DOM và tính sát thương hiện hành.
- Chạy firebase emulators:start --project demo-poke-engine --only auth,firestore, node app.js và node server/tests/<suite>.js. 23 suite đạt sau khi chạy lại 5 suite lỗi. Loại test_firebase_foundation.js vì có cấu hình production và project ngoài demo.
- Playwright Chrome hai context xác nhận đăng ký, đăng nhập, di chuyển, chặn bởi NPC, đồng bộ vị trí, chọn starter, chuyển test sang forest_route, mở menu, lưu sau đăng nhập lại và đăng xuất. Fixture Emulator cấp tiền và bóng, đưa nhân vật đứng cạnh Pokémon. Mua hàng 2500 → 2200, Húc 35 → 34 PP, bắt thành công và đội tăng lên 2. Log tạm pokeWeb.log và qaFight.log.
- Còn mở kiểm thử UI nhập mã thưởng, tiến hóa, Box, thả Pokémon, trang bị và các nhánh PvE khác. Bước tiếp theo là chạy những ca này với fixture đủ điều kiện.

## Playwright bổ sung với dữ liệu demo

- Chạy firebase emulators:start --project demo-poke-engine --only auth,firestore, node app.js trên cổng 3000 và node $env:TEMP/qaFlows.cjs (exit 0 từng lượt hoàn tất). Hai BrowserContext độc lập. Dữ liệu tạo bằng pokemonPartyService, adminService và Firestore Emulator. Đặt vị trí cạnh Pokémon trước khi dùng Space. Log tạm qaFlowsMain.log và qaFlows.log.
- PASS 18 ca UI sau khi sửa selector theo tên truy cập của nút Rút trong script tạm. Hai kiểu rời game (đăng xuất, đóng tab) đều giảm số người chơi từ 1 xuống 0 ở phiên quan sát. Mã thưởng cộng 500 một lần, nhập lại giữ số dư 600. Hồi HP 2 → 23, bán tăng lên 750, mặc và tháo giày. Gửi và rút Box, hủy thả, thả, tiến hóa theo cấp và bằng Đá Lửa, đổi Pokémon dẫn đầu và mở Pokédex. Sau tải lại còn 005 và 007 ở ca theo cấp, 136 ở ca dùng đá.
- Trong trận đã hồi máu (3 → 17 sau phản đòn), đổi Pokémon, chạy thoát, thắng nhận thưởng (750 → 780) và thua với HP 0 cùng faintedAt. Không phát hiện lỗi game cần sửa trong các ca này. Có thể chạy lại bằng hai script qaFlowsMain.cjs và qaFlows.cjs trong thư mục tạm với cùng cấu hình skill, kiểm tra các dòng PASS/FAIL trong log.
