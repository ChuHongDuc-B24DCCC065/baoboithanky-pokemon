# Changelog

## 01/01/2027 · Kiểm tra trước khi đẩy mã game và Admin

- `node --check` đạt cho 26 tệp JS/CJS thay đổi. `node --test` đạt 8/8 bộ kiểm thử về di chuyển, bản đồ, Pokémon hoang dã, đội hình, giao diện thông tin và quyền beta.
- `firebase emulators:exec --project demo-poke-engine --only auth,firestore "node server/tests/test_admin_progress_emulator.js && node server/tests/test_world_publish_emulator.js"` đạt (exit 0). Chưa chạy toàn bộ Playwright. Không triển khai dịch vụ.

## 01/01/2027 · Di chuyển và tương tác bằng cảm ứng

- public/js/engine/keyboard.js, index.js và gameobjects.js thêm chạm ô, NPC, thoại, cổng và xem Pokémon trước khi đến giao đấu. public/css/style.game.css và overworld.pokemon.css đánh dấu đích và nhận chạm trên sprite.
- node server/tests/test_grid_motion.js đạt (exit 0), gồm đường vòng, chờ nhịp, đường bị chặn, mất mục tiêu và chỉnh lại vị trí. Chrome qua Playwright với bản đồ thử và Socket.IO mô phỏng đạt tại 390×844, 844×390 và 1280×720 đến bước gửi yêu cầu vào trận. Chưa thử điện thoại thật hoặc trận trên Firebase.
- Tải lại trang để nhận mã mới. Hoàn tác riêng các phần điều khiển cảm ứng và kiểm thử trên nếu cần, giữ phần dịch chuyển nhanh có trước.

## 01/01/2027 · Chỉnh Pokémon theo vùng

- public/admin/js/maps.js và public/admin/css/admin.css hiển thị tên, độ hiếm và cấp từng loài. server/services/worldPublishService.js kiểm tra 79 loài cùng giới hạn vùng. server/services/wildSpawnService.js ưu tiên cấp riêng nếu có.
- node server/tests/test_world_publish_emulator.js với dữ liệu Firestore demo cô lập đạt kiểm tra xuất bản, nạp lại, giới hạn cấp và độ hiếm (exit 0). Chrome gọi trực tiếp dịch vụ bản đồ trên Emulator đạt khi chuyển Lapras, hoàn tác, làm lại và kiểm tra bản đồ. node server/tests/test_wild_spawn.js kiểm tra cấp mặc định và khoảng cấp riêng.
- Chưa thay đổi production. Khởi động lại server và tải lại Admin để dùng. Muốn hoàn tác cấu hình đã xuất bản, khôi phục bản đồ trước đó trong lịch sử và kiểm tra cả vùng nguồn lẫn vùng đích.

## 01/01/2027 · Tỷ lệ xuất hiện Pokémon trong Admin

- Cập nhật public/res/pokemon/wildShared.json, server/services/settingsService.js, wildSpawnService.js và public/admin/js/settings.js. Bốn tỷ lệ mặc định lần lượt là 10%, 2%, 0,5% và 0,1%. Giữ cơ chế sinh loài thường và tỷ lệ bắt.
- node server/tests/test_wild_catalog.js và node server/tests/test_wild_spawn.js đạt (exit 0). Chrome kết nối trực tiếp dịch vụ cấu hình với dữ liệu cô lập trên Firestore Emulator demo-poke-engine đạt kiểm tra cấu hình cũ, giới hạn, xuất bản, sinh, tải lại và khôi phục. Đã bổ sung ca trong server/tests/playwright/flows.cjs, chưa chạy toàn bộ suite.
- Khởi động lại server để nạp mã. Chưa ghi production. Muốn quay lại tỷ lệ cũ, xuất bản 5%, 0,5%, 0,1%, 0,01% hoặc khôi phục phiên bản có đủ bốn giá trị mong muốn.

## 01/01/2027 · Admin chỉnh tiến độ người chơi

