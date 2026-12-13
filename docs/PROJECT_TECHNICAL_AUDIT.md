# Poké-Engine — Kiểm toán kỹ thuật và kiến trúc

- **Ngày kiểm toán:** 09-12-2026 (Asia/Saigon)
- **Repository:** D:\cc\Poke-Engine
- **Branch:** main
- **Commit HEAD:** 4bbe16c — Complete Firebase Party integration and gameplay updates
- **Phạm vi:** Đọc source, JSON, cấu hình, tài liệu, test và Git metadata; không chạy chương trình.

> Báo cáo tĩnh từ source. DONE xác nhận có logic trong mã, không chứng minh runtime hoạt động. Test được đọc/kiểm kê nhưng không chạy.

## Mục lục

1. [Tóm tắt](#1-tóm-tắt)
2. [Git và cấu trúc](#2-git-và-cấu-trúc)
3. [Kiến trúc tổng thể](#3-kiến-trúc-tổng-thể)
4. [Bản đồ chức năng và file](#4-bản-đồ-chức-năng-và-file)
5. [Luồng nghiệp vụ](#5-luồng-nghiệp-vụ)
6. [HTTP API và Socket.IO](#6-http-api-và-socketio)
7. [Firebase và data model](#7-firebase-và-data-model)
8. [Test inventory](#8-test-inventory)
9. [Cấu hình và công nghệ](#9-cấu-hình-và-công-nghệ)
10. [Tiến độ](#10-tiến-độ)
11. [Rủi ro và technical debt](#11-rủi-ro-và-technical-debt)
12. [Roadmap đề xuất](#12-roadmap-đề-xuất)
13. [Giới hạn kiểm toán](#13-giới-hạn-kiểm-toán)

## 1. Tóm tắt

Poké-Engine là game trình duyệt dùng DOM/CSS cho thế giới tile, JavaScript client, Express/Node.js cho HTTP API, Socket.IO cho đồng bộ người chơi, Firebase Authentication và Firestore qua Firebase Admin SDK.

Trong source hiện có catalog 151 Pokémon Gen 1 cùng 13 form Mega, 445 moves và learnset ORAS; Party lưu Firestore; starter, wild Pokémon overworld, mini battle, capture, EXP/level-up, Pokédex UI, inventory/economy và admin API.

Các giới hạn đáng chú ý:

- Pokédex progress chỉ lưu ở localStorage, không có Firestore/API persistence trong PokedexProgressService.
- Wild Pokémon xuất hiện theo cấu hình và battle bắt đầu khi tương tác Pokémon ở ô kế bên; không thấy step encounter RNG.
- Xác suất capture tính trên client bằng Math.random(); backend xác nhận consume/refund Poké Ball, không quyết định capture.
- Tên learnsets.gen1.json lệch metadata Generation 6 / ORAS.
- Không có test/runtime pass được xác nhận trong audit.

### Nhãn và cấp độ bằng chứng

| Nhãn | Ý nghĩa |
|---|---|
| **DONE** | Có implementation logic quan sát được trong source. |
| **PARTIAL** | Có một phần implementation nhưng còn thiếu/giới hạn. |
| **MISSING** | Trong phạm vi đã khảo sát, chưa tìm thấy implementation. |
| **UNVERIFIED** | Chưa có bằng chứng đủ vì không chạy test/runtime hoặc phụ thuộc môi trường. |
| **LEGACY** | Chỉ dùng khi có bằng chứng code cũ không còn trong luồng chính. |

Tách biệt: (1) source tồn tại; (2) logic triển khai; (3) có test assertion; (4) runtime thực tế. Lần này chỉ kiểm tra (1)-(2), đọc assertion để kiểm kê (3), không thực hiện (4).

## 2. Git và cấu trúc

### 2.1 Git tại thời điểm bắt đầu

- Branch main, tracking origin/main.
- HEAD 4bbe16c — Complete Firebase Party integration and gameplay updates.
- Các commit liền trước trong log: 17f563c, 9879904, 94b499e, 42a6786.
- Working tree đã có nhiều thay đổi chưa commit trước khi audit. Không thấy staged, deleted hoặc renamed paths trong output status ban đầu.
- Tracked modified: app.js, docs/ARCHITECTURE.md, public/admin/index.html, public/admin/js/admin.js, public/index.html, các engine/Pokémon/UI client modules, login/register pages, species/wild JSON, economy controllers/routes/services, Pokémon catalog/party services và ba test admin catalog/HUD inventory/Pokémon status.
- Untracked: .idea/, favicon, item icons (medicine/other-item), moves.json, learnsets.gen1.json, species.json.bak, sprite animated 051–151, scratch/, temp/, scripts/apply_phase1ja.py, server/services/pokemonMoveCatalogService.js.
- Không xem untracked artifacts là rác; giữ nguyên toàn bộ trạng thái ban đầu.

### 2.2 Cấu trúc và vai trò

| File/Folder | Vai trò thực tế | Trạng thái lúc đầu |
|---|---|---|
| app.js | Express/HTTP/Socket.IO bootstrap, auth handshake, routers, static public, shutdown | Modified |
| public/index.html | DOM roots và thứ tự nạp client scripts | Modified |
| public/login.html, register.html; public/js/auth/ | Auth forms và request client | HTML modified |
| public/js/engine/ | Game loop/state, map, input, camera, objects, online, overworld | Một số file modified |
| public/js/engine/pokemon/ | Pokémon instance và Party sync client | Modified |
| public/js/engine/ui/ | HUD, modal, party, Pokédex, starter, battle, inventory, shop, equipment, character | Nhiều file modified |
| public/res/ | World/map/NPC JSON, Pokémon/item catalogs, sprite và UI assets | Species/wild modified; move/learnset và asset untracked |
| server/routes/ | Auth, Party, economy, admin endpoint và middleware | Economy routes modified |
| server/controllers/ | Request/response và gọi services | Economy controller modified |
| server/services/ | Firebase auth, registration, Party, economy, catalogs, admin, world registry | Nhiều services modified; move catalog mới untracked |
| server/middleware/ | Session auth, admin auth, origin/CSRF | Đọc source |
| server/config/firebase.js | Admin SDK singleton, emulator/production guard, credential checks | Đọc source |
| server/core/, server/socket/ | Socket events, movement relay, active socket registry | Đọc source |
| server/tests/ | Unit/simulation/emulator-oriented test scripts | Không chạy |
| docs/ | README, architecture, overview và audit này | ARCHITECTURE modified; audit mới |
| scripts/ | Admin bootstrap, portal audit, tiện ích | Một script untracked; không chạy |
| scratch/, temp/, .idea/ | Scripts kiểm tra/generate/download/test, CSV và IDE artifacts | Untracked; không chạy |
| package.json, lockfile | Dependencies và script start | Đọc source |
| firebase.json, firestore.rules | Emulator config và client Firestore rules | Đọc source |

Entry server là app.js; package main trỏ tới đó. Client entry là public/index.html, gọi boot.js sau DOMContentLoaded. Auth UI nằm trong public/js/auth/. README ghi hướng dẫn cài/chạy, không phải bằng chứng đã chạy. docs/GAME_OVERVIEW.md còn mô tả một số hệ Pokémon là mục tiêu tương lai, không khớp source hiện hành.

## 3. Kiến trúc tổng thể

### 3.1 Client

- Script JavaScript globals/prototype, nạp tuần tự, không thấy bundler ở entry HTML.
- World render DOM/CSS; viewport gốc 272×240 và scale bằng CSS variable. Battle UI cũng dựng DOM; không thấy Canvas renderer trong luồng battle.
- jQuery 3.1.1 và Async.js 2.6.2 tải từ cdnjs; Socket.IO client là public/js/socket.io.js.
- Game.load() nạp auth/player, catalogs, economy/party, map/NPC/assets trước khi vào gameplay.
- HTTP dùng same-origin fetch/session cookie; mutation lấy CSRF token. Socket.IO dành cho player presence/movement/map room.
- UI được nối vào Game qua modal/UI services; state battle và một số gameplay state tồn tại in-memory.

### 3.2 Server

- Express routes → controllers → services.
- Firebase Admin xử lý Auth/Firestore. Firebase config fail-closed khi development thiếu emulator; production cần project ID/credentials, cấm emulator hosts.
- Session cookie poke.sid; middleware xác minh cookie và UID. CSRF bảo vệ mutation; admin routes có requireAdmin.
- Party/economy transaction ghi Firestore theo UID. Firestore Rules từ chối truy cập client SDK trực tiếp.
- Socket.IO handshake gắn identity vào socket; movement được kiểm tra rồi broadcast trong room theo map.

### 3.3 Sơ đồ

~~~mermaid
flowchart LR
  B[Browser: HTML DOM CSS] --> E[Game engine và UI modules]
  E -->|HTTP + session cookie + CSRF| X[Express routes]
  E <-->|Socket.IO events| S[Socket.IO auth và map rooms]
  X --> C[Controllers]
  C --> V[Services: auth, party, economy, catalogs, admin]
  V --> A[Firebase Authentication]
  V --> F[(Firestore qua Admin SDK)]
  S --> W[World Registry và socket state]
  W --> S
  E -->|static JSON, map, assets| P[Express static public]
~~~

Pokédex progress là ngoại lệ: client/localStorage, không qua API/Firestore trong source được khảo sát.

## 4. Bản đồ chức năng và file

| Chức năng | File chính và phụ thuộc | Class/function tiêu biểu | Trách nhiệm |
|---|---|---|---|
| Server/API/socket | app.js, server/core/index.js, routers | bootstrap, Core.conn | Khởi tạo Express/Socket.IO, xác thực socket, mount API |
| Game bootstrap | boot.js, index.js, load.js | init, Game.load, Game.start | Tạo Game, load rồi chạy |
| Map/world | load.js, map.js, gamedata.js, public/res/world.json, map/NPC JSON | fetchMapData, prepareMap | Nạp/kiểm tra registry, map, NPC/assets |
| Player/input/camera | gameobjects.js, keyboard.js, camera.js, CSS | Character, Player, NPC | DOM movement, va chạm, input và camera |
| Multiplayer client | online.js, gameobjects.js | socketListener, requestMapSnapshot, dispatchOnlinePlayer | Đồng bộ presence/movement/transition |
| Multiplayer server | server/core/index.js, move.js, events.json, worldRegistryService.js | Core.conn, Move.walk | Room membership, payload validation, relay |
| Species catalog | pokemonCatalogService.js, species.json | getEffectiveSpecies, updateSpeciesMetadata | Base data và admin overrides |
| Move catalog | pokemonMoveCatalogService.js, moves.json, learnsets.gen1.json | getCatalogData, validators | Kiểm tra schema/moves/learnsets |
| Pokémon stats/progression | pokemonInstance.js | calculateStats, gainExp, learnMove, fromJSON | Stats, HP, move/PP, level, serialization |
| Starter | starterSelectionUI.js | chooseStarter | Tạo level 5, thêm Party, đặt starter flag |
| Party client | pokemonPartyService.js | applySnapshot, _sendPendingMutation, addPokemon, onBattleEnd | Snapshot, queue/retry, legacy restore, listeners |
| Party server | server/services/pokemonPartyService.js | getPartySnapshot, mutateParty, migrateParty | Validation và transaction |
| Wild spawn | overworldPokemon.js, wildPokemon.json | spawn/setup/reset và interaction wrapper | Spawn theo map config, interaction bắt đầu battle |
| Battle/capture | miniBattleUI.js | startBattle, move actions, throwPokeBall, finishWithResult, endBattle | Turn loop, damage, reward, capture và end sync |
| Pokédex | pokedexProgressService.js, pokedexUI.js | markSeen, markCaught, getStatus | Discovery progress và UI, localStorage |
| Party/Pokémon UI | pokemonUI.js, modal manager, Party service | UI render/actions | Xem/quản lý party, status, Pokédex access |
| Economy client | inventoryService.js, inventory/shop/item UI, item catalog/effect registry | snapshot/mutation methods | Item, balance, shop, equipment, battle bag |
| Economy server | economyService.js, economy routes/controllers | snapshot/mutation/reward/capture functions | Validation, Firestore transaction, idempotency |
| Auth/profile | public/js/auth/*, auth controller/service, registration saga | register/login/logout/me/position | Firebase identity, session, profile/save |
| Admin | public/admin/*, admin routes/controllers/service | player/catalog/admin operations | Dashboard, quản lý catalog/player |

### 4.1 Engine và overworld

Game quản lý state (NORMAL/DIALOGUE/BATTLE), player, UI services, catalogs và save data. Map/tile/NPC load từ JSON; DOM/CSS hiển thị nhân vật; keyboard điều khiển; camera scroll theo player. NPC dialogue khóa input theo state. Portal transitions được xác nhận từ Socket.IO server. movement.js có trong tree nhưng không nằm trong danh sách script được nạp ở phần HTML đã đọc; giữ nguyên, không kết luận phải xóa.

### 4.2 Pokémon data và instance

| Dataset | Nội dung quan sát được |
|---|---|
| species.json | 164 records: 151 base species + 13 Mega; national dex, tên, generation, types, 6 base stats, total, height/weight, dex entry, assets, legendary. |
| moves.json | 445 moves, schema v1/Generation 6, X-Y và ORAS metadata; type/category/power/accuracy/PP. |
| learnsets.gen1.json | 164 records (base + Mega inheritance), metadata Gen 6, X-Y và ORAS; Mega record kế thừa species gốc. |
| wildPokemon.json | Spawn configs theo map/species; file modified trong working tree ban đầu. |
| sprites/animated/*.gif | Pokémon sprites; một số 051–151 untracked từ đầu. |

PokemonInstance chứa level/EXP, species metadata, stats/HP, moves/currentPP và serialize/restore. Không tìm thấy IV/EV/Nature trong schema đã khảo sát. Growth tier phụ thuộc legendary và tổng base stats; stats được tính lại từ base stats. EXP tới level kế tiếp dùng ngưỡng level * 50, tối đa level 100. Không tìm thấy evolution implementation trong instance/battle luồng đã khảo sát. Item đá tiến hóa không tự chứng minh có logic tiến hóa.

### 4.3 Party và starter

Starter flow: Guide mở modal → chọn Bulbasaur/Charmander/Squirtle → client tạo level 5 → addPokemon → Party API → server validate + transaction → snapshot authoritative → mutation xác nhận starterChosen. Party giới hạn sáu. Server kiểm tra species/base stats/stats/HP, active ID, instance IDs, move eligibility theo ORAS, không duplicate move, tối đa 4 moves và PP trong catalog. Mutation dùng operationId, payload hash, expected revision; Firestore transaction tạo revision mới và lưu operation result. Legacy record thiếu moves được client khởi tạo moves rồi sync lên server.

## 5. Luồng nghiệp vụ

### 5.1 Register/login

~~~mermaid
sequenceDiagram
  actor U as Người chơi
  participant C as Auth client
  participant R as Express auth route
  participant S as Controller/service
  participant A as Firebase Auth
  participant F as Firestore
  U->>C: Form + CSRF
  C->>R: POST register hoặc login
  R->>S: validate và xử lý
  alt Register
    S->>F: reserve username/registration operation
    S->>A: tạo user
    S->>F: tạo profile users/{uid}, finalize saga
  else Login
    S->>A: xác thực credentials
    S->>F: đọc profile
  end
  S-->>C: response và session cookie khi thành công
~~~

### 5.2 Load game

~~~mermaid
sequenceDiagram
  participant B as boot.js
  participant G as Game/load.js
  participant A as Auth API
  participant E as Economy API
  participant P as Party API
  participant C as Catalog API
  participant F as Firestore services
  B->>G: new Game và load
  G->>A: GET /api/auth/me
  A->>F: verify session, đọc user
  G->>E: GET economy/item catalog
  E->>F: load/create economy
  G->>P: GET /api/party/
  P->>F: load/create party
  G->>C: GET pokemon catalog
  C->>F: effective species; static moves/learnsets từ JSON
  G->>G: load world/map/NPC/assets
  G-->>B: start game sau khi load
~~~

### 5.3 Starter và Party mutation

~~~mermaid
sequenceDiagram
  actor U as Người chơi
  participant UI as StarterSelectionUI
  participant PS as Party client service
  participant API as Party API
  participant DB as Firestore
  U->>UI: chọn starter
  UI->>PS: addPokemon(instance, starter)
  PS->>API: POST mutation + CSRF/revision/operationId
  API->>DB: validate và transaction
  DB-->>API: snapshot
  API-->>PS: snapshot authoritative
  UI->>PS: setStarterChosen(true)
  PS->>API: mutation xác nhận starter
~~~

### 5.4 Wild encounter, battle, capture

~~~mermaid
sequenceDiagram
  actor U as Người chơi
  participant O as Game/overworldPokemon
  participant B as MiniBattleUI
  participant E as Economy API
  participant P as Party API
  participant D as PokedexProgressService
  U->>O: tương tác hướng vào ô phía trước
  O->>B: tạo wild instance và startBattle
  B->>D: markSeen (local)
  U->>B: chọn move/throw ball
  B->>E: consume Poké Ball
  B->>B: client random capture roll
  alt Bắt thành công
    B->>P: addPokemon
    P-->>B: server xác nhận Party
    P->>D: markCaught (local)
  else Thất bại
    B->>B: thông báo
  end
  opt Party từ chối sau consume
    B->>E: refund ball
  end
~~~

Capture roll không do server quyết định. Pokédex progress trong sơ đồ là localStorage. Với thắng trận: mini battle gọi reward API, cấp EXP client-side cho Pokémon tham chiến, instance tính level/stats/moves; cuối battle Party snapshot được sync. Khi Party sync lỗi, battle giữ trạng thái retry thay vì báo thành công.

### 5.5 Save/load/logout và đổi thiết bị

- Profile/position, Party, economy có API Firestore-backed.
- Pokédex progress có key poke_proto_{userId}_pokedex, chỉ local.
- Đổi thiết bị: source có đường tải profile/position/Party/economy từ server; không có cơ sở khẳng định Pokédex khôi phục được.
- Logout UI gọi savePosition() trước logout request; logout-all revoke session và disconnect socket registry. Không thấy flow xóa save dữ liệu game.

## 6. HTTP API và Socket.IO

### 6.1 HTTP API

Prefix ghép từ routers mount trong app.js. Body dưới đây nêu trường nghiệp vụ chính; response thường có success/message/data, chi tiết phụ thuộc controller.

| Method | Endpoint | Auth/middleware | Request chính | Handler/mục đích |
|---|---|---|---|---|
| GET | /api/auth/csrf-token | CSRF cookie bootstrap | — | cấp token |
| POST | /api/auth/register | CSRF | username/character/credential theo controller | tạo user qua registration saga |
| POST | /api/auth/login | CSRF | credential form | auth + session cookie |
| POST | /api/auth/logout | Auth + CSRF | — | logout phiên hiện tại |
| POST | /api/auth/logout-all | Auth + CSRF | — | revoke phiên và sockets |
| POST | /api/auth/position | Auth + CSRF | position/map state | lưu vị trí user |
| GET | /api/auth/me | Auth | — | profile/session/player data |
| GET | /api/economy/ | Auth | — | economy snapshot |
| GET | /api/economy/item-catalog | Auth | — | effective item catalog |
| GET | /api/economy/pokemon-catalog | Auth | — | species + moves + learnsets |
| POST | /api/economy/migrate-inventory | Auth + CSRF | legacy inventory | migrate snapshot |
| POST | /api/economy/use-item | Auth + CSRF | operation/item/use context | dùng item/cập nhật economy |
| POST | /api/economy/equip, /unequip | Auth + CSRF | operation/item/slot | equipment mutation |
| POST | /api/economy/buy-item, /sell-item | Auth + CSRF | operation/item/quantity | shop transaction |
| POST | /api/economy/battle-reward | Auth + CSRF | operation ID và battle reward context | reward idempotent |
| POST | /api/economy/capture-ball | Auth + CSRF | operationId, captureId, action | consume/refund ball |
| GET | /api/party/ | Auth | — | Party snapshot |
| POST | /api/party/mutation | Auth + CSRF | operationId, expectedRevision, pokemon, activePokemonId, starterChosen | Party transaction |
| POST | /api/party/migration | Auth + CSRF | legacy pokemon/active/starter | Party migration |
| GET | /api/admin/me, /overview, /pokemon, /items, /players, /players/:uid | Admin | —/query/path | admin reads |
| PATCH | /api/admin/pokemon/:speciesId, /items/:itemId, /players/:uid/status | Admin + origin/CSRF | metadata/status body | catalog/player mutation |

Party errors gồm validation codes, REVISION_CONFLICT, migration errors và PARTY_DATA_INVALID. Không có Pokédex API trong router list.

### 6.2 Socket.IO events

| Event | Hướng | Payload/ack | Xử lý |
|---|---|---|---|
| PLAYER_MOVE | Client → server → map peers | x, y, direction; server gắn uid/character/map từ socket | gameobjects.js, server/core/move.js, online.js |
| PLAYER_JOIN | Server → peers | uid/map/position/facing/character | room join |
| PLAYER_LEAVE | Server → peers | uid/mapId | rời map/disconnect |
| MAP_SYNC | Client → server ack | trả ok/mapId/players | snapshot peers |
| MAP_TRANSITION | Client → server ack | transitionId; trả map/spawn/players hoặc lỗi | kiểm tra portal, chuyển room |
| AUTH_REVOKED | Server → client | thông báo phiên bị revoke | logout-all |

Server kiểm tra auth state, payload movement, hướng, tile kế tiếp và walkability. Comment trong Move.walk lưu ý server relay/validator, không nạp toàn bộ map engine; không thấy battle multiplayer hoặc trao đổi Pokémon qua socket.

## 7. Firebase và data model

### 7.1 Firestore paths

Các field là shape theo source, không phải export database runtime.

| Document path | Fields/shape được thấy | Writer/reader | Mục đích |
|---|---|---|---|
| users/{uid} | username/profile/character/status tùy loại, position, timestamps | registration/auth/admin; auth/admin/game | hồ sơ/vị trí |
| users/{uid}/gameState/pokemonParty | schemaVersion, pokemon[], activePokemonId, starterChosen, migration, revision, updatedAt | Party service/API | Party snapshot |
| .../pokemonParty/operations/{operationId} | operationId, payloadHash, revision/result snapshot/timestamp | Party service | idempotent retry |
| users/{uid}/gameState/economy | schemaVersion, balance, items, equipment, migration/revision/timestamps | economy service/API | tiền/túi/equipment |
| .../economy/operations/{operationId} | operation/retry metadata | economy service | idempotency |
| .../economy/captureAttempts/{captureId} | capture status/timestamps | economy service | consume/refund capture ball |
| usernames/{normalizedUsername} | reservation/ownership/status | registration saga | unique username |
| registrationOperations/{key} | saga status, Firebase UID, compensation/reconciliation metadata | registration saga | registration workflow |
| systemCatalogs/pokemonSpecies | schema/metadata overrides/timestamps | admin catalog service | species overrides |
| systemCatalogs/itemCatalog | schema/item overrides/timestamps | admin item service | item overrides |

Auth account/session nằm Firebase Authentication/cookie, không phải document Firestore.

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

Sơ đồ biểu diễn quan hệ logic/path, không phải schema export.

### 7.2 Firebase và kho state

- server/config/firebase.js: singleton Admin app; emulator endpoints bắt buộc cùng nhau và loopback; production cấm emulator, cần project ID/credentials, kiểm tra project consistency.
- firebase.json: Auth emulator 9099, Firestore 8080, UI 4000.
- firestore.rules: deny mọi client read/write; API server dùng Admin SDK.
- Party/economy thực hiện Firestore transaction theo source; không chỉ in-memory.
- Pokédex chỉ _progressMap + localStorage; không có Firestore/API connection.
- In-memory: Game/battle state, socket state và activeSocketsByUid; không tự được khôi phục khi process restart.

| Local key pattern | Dữ liệu |
|---|---|
| poke_proto_{userId}_pokedex | dex ID → seen/caught |
| poke_proto_{uid}_party và starter/party legacy keys | nguồn import legacy |
| poke_proto_{userId}_economy_pending_* | pending/retry economy operations |

## 8. Test inventory

**Không chạy test trong audit này.** Source assertion không có nghĩa là pass.

| File | Phạm vi được thể hiện trong source |
|---|---|
| test_firebase_foundation.js | Admin SDK lifecycle, config guards, emulator/rules/connectivity probes |
| test_firebase_auth_phase2.js, test_firebase_auth_emulator_integration.js | Auth/session/security và emulator integration |
| test_gameplay_persistence.js | Auth/me, position route và persistence assertions |
| test_pokemon_party_api_emulator.js | Party API, migration, validation, revision/idempotency |
| test_pokemon_party_client_integration.js | Party client sync, legacy migration, capture confirmation/recovery |
| test_pokemon_party_release.js | Release/Party limit/capture/UI confirmation |
| test_client_species_catalog.js | Catalog client/API consistency |
| test_pokemon_status_ui.js | Pokémon status, stats, move/battle assertions |
| test_mini_battle_economy.js | Battle reward/capture economy |
| test_economy_api_emulator.js | Economy endpoints/emulator persistence |
| test_shop_purchase_service.js | Purchases, balance/items, idempotency |
| test_client_inventory_migration.js, test_hud_inventory_system.js | Inventory migration/UI |
| test_admin_catalogs.js, test_admin_players.js, test_admin_overview.js, test_admin_auth.js | Admin catalog/player/dashboard/auth |

Ngoài ra có scratch scripts kiểm tra/generate/download/test; không chạy. Test thực tế chưa xác minh.

## 9. Cấu hình và công nghệ

| Thành phần | Giá trị từ cấu hình/source |
|---|---|
| Node/Express | Express ^4.17.1; README nêu Node.js 22+; app default port 3000 |
| Socket.IO | socket.io ^2.3.0; bundled client trong public |
| Firebase Admin | firebase-admin ^14.5.0 |
| Phụ thuộc khác | dotenv; jQuery 3.1.1 và Async.js 2.6.2 qua CDN |
| npm scripts | Chỉ thấy start: node app.js; không có test/build script khai báo |
| Emulator | Auth 9099, Firestore 8080, UI 4000 |
| Env var names | PORT, NODE_ENV, FIREBASE_ENV, FIREBASE_PROJECT_ID, FIREBASE_AUTH_EMULATOR_HOST, FIRESTORE_EMULATOR_HOST, CSRF_SECRET, IDEMPOTENCY_SECRET, ALLOWED_ORIGINS, GCLOUD_PROJECT, FIREBASE_WEB_API_KEY, FIREBASE_SERVICE_ACCOUNT_KEY, GOOGLE_APPLICATION_CREDENTIALS và ADMIN_BOOTSTRAP_* |
| Asset/map | world/map/NPC/Pokémon/item JSON và ảnh trong public/res |
| Offline | Chưa xác nhận; game nạp một số thư viện từ CDN |

Không ghi giá trị bí mật hoặc đọc .env.

## 10. Tiến độ

| Module | Trạng thái source | Test assertion trong repo | Runtime | Thiếu/giới hạn |
|---|---|---|---|---|
| Auth/profile/session | DONE | Có auth tests | UNVERIFIED | Chưa chạy Firebase |
| DOM engine/map/movement | DONE | Có source tests giao nhau | UNVERIFIED | Chưa browser smoke test |
| Socket multiplayer movement | PARTIAL | Có test security/gameplay liên quan | UNVERIFIED | Chưa có battle/state-sharing multiplayer |
| Species catalog | DONE | Catalog/status assertions | UNVERIFIED | Working tree có catalog changes |
| Moves/learnsets | DONE | Party/status assertions | UNVERIFIED | Filename learnset lệch nội dung |
| Pokémon instance/stats | DONE | Status tests có assertions | UNVERIFIED | Không IV/EV/nature; EXP đơn giản |
| Starter selection | DONE | Client Party integration scenario | UNVERIFIED | Chưa chạy |
| Party API/persistence | DONE | API/client/release tests | UNVERIFIED | corrupt-data recovery UX còn hạn chế |
| Wild encounter | PARTIAL | Battle tests một phần | UNVERIFIED | Không thấy step/grass RNG |
| Battle | PARTIAL | Battle economy test source | UNVERIFIED | Không xác nhận đầy đủ official mechanics |
| Capture | PARTIAL | Client/economy tests | UNVERIFIED | outcome roll phía client |
| EXP/level/move learn | DONE cơ bản | Status/battle assertions | UNVERIFIED | Client cấp EXP; rule custom |
| Pokédex | PARTIAL | Có assertions rải rác | UNVERIFIED | local-only, không cloud restore |
| Inventory/economy | DONE trong source | Economy/shop/inventory tests | UNVERIFIED | Chưa chạy; một số effects ở client |
| Admin | DONE trong source | Admin tests | UNVERIFIED | Chưa runtime verify |
| Evolution | MISSING trong module đã khảo sát | Chưa xác nhận test evolution | UNVERIFIED | Không thấy flow/data implementation |
| Battle Canvas | MISSING trong luồng hiện tại | — | — | Battle root/renderer là DOM |
| Pokédex Firestore | MISSING | — | — | Chưa có API/persistence |

## 11. Rủi ro và technical debt

| Mức | Mô tả/file | Ảnh hưởng | Hướng xử lý đề xuất |
|---|---|---|---|
| **High** | Pokédex local-only — pokedexProgressService.js | Không sync/restore qua thiết bị; mất khi browser storage mất | Thiết kế Firestore schema/API, merge/migration local |
| **High** | Capture random client-side — miniBattleUI.js; economy API chỉ consume/refund bóng | Có thể sửa client để can thiệp kết quả; backend không xác nhận roll | Quyết định server-authoritative capture hoặc ghi rõ prototype |
| **High** | Battle/EXP kết quả do client điều khiển — miniBattleUI.js, Party service | Server validate Party snapshot nhưng không tái tính diễn biến trận | Xác định trust boundary, tokenized result nếu cần chống gian lận |
| **Medium** | PARTY_DATA_INVALID — Party server/client | Có error code server, chưa thấy quy trình repair/migrate UI rõ ràng | Xác định backup/repair policy và test corrupt documents |
| **Medium** | learnsets.gen1.json | Tên file gây hiểu nhầm; dữ liệu khai báo Gen 6/ORAS | Đề xuất đổi tên riêng sau phê duyệt; không tự di chuyển/rename |
| **Medium** | Docs trạng thái lệch source — GAME_OVERVIEW.md, ARCHITECTURE.md | Người mới/AI có thể tưởng Pokémon systems chưa tồn tại | Đồng bộ docs theo source sau review |
| **Medium** | File lớn/nhiều trách nhiệm — miniBattleUI.js, engine/index.js, economyService.js, authController.js | Khó review và tăng rủi ro regression | Incremental decomposition kèm tests khi có yêu cầu |
| **Medium** | Client-side item/gameplay effects | Một số state logic chạy trên client dù economy transactions server-side | Xác định field nào cần authoritative server |
| **Low** | jQuery/Async CDN — public/index.html | Offline hoàn toàn chưa được xác nhận; phụ thuộc mạng CDN | Đánh giá offline requirement |
| **Low** | Untracked scratch/temp/IDE/catalog/assets | Không rõ mục đích/độ hoàn thiện | Chỉ phân loại riêng; không xóa hoặc di chuyển |
| **Low** | Server socket là relay/validator, không chạy simulation đầy đủ | Không phải authoritative multiplayer game state | Rà soát nếu mở rộng multiplayer |

## 12. Roadmap đề xuất

1. Giữ nguyên và lập baseline các working-tree changes; cập nhật tài liệu trạng thái cho khớp source thực tế.
2. Thiết kế Pokédex Firestore persistence theo UID, merge/migration từ localStorage, CAUGHT ⇒ SEEN và restore khi login.
3. Quyết định trust boundary cho capture/battle/EXP; đưa kết quả lên server nếu cần chống gian lận.
4. Nếu gameplay cần random grass encounter, thiết kế tile metadata/step counter/rate/config và kết nối battle.
5. Chốt phạm vi mechanic battle (type/STAB/status/critical), evolution và PC/storage; triển khai incremental kèm kiểm thử sau khi được yêu cầu.
6. Khi được yêu cầu riêng, kiểm tra runtime an toàn qua Firebase Emulator/browser; không suy từ source rằng backend đã chạy.

Roadmap là đề xuất, không được triển khai trong audit.

## 13. Giới hạn kiểm toán

- Đã inventory cây file và đọc cấu hình/package/README, entry points, các module client/server/Firebase chính, Pokémon catalog/move/learnset, route/event definitions và test source liên quan.
- Binary assets được kiểm kê theo đường dẫn, không mở từng ảnh. scratch/, temp/, .idea/ được ghi nhận; scripts bên trong không chạy và không xác định mục đích từng artifact chỉ từ tên.
- Không mở .env hoặc credential material; báo cáo chỉ ghi tên biến môi trường.
- Không chạy test, build, emulator, server, browser/game, HTTP probe hay Firebase operation. Runtime và test result đều UNVERIFIED.
- Không kiểm tra project Firebase/account/database thật hoặc document đang lưu.
- Source/docs có working-tree changes; kết luận ưu tiên code đã đọc, ghi nhận tài liệu cũ có thể lệch.
- Không sửa source/data/test/Git branch-index-history/database. File báo cáo này là thay đổi duy nhất do yêu cầu hiện tại tạo ra.
