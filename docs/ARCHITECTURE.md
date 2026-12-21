# Kiến trúc kỹ thuật Poké-Engine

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
- keyboard.js xử lý WASD/arrows; va chạm kiểm tra tile và NPC.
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
| MAP_TRANSITION | Client → server ack | transitionId | Kiểm tra portal, đổi room/spawn |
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

## 10. Tài liệu liên quan

- GAME_OVERVIEW.md: tổng quan gameplay và trải nghiệm.
- PROJECT_TECHNICAL_AUDIT.md: chi tiết file/function, inventory Git và audit evidence.
- README.md: dependencies, env configuration và hướng dẫn được khai báo.