- public/admin/index.html, css/admin.css và js/admin.js thêm hai thao tác có xác nhận trong Chi tiết người chơi. server/routes/adminRoutes.js, services/adminProgressService.js và services/questService.js kiểm tra quyền, phiên bản, trạng thái nhiệm vụ và ghi adminAudit.
- Firebase Emulator demo-poke-engine, Auth 9099 và Firestore 8080. `node server/tests/test_admin_progress_emulator.js` và `node server/tests/test_quests_emulator.js` đạt (exit 0). Chrome với API mô phỏng đạt khi hủy, đặt cấp 100 và hoàn thành nhiệm vụ. Kiểm tra cú pháp phát hiện lỗi tại router, đã sửa và kiểm tra lại cả cú pháp lẫn nạp module thành công.
- Chưa thử đăng nhập Admin xuyên suốt với Firebase hoặc thay đổi production. Khởi động lại server và tải lại Admin để sử dụng. Đảo riêng các thay đổi trên và ca kiểm thử mới để gỡ chức năng. Gỡ mã không phục hồi dữ liệu người chơi đã lưu.

## 01/01/2027 · Dịch chuyển nhanh từ Bản đồ

- Thêm nút trong worldAtlas.js, dùng lại luồng đổi map và lưu vị trí của engine/index.js, online.js và server/core/index.js. Server chọn điểm default và kiểm tra mở khóa. Không yêu cầu đã ghé thăm.
- node server/tests/test_world_map_validation.js kiểm tra 16 map. Playwright Chrome với Socket.IO, nhiệm vụ và lưu giả lập đạt (exit 0) khi đi từ Làng Bình Minh tới Thung Lũng Gió, từ chối map khóa, map hiện tại, mã sai và cổng ở xa.
- Bổ sung kiểm tra nút trong server/tests/playwright/flows.cjs, chưa chạy toàn bộ suite hoặc kiểm tra lưu Firebase. Khởi động lại server và tải lại trang để sử dụng. Hoàn tác bằng cách đảo các phần dịch chuyển nhanh trong các file trên.

## 01/01/2027 · Giữ lựa chọn chiêu khi hồi HP

- Sửa pokemonPartyService.js và pokemonUI.js để cập nhật HP tại chỗ, yêu cầu chọn học, thay hoặc bỏ qua trước khi xác nhận và báo kết quả.
- node server/tests/test_pokemon_status_ui.js đạt 2/2 và node server/tests/test_pokemon_party_client_integration.js đạt (exit 0). Playwright với Chrome và API giả lập tái hiện lựa chọn 2 thành null trước sửa, sau sửa giữ đúng 2, 0 và bỏ qua. Chưa tái hiện đóng toàn bộ cửa sổ hoặc thử lưu trên production.
- Tải lại trang để dùng bản mới. Hoàn tác bằng cách đảo các thay đổi trên cùng ca kiểm thử hồi HP trong test_pokemon_status_ui.js.

## 01/01/2027 · Thông báo khi không vào được trận hoang dã

- `server/services/wildEncounterService.js` trả lý do từ chối cho `public/js/engine/ui/wildBattle.js`. Giữ nguyên giới hạn suất và điều kiện tham gia.
- `node server/tests/test_wild_encounter.js` đạt cả hai nhóm mô phỏng, `node --check public/js/engine/ui/wildBattle.js` và `git diff --check -- server public` đạt (exit 0).
- Chưa xác định lý do của phiên thật. Cần khởi động lại server và tải lại trang để xem thông báo mới.

## Túi đồ và nhận thư

