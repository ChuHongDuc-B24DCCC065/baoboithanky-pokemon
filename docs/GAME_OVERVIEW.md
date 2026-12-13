# Tổng quan dự án Poké-Engine

*Cập nhật: 09-12-2026. Tài liệu này mô tả gameplay và trạng thái tính năng theo source; không xác nhận runtime.*

## 1. Poké-Engine là gì?

Poké-Engine là game phiêu lưu Pokémon phong cách 2D chạy trên trình duyệt. Người chơi đăng ký/đăng nhập, khám phá bản đồ tile, tương tác NPC, chọn Pokémon khởi đầu, gặp wild Pokémon theo cấu hình bản đồ, chiến đấu, thử bắt và quản lý Party.

Client dùng JavaScript, HTML và CSS; thế giới/nhân vật dựng bằng DOM/CSS. Backend dùng Node.js/Express, Firebase Authentication, Firestore qua Firebase Admin và Socket.IO. jQuery/Async được tải từ CDN nên chưa thể xác nhận game chạy hoàn toàn offline.

Điểm bắt đầu: [public/index.html](../public/index.html), [public/js/engine/boot.js](../public/js/engine/boot.js), [app.js](../app.js). Kiến trúc chi tiết ở [ARCHITECTURE.md](ARCHITECTURE.md); ánh xạ source/audit ở [PROJECT_TECHNICAL_AUDIT.md](PROJECT_TECHNICAL_AUDIT.md).

## 2. Vòng chơi hiện tại

1. Đăng ký/đăng nhập qua Firebase Auth và session cookie.
2. Client tải profile, economy, Party, catalogs và world/map.
3. Người chơi đi trên overworld, va chạm địa hình/NPC và đọc dialogue.
4. NPC hướng dẫn mở lựa chọn Bulbasaur, Charmander hoặc Squirtle. Starter được gửi lên Party API.
5. Wild Pokémon spawn theo cấu hình map. Tương tác Pokémon ở ô phía trước bắt đầu mini battle.
6. Trong battle, người chơi dùng move/item, thử bắt hoặc chạy. Thắng trận tạo economy reward và cấp EXP cho Pokémon tham chiến.
7. Party/economy lưu qua API. Pokédex Seen/Caught hiện lưu ở localStorage.

Luồng có trong source, chưa được xác minh trên browser/runtime trong lần cập nhật này.

## 3. Hệ thống gameplay

### Overworld

- Tile 16×16, viewport gốc 272×240, scale theo màn hình.
- WASD/phím mũi tên điều khiển; có collision map/NPC, camera follow, dialogue và portal transition.
- World/map/NPC data nằm trong JSON ở public/res.
- File chính: public/js/engine/index.js, gameobjects.js, keyboard.js, map.js, camera.js, load.js, public/res/world.json.

### Pokémon data và progression

- public/res/pokemon/species.json có 164 records: 151 species Gen 1 và 13 Mega forms.
- Species records chứa types, sáu base stats, tổng chỉ số, dex entry, assets và legendary metadata.
- public/res/pokemon/moves.json chứa 445 moves với metadata type/category/power/accuracy/PP cho các version group X/Y và ORAS.
- public/res/pokemon/learnsets.gen1.json thực tế khai báo Generation 6, X/Y và ORAS. Tên file không khớp generation trong metadata.
- Pokémon instance có level, EXP, HP/stats, tối đa bốn move và PP. Growth tier dựa trên BST/legendary; stats được tính từ base stats theo level.
- Khi thắng trận, Pokémon tham chiến nhận EXP theo công thức đơn giản dựa trên level wild; level-up cập nhật stats và có thể mở lựa chọn học/thay move.
- Không tìm thấy IV/EV/Nature hoặc evolution flow trong instance/battle module đã khảo sát.
- File: public/js/engine/pokemon/pokemonInstance.js, public/js/engine/ui/miniBattleUI.js, server/services/pokemonCatalogService.js, server/services/pokemonMoveCatalogService.js.

### Starter và Party

- Starter UI tạo Pokémon level 5 và gọi Party client service.
- Party tối đa sáu Pokémon; UI cho xem status, chọn active Pokémon và release.
- Server kiểm tra species/stats/HP, move ID/learnset/duplicate/PP, active ID, giới hạn slot và revision.
- Party lưu ở users/{uid}/gameState/pokemonParty bằng Firestore transaction. Mutation có expected revision và operation ID.
- Record cũ thiếu moves được client khởi tạo moves phù hợp rồi đồng bộ lại.
- Ngoài battle, Party client hồi phục Pokémon còn sống theo thời gian (ít nhất 1 HP hoặc 1% Max HP mỗi giây); Pokémon fainted được hồi sinh sau 120 giây với lượng HP hồi ban đầu. Trạng thái HP/faintedAt được đồng bộ cùng Party.
- File: public/js/engine/ui/starterSelectionUI.js, public/js/engine/pokemon/pokemonPartyService.js, public/js/engine/ui/pokemonUI.js, server/services/pokemonPartyService.js.

