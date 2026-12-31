require("dotenv").config();
// Dùng cùng cơ chế sinh Pokémon theo cấu hình Admin. Vẫn tôn trọng lựa chọn WILD_SHARED=0.
process.env.WILD_SHARED ??= '1';

const path = require("path");
const fs = require("fs");

const 
    express = require("express"),
    app = express(),
    http = require("http").createServer(app),
    io = require("socket.io")(http);

const authRoutes = require("./server/routes/authRoutes");
const adminRoutes = require("./server/routes/adminRoutes");
const economyRoutes = require("./server/routes/economyRoutes");
const pokemonPartyRoutes = require("./server/routes/pokemonPartyRoutes");
const pokedexRoutes = require("./server/routes/pokedexRoutes");
const {
    EXPECTED_UID_PATHS,
    identifySession,
    requireExpectedUid,
    requireAuth,
    requireGuest
} = require("./server/middleware/authMiddleware");
const { ensureCsrfCookie, extractCookie } = require("./server/middleware/csrfMiddleware");
const { registerSocket, takePosition } = require("./server/socket/activeSockets");
const { verifySessionCookie } = require("./server/services/firebaseAuthService");
const { getFirestore } = require("./server/config/firebase");
const Core = require("./server/core");

app.set("port", process.env.PORT || 3000);
app.locals.onlineUids=()=>[...new Set(Object.values(io.sockets.connected).map(s=>s.userId).filter(Boolean))];

// Bảo tồn nguyên vẹn Socket.io 2.3.0 và hệ thống movement relay
// Kết hợp theo dõi Active Sockets cho người dùng phục vụ Logout-All
const core = new Core();
let wildSync;
io.on("connection", (socket) => {
    if (socket.userId && !registerSocket(socket.userId, socket)) {
        // Đóng transport để client xác thực lại từ đầu, không vào phòng với ô đã hết hạn.
        return socket.conn.close();
    }
    if(wildSync) wildSync.connect(socket);
    else socket.on("wild:sync", ack => { if(typeof ack==="function") ack({legacy:true}); });
    core.conn(socket);
});

let isShuttingDown = false;

/**
 * Đóng Socket.io và HTTP Server an toàn dựa trên http.listening thực tế
 * @returns {Promise<void>}
 */
const closeSocketAndHttp = () => {
    return new Promise((resolve) => {
        if (!http.listening) {
            return resolve();
        }

        // Trong Socket.io 2.3.0: io.close() tự động ngắt kết nối client,
        // đóng engine.io và đóng luôn httpServer đi kèm.
        io.close((err) => {
            if (err) {
                console.error("[Server Error] Error closing Socket.io / HTTP:", err.message);
            } else {
                console.log("[Server] Socket.io and HTTP server closed cleanly.");
            }
            resolve();
        });
    });
};

/**
 * Xử lý Graceful Shutdown đồng bộ cho toàn bộ tiến trình
 * @param {string} signal
 */