- economyService, dungeonService, mailboxService, settingsService và các route economy, mailbox bỏ trần tổng. Mỗi loại mặc định 99.999. Giữ mức mua cũ nếu Admin từng đặt dưới 999. Giới hạn giao dịch riêng vẫn giữ nguyên.
- inventoryUI.js, mailbox.js, rpg-theme.css và admin.js hiển thị sức chứa, mở thư ngay sau đổi mã, báo lượng cần giảm, cập nhật giới hạn nhập quà. Xem ARCHITECTURE.md.
- PASS npm run test:world trên demo-poke-engine (18/18, Admin, 38 cổng, đổi mã, bán bớt và nhận lại). PASS test_economy_api_emulator.js, test_owner_emulator.js và 5 kiểm tra Node cho HUD, mua hàng, chuyển túi, bí cảnh và danh mục Admin.
- Có thể đổi lại trần qua Cài đặt → Kho đồ. Trước khi quay về mã cũ cần kiểm tra các túi và thư đã vượt trần cũ để tránh bị chặn. Chưa triển khai lên máy chủ chính.

## Tăng trưởng và tiến hóa Gen 1

- Thêm 72 quan hệ cho 151 loài trong `evolutionRules.js`, khóa EXP tại cấp 30/60 và trần 50/100. Không kích hoạt Mega. Giữ nguyên cấp và EXP của bản lưu cũ, kể cả Pokémon trong Box, bằng cách tính giới hạn khi dùng thay vì hạ cấp hàng loạt.
- Đá thường giá 600 vàng, không bán lại. Nguồn bổ sung gồm nhiệm vụ chính, chuỗi NPC, nhiệm vụ ngày và Boss. Boss có hai lượt quay độc lập, 25% đá thường và 10% một trong năm loại đặc thù. Cấu hình cũ của nhiệm vụ đã nhận được ghim theo phiên bản.
- Tính EXP trận chung ở server, hỗ trợ học chiêu chờ, Kẹo hiếm đến Lv.20 và chọn số Kẹo EXP trong Túi đồ. Thêm xem trước chỉ số, hiệu ứng lên cấp và tiến hóa có thể bỏ qua. Admin có trình chỉnh sửa, lưu nháp cục bộ, mô phỏng, lịch sử và khôi phục.
- `npm run test:growth` trả mã 0 trên Firebase Emulator demo. Kiểm tra 15.100 tổ hợp cấp, giao dịch đá, kẹo, học chiêu, sáu kích thước hoạt cảnh và tải lại. Mô phỏng 7 nhóm × 1.000 lần theo số trận thắng, quái hoang dã cấp tối đa 30. Dòng Charmander trung bình 89 trận đến Lv.30, 277 đến Lv.60 và 1.072 đến Lv.100. Mô hình giả định có sẵn đá đặc thù, chưa tính chi phí thuốc, thời gian di chuyển hay trận thua.
- Đã kiểm thử `test:admin`, `test:admin-services`, `test:world`, `test:journey`, `test:wild`, `test:battle-rpg`, `test:playwright` và 22 file Node độc lập với mã 0 trong quá trình triển khai. Kiểm tra thêm khôi phục tăng trưởng, đồng bộ mốc Eevee, 18/18 ca gameplay, 338 nhiệm vụ và 25 cấu hình bí cảnh. Xem hợp đồng lưu và phương án hoàn tác tại `docs/ARCHITECTURE.md`. Chưa triển khai lên Firebase chính.

## Chiến đấu, sân luyện, bí cảnh solo

- Sau chỉnh vàng, 7 lệnh npm `test:battle-rpg`, `test:wild`, `test:world`, `test:admin`, `test:admin-services`, `test:journey`, `test:playwright` và 23 file test Node ngoài các lệnh này đều trả mã 0. Firebase dùng Emulator demo, Playwright ở cổng 3217. Xác nhận 18/18 ca, 38 cổng và hành trình 338 nhiệm vụ với fixture.
- `flows.cjs` chờ từng lượt và kết quả trước khi bấm tiếp. `test_hud_inventory_system.js` kiểm tra vé chỉ mua và giá bóng 150 vàng. `test_firebase_foundation.js` đối chiếu index và nội dung tracked trước/sau suite thay vì yêu cầu file chưa commit.