### Wild Pokémon, Battle và Capture

- Spawn được cấu hình trong public/res/pokemon/wildPokemon.json.
- Battle bắt đầu khi tương tác wild Pokémon ở ô kế bên; không thấy step encounter RNG trong luồng đó.
- Mini battle có lượt, move action, damage/accuracy handling, HP, win/loss/run, bag và capture.
- Capture hiện hỗ trợ Poké Ball. Xác suất tùy HP nhưng roll dùng Math.random() phía client. Economy API consume/refund ball; Party API xác nhận nhận Pokémon. Capture result chưa server-authoritative.
- File: public/js/engine/overworldPokemon.js, public/js/engine/ui/miniBattleUI.js, server/services/economyService.js.

### Pokédex

- UI có UNKNOWN, SEEN, CAUGHT; CAUGHT cũng được xem là SEEN.
- Battle start ghi Seen; Party xác nhận thêm Pokémon thành công thì ghi Caught.
- Progress lưu localStorage theo user ID; không thấy API/Firestore Pokédex. Khôi phục giữa thiết bị chưa có bằng chứng.
- File: public/js/engine/ui/pokedexProgressService.js, pokedexUI.js, Party client service.

### Inventory và Economy

Có item catalog, inventory UI, item encyclopedia, shop, equipment và item effects. Economy gồm balance/items/equipment; API authenticated và Firestore transactions xử lý mua/bán/dùng item/reward/capture-ball. Một số effect gameplay áp dụng trên client. File chính: public/js/engine/ui/itemCatalog.js, inventoryService.js, inventoryUI.js, itemEncyclopediaUI.js, shopUI.js, itemEffectRegistry.js, server/services/economyService.js.

### User và Multiplayer

Firebase Auth quản lý account/session; profile và position lưu Firestore. Socket.IO đồng bộ player presence/movement theo map room, snapshot và map transition. Không thấy multiplayer battle/Pokémon state. File chính: public/js/auth/, server/controllers/authController.js, server/services/firebaseAuthService.js, server/core/, public/js/engine/online.js.

## 4. Progression và persistence

| Dữ liệu | Nơi lưu theo source | Giới hạn |
|---|---|---|
| Profile, character, map position | Firestore users/{uid}, qua authenticated API | Runtime chưa xác minh |
| Party, starterChosen, active ID, revision | Firestore users/{uid}/gameState/pokemonParty | Runtime chưa xác minh |
| Balance, items, equipment | Firestore users/{uid}/gameState/economy | Runtime chưa xác minh |
| Pokémon catalog overrides | Firestore systemCatalogs/pokemonSpecies | Static JSON là base catalog |
| Item catalog overrides | Firestore systemCatalogs/itemCatalog | Static catalog giữ item ID/effect |
| Pokédex Seen/Caught | localStorage key theo user | Không cloud sync/restore |
| Dialogue, battle, socket state | In-memory | Không phải save bền vững |

Firestore Rules từ chối truy cập trực tiếp từ client; backend Admin SDK thực hiện thao tác cloud. Không khẳng định hoạt động runtime nếu chưa chạy.

## 5. Trạng thái tính năng

| Hệ thống | Source status | Giới hạn/chưa xác minh |
|---|---|---|
| Auth/session/profile | Đã triển khai | Runtime chưa xác minh |
| Overworld/map/movement/NPC | Đã triển khai | Browser UI chưa xác minh |
| Multiplayer movement | Một phần | Chưa thấy battle multiplayer |
| 151 base + 13 Mega | Có dữ liệu/validator | Runtime chưa xác minh |
| 445 moves và ORAS learnset | Có dữ liệu/validation code | Filename learnset gây nhầm; chưa chạy validator |
| Starter/Party/Firestore | Đã triển khai | Test/emulator chưa chạy trong lần audit |
| Wild spawn/battle/capture | Một phần | Không thấy step RNG; capture roll phía client |
| EXP/level-up/move learning | Cơ bản đã có | Công thức đơn giản; chưa thấy evolution |
| Inventory/economy/shop/equipment | Đã triển khai trong source | Runtime chưa xác minh |
| Pokédex | UI và local progress | Chưa có Firestore/cross-device restore |
| Quest/evolution/PC box | Chưa tìm thấy trong phạm vi đã khảo sát | Không suy ra từ tên item/asset |
| Offline hoàn toàn | Chưa xác minh | Có thư viện nạp qua CDN |

Source presence, test assertions và runtime verification là các mức khác nhau. Test scripts nằm trong server/tests; không chạy test trong lần cập nhật này.

## 6. Hướng phát triển

Thứ tự phụ thuộc có thể cân nhắc: đồng bộ docs/test baseline; thiết kế Pokédex cloud persistence; xác định trust boundary cho battle/capture/EXP; thêm step/grass encounter nếu cần; chốt evolution, PC box và battle mechanics. Đây là đề xuất, không phải implementation hiện tại.