const gracefulShutdown = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`\n[Server] Received ${signal}. Starting graceful shutdown...`);

    // Fallback: Ép buộc dừng sau 10s nếu có socket/I/O bị treo
    const forceExitTimer = setTimeout(() => {
        console.error("[Server Error] Graceful shutdown timed out (10s). Forcing exit.");
        process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    try {
        // 1. Chờ tiến trình khởi động đang chạy dở hoàn tất trước để tránh race condition
        await startPromise.catch(() => {});

        // 2. Đóng Socket.io và HTTP Server nếu HTTP server thực sự đang mở cổng
        await closeSocketAndHttp();

        console.log("[Server] Graceful shutdown completed.");
        process.exit(0);
    } catch (err) {
        console.error("[Server Error] Error during graceful shutdown:", err.message);
        process.exit(1);
    }
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

// Xử lý lỗi runtime của HTTP server sau khi khởi động thành công
http.on("error", (err) => {
    if (!isShuttingDown) {
        console.error("[Server Runtime Error]:", err.message);
    }
});

/**
 * Đóng gói việc mở cổng HTTP thành Promise để bắt trọn vẹn sự kiện error (EADDRINUSE)
 * @param {number|string} port
 * @returns {Promise<void>}
 */
const listenHttpServer = (port) => {
    return new Promise((resolve, reject) => {
        const onError = (err) => {
            http.removeListener("listening", onListening);
            reject(err);
        };

        const onListening = () => {
            http.removeListener("error", onError);
            resolve();
        };

        http.once("error", onError);
        http.once("listening", onListening);
        http.listen(port);
    });
};

/**
 * Khởi động server tuần tự và an toàn
 */
const startServer = async () => {
    try {
        if (isShuttingDown) return;

        const publicDirectory = path.join(__dirname, "public");
        // Các thư mục này chỉ chứa tài nguyên công khai, không phụ thuộc phiên.
        // Giới hạn root riêng để không phục vụ trang game hoặc JSON map trước các route bên dưới.
        for (const folder of ["js", "css", "img", "res/items", "res/pokemon/sprites"]) {
            app.use("/" + folder, express.static(path.join(publicDirectory, folder), {
                index: false,
                redirect: false
            }));
        }

        // 1. Cấu hình Body Parsers
        app.use('/api/admin/maps',express.json({limit:'400kb'}));
        app.use(express.json());
        app.use(express.urlencoded({ extended: true }));

        // 2. Nhận diện sớm Firebase Session Cookie cho các HTTP request
        // Giúp ensureCsrfCookie nhận biết chính xác trạng thái đã đăng nhập (scope = UID)
        app.use(identifySession);
        // Nạp cấu hình trước khi khởi tạo thế giới. seed giữ các bản Admin đã chỉnh.
        await require("./server/services/settingsService").load();
        await require("./server/services/battleCatalogService").load();
        await require("./server/services/questCatalogService").seed();
        let settling=false;
        const dailyTimer=setInterval(async()=>{
            if(settling)return;
            settling=true;
            try{await require('./server/services/questService').settleDue()}
            catch(e){console.error('Daily settlement failed',e.code)}
            finally{settling=false}
        },60000).unref();
        http.once('close',()=>clearInterval(dailyTimer));

        // 3. Cấu hình Socket.IO Handshake Authentication Middleware (Thuần Firebase Session Cookie)
        io.use(async (socket, next) => {
            const req = socket.request;
            const sessionCookie = extractCookie(req, "poke.sid");

            if (!sessionCookie) {
                return next(new Error("UNAUTHORIZED"));
            }

            try {
                const decoded = await verifySessionCookie(sessionCookie, true);
                const db = getFirestore();
                const userDoc = await db.collection("users").doc(decoded.uid).get();

                if (!userDoc.exists) {
                    return next(new Error("UNAUTHORIZED"));
                }

                const userData = userDoc.data() || {};
                if (userData.isActive === false) {
                    return next(new Error("ACCOUNT_DISABLED"));
                }

                socket.userId = decoded.uid;
                socket.username = userData.username;
                socket.character = userData.character || "red";
                // Socket và API đăng nhập phải chọn cùng ô xuất phát. Nếu lệch nhau, server có thể từ chối bước đi đầu tiên.
                const economy = await require("./server/services/economyService").getEconomyDocumentRef(db, decoded.uid).get();
                socket.canRun = require("./server/core/move").hasRunningShoes(economy.data());
                const resume = takePosition(socket);
                const savedPosition = await require("./server/services/questService").restore(decoded.uid,resume || userData.position);
                socket.mapId = savedPosition.map;
                socket.position = {
                    x: savedPosition.x,
                    y: savedPosition.y,
                    facing: savedPosition.facing
                };
                return next();
            } catch (firebaseErr) {
                return next(new Error("UNAUTHORIZED"));
            }
        });

        // 4. Tự động cấp phát hoặc làm mới CSRF Cookie cho các yêu cầu
        app.use(EXPECTED_UID_PATHS, requireExpectedUid);
        app.use(ensureCsrfCookie);

        // 5. Gắn Auth API routes
        app.use("/api/auth", authRoutes);
        app.use("/api/admin", adminRoutes);
        app.use("/api/economy", economyRoutes);
        app.use("/api/battle", require("./server/routes/battleRoutes"));
        app.use("/api/mailbox", require("./server/routes/mailboxRoutes"));
        app.use("/api/quests", require("./server/routes/questRoutes"));
        app.use("/api/party", pokemonPartyRoutes);
        app.use("/api/pokedex", pokedexRoutes);

        // 6. Protected Page Routes (Bảo vệ màn hình Game)

        // Admin Dashboard Page Route
        app.get(["/admin", "/admin/"], (req, res) => {
            res.sendFile(path.join(publicDirectory, "admin", "index.html"));
        });

        app.get("/", requireAuth, (req, res) => {
            res.sendFile(path.join(publicDirectory, "index.html"));
        });

        app.get("/index.html", requireAuth, (req, res) => {
            res.sendFile(path.join(publicDirectory, "index.html"));
        });

        // Guest Page Routes (Chuẩn bị sẵn sàng cho Task Frontend)
        app.get("/login", requireGuest, (req, res) => {
            const loginPath = path.join(publicDirectory, "login.html");
            if (fs.existsSync(loginPath)) {
                return res.sendFile(loginPath);
            }
            res.status(200).send("Trang đăng nhập (login.html) sẽ được tích hợp giao diện ở Task tiếp theo. Hiện tại bạn có thể sử dụng API POST /api/auth/login.");
        });

        app.get("/register", requireGuest, (req, res) => {
            const registerPath = path.join(publicDirectory, "register.html");
            if (fs.existsSync(registerPath)) {
                return res.sendFile(registerPath);
            }
            res.status(200).send("Trang đăng ký (register.html) sẽ được tích hợp giao diện ở Task tiếp theo. Hiện tại bạn có thể sử dụng API POST /api/auth/register.");
        });

        // 7. Phục vụ Favicon và Public Static Assets (CSS, JS, Sprites, Images)
        app.get("/favicon.ico", (req, res) => {
            res.sendFile(path.join(publicDirectory, "favicon.ico"));
        });

        // Phục vụ cùng phiên bản bản đồ với server sau khi Admin xuất bản, kể cả khi khởi động lại.
        const world=require('./server/services/worldRegistryService');
        app.get('/res/world.json',(req,res)=>res.set('Cache-Control','no-store').json(world.WORLD_REGISTRY));
        app.use('/res',(req,res,next)=>{
            if(req.method!=='GET')return next();
            const url='/res'+req.path;
            for(const id of world.getMapIds()){
                const entry=world.getMap(id);
                if(entry.data===url||entry.npcs===url)
                    return res.set('Cache-Control','no-store').json(entry.data===url?world.readMapData(id):world.npcDataFor(id));
            }
            next();
        });
        app.use(express.static(publicDirectory, {
            index: false
        }));

        // 8. Mở cổng HTTP an toàn với cơ chế bắt lỗi EADDRINUSE
        if(process.env.WILD_SHARED==="1"){
            const WildSync=require("./server/socket/wildSync");
            wildSync=new WildSync(io);
            const Encounters=require('./server/services/wildEncounterService');
            const Recovery=require('./server/services/wildRecoveryService');
            const {Capture}=require('./server/services/wildCaptureService');
            const encounters=new Encounters(wildSync);
            const db=getFirestore();
            const species=await require('./server/services/pokemonCatalogService').getEffectiveSpecies(db);
            const catalog=require('./server/services/pokemonMoveCatalogService').getCatalogData(species);
            const PI=require('./public/js/engine/pokemon/pokemonInstance');
            PI.configureMoveCatalog(catalog.moves,catalog.learnsets,PI.MOVE_VERSION_GROUP);
            app.locals.wildCapture=new Capture(encounters,db,species);
            await require('./server/services/worldPublishService').start(io,wildSync);
            await new Recovery(encounters,db).restore();
            await wildSync.start();
            http.once("close",()=>clearInterval(wildSync.timer));
        }
        if(!wildSync)
            await require('./server/services/worldPublishService').start(io);
        await listenHttpServer(app.get("port"));
        console.log("Server listening on :" + app.get("port"));
    } catch (err) {
        // Nếu đang trong quá trình shutdown thì bỏ qua báo lỗi khởi động (tránh đúp log)
        if (isShuttingDown) {
            return;
        }
        console.error("[Startup Error] Could not start server:", err.message);
        process.exit(1);
    }
};

// Khởi chạy và lưu Promise để đồng bộ hóa vòng đời
const startPromise = startServer();