- Thêm hồi chiêu, đánh thường, kháng hiệu ứng, chiến đấu trên server cho thế giới chung, sân luyện và bí cảnh. Thêm hoạt cảnh ném bóng, điều chỉnh Admin, vé, đồ Max và xử lý giao dịch theo phiên. Xem `docs/ARCHITECTURE.md` để tra module và hợp đồng.
- `node server/tests/test_battle_catalog_matrix.js --json` xuất ma trận ORAS. Kiểm kê 445 chiêu, 255 có sức mạnh cố định, 27 tấn công đặc biệt và 163 hỗ trợ. `test_battle_rpg.js` kiểm tra đường chạy 417 chiêu và phân loại 28 chiêu thiếu điều kiện. Bài này không xác minh từng chi tiết của mọi hiệu ứng gốc. Đã chạy `node server/tests/test_battle_turn.js` và `node server/tests/test_mini_battle_economy.js` với exit code 0.
- `npm run test:battle-rpg` chạy bài Node, Firebase Emulator demo và Playwright. Bao gồm hai tab cùng lượt, chống phát thưởng lặp, giới hạn vé, hồi chiêu, khôi phục phiên, hoàn vé, sân luyện, F5, một lượt đánh quái và kiểm tra vào/ra cả 25 cấu hình. Bài vòng đời dùng quái 1 HP để tách kiểm tra thời gian và điều kiện khỏi độ khó. Bài đo dịch vụ có p95 75 ms trên 35 lượt local, không bao gồm hoạt cảnh.
- `npm run test:playwright` PASS 18/18. `npm run test:journey` PASS 338 mục tiêu với fixture hỗ trợ, 175 chiến thắng, còn 17.421 vàng. `npm run test:admin`, `npm run test:admin-services`, `npm run test:wild` và `npm run test:world` đã chạy thành công sau sửa bộ chọn nút bị ẩn và kiểm tra số nhóm cài đặt. Các suite dùng project demo-poke-engine. Trong môi trường này cần đặt NODE_PATH của tiến trình tới node_modules của runtime Codex có Playwright.
- Chạy `node server/tests/test_dungeon.js --simulate` với 30 lần cho từng cấu hình. Đội cố định hơn cấp mở cửa 10 cấp thắng 370/750. Thêm `--specialists` để dùng đội theo bản đồ, thắng 637/750. Thêm cả `--specialists --prepared` để tăng chênh lệch lên 20 cấp và chuẩn bị 10 Max Potion, thắng 741/750. Mô phỏng dùng seed, mỗi bước tìm quái 3 giây và mỗi lượt 2 giây. Dừng khi hạ Boss, không mô phỏng người chơi thật hoặc giá bán toàn bộ đồ.
- `node server/tests/test_dungeon.js --simulate --specialists --prepared --full` tiếp tục đến hết giờ hoặc thua. 750 lượt trước và sau thay đổi cho cùng số trận thắng và số lượt đánh trung bình trong 25 cấu hình. Hầm Mỏ Địa ngục giảm từ 41.581 xuống 3.000 vàng trung bình trước chi phí. Đã kiểm tra 8.000 bước cộng từng đồng, nhận thưởng qua nhiều ngưỡng, giữ phần lẻ và so sánh EXP, vật phẩm Boss khi đã chạm trần. Trần chỉ áp dụng vàng trực tiếp từ bí cảnh.
- Hoàn tác riêng phần này bằng cách ngừng nhận phiên mới, kết thúc phiên đang chơi và lưu bản sao dữ liệu trước khi gỡ bản vá. Giữ chứng từ và thành tích. Giữ bộ đọc vé trong phiên bản cũ nếu kho đã có vé. Không phục hồi đè số dư, đội hoặc kho từ bản sao trước khi chơi. Chưa triển khai production.

## Dùng chung Admin trên Firebase chính và Emulator

- `server/routes/adminRoutes.js` bỏ chặn theo môi trường ở Cài đặt, chiêu thức và tiến hóa. Giữ kiểm tra phiên, quyền từng thao tác, nguồn yêu cầu, CSRF và phiên bản trong giao dịch. `app.js` nạp cấu hình đã lưu, khởi tạo hoặc nâng cấp nhiệm vụ và xử lý quà qua ngày cho dự án đã cấu hình. Mặc định bật thế giới chung nếu chưa đặt WILD_SHARED. Chưa kết nối hoặc ghi Firebase chính.
- `scripts/init-owner.js` chỉ khởi tạo Owner khi người vận hành chủ động chỉ định đúng dự án và UID Admin đang hoạt động. Không chuyển Owner hay cấp claim. Công cụ tạo tài khoản thử vẫn chỉ chạy trên Emulator.
- Cập nhật `server/tests/playwright/admin.cjs`, `test_owner_emulator.js` và `test_world_publish_emulator.js`. Lần đầu kiểm thử dịch vụ bị REVISION_CONFLICT do giả định cấu hình ở v0. Đã đọc phiên bản thật, giữ ca từ chối ghi đè và chạy lại thành công.
- Trên demo-poke-engine, `npm run test:admin`, `test:admin-services`, `test:world`, `test:wild` đều đạt. Các bộ Node Admin Auth (17), Catalogs (11), Overview và Players (23) đạt. Kiểm tra cú pháp sáu tệp JS/CJS và git diff --check đạt. Chưa xác minh quyền IAM hoặc chỉ mục riêng trên dự án chính.
- Khi cần quay lại, phục hồi riêng điều kiện môi trường trong router và khởi động app.js, giữ lịch sử cấu hình và biên nhận. Sao lưu Firestore trước lần chạy chính đầu tiên, không tự động hạ phiên bản dữ liệu.

## Sửa lỗi LOCAL_ONLY của Admin Bản đồ

- `server/routes/adminRoutes.js` dùng UID Admin đã xác thực cho đọc, sửa, tải ảnh và xuất bản bản đồ. Giữ các kiểm tra quyền theo thao tác, nguồn yêu cầu và CSRF. `app.js` nạp lịch sử và phục vụ JSON đang chạy trên cả hai cấu hình Firebase. `public/admin/index.html`, `public/admin/js/admin.js` và `maps.js` phân biệt thiếu quyền xem và phiên bị từ chối.
- `node server/tests/test_admin_auth.js` đạt 17/17. `node server/tests/playwright/run.cjs --admin` trên Emulator demo cổng ứng dụng 3109 đạt sau khi cập nhật bài thử trong `server/tests/playwright/admin.cjs`. Admin nhận 200, người chơi và hồ sơ bị vô hiệu hóa nhận 403 theo dự kiến. Hai máy khách nhận thay đổi và khôi phục bản đồ. Không thử trên Firebase chính, không khởi động lại tiến trình cổng 3000.
- Hoàn tác bằng cách phục hồi điều kiện chỉ Emulator cho ba route bản đồ và hai phần nạp, phục vụ bản đồ trong app.js. Không xóa lịch sử hay ảnh đã lưu.

## Giảm tích lũy vàng từ trận đấu cấp cao

- Trong `server/services/economyService.js`, giữ nguyên cấp 1–11 và giới hạn vàng cố định ở 110 từ cấp 12. Không thay đổi giá, quà, EXP hay xác suất. Để hoàn tác riêng thay đổi này, trả `baseGold` về `wildLevel * 10`. Giữ các biên nhận đã phát.
- `node server/tests/test_economy_api_emulator.js` PASS trên Emulator demo, gồm 25.350 tổ hợp cấp và lượt quay, gửi lại giao dịch và tranh chấp bắt. `npm run test:journey` PASS 338/338 và đủ 338 biên nhận. `server/tests/playwright/journey.cjs` tính thêm số dư theo công thức cũ trên cùng sự kiện.
- Cùng 175 trận, công thức cũ/mới cho số dư 2.349/2.349 sau 126 nhiệm vụ, 27.972/17.962 sau 288, 29.901/17.341 sau 338. Giảm 12.560 vàng (42%). Thực nhận 23.646 vàng từ trận và 10.645 từ nhiệm vụ, chi 16.950. Không đánh thêm, 53 lần bắt thành công sau 70 lượt ném ở khoảng 10% HP. Lượt độc lập trước dư 31.869 với 64 lượt ném. Không quy toàn bộ chênh lệch giữa hai lượt cho công thức mới.
- Các sự kiện chiến đấu và di chuyển được mô phỏng như mô tả trong ARCHITECTURE. Nhóm ngày cuối giảm ròng 621 vàng. Cần theo dõi dài hạn với lịch ngẫu nhiên thực tế và người chơi tiếp tục đánh sau khi hết nhiệm vụ một lần.

## Cân bằng đầu game và thử bắt với xác suất thực

- Điều chỉnh giá mua/bán trong `public/js/engine/ui/itemCatalog.js`, thưởng khởi đầu, bốn vùng đầu và nhiệm vụ ngày trong `server/data/quests/journey.js`. Chuyển đổi một lần trong `server/services/questCatalogService.js`. Giữ nhiệm vụ đã nhận, mục Admin chỉnh và bản nháp. Cách hoàn tác ghi trong ARCHITECTURE.
- `npm run test:journey` PASS 338/338 và 338 biên nhận trên Emulator. `server/tests/playwright/journey.cjs` nhận thư đầu ngay, dùng xác suất server thật ở khoảng 10% HP, cùng loài thường đầu danh sách của mỗi vùng. 64 lần ném, 53 thành công, 11 trượt. 27 bóng từ thư + 16 rơi + 21 mua = 64. Không cần thắng thêm ngoài 175 trận trong kịch bản này. Vẫn mô phỏng đầu vào sự kiện, không điều khiển từng lượt chiến đấu.
- Sau 18 / 36 / 288 / 338 nhiệm vụ còn 907 / 1.189 / 30.042 / 31.869 vàng. Tổng thu 10.645 từ thư và 36.374 từ trận, chi 15.150. Phần ngày tăng ròng 1.827, gồm 5.162 vàng từ 15 trận ở vùng cuối. Kết quả phụ thuộc lịch nhóm, đồ rơi và lần ném. So với lượt trước, thời điểm mở thư và xác suất cũng thay đổi. Cần theo dõi dư vàng cuối game với lịch tự nhiên.
- PASS `node server/tests/test_shop_purchase_service.js`, `node server/tests/test_journey.js`, `test_quest_migration_emulator.js` và `test_journey_emulator.js` trên Emulator demo. Đã đối chiếu mua/bán cả ba bóng và chạy chuyển đổi hai lần.

## Hành trình 338 nhiệm vụ và trình sửa chiến đấu

- `npm run test:admin` PASS sau khi sửa thao tác chuyển tab trong `server/tests/playwright/admin.cjs`. Trình duyệt game tải lại nhận sức mạnh 47 và cấp 17, khôi phục về 40 và 16. HTTP 400 là kết quả mong đợi khi thử cấp đầu 35 cao hơn cấp kế 32. Hai máy khách nhận bản đồ mới và bản khôi phục. Kiểm tra cú pháp 13 tệp JS/CJS và `git diff --check` đạt.

- Thêm `npm run test:journey` qua `package.json`, `server/tests/playwright/{flows,journey}.cjs`, thuộc tính mã nhiệm vụ trong `public/js/engine/ui/quests.js`. Lượt đối soát riêng phần thưởng và lượt từ cấp 1 cùng đạt 338/338, mỗi lượt có 338 biên nhận. Lần thử dùng API ném bóng cũ bị từ chối với WILD_REQUIRED. Đã chuyển sang Wild Encounter và Capture của thế giới chung, chạy lại thành công. Phạm vi mô phỏng ghi trong ARCHITECTURE.
- Thêm `server/services/battleCatalogService.js` cùng thay đổi trong `app.js`, routes Admin, economyController, pokemonMoveCatalogService, engine/index.js, evolutionRules.js và HTML/CSS/JS Admin. Hỗ trợ chỉnh 445 chiêu ORAS và điều kiện của 21 nhánh tiến hóa hiện có. Không đổi mã loài, PP hay chi phí gameplay. Khôi phục từng mục bằng nút Khôi phục gốc rồi tải lại game.
- `npm run test:admin-services` đạt kiểm tra quyền, cập nhật đồng thời, điều kiện trùng đá, độ chính xác sai, nạp lại, đặt lại và lịch sử qua `test_owner_emulator.js`. Kiểm thử `test_pokemon_evolution_api_emulator.js`, `test_battle_turn.js`, `test_pokemon_party_client_integration.js`, `test_admin_catalogs.js` (11 ca), `test_client_species_catalog.js` (4 ca) đều đạt.

### Kinh tế trong một lượt từ cấp 1

| Mốc | Thưởng nhiệm vụ tích lũy | Vàng thắng trận | Đã chi | Số dư |
| --- | ---: | ---: | ---: | ---: |
| 18 | 280 | 852 | 600 | 532 |
| 36 | 560 | 1.392 | 1.500 | 452 |
| 288 | 4.480 | 32.136 | 10.500 | 26.116 |
| 338 | 5.730 | 37.509 | 18.300 | 24.939 |

Trong 198 trận thắng có 23 trận bổ sung ở hai vùng đầu để mua đồ. Lộ trình này mua hai thuốc trước khi nhận chuỗi, chờ xong cả vùng mới nhận quà và không bán đồ. Số trận bổ sung phụ thuộc chiến thuật và đồ rơi. Đã giao 32 thuốc, dùng 8 thuốc và bắt 53 lần với 24 bóng từ thư, 13 bóng rơi và 16 bóng mua. Mười nhóm ngày làm số dư giảm 1.177 vàng dù có thêm 15 trận thắng. Các mẫu mua hàng có thể dùng chung giao dịch và người chơi vẫn giữ đồ đã mua.

Ước lượng riêng với loài thường đầu tiên trong mỗi vùng, HP 10%, luôn đánh lại cùng điều kiện. Cộng số lần bắt mỗi vùng chia cho xác suất từ `wildCaptureService.threshold` cho kết quả khoảng 68,8 Bóng Poké hoặc 56 Bóng siêu cấp cho 53 lần thành công. Ở mức 300 vàng mỗi bóng, riêng số lần trượt Bóng Poké có thể tốn thêm khoảng 4.741 vàng nếu mua hết. Đây là kỳ vọng toán học, chưa đo bằng chiến đấu UI. Đề xuất thử hỗ trợ thuốc ở vùng đầu, phân giá bóng theo hiệu quả và đo lại với ngày ngẫu nhiên trước khi thay đổi kinh tế.

## Nhiệm vụ NPC và quản trị thế giới trên Emulator

- M1–M3. Thêm `questMigrationService.js`, `adminPermissionService.js`, `characterProgressService.js` và `scripts/init-emulator-owner.js`. Nối kiểm tra quyền vào router Admin, cấp nhân vật vào đăng ký và giao dịch thưởng. Giữ bản lưu trên thiết bị để người chơi tự xác nhận khi nhập một lần. Không lưu UID chủ dự án trong mã.
- M4–M5. Thêm catalog tại `server/data/quests/journey.js`. Cập nhật questCatalogService, questService, questRoutes, economyService, pokemonPartyService và wildCaptureService. Tách 80 chính, 128 NPC, 80 phụ và 50 ngày. Giao diện nhật ký, hội thoại, World Map, trận đấu và cấp nhân vật nằm ở `public/js/engine` cùng `public/css/style.game.css`. Bảo toàn quyền vào vùng đã mở và phiên bản đã nhận.
- M6–M9. Sửa `public/admin/index.html`, admin.css, admin.js, quests.js. Thêm maps.js và settings.js. Chia thanh điều hướng theo quyền. Editor lưu nháp, kiểm tra liên thông, tô lưới, di chuyển NPC, sửa cổng, xem cá thể đang hoạt động và xuất bản theo lịch. Cập nhật app.js, server/core/index.js, worldRegistryService, worldPublishService, online.js, nhóm wild, adminController, adminService, settingsService, mailboxService và mailCampaignService. Cấu hình có 14 nhóm, mỗi nhóm hiện có một thông số điều chỉnh. Các trang chiêu thức và tiến hóa dùng dữ liệu đọc từ engine.
- M10. Bổ sung kiểm thử ở `server/tests/test_journey*.js`, test_quest_migration_emulator.js, test_owner_emulator.js, test_world_publish_emulator.js và playwright/admin.cjs. Cập nhật flows.cjs, test_admin_players.js, test_quests_emulator.js và test_reward_codes_api_emulator.js. Giữ bộ 60 nhiệm vụ cũ để kiểm thử hồi quy. Mô phỏng 288 mục tiêu dài hạn và 50 mẫu ngày ở tầng dịch vụ, dùng dữ liệu thử đã nhận và kiểm tra thứ tự phụ thuộc riêng.
- Trên Emulator demo, `npm run test:admin-services`, `npm run test:admin`, `npm run test:world`, `npm run test:wild`, `npm run test:playwright` đã trả exit 0. Đã kiểm tra 18 ca nền, 38 cổng, 17 phiên tranh suất, chuyển Owner đồng thời, xuất bản và khôi phục hai trình duyệt, kiểm tra giao diện 360/768/1366/1920 px. Dùng `POKE_ADMIN_BASELINE=1` để chụp thêm giao diện từ HEAD trong lần chạy test:admin. Ảnh nằm ở thư mục tạm của hệ điều hành.
- Các bộ Node về Admin Auth, Players, Overview, Catalogs, HUD, chiến đấu, đội hình, client inventory, species và test_economy_api_emulator.js trả exit 0. Ba ca khóa tài khoản ban đầu lỗi do mock Firebase thiếu getUser. Sau khi cập nhật mock và thêm ca chặn khóa quản trị viên, Players đạt 23/23.
- Kiểm tra bổ sung trên Emulator xác nhận giữ catalog Admin tùy chỉnh, không cấp lại nhiệm vụ NPC cũ, chỉ gửi một thư cho nhiệm vụ cũ đã xong, nhập cấp từ giao diện, sửa quyền riêng và phục hồi collision từ lịch sử Firestore. Một phản hồi 409 được chủ động tạo ở ca túi đầy, sau khi bán vật phẩm thì nhận lại thành công. Kiểm tra cú pháp 44 file JS/CJS và git diff --check đạt.
- Lần đo Playwright cuối, trung vị 5 lần đồng bộ nhật ký trước xuất bản và sau khôi phục lần lượt 62 và 68,4 ms. Khoảng thời gian giữa khung hình ở phân vị 95 lần lượt 7,4 và 7,3 ms với 60 mẫu. Giữ cách đọc gộp vì thử đọc phiên bản riêng cho kết quả 83,6 và 94,3 ms. Đây là phép đo cục bộ ngắn, không phải cam kết hiệu năng khi nhiều người chơi.
- Phần còn mở khi đánh giá nội dung là chơi xuyên suốt 338 nhiệm vụ bằng tài khoản thường để kiểm tra độ khó và kinh tế. Kiểm thử tự động dùng fixture, chưa xác minh toàn bộ lời thoại bằng mắt. Hai trang chiêu thức và tiến hóa hiện hỗ trợ tra cứu. Chỉ thử trên Emulator. Khi dùng tài khoản Owner thử nghiệm cần nhập lại bản export đã tạo bên ngoài repo, các lệnh test dùng phiên Emulator tạm riêng.
- **Phục hồi local.** Giữ bản export Emulator và thư mục ảnh trước khi thử dữ liệu riêng. Để quay lại bản đồ hoặc cấu hình đã lưu, chọn phiên bản trong Admin rồi khôi phục. Với mã nguồn, chỉ hoàn tác các phần của phiên này trong các file nêu trên. Giữ nguyên thay đổi sẵn có ở AGENTS.md, .idea và skill dev. Không tự động ghi đè catalog Admin có chỉnh sửa, thu hồi thư đã nhận hoặc đặt lại tiến độ người chơi.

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
