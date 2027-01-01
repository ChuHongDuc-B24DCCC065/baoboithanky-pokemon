/**
 * POKÉ-ENGINE ADMIN DASHBOARD SCRIPT (PHASE C & MODULE PLAYERS)
 * Client-Side Authorization, Dynamic Tab Switching & Players Real-Data Management
 */

(function () {
    "use strict";

    // Danh sách avatar biểu tượng theo nhân vật
    const CHARACTER_AVATARS = {
        red: "🔴",
        leaf: "🟢",
        brendan: "🟢",
        ethan: "🟡",
        kris: "🔵",
        lucas: "🔵",
        dawn: "⚪",
        blue: "🔵",
        silver: "⚫"
    };

    // Tên hiển thị các tab
    const TAB_TITLES = {
        dashboard: "Bảng Điều Khiển",
        players: "Quản lý người chơi",
        pokemon: "Quản lý Pokémon",
        items: "Quản lý vật phẩm",
        "reward-codes": "Mã thưởng",
        mail: "Hộp thư",
        quests: "Nhiệm vụ",
        maps: "Biên tập thế giới",
        settings: "Cài đặt hệ thống"
    };

    // Biến lưu trạng thái quản trị viên đang đăng nhập trong bộ nhớ (KHÔNG lưu localStorage)
    let currentAdminUid = null;

    // Trạng thái của module Players
    const playersState = {
        page: 1,
        limit: 10,
        search: "",
        total: 0,
        totalPages: 1,
        players: [],
        isLoading: false,
        hasLoadedOnce: false,
        selectedPlayer: null
    };

    const catalogState = {
        pokemonLoaded: false,
        itemsLoaded: false,
        pokemonLoading: false,
        itemsLoading: false,
        pokemon: [],
        items: [],
        selectedPokemonId: null,
        selectedItemId: null
    };

    // Cache các phần tử màn hình trạng thái toàn trang
    const stateScreens = {
        loading: document.getElementById("state-loading"),
        unauthenticated: document.getElementById("state-unauthenticated"),
        forbidden: document.getElementById("state-forbidden"),
        error: document.getElementById("state-error"),
        authorized: document.getElementById("state-authorized")
    };

    /**
     * Hiển thị thông báo Toast góc màn hình
     * @param {string} message
     * @param {"success"|"error"} type
     */
    function showToast(message, type) {
        const container = document.getElementById("admin-toast-container");
        if (!container) return;

        const toast = document.createElement("div");
        toast.className = "toast-message toast-" + (type || "success");
        toast.textContent = message;

        container.appendChild(toast);

        setTimeout(function () {
            toast.style.opacity = "0";
            toast.style.transform = "translateX(40px)";
            toast.style.transition = "all 0.3s ease";
            setTimeout(function () {
                if (toast.parentNode) {
                    toast.parentNode.removeChild(toast);
                }
            }, 300);
        }, 3500);
    }

    /**
     * Chuyển đổi màn hình trạng thái hiển thị
     * @param {"loading"|"unauthenticated"|"forbidden"|"error"|"authorized"} activeState
     */
    function showState(activeState) {
        Object.keys(stateScreens).forEach(function (stateKey) {
            const screen = stateScreens[stateKey];
            if (screen) {
                if (stateKey === activeState) {
                    screen.classList.add("active");
                } else {
                    screen.classList.remove("active");
                }
            }
        });
    }

    /**
     * Định dạng thời gian hiển thị thân thiện
     * @param {string|Object} dateVal
     * @returns {string}
     */
    function formatDateTime(dateVal) {
        if (!dateVal) return "---";
        try {
            // Trường hợp Firestore Timestamp serialized object { _seconds, ... }
            if (dateVal._seconds) {
                return new Date(dateVal._seconds * 1000).toLocaleString("vi-VN");
            }
            if (typeof dateVal === "string" || typeof dateVal === "number") {
                return new Date(dateVal).toLocaleString("vi-VN");
            }
            return String(dateVal);
        } catch {
            return String(dateVal);
        }
    }

    /**
     * Cập nhật thông tin Admin đã xác thực vào giao diện
     * @param {Object} adminData
     */
    function renderAdminProfile(adminData) {
        const username = adminData.username || "Admin";
        const uid = adminData.uid || "N/A";
        currentAdminUid = uid;
        const character = (adminData.character || "red").toLowerCase();
        const avatar = CHARACTER_AVATARS[character] || "🔴";

        // Header
        const headerUsername = document.getElementById("header-username");
        const headerAvatar = document.getElementById("header-avatar");
        if (headerUsername) headerUsername.textContent = username;
        if (headerAvatar) headerAvatar.textContent = avatar;

        // Welcome Banner
        const welcomeAdminName = document.getElementById("welcome-admin-name");
        if (welcomeAdminName) welcomeAdminName.textContent = username;

        // Dashboard Info Card
        const dashUsername = document.getElementById("dash-username");
        const dashUid = document.getElementById("dash-uid");
        const dashCharacter = document.getElementById("dash-character");

        if (dashUsername) dashUsername.textContent = username;
        if (dashUid) {
            dashUid.textContent = uid;
            dashUid.title = uid;
        }
        if (dashCharacter) dashCharacter.textContent = character;
    }

    /**
     * Xác thực quyền Quản trị viên thông qua backend API
     * Backend là nguồn quyết định duy nhất (Single Source of Truth).
     */
    async function checkAdminAuth() {
        showState("loading");

        try {
            const response = await fetch("/api/admin/me", {
                method: "GET",
                headers: {
                    "Accept": "application/json"
                },
                credentials: "include" // Gửi kèm cookie poke.sid
            });

            if (response.status === 200) {
                const resData = await response.json();
                if (resData && resData.success && resData.data) {
                    const access=await adminApi('access');
                    renderAdminProfile({...resData.data,role:access.role});
                    window.adminAccess=access;
                    document.querySelectorAll('.profile-role,.badge-role').forEach(el=>el.textContent=access.role);
                    document.getElementById('dashboard-title').textContent=access.title;
                    organizeNavigation(access.permissions);
                    showState("authorized");
                    if(access.permissions.includes('overview.view'))fetchOverview();
                    else document.querySelector('.sidebar-nav [data-tab]')?.click();
                    return;
                }
            }

            if (response.status === 401) {
                const errData = await response.json().catch(function () { return {}; });
                const unauthMsg = document.getElementById("unauth-message");
                if (unauthMsg && errData.message) {
                    unauthMsg.textContent = errData.message;
                }
                showState("unauthenticated");
                return;
            }

            if (response.status === 403) {
                const errData = await response.json().catch(function () { return {}; });
                const forbiddenMsg = document.getElementById("forbidden-message");
                if (forbiddenMsg && errData.message) {
                    forbiddenMsg.textContent = errData.message;
                }
                showState("forbidden");
                return;
            }

            // Các mã lỗi 500 hoặc khác
            const errData = await response.json().catch(function () { return {}; });
            const errorMsg = document.getElementById("error-message");
            if (errorMsg && errData.message) {
                errorMsg.textContent = errData.message;
            }
            showState("error");
        } catch (netErr) {
            if(netErr.code==='FORBIDDEN')return;
            console.error("[Admin Client Error]:", netErr);
            const errorMsg = document.getElementById("error-message");
            if (errorMsg) {
                errorMsg.textContent = "Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng hoặc thử lại sau.";
            }
            showState("error");
        }
    }

    // =========================================================================
    // MODULE OVERVIEW DASHBOARD (TASK ADMIN-DASHBOARD-01)
    // =========================================================================

    const overviewState = {
        isLoading: false,
        hasLoadedOnce: false,
        data: null
    };

    /**
     * Tải dữ liệu thống kê tổng quan từ GET /api/admin/overview
     */
    async function fetchOverview() {
        if (overviewState.isLoading) return;
        overviewState.isLoading = true;

        const chartLoading = document.getElementById("chart-loading");
        const chartEmpty = document.getElementById("chart-empty");
        const chartContainer = document.getElementById("chart-container");
        const recentLoading = document.getElementById("recent-players-loading");
        const recentEmpty = document.getElementById("recent-players-empty");
        const recentTableWrap = document.getElementById("recent-players-table-wrap");

        if (chartLoading) chartLoading.style.display = "flex";
        if (chartEmpty) chartEmpty.style.display = "none";
        if (chartContainer) chartContainer.style.display = "none";

        if (recentLoading) recentLoading.style.display = "flex";
        if (recentEmpty) recentEmpty.style.display = "none";
        if (recentTableWrap) recentTableWrap.style.display = "none";

        try {
            const response = await fetch("/api/admin/overview", {
                method: "GET",
                headers: { "Accept": "application/json" },
                credentials: "include"
            });

            if (!response.ok) {
                throw new Error("Lỗi tải dữ liệu tổng quan từ server.");
            }

            const resData = await response.json();
            if (resData && resData.success && resData.data) {
                overviewState.data = resData.data;
                overviewState.hasLoadedOnce = true;
                renderOverviewStats(resData.data.stats || {});
                renderRegistrationChart(resData.data.registrationChart || []);
                renderRecentPlayers(resData.data.recentPlayers || []);
            }
        } catch (err) {
            console.error("[Fetch Overview Error]:", err);
            showToast(err.message || "Không thể tải dữ liệu tổng quan.", "error");
            if (chartLoading) chartLoading.style.display = "none";
            if (chartEmpty) chartEmpty.style.display = "flex";
            if (recentLoading) recentLoading.style.display = "none";
            if (recentEmpty) recentEmpty.style.display = "flex";
        } finally {
            overviewState.isLoading = false;
        }
    }

    /**
     * Cập nhật 4 thẻ thống kê số lượng
     * @param {Object} stats
     */
    function renderOverviewStats(stats) {
        const totalEl = document.getElementById("stat-total-players");
        const activeEl = document.getElementById("stat-active-players");
        const lockedEl = document.getElementById("stat-locked-players");
        const newEl = document.getElementById("stat-new-players");

        if (totalEl) totalEl.textContent = Number(stats.totalPlayers || 0).toLocaleString("vi-VN");
        if (activeEl) activeEl.textContent = Number(stats.activePlayers || 0).toLocaleString("vi-VN");
        if (lockedEl) lockedEl.textContent = Number(stats.lockedPlayers || 0).toLocaleString("vi-VN");
        if (newEl) newEl.textContent = Number(stats.newPlayers7Days || 0).toLocaleString("vi-VN");
    }

    /**
     * Render biểu đồ đăng ký 7 ngày gần nhất (Asia/Ho_Chi_Minh)
     * @param {Array<{ date: string, dateKey: string, count: number }>} chartData
     */
    function renderRegistrationChart(chartData) {
        const chartLoading = document.getElementById("chart-loading");
        const chartEmpty = document.getElementById("chart-empty");
        const chartContainer = document.getElementById("chart-container");

        if (chartLoading) chartLoading.style.display = "none";

        if (!chartData || chartData.length === 0) {
            if (chartEmpty) chartEmpty.style.display = "flex";
            if (chartContainer) chartContainer.style.display = "none";
            return;
        }

        // Tính tổng số lượt đăng ký trong 7 ngày
        const totalCount = chartData.reduce(function (sum, item) { return sum + (item.count || 0); }, 0);
        if (totalCount === 0) {
            if (chartEmpty) chartEmpty.style.display = "flex";
            if (chartContainer) chartContainer.style.display = "none";
            return;
        }

        if (chartEmpty) chartEmpty.style.display = "none";
        if (chartContainer) {
            chartContainer.style.display = "flex";
            chartContainer.innerHTML = "";

            const counts = chartData.map(function (d) { return d.count || 0; });
            const maxCount = Math.max.apply(null, counts.concat([1]));

            chartData.forEach(function (item) {
                const count = item.count || 0;
                const percent = Math.min(100, Math.round((count / maxCount) * 100));

                const barItem = document.createElement("div");
                barItem.className = "chart-bar-item";

                const valSpan = document.createElement("span");
                valSpan.className = "chart-bar-value";
                valSpan.textContent = count;

                const trackDiv = document.createElement("div");
                trackDiv.className = "chart-bar-track";

                const fillDiv = document.createElement("div");
                fillDiv.className = "chart-bar-fill";
                fillDiv.style.height = count === 0 ? "4px" : percent + "%";
                trackDiv.appendChild(fillDiv);

                const labelSpan = document.createElement("span");
                labelSpan.className = "chart-bar-label";
                labelSpan.textContent = item.date;

                barItem.appendChild(valSpan);
                barItem.appendChild(trackDiv);
                barItem.appendChild(labelSpan);

                chartContainer.appendChild(barItem);
            });
        }
    }

    /**
     * Render bảng 5 người chơi mới nhất
     * @param {Array<Object>} recentPlayers
     */
    function renderRecentPlayers(recentPlayers) {
        const recentLoading = document.getElementById("recent-players-loading");
        const recentEmpty = document.getElementById("recent-players-empty");
        const recentTableWrap = document.getElementById("recent-players-table-wrap");
        const tbody = document.getElementById("recent-players-tbody");

        if (recentLoading) recentLoading.style.display = "none";

        if (!recentPlayers || recentPlayers.length === 0) {
            if (recentEmpty) recentEmpty.style.display = "flex";
            if (recentTableWrap) recentTableWrap.style.display = "none";
            return;
        }

        if (recentEmpty) recentEmpty.style.display = "none";
        if (recentTableWrap) recentTableWrap.style.display = "block";

        if (tbody) {
            tbody.innerHTML = "";
            recentPlayers.forEach(function (p) {
                const tr = document.createElement("tr");
                const charKey = (p.character || "red").toLowerCase();
                const avatar = CHARACTER_AVATARS[charKey] || "🔴";
                const isLocked = p.isActive === false;

                const tdUser = document.createElement("td");
                const userCell = document.createElement("div");
                userCell.className = "recent-player-cell";

                const avSpan = document.createElement("span");
                avSpan.setAttribute("aria-hidden", "true");
                avSpan.textContent = avatar;

                const nameSpan = document.createElement("span");
                nameSpan.textContent = p.username || "---";

                userCell.appendChild(avSpan);
                userCell.appendChild(nameSpan);
                tdUser.appendChild(userCell);

                const tdChar = document.createElement("td");
                const charSpan = document.createElement("span");
                charSpan.className = "text-capitalize";
                charSpan.textContent = p.character || "red";
                tdChar.appendChild(charSpan);

                const tdDate = document.createElement("td");
                tdDate.textContent = formatDateTime(p.createdAt);

                const tdStatus = document.createElement("td");
                const statusSpan = document.createElement("span");
                statusSpan.className = isLocked ? "status-pill pill-locked" : "status-pill pill-active";
                statusSpan.textContent = isLocked ? "Đã Khóa" : "Hoạt Động";
                tdStatus.appendChild(statusSpan);

                tr.appendChild(tdUser);
                tr.appendChild(tdChar);
                tr.appendChild(tdDate);
                tr.appendChild(tdStatus);

                tbody.appendChild(tr);
            });
        }
    }

    /**
     * Khởi tạo các sự kiện của Module Overview Dashboard
     */
    function initOverviewModule() {
        const btnRefresh = document.getElementById("btn-refresh-overview");
        if (btnRefresh) {
            btnRefresh.addEventListener("click", function () {
                fetchOverview();
            });
        }

        const btnToPlayers = document.getElementById("btn-overview-to-players");
        if (btnToPlayers) {
            btnToPlayers.addEventListener("click", function () {
                switchTab("players");
            });
        }
    }

    // =========================================================================
    // MODULE PLAYERS (QUẢN LÝ NGƯỜI CHƠI)
    // =========================================================================

    /**
     * Chuyển đổi trạng thái giao diện của bảng Players
     * @param {"loading"|"empty"|"error"|"table"} viewState
     */
    function showPlayersTableView(viewState) {
        const loadingBox = document.getElementById("players-table-loading");
        const emptyBox = document.getElementById("players-table-empty");
        const errorBox = document.getElementById("players-table-error");
        const table = document.getElementById("players-table");
        const pagination = document.getElementById("players-pagination");

        if (loadingBox) loadingBox.style.display = viewState === "loading" ? "flex" : "none";
        if (emptyBox) emptyBox.style.display = viewState === "empty" ? "flex" : "none";
        if (errorBox) errorBox.style.display = viewState === "error" ? "flex" : "none";
        if (table) table.style.display = viewState === "table" ? "table" : "none";
        if (pagination) pagination.style.display = viewState === "table" ? "flex" : "none";
    }

    /**
     * Tải danh sách người chơi từ API có phân trang và tìm kiếm
     */
    async function fetchPlayers() {
        if (playersState.isLoading) return;
        playersState.isLoading = true;
        showPlayersTableView("loading");

        try {
            const url = new URL("/api/admin/players", window.location.origin);
            url.searchParams.set("status",document.getElementById("player-scope").value);
            url.searchParams.set("page", String(playersState.page));
            url.searchParams.set("limit", String(playersState.limit));
            if (playersState.search) {
                url.searchParams.set("search", playersState.search);
            }

            const response = await fetch(url.toString(), {
                method: "GET",
                headers: { "Accept": "application/json" },
                credentials: "include"
            });

            if (!response.ok) {
                const errData = await response.json().catch(function () { return {}; });
                throw new Error(errData.message || "Lỗi tải danh sách người chơi từ server.");
            }

            const resData = await response.json();
            const data = resData.data || {};
            playersState.players = Array.isArray(data.players) ? data.players : [];
            const pagination = data.pagination || {};

            playersState.total = typeof pagination.total === "number" ? pagination.total : 0;
            playersState.totalPages = typeof pagination.totalPages === "number" ? pagination.totalPages : 1;
            playersState.page = typeof pagination.page === "number" ? pagination.page : 1;
            playersState.hasLoadedOnce = true;

            // Cập nhật tổng số
            const totalCountEl = document.getElementById("players-total-count");
            if (totalCountEl) totalCountEl.textContent = String(playersState.total);

            if (playersState.players.length === 0) {
                const emptyDesc = document.getElementById("players-empty-desc");
                if (emptyDesc) {
                    emptyDesc.textContent = playersState.search
                        ? `Không tìm thấy người chơi nào khớp với từ khóa "${playersState.search}".`
                        : "Hệ thống hiện chưa có tài khoản người chơi nào.";
                }
                showPlayersTableView("empty");
            } else {
                renderPlayersTable(playersState.players);
                updatePaginationControls();
                showPlayersTableView("table");
            }
        } catch (err) {
            console.error("[Fetch Players Error]:", err);
            const errorDesc = document.getElementById("players-error-desc");
            if (errorDesc) errorDesc.textContent = err.message;
            showPlayersTableView("error");
        } finally {
            playersState.isLoading = false;
        }
    }

    /**
     * Render các dòng người chơi vào thẻ <tbody>
     * @param {Array} players
     */
    function renderPlayersTable(players) {
        const tbody = document.getElementById("players-table-body");
        if (!tbody) return;

        tbody.innerHTML = "";

        players.forEach(function (player) {
            const tr = document.createElement("tr");

            const isSelf = currentAdminUid && player.uid === currentAdminUid;
            const avatar = CHARACTER_AVATARS[player.character] || "🔴";
            const pos = player.position || {};
            const posText = `${pos.map || "test"} (${pos.x || 1}, ${pos.y || 1})`;
            const statusClass = player.isActive ? "pill-active" : "pill-disabled";
            const statusText = player.isActive ? "Hoạt động" : "Bị khóa";

            // Tạo các cột
            tr.innerHTML = `
                <td><code class="info-code" title="${escapeHtml(player.uid)}">${escapeHtml(player.uid)}</code></td>
                <td><span class="font-bold">${escapeHtml(player.username)}</span> ${isSelf ? '<span class="status-pill pill-success" style="font-size:10px; margin-left:4px;">Bạn</span>' : ''}</td>
                <td><span class="user-avatar-inline">${avatar}</span><span class="text-capitalize">${escapeHtml(player.character || "red")}</span></td>
                <td><span class="info-value">${escapeHtml(posText)}</span></td>
                <td><span class="status-pill ${statusClass}">${statusText}</span></td>
                <td><span class="info-value" style="font-size:12px;">${formatDateTime(player.createdAt)}</span></td>
                <td class="text-right table-actions-cell">
                    <button type="button" class="btn-action btn-action-view" data-action="view" data-uid="${escapeHtml(player.uid)}">Chi Tiết</button>
                    ${
                        player.isActive
                            ? `<button type="button" class="btn-action btn-action-lock" data-action="toggle-status" data-uid="${escapeHtml(player.uid)}" ${isSelf ? 'disabled title="Bạn không thể tự khóa chính mình"' : ""}>Khóa</button>`
                            : `<button type="button" class="btn-action btn-action-unlock" data-action="toggle-status" data-uid="${escapeHtml(player.uid)}">Mở Khóa</button>`
                    }
                </td>
            `;

            tbody.appendChild(tr);
        });

        // Gắn sự kiện click cho các nút hành động trong bảng
        tbody.querySelectorAll("[data-action='view']").forEach(function (btn) {
            btn.addEventListener("click", function () {
                const uid = this.getAttribute("data-uid");
                const player = playersState.players.find(function (p) { return p.uid === uid; });
                if (player) openPlayerDetailModal(player);
            });
        });

        tbody.querySelectorAll("[data-action='toggle-status']").forEach(function (btn) {
            btn.addEventListener("click", function () {
                const uid = this.getAttribute("data-uid");
                const player = playersState.players.find(function (p) { return p.uid === uid; });
                if (player) openConfirmStatusModal(player);
            });
        });
    }

    /**
     * Cập nhật các nút và thông tin phân trang
     */
    function updatePaginationControls() {
        const infoEl = document.getElementById("players-pagination-info");
        const indicatorEl = document.getElementById("players-page-indicator");
        const btnPrev = document.getElementById("btn-prev-page");
        const btnNext = document.getElementById("btn-next-page");

        const page = playersState.page;
        const totalPages = playersState.totalPages;
        const total = playersState.total;
        const limit = playersState.limit;

        const start = Math.min((page - 1) * limit + 1, total);
        const end = Math.min(page * limit, total);

        if (infoEl) {
            infoEl.textContent = `Hiển thị ${start} - ${end} trên tổng ${total} người chơi`;
        }

        if (indicatorEl) {
            indicatorEl.textContent = `Trang ${page} / ${totalPages}`;
        }

        if (btnPrev) {
            btnPrev.disabled = page <= 1;
        }

        if (btnNext) {
            btnNext.disabled = page >= totalPages;
        }
    }

    async function loadPlayerProgress(player) {
        const panel=document.getElementById("player-progress");
        const permissions=window.adminAccess?.permissions||[];
        panel.hidden=!permissions.includes("players.edit");
        if(panel.hidden)return;
        const url="players/"+encodeURIComponent(player.uid)+"/progress";
        const form=document.getElementById("progress-form");
        const info=document.getElementById("progress-info");
        const level=document.getElementById("progress-level");
        const complete=document.getElementById("progress-complete");
        const current=()=>playersState.selectedPlayer===player && form.onsubmit===submit;
        const busy=value=>{for(const control of form.elements)control.disabled=value;};
        let state;
        async function submit(event){
            event.preventDefault();
            if(!state||level.disabled)return;
            const all=event.currentTarget===complete;
            const value=level.valueAsNumber;
            const message=all
                ? "Hoàn thành toàn bộ nhiệm vụ chính, phụ, NPC và nhiệm vụ hôm nay cho "+player.username+"? Người chơi tự nhận thưởng trong nhật ký."
                : "Đổi cấp nhân vật "+player.username+" từ "+state.level+" sang "+value+"? Khi đổi cấp, EXP về 0.";
            if(!await window.adminConfirm(message)||!current())return;
            busy(true);
            try{
                const result=await adminApi(url,all
                    ? {action:"complete",revision:state.questRevision,day:state.day}
                    : {action:"level",level:value,revision:state.revision},"PATCH");
                showToast(player.username+" · "+(result.changed?(all?"Đã hoàn thành nhiệm vụ":"Đã lưu cấp "+value):"Tiến độ không đổi"),"success");
            }catch(error){
                showToast(error.message==="PROGRESS_CHANGED"?"Tiến độ đã thay đổi. Kiểm tra lại trước khi lưu.":"Không cập nhật được tiến độ. "+error.message,"error");
            }
            if(current())loadPlayerProgress(player);
        }
        form.onsubmit=submit;
        complete.onclick=submit;
        complete.hidden=!permissions.includes("quests.edit");
        busy(true);
        level.value="";
        info.textContent="Đang tải tiến độ…";
        try{
            state=await adminApi(url);
            if(!current())return;
            level.value=state.level;
            info.textContent="Cấp "+state.level+" · "+state.exp+" EXP · Có thể chọn cấp từ 1 đến 100";
            busy(false);
        }catch{
            if(current())info.textContent="Không tải được tiến độ. Hãy mở lại hồ sơ.";
        }
    }

    /**
     * Mở modal chi tiết hồ sơ người chơi
     * @param {Object} player
     */
    function openPlayerDetailModal(player) {
        playersState.selectedPlayer = player;

        const modal = document.getElementById("modal-player-detail");
        if (!modal) return;

        const isSelf = currentAdminUid && player.uid === currentAdminUid;
        const avatar = CHARACTER_AVATARS[player.character] || "🔴";
        const pos = player.position || {};

        document.getElementById("modal-player-avatar").textContent = avatar;
        document.getElementById("modal-player-title").textContent = `Người chơi: ${player.username}`;
        document.getElementById("modal-player-uid").textContent = player.uid;
        document.getElementById("modal-player-username").textContent = player.username;
        document.getElementById("modal-player-character").textContent = player.character || "red";

        const badgeEl = document.getElementById("modal-player-status-badge");
        badgeEl.className = "status-pill " + (player.isActive ? "pill-active" : "pill-disabled");
        badgeEl.textContent = player.isActive ? "Đang hoạt động" : "Bị vô hiệu hóa";

        document.getElementById("modal-player-map").textContent = pos.map || "test";
        document.getElementById("modal-player-coords").textContent = `X: ${pos.x || 1}, Y: ${pos.y || 1} (Hướng: ${pos.facing || "down"})`;
        document.getElementById("modal-player-created").textContent = formatDateTime(player.createdAt);
        document.getElementById("modal-player-updated").textContent = formatDateTime(player.updatedAt);
        loadPlayerProgress(player);

        // Nút khóa/mở khóa bên trong modal
        const btnToggle = document.getElementById("btn-modal-toggle-status");
        if (btnToggle) {
            btnToggle.textContent = player.isActive ? "Khóa Tài Khoản" : "Mở Khóa Tài Khoản";
            btnToggle.className = "btn btn-sm " + (player.isActive ? "btn-action-lock" : "btn-action-unlock");
            btnToggle.disabled = isSelf;
            if (isSelf) {
                btnToggle.title = "Bạn không thể tự khóa chính mình";
            } else {
                btnToggle.title = "";
            }
        }

        modal.style.display = "flex";
    }

    function closePlayerDetailModal() {
        const modal = document.getElementById("modal-player-detail");
        if (modal) modal.style.display = "none";
    }

    /**
     * Mở modal xác nhận thao tác khóa / mở khóa tài khoản
     * @param {Object} player
     */
    function openConfirmStatusModal(player) {
        playersState.selectedPlayer = player;

        const modal = document.getElementById("modal-confirm-status");
        if (!modal) return;

        const isLocking = player.isActive;
        const titleEl = document.getElementById("confirm-title");
        const msgEl = document.getElementById("confirm-message");
        const subMsgEl = document.getElementById("confirm-submessage");
        const iconEl = document.getElementById("confirm-icon");
        const btnExec = document.getElementById("btn-execute-confirm");

        if (isLocking) {
            if (titleEl) titleEl.textContent = "Xác Nhận Khóa Tài Khoản";
            if (iconEl) iconEl.textContent = "⛔";
            if (msgEl) msgEl.textContent = `Bạn có chắc chắn muốn KHÓA tài khoản người chơi "${player.username}"?`;
            if (subMsgEl) subMsgEl.textContent = "Tài khoản sẽ bị vô hiệu hóa trên Firebase Auth, thu hồi toàn bộ phiên đăng nhập và ngắt kết nối Socket.IO ngay lập tức.";
            if (btnExec) {
                btnExec.textContent = "Khóa Ngay";
                btnExec.className = "btn btn-primary btn-sm";
            }
        } else {
            if (titleEl) titleEl.textContent = "Xác Nhận Mở Khóa Tài Khoản";
            if (iconEl) iconEl.textContent = "🔓";
            if (msgEl) msgEl.textContent = `Bạn có chắc chắn muốn MỞ KHÓA tài khoản "${player.username}"?`;
            if (subMsgEl) subMsgEl.textContent = "Tài khoản sẽ được kích hoạt lại trên Firebase Auth và Firestore, cho phép đăng nhập bình thường.";
            if (btnExec) {
                btnExec.textContent = "Mở Khóa";
                btnExec.className = "btn btn-secondary btn-sm";
            }
        }

        modal.style.display = "flex";
    }

    function closeConfirmModal() {
        const modal = document.getElementById("modal-confirm-status");
        if (modal) modal.style.display = "none";
    }

    /**
     * Trích xuất CSRF Token từ cookie poke.csrf
     * @returns {string}
     */
    function getCsrfToken() {
        const cookies = document.cookie ? document.cookie.split(";") : [];
        for (let i = 0; i < cookies.length; i++) {
            const parts = cookies[i].trim().split("=");
            if (parts[0] === "poke.csrf") {
                return decodeURIComponent(parts[1] || "");
            }
        }
        return "";
    }

    /**
     * Thực thi gọi API PATCH cập nhật trạng thái tài khoản
     */
    async function executeStatusToggle() {
        const player = playersState.selectedPlayer;
        if (!player || !player.uid) return;

        const btnExec = document.getElementById("btn-execute-confirm");
        if (btnExec) {
            btnExec.disabled = true;
            btnExec.textContent = "Đang xử lý...";
        }

        const targetNewStatus = !player.isActive;

        try {
            const csrfToken = getCsrfToken();
            const response = await fetch(`/api/admin/players/${encodeURIComponent(player.uid)}/status`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "X-CSRF-Token": csrfToken
                },
                credentials: "include",
                body: JSON.stringify({
                    isActive: targetNewStatus
                })
            });

            const resData = await response.json().catch(function () { return {}; });

            if (!response.ok) {
                let errorMessage = resData.message || "Cập nhật trạng thái người chơi thất bại.";
                if (resData.code === "INVALID_ORIGIN") {
                    errorMessage = "Yêu cầu bị từ chối do nguồn gốc không hợp lệ (Origin Blocked).";
                } else if (resData.code === "CSRF_TOKEN_INVALID") {
                    errorMessage = "Phiên làm việc hoặc mã bảo vệ CSRF không hợp lệ. Vui lòng tải lại trang.";
                }
                throw new Error(errorMessage);
            }

            // Thành công
            closeConfirmModal();
            closePlayerDetailModal();
            showToast(resData.message || "Cập nhật trạng thái thành công!", "success");

            // Tải lại bảng người chơi ở trang hiện tại
            await fetchPlayers();
        } catch (err) {
            console.error("[Status Toggle Error]:", err);
            showToast(err.message, "error");
        } finally {
            if (btnExec) {
                btnExec.disabled = false;
                btnExec.textContent = "Xác Nhận";
            }
        }
    }

    /**
     * Khởi tạo các sự kiện của Module Players
     */
    function initPlayersModule() {
        document.getElementById('player-scope').onchange=()=>{playersState.page=1;fetchPlayers()};
        // Tìm kiếm
        const searchForm = document.getElementById("players-search-form");
        const searchInput = document.getElementById("players-search-input");
        const btnClear = document.getElementById("btn-clear-search");
        const limitSelect = document.getElementById("players-limit-select");
        const btnRefresh = document.getElementById("btn-refresh-players");
        const btnRetry = document.getElementById("btn-retry-players");

        if (searchForm) {
            searchForm.addEventListener("submit", function (e) {
                e.preventDefault();
                const term = searchInput ? searchInput.value.trim() : "";
                playersState.search = term;
                playersState.page = 1;
                if (btnClear) btnClear.style.display = term ? "inline-flex" : "none";
                fetchPlayers();
            });
        }

        if (btnClear) {
            btnClear.addEventListener("click", function () {
                if (searchInput) searchInput.value = "";
                playersState.search = "";
                playersState.page = 1;
                btnClear.style.display = "none";
                fetchPlayers();
            });
        }

        if (limitSelect) {
            limitSelect.addEventListener("change", function () {
                playersState.limit = parseInt(this.value, 10) || 10;
                playersState.page = 1;
                fetchPlayers();
            });
        }

        if (btnRefresh) {
            btnRefresh.addEventListener("click", function () {
                fetchPlayers();
            });
        }

        if (btnRetry) {
            btnRetry.addEventListener("click", function () {
                fetchPlayers();
            });
        }

        // Phân trang
        const btnPrev = document.getElementById("btn-prev-page");
        const btnNext = document.getElementById("btn-next-page");

        if (btnPrev) {
            btnPrev.addEventListener("click", function () {
                if (playersState.page > 1) {
                    playersState.page--;
                    fetchPlayers();
                }
            });
        }

        if (btnNext) {
            btnNext.addEventListener("click", function () {
                if (playersState.page < playersState.totalPages) {
                    playersState.page++;
                    fetchPlayers();
                }
            });
        }

        // Modals close buttons
        const btnCloseDetail = document.getElementById("btn-close-player-modal");
        const btnCloseAction = document.getElementById("btn-modal-close-action");
        if (btnCloseDetail) btnCloseDetail.addEventListener("click", closePlayerDetailModal);
        if (btnCloseAction) btnCloseAction.addEventListener("click", closePlayerDetailModal);

        const btnModalToggle = document.getElementById("btn-modal-toggle-status");
        if (btnModalToggle) {
            btnModalToggle.addEventListener("click", function () {
                if (playersState.selectedPlayer) {
                    openConfirmStatusModal(playersState.selectedPlayer);
                }
            });
        }

        const btnCloseConfirm = document.getElementById("btn-close-confirm-modal");
        const btnCancelConfirm = document.getElementById("btn-cancel-confirm");
        const btnExecConfirm = document.getElementById("btn-execute-confirm");

        if (btnCloseConfirm) btnCloseConfirm.addEventListener("click", closeConfirmModal);
        if (btnCancelConfirm) btnCancelConfirm.addEventListener("click", closeConfirmModal);
        if (btnExecConfirm) btnExecConfirm.addEventListener("click", executeStatusToggle);
    }

    /**
     * Escape HTML để ngăn chặn XSS
     * @param {string} str
     * @returns {string}
     */
    function escapeHtml(str) {
        if (!str) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    // =========================================================================
    // INITIALIZATION & TAB ROUTING
    // =========================================================================

    /**
     * Chuyển đổi tab điều hướng trong trang quản trị
     * @param {string} targetTab - Tên tab ("dashboard" | "players" | ...)
     */
    function switchTab(targetTab) {
        if (!targetTab) return;

        const navLinks = document.querySelectorAll(".nav-link[data-tab]");
        const panels = document.querySelectorAll(".content-panel");
        const breadcrumbCurrent = document.getElementById("breadcrumb-current");

        // Cập nhật trạng thái active của link sidebar
        navLinks.forEach(function (btn) {
            if (btn.getAttribute("data-tab") === targetTab) {
                btn.classList.add("active");
            } else {
                btn.classList.remove("active");
            }
        });

        // Cập nhật panel hiển thị
        panels.forEach(function (panel) {
            if (panel.id === "panel-" + targetTab) {
                panel.classList.add("active");
            } else {
                panel.classList.remove("active");
            }
        });

        // Cập nhật Breadcrumb
        if (breadcrumbCurrent && TAB_TITLES[targetTab]) {
            breadcrumbCurrent.textContent = TAB_TITLES[targetTab];
        }

        // Tự động tải dữ liệu nếu chuyển sang tab tương ứng
        if (targetTab === "players" && !playersState.hasLoadedOnce) {
            fetchPlayers();
        } else if (targetTab === "dashboard") {
            fetchOverview();
        } else if (targetTab === "pokemon" && !catalogState.pokemonLoaded) {
            fetchPokemonCatalog();
        } else if (targetTab === "items" && !catalogState.itemsLoaded) {
            fetchItemCatalog();
        } else if(targetTab==="settings"){
            window.loadSettings(adminApi);
        } else if(targetTab==="maps"){
            window.loadWorldEditor(adminApi);
        } else if(targetTab==="quests"){
            window.loadQuestEditor(adminApi);
        } else if (targetTab === "mail") {
            document.getElementById("mail-refresh").click();
        } else if (targetTab === "reward-codes") {
            document.getElementById("reward-code-refresh").click();
        }
    }

    function appendTextCell(row, value) {
        const cell = document.createElement("td");
        cell.textContent = value === null || value === undefined || value === "" ? "—" : String(value);
        row.appendChild(cell);
    }

    function setCatalogStatus(id, message, isError) {
        const status = document.getElementById(id);
        if (!status) return;
        status.textContent = message;
        status.setAttribute("aria-live", isError ? "assertive" : "polite");
    }

    async function loadAdminCatalog(endpoint) {
        const response = await fetch(endpoint, {
            method: "GET",
            headers: { "Accept": "application/json" },
            credentials: "include"
        });
        const result = await response.json().catch(function () { return null; });
        if (!response.ok || !result || result.success !== true || !result.data) {
            const error = new Error(result && result.message ? result.message : "Không thể tải dữ liệu danh mục.");
            error.status = response.status;
            throw error;
        }
        return result.data;
    }

    async function fetchPokemonCatalog() {
        if (catalogState.pokemonLoading) return;
        catalogState.pokemonLoading = true;
        setCatalogStatus("pokemon-catalog-status", "Đang tải danh mục Pokémon...", false);
        try {
            const data = await loadAdminCatalog("/api/admin/pokemon");
            const pokemon = Array.isArray(data.pokemon) ? data.pokemon : [];
            catalogState.pokemon = pokemon;
            const body = document.getElementById("pokemon-catalog-body");
            const table = document.getElementById("pokemon-catalog-table");
            const count = document.getElementById("pokemon-catalog-count");
            if (!body || !table || !count) return;
            body.replaceChildren();
            pokemon.forEach(function (entry) {
                const row = document.createElement("tr");
                appendTextCell(row, entry.id);
                appendTextCell(row, entry.name);
                appendTextCell(row, Array.isArray(entry.types)
                    ? entry.types.map(window.PokeVietnameseLabels.typeName).join(" / ") : "");
                appendTextCell(row, entry.generation);
                appendTextCell(row, Number.isFinite(entry.heightM) ? entry.heightM + " m" : "");
                appendTextCell(row, Number.isFinite(entry.weightKg) ? entry.weightKg + " kg" : "");
                const stats = entry.baseStats || {};
                const spAtk = stats.specialAttack != null ? stats.specialAttack : stats.special;
                const spDef = stats.specialDefense != null ? stats.specialDefense : stats.special;
                const totalStat = entry.total != null
                    ? entry.total
                    : ((Number(stats.hp) || 0) + (Number(stats.attack) || 0) + (Number(stats.defense) || 0) +
                        (Number(spAtk) || 0) + (Number(spDef) || 0) + (Number(stats.speed) || 0));
                [stats.hp, stats.attack, stats.defense, spAtk, spDef, stats.speed, totalStat].forEach(function (val) {
                    appendTextCell(row, val);
                });
                const actionCell = document.createElement("td");
                const editButton = document.createElement("button");
                editButton.type = "button";
                editButton.className = "btn btn-secondary btn-sm";
                editButton.textContent = "Sửa";
                editButton.addEventListener("click", function () { openPokemonEditor(entry); });
                actionCell.appendChild(editButton);
                row.appendChild(actionCell);
                body.appendChild(row);
            });
            count.textContent = String(pokemon.length);
            table.style.display = pokemon.length ? "table" : "none";
            setCatalogStatus("pokemon-catalog-status", pokemon.length ? "Đã tải danh mục Pokémon." : "Catalog chưa có Pokémon.", false);
            catalogState.pokemonLoaded = true;
        } catch (err) {
            console.error("[Admin danh mục Pokémon Error]:", err);
            setCatalogStatus("pokemon-catalog-status", err.message || "Không thể tải danh mục Pokémon.", true);
        } finally {
            catalogState.pokemonLoading = false;
        }
    }

    function updatePokemonEditTotal() {
        const totalInput = document.getElementById("pokemon-edit-stat-total");
        if (!totalInput) return;
        const sum = ["hp", "attack", "defense", "specialAttack", "specialDefense", "speed"].reduce(function (acc, stat) {
            const el = document.getElementById("pokemon-edit-stat-" + stat);
            return acc + (el ? (Number(el.value) || 0) : 0);
        }, 0);
        totalInput.value = String(sum);
    }

    function openPokemonEditor(pokemon) {
        if (!pokemon || !pokemon.baseStats) return;
        catalogState.selectedPokemonId = pokemon.id;
        document.getElementById("modal-edit-pokemon-title").textContent = "Chỉnh sửa: " + pokemon.name;
        document.getElementById("pokemon-edit-id").textContent = "ID " + pokemon.id + " · Số Pokédex #" + pokemon.nationalDex + " (không thể thay đổi)";
        document.getElementById("pokemon-edit-name").value = pokemon.name || "";
        document.getElementById("pokemon-edit-types").value = Array.isArray(pokemon.types) ? pokemon.types.join(", ") : "";
        document.getElementById("pokemon-edit-generation").value = String(pokemon.generation || 1);
        document.getElementById("pokemon-edit-height").value = String(pokemon.heightM || "");
        document.getElementById("pokemon-edit-weight").value = String(pokemon.weightKg || "");
        document.getElementById("pokemon-edit-dex-entry").value = pokemon.dexEntry || "";
        const stats = pokemon.baseStats;
        ["hp", "attack", "defense", "specialAttack", "specialDefense", "speed"].forEach(function (stat) {
            const input = document.getElementById("pokemon-edit-stat-" + stat);
            if (!input) return;
            const fallback = (stat === "specialAttack" || stat === "specialDefense") ? stats.special : "";
            input.value = String(stats[stat] != null ? stats[stat] : fallback);
            input.oninput = updatePokemonEditTotal;
        });
        updatePokemonEditTotal();
        document.getElementById("pokemon-edit-status").textContent = "";
        document.getElementById("modal-edit-pokemon").style.display = "flex";
    }

    function closePokemonEditor() {
        const modal = document.getElementById("modal-edit-pokemon");
        if (modal) modal.style.display = "none";
        catalogState.selectedPokemonId = null;
    }

    async function savePokemonMetadata(event) {
        event.preventDefault();
        const speciesId = catalogState.selectedPokemonId;
        const status = document.getElementById("pokemon-edit-status");
        const saveButton = document.getElementById("btn-save-pokemon-edit");
        if (!speciesId || !status || !saveButton) return;
        const csrfToken = getCsrfToken();
        if (!csrfToken) {
            status.textContent = "Thiếu mã xác thực yêu cầu. Hãy tải lại trang quản trị rồi thử lại.";
            return;
        }
        const payload = {
            name: document.getElementById("pokemon-edit-name").value,
            types: document.getElementById("pokemon-edit-types").value.split(",").map(function (type) { return type.trim().toUpperCase(); }).filter(Boolean),
            generation: Number(document.getElementById("pokemon-edit-generation").value),
            heightM: Number(document.getElementById("pokemon-edit-height").value),
            weightKg: Number(document.getElementById("pokemon-edit-weight").value),
            dexEntry: document.getElementById("pokemon-edit-dex-entry").value,
            baseStats: {}
        };
        ["hp", "attack", "defense", "specialAttack", "specialDefense", "speed"].forEach(function (stat) {
            payload.baseStats[stat] = Number(document.getElementById("pokemon-edit-stat-" + stat).value);
        });

        saveButton.disabled = true;
        status.textContent = "Đang lưu...";
        try {
            const response = await fetch("/api/admin/pokemon/" + encodeURIComponent(speciesId), {
                method: "PATCH",
                headers: {
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                    "X-CSRF-Token": csrfToken
                },
                credentials: "include",
                body: JSON.stringify(payload)
            });
            const result = await response.json().catch(function () { return null; });
            if (!response.ok || !result || result.success !== true || !result.data || !result.data.pokemon) {
                throw new Error(result && result.message ? result.message : "Server không xác nhận lưu Pokémon.");
            }
            closePokemonEditor();
            showToast("Đã lưu metadata " + result.data.pokemon.name + ".", "success");
            await fetchPokemonCatalog();
        } catch (error) {
            status.textContent = error.message || "Không thể lưu metadata Pokémon.";
            console.error("[Admin Pokémon Save Error]:", error);
        } finally {
            saveButton.disabled = false;
        }
    }

    function initPokemonEditor() {
        const reference=document.querySelector('#species-reference');
        reference.ontoggle=async()=>{
            if(!reference.open)return;
            const target=reference.querySelector('.system-list');
            try{
                const data=await adminApi('pokemon/reference');
                renderGrowthTools(data,reference);
                reference.oninput=()=>{
                    const query=reference.querySelector('input').value.trim().toLowerCase();
                    const kind=reference.querySelector('select').value;
                    const rows=({moves:data.records,evolution:data.branches,growth:data.growthRows,caps:data.capRows})[kind];
                    target.replaceChildren(...data[kind].flatMap((line,i)=>{
                        if(!line.toLowerCase().includes(query))return [];
                        const el=document.createElement('p');
                        el.textContent=line+' ';
                        if(!window.adminAccess.permissions.includes('pokemon.edit'))return [el];
                        const edit=document.createElement('button');
                        edit.type='button';
                        edit.textContent='Sửa';
                        edit.onclick=()=>openEditor(el,rows[i],kind);
                        el.append(edit);
                        return [el];
                    }));
                };
                function openEditor(el,row,kind){
                    reference.querySelector('.rule-editor')?.remove();
                    const box=document.createElement('form');
                    box.className='admin-tools rule-editor';
                    box.oninput=e=>e.stopPropagation();
                    function field(key,label,choices,max){
                        const wrap=document.createElement('label');
                        wrap.textContent=label+' ';
                        const input=document.createElement(choices?'select':'input');
                        if(choices)for(const v of choices)input.add(new Option(v,v));
                        else if(max){
                            input.type='number';
                            input.min=key==='level'?2:['power','cooldown'].includes(key)?1:0;
                            input.max=max;
                        }else input.maxLength=60;
                        input.name=key;
                        input.value=row[key]??'';
                        input.required=!['accuracy','cooldown'].includes(key);
                        wrap.append(input);
                        box.append(wrap);
                    }
                    if(kind==='moves'){
                        field('name','Tên');
                        field('type','Hệ',data.types);
                        field('category','Loại',row.category==='status'?['status']:['physical','special']);
                        if(row.power!==null)field('power','Sức mạnh',null,250);
                        field('accuracy','Chính xác (%)',null,100);
                        field('cooldown','Hồi chiêu (1–5 lượt, trống dùng mặc định)',null,5);
                    }else if(kind==='evolution'){
                        field('level','Cấp tiến hóa',null,99);
                        field('stone','Đá tiến hóa',data.stones);
                        field('quantity','Số viên',null,99);
                    }else field('value','Giá trị',null,kind==='caps'?100:5000);
                    const message=document.createElement('span');
                    const draftKey='growth-draft:'+kind+':'+row.id;
                    if(kind!=='moves'){
                        const draft=document.createElement('button');
                        draft.type='button';draft.textContent='Lưu nháp trên máy';
                        draft.onclick=()=>{
                            localStorage.setItem(draftKey,JSON.stringify({revision:data.revision,values:Object.fromEntries(new FormData(box))}));
                            message.textContent='Đã lưu nháp. Nhấn Lưu để xuất bản.';
                        };
                        box.append(draft);
                        const saved=JSON.parse(localStorage.getItem(draftKey)||'null');
                        if(saved?.revision===data.revision){
                            for(const [k,v] of Object.entries(saved.values))if(box.elements.namedItem(k))box.elements.namedItem(k).value=v;
                            message.textContent='Đang xem bản nháp trên máy';
                        }
                    }
                    for(const label of ['Lưu','Khôi phục gốc','Hủy']){
                        const btn=document.createElement('button');
                        btn.type=label==='Lưu'?'submit':'button';
                        btn.textContent=label;
                        if(label==='Hủy')btn.onclick=()=>box.remove();
                        if(label==='Khôi phục gốc')btn.onclick=()=>save(null);
                        box.append(btn);
                    }
                    async function save(value){
                        if(!await window.adminConfirm((value===null?'Khôi phục ':'Lưu ')+el.firstChild.textContent+'?'))return;
                        try{
                            await adminApi('pokemon/reference',{kind,id:row.id,value,revision:data.revision},'PATCH');
                            localStorage.removeItem(draftKey);
                            await reference.ontoggle();
                        }catch(err){
                            message.textContent=err.message==='CATALOG_CHANGED'?'Dữ liệu đã đổi. Đóng và mở lại danh mục.':'Không thể lưu. Kiểm tra điều kiện và quyền sửa.';
                        }
                    }
                    box.onsubmit=e=>{
                        e.preventDefault();
                        const v=Object.fromEntries(new FormData(box));
                        if(kind==='moves'){
                            for(const k of ['accuracy','power','cooldown'])v[k]=v[k]?Number(v[k]):null;
                            save(v);
                        }else save(kind==='evolution'?{minimumLevel:Number(v.level),requiredItemId:v.stone,quantity:Number(v.quantity)}:Number(v.value));
                    };
                    box.append(message);
                    el.after(box);
                }
                reference.oninput();
            }catch(e){target.textContent=e.message}
        };
        const form = document.getElementById("pokemon-edit-form");
        const close = document.getElementById("btn-close-pokemon-edit");
        const cancel = document.getElementById("btn-cancel-pokemon-edit");
        if (form) form.addEventListener("submit", savePokemonMetadata);
        if (close) close.addEventListener("click", closePokemonEditor);
        if (cancel) cancel.addEventListener("click", closePokemonEditor);
    }

    async function fetchItemCatalog() {
        if (catalogState.itemsLoading) return;
        catalogState.itemsLoading = true;
        setCatalogStatus("item-catalog-status", "Đang tải danh mục vật phẩm...", false);
        try {
            const data = await loadAdminCatalog("/api/admin/items");
            const items = Array.isArray(data.items) ? data.items : [];
            const body = document.getElementById("item-catalog-body");
            const table = document.getElementById("item-catalog-table");
            const count = document.getElementById("item-catalog-count");
            if (!body || !table || !count) return;
            catalogState.items = items;
            const shop=document.querySelector('#shop-filter');
            shop.onchange=()=>{
                let n=0;
                [...body.rows].forEach((row,i)=>{
                    row.hidden=shop.checked&&!items[i].shop?.buyable;
                    if(!row.hidden)n++;
                });
                count.textContent=String(n);
            };
            body.replaceChildren();
            items.forEach(function (item) {
                const row = document.createElement("tr");
                appendTextCell(row, item.id);
                appendTextCell(row, (item.icon ? item.icon + " " : "") + (item.name || ""));
                appendTextCell(row, window.PokeVietnameseLabels.itemCategory(item.category));
                appendTextCell(row, item.description);
                appendTextCell(row, item.effect ? (item.effect.description || "Xem mô tả vật phẩm") : "—");
                appendTextCell(row, item.shop && item.shop.buyable ? item.shop.buyPrice : "Không bán");
                appendTextCell(row, item.shop && item.shop.sellable ? item.shop.sellPrice : "Không bán");
                const actionCell = document.createElement("td");
                const editButton = document.createElement("button");
                editButton.type = "button";
                editButton.className = "btn btn-secondary btn-sm";
                editButton.textContent = "Sửa";
                editButton.addEventListener("click", function () { openItemEditor(item); });
                actionCell.appendChild(editButton);
                row.appendChild(actionCell);
                body.appendChild(row);
            });
            count.textContent = String(items.length);
            shop.onchange();
            table.style.display = items.length ? "table" : "none";
            setCatalogStatus("item-catalog-status", items.length ? "Đã tải danh mục vật phẩm." : "Catalog chưa có vật phẩm.", false);
            catalogState.itemsLoaded = true;
        } catch (err) {
            console.error("[Admin danh mục vật phẩm Error]:", err);
            setCatalogStatus("item-catalog-status", err.message || "Không thể tải danh mục vật phẩm.", true);
        } finally {
            catalogState.itemsLoading = false;
        }
    }

    function setItemEditPriceControls() {
        const buyable = document.getElementById("item-edit-buyable");
        const buyPrice = document.getElementById("item-edit-buy-price");
        const sellable = document.getElementById("item-edit-sellable");
        const sellPrice = document.getElementById("item-edit-sell-price");
        if (buyable && buyPrice) buyPrice.disabled = !buyable.checked;
        if (sellable && sellPrice) sellPrice.disabled = !sellable.checked;
    }

    function openItemEditor(item) {
        if (!item || !item.shop) return;
        catalogState.selectedItemId = item.id;
        document.getElementById("modal-edit-item-title").textContent = "Chỉnh sửa: " + (item.name || item.id);
        document.getElementById("modal-edit-item-id").textContent = "ID cố định: " + item.id;
        document.getElementById("item-edit-name").value = item.name || "";
        document.getElementById("item-edit-description").value = item.description || "";
        document.getElementById("item-edit-buyable").checked = item.shop.buyable === true;
        document.getElementById("item-edit-buy-price").value = item.shop.buyPrice == null ? "" : String(item.shop.buyPrice);
        document.getElementById("item-edit-sellable").checked = item.shop.sellable === true;
        document.getElementById("item-edit-sell-price").value = item.shop.sellPrice == null ? "" : String(item.shop.sellPrice);
        document.getElementById("item-edit-status").textContent = "";
        setItemEditPriceControls();
        document.getElementById("modal-edit-item").style.display = "flex";
    }

    function closeItemEditor() {
        const modal = document.getElementById("modal-edit-item");
        if (modal) modal.style.display = "none";
        catalogState.selectedItemId = null;
    }

    async function saveItemMetadata(event) {
        event.preventDefault();
        const itemId = catalogState.selectedItemId;
        const status = document.getElementById("item-edit-status");
        const saveButton = document.getElementById("btn-save-item-edit");
        if (!itemId || !status || !saveButton) return;

        const csrfToken = getCsrfToken();
        if (!csrfToken) {
            status.textContent = "Thiếu mã xác thực yêu cầu. Hãy tải lại trang quản trị rồi thử lại.";
            return;
        }
        const buyable = document.getElementById("item-edit-buyable").checked;
        const sellable = document.getElementById("item-edit-sellable").checked;
        const payload = {
            name: document.getElementById("item-edit-name").value,
            description: document.getElementById("item-edit-description").value,
            shop: {
                buyable,
                buyPrice: buyable ? Number(document.getElementById("item-edit-buy-price").value) : null,
                sellable,
                sellPrice: sellable ? Number(document.getElementById("item-edit-sell-price").value) : null
            }
        };

        saveButton.disabled = true;
        status.textContent = "Đang lưu...";
        try {
            const response = await fetch("/api/admin/items/" + encodeURIComponent(itemId), {
                method: "PATCH",
                headers: {
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                    "X-CSRF-Token": csrfToken
                },
                credentials: "include",
                body: JSON.stringify(payload)
            });
            const result = await response.json().catch(function () { return null; });
            if (!response.ok || !result || result.success !== true || !result.data || !result.data.item) {
                throw new Error(result && result.message ? result.message : "Server không xác nhận lưu vật phẩm.");
            }
            closeItemEditor();
            showToast("Đã lưu metadata " + result.data.item.name + ".", "success");
            await fetchItemCatalog();
        } catch (error) {
            status.textContent = error.message || "Không thể lưu metadata vật phẩm.";
            console.error("[Admin Item Save Error]:", error);
        } finally {
            saveButton.disabled = false;
        }
    }

    function initItemEditor() {
        const form = document.getElementById("item-edit-form");
        const close = document.getElementById("btn-close-item-edit");
        const cancel = document.getElementById("btn-cancel-item-edit");
        const buyable = document.getElementById("item-edit-buyable");
        const sellable = document.getElementById("item-edit-sellable");
        if (form) form.addEventListener("submit", saveItemMetadata);
        if (close) close.addEventListener("click", closeItemEditor);
        if (cancel) cancel.addEventListener("click", closeItemEditor);
        if (buyable) buyable.addEventListener("change", setItemEditPriceControls);
        if (sellable) sellable.addEventListener("change", setItemEditPriceControls);
    }

    /**
     * Khởi tạo tính năng chuyển đổi tab trên Sidebar
     */
    // Di chuyển chính các nút cũ để giữ listener, trạng thái và bộ chọn Playwright.
    function organizeNavigation(permissions){
        const nav=document.querySelector('.sidebar-nav');
        const groups=[['Tổng quan','dashboard'],['Người chơi','players'],['Thế giới','maps'],
            ['Dữ liệu game','pokemon','items'],['Nhiệm vụ','quests'],['Sự kiện & quà','reward-codes','mail'],
            ['Hệ thống','settings']];
        const buttons=[...nav.querySelectorAll('[data-tab]')];
        const search=document.createElement('input');
        search.type='search';
        search.placeholder='Tìm chuyên mục…';
        search.setAttribute('aria-label','Tìm chuyên mục');
        search.className='admin-search';
        nav.replaceChildren(search);
        for(const [label,...tabs] of groups){
            const heading=document.createElement('div'),list=document.createElement('ul');
            heading.className='nav-section-label';
            heading.textContent=label;
            list.className='nav-list';
            for(const tab of tabs){
                const area=tab==='dashboard'?'overview':tab;
                const button=buttons.find(b=>b.dataset.tab===tab);
                if(button&&permissions.includes(area+'.view'))list.append(button.closest('li'));
            }
            if(list.children.length)nav.append(heading,list);
        }
        search.oninput=()=>{
            for(const list of nav.querySelectorAll('ul')){
                const heading=list.previousElementSibling;
                const show=(heading.textContent+' '+list.textContent).toLowerCase().includes(search.value.toLowerCase().trim());
                heading.hidden=list.hidden=!show;
            }
        };
    }
    window.adminConfirm=message=>new Promise(resolve=>{
        const dialog=document.createElement('dialog');
        dialog.className='admin-confirm';
        dialog.innerHTML='<form method="dialog"><p></p><button class="btn btn-secondary" value="cancel" autofocus>Hủy</button> <button class="btn btn-primary" value="yes">Xác nhận</button></form>';
        dialog.querySelector('p').textContent=message;
        dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='yes')};
        document.body.append(dialog);
        dialog.showModal();
    });
    function initTabNavigation() {
        const navLinks = document.querySelectorAll(".nav-link[data-tab]");

        navLinks.forEach(function (link) {
            link.addEventListener("click", function () {
                const targetTab = this.getAttribute("data-tab");
                switchTab(targetTab);
            });
        });
    }

    /**
     * Khởi tạo xử lý Đăng xuất Admin
     */
    function initLogoutHandler() {
        const btnLogout = document.getElementById("btn-admin-logout");
        if (!btnLogout) return;

        btnLogout.addEventListener("click", async function () {
            if (!await window.adminConfirm("Bạn có chắc chắn muốn đăng xuất khỏi phiên Quản trị viên?")) {
                return;
            }

            try {
                const csrfToken = getCsrfToken();

                await fetch("/api/auth/logout", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-CSRF-Token": csrfToken
                    },
                    credentials: "include"
                });
            } catch (err) {
                console.warn("[Admin Logout Error]:", err.message);
            } finally {
                window.location.href = "/login";
            }
        });
    }

    /**
     * Khởi tạo các nút kiểm tra lại quyền
     */
    function initActionButtons() {
        const btnRetry = document.getElementById("btn-retry-auth");
        if (btnRetry) btnRetry.addEventListener("click", checkAdminAuth);

        const btnRecheck = document.getElementById("btn-recheck-auth");
        if (btnRecheck) btnRecheck.addEventListener("click", checkAdminAuth);
    }

    async function adminApi(url,body,method="POST") {
        const options=body?{method,headers:{"Content-Type":"application/json","X-CSRF-Token":getCsrfToken()},body:JSON.stringify(body)}:{};
        if(body instanceof Blob){options.body=body;options.headers['Content-Type']='image/png'}
        const response=await fetch("/api/admin/"+url,options);
        const result=await response.json();
        // Cookie dùng chung giữa các tab. Phiên hiện tại có thể khác phiên đã mở bảng quản trị.
        if(response.status===403 && result.code==='FORBIDDEN'){
            const message=result.message||'Phiên hiện tại không có quyền quản trị.';
            document.getElementById('forbidden-message').textContent=message;
            showState('forbidden');
            throw Object.assign(new Error(message),{code:result.code});
        }
        if(!result.success)throw new Error(result.code||"Lỗi máy chủ");
        return result.data;
    }
    function initMail(){
        const receipts=document.getElementById('receipt-list'),next=document.getElementById('receipt-next');
        async function history(uid,after=''){
            next.hidden=true;
            receipts.textContent='Đang tải…';
            try{
                if(!uid||uid.includes('/'))throw Error('UID không hợp lệ');
                const rows=await adminApi('mail/receipts/'+encodeURIComponent(uid)+'?after='+encodeURIComponent(after));
                receipts.textContent=rows.length?'':'Không có biên nhận.';
                for(const row of rows){
                    const line=document.createElement('div');
                    line.textContent=[new Date(row.claimedAt).toLocaleString(),row.source,row.id,
                        row.reward.gold+' vàng',JSON.stringify(row.reward.items)].join(' · ');
                    receipts.append(line);
                }
                next.hidden=rows.length<30;
                next.onclick=()=>history(uid,rows.at(-1).id);
            }catch(e){receipts.textContent=e.message}
        }
        document.getElementById('receipt-search').onclick=()=>history(document.getElementById('receipt-uid').value.trim());
        const form=document.getElementById("mail-create"), status=document.getElementById("mail-status");
        const table=document.getElementById("mail-history");
        // Giữ ID khi gửi lại cùng nội dung sau lỗi mạng. Sửa biểu mẫu thì tạo ID mới để phân biệt hai đợt quà khác nhau.
        let id=crypto.randomUUID(),busy=false;
        form.oninput=()=>{id=crypto.randomUUID()};
        const more=document.getElementById("mail-more");
        async function refresh(after){
            // Lấy tiếp từ đợt gửi cuối trang trước. Tải lại từ đầu thì thay cả bảng, tránh hiển thị trùng.
            const rows=await adminApi(after?"mail?after="+encodeURIComponent(after):"mail");
            if(!after)table.replaceChildren();
            more.hidden=rows.length<30;
            more.onclick=()=>refresh(rows.at(-1).id).catch(e=>{status.textContent=e.message});
            for(const row of rows){
                const tr=table.insertRow(),s=row.spec,c=row.counts;
                appendTextCell(tr,s.title+" · "+s.source+" · "+new Date(row.createdAt).toLocaleString("vi-VN")+" · "+s.actor);
                const details=document.createElement("details"),summary=document.createElement("summary");
                summary.textContent=row.status;
                details.append(summary,s.body);
                tr.firstChild.append(details);
                appendTextCell(tr,s.targets==="all"?"Tất cả":s.targets.join(", "));
                appendTextCell(tr,JSON.stringify(s.reward));
                appendTextCell(tr,[c.pending,c.claimed,c.revoked].join(" / "));
                const actions=tr.insertCell();
                for(const action of ["resume","revoke"]){
                    if(action==="resume"?row.status!=="sending":!c.pending)continue;
                    const btn=document.createElement("button");
                    btn.className="btn btn-secondary";
                    btn.textContent=action==="resume"?"Tiếp tục gửi":"Thu hồi quà chưa nhận";
                    btn.onclick=async()=>{if(await window.adminConfirm(btn.textContent+"?"))run(()=>adminApi("mail/"+row.id+"/"+action,{}))};
                    actions.append(btn);
                }
            }
        }
        async function run(fn){
            if(busy)return;
            busy=true;
            try{await fn();await refresh();status.textContent="Đã cập nhật."}
            catch(e){status.textContent=e.message}
            finally{busy=false}
        }
        document.getElementById("mail-refresh").onclick=()=>run(()=>{});
        form.onsubmit=async e=>{
            e.preventDefault();
            const data=Object.fromEntries(new FormData(form));
            data.id=id;
            data.gold=Number(data.gold);
            // Dấu * biểu thị toàn bộ người chơi. Các trường hợp khác chuyển chuỗi nhập thành danh sách UID cho server kiểm tra.
            data.targets=data.targets.trim()==="*"?"all":data.targets.split(",").map(s=>s.trim());
            data.items=Object.fromEntries(data.items.trim().split(/\n/).filter(Boolean).map(line=>{
                const [name,n]=line.trim().split(/\s+/);
                return [name,Number(n)];
            }));
            data.reward={gold:data.gold,items:data.items};
            if(!await window.adminConfirm([data.title,data.body,data.source,data.targets==="all"?"TẤT CẢ":data.targets.join(", "),JSON.stringify(data.reward),"Xác nhận gửi?"].join("\n")))return;
            run(async()=>{await adminApi("mail",data);form.reset();id=crypto.randomUUID()});
        };
    }
    function initRewardCodes() {
        const endpoint = "/api/admin/reward-codes";
        const form = document.getElementById("reward-code-create");
        const formStatus = document.getElementById("reward-code-form-status");
        const itemRows = document.getElementById("reward-code-items");
        const addItem = document.getElementById("reward-code-add-item");
        const catalogStatus = document.getElementById("reward-catalog-status");
        const listStatus = document.getElementById("reward-code-list-status");
        const table = document.getElementById("reward-code-body");
        const refresh = document.getElementById("reward-code-refresh");
        const more = document.getElementById("reward-code-more");
        let nextCursor = null;
        let listRequest = 0;
        let items = null;
        let writingCode = false;

        async function write(path, method, payload) {
            const csrf = getCsrfToken();
            if (!csrf) throw new Error("Phiên quản trị cần được làm mới. Hãy tải lại trang.");
            const response = await fetch(path, {
                method,
                credentials: "include",
                headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
                body: JSON.stringify(payload)
            });
            const result = await response.json().catch(() => null);
            if (!response.ok || result?.success !== true) {
                const messages = {
                    REWARD_CODE_EXISTS: "Mã này đã tồn tại.",
                    INVALID_REWARD_CODE: "Mã phải dài 3–40 ký tự và chỉ dùng chữ cái, số hoặc dấu gạch ngang.",
                    INVALID_CODE_REWARD: "Hãy nhập phần thưởng hợp lệ. Mỗi vật phẩm tối đa 99.999.",
                    INVALID_REWARD_CODE_CONFIG: "Kiểm tra hạn dùng và tổng lượt nhận. Hạn dùng phải ở tương lai.",
                    REWARD_CODE_NOT_FOUND: "Không tìm thấy mã thưởng."
                };
                throw new Error(messages[result?.code] || result?.message || "Chưa xác nhận được thao tác. Hãy tải lại danh sách để kiểm tra.");
            }
            return result.data;
        }

        function renderCode(entry) {
            const row = document.createElement("tr");
            const rewards = entry.gold ? [`${entry.gold.toLocaleString("vi-VN")} vàng`] : [];
            for (const [id, quantity] of Object.entries(entry.items)) {
                rewards.push(`${quantity} × ${items?.find((item) => item.id === id)?.name || id}`);
            }
            appendTextCell(row, entry.code);
            appendTextCell(row, rewards.join(", "));
            appendTextCell(row, `${entry.redeemedCount} / ${entry.maxRedemptions ?? "Không giới hạn"}`);
            appendTextCell(row, entry.expiresAt ? new Date(entry.expiresAt).toLocaleString("vi-VN") : "Không giới hạn");
            const state = !entry.active ? "Đã tắt"
                : entry.expiresAt && Date.parse(entry.expiresAt) <= Date.now() ? "Hết hạn"
                : entry.maxRedemptions !== null && entry.redeemedCount >= entry.maxRedemptions ? "Hết lượt" : "Đang mở";
            appendTextCell(row, state);
            const action = document.createElement("td");
            const toggle = document.createElement("button");
            const active = !entry.active;
            toggle.type = "button";
            toggle.className = "btn btn-secondary btn-sm";
            toggle.textContent = active ? "Bật lại" : "Tắt mã";
            toggle.addEventListener("click", async () => {
                if (!await window.adminConfirm(`${active ? "Bật lại" : "Tắt"} mã ${entry.code}?`)) return;
                toggle.disabled = true;
                try {
                    const updated = await write(`${endpoint}/${encodeURIComponent(entry.code)}/status`, "PATCH", { active });
                    row.replaceWith(renderCode({ ...entry, active: updated.active }));
                    listStatus.textContent = `Đã ${updated.active ? "bật lại" : "tắt"} mã ${entry.code}.`;
                } catch (error) {
                    listStatus.textContent = error.message;
                } finally {
                    toggle.disabled = false;
                }
            });
            action.append(toggle);
            row.append(action);
            return row;
        }

        async function loadList(append = false) {
            if (append && (refresh.disabled || !nextCursor)) return;
            const request = ++listRequest;
            refresh.disabled = more.disabled = true;
            listStatus.textContent = "Đang tải mã thưởng…";
            try {
                const url = append ? `${endpoint}?after=${encodeURIComponent(nextCursor)}` : endpoint;
                const data = await loadAdminCatalog(url);
                if (request !== listRequest) return;
                const rows = data.codes.map(renderCode);
                if (append) table.append(...rows);
                else table.replaceChildren(...rows);
                nextCursor = data.nextCursor;
                more.hidden = !nextCursor;
                listStatus.textContent = table.rows.length ? "" : "Chưa có mã thưởng.";
            } catch (error) {
                if (request === listRequest) listStatus.textContent = "Không thể tải danh sách mã thưởng. Hãy thử lại.";
            } finally {
                if (request === listRequest) refresh.disabled = more.disabled = false;
            }
        }

        addItem.addEventListener("click", async () => {
            if (addItem.disabled || writingCode) return;
            addItem.disabled = true;
            try {
                if (!items) {
                    catalogStatus.textContent = "Đang tải vật phẩm…";
                    ({ items } = await loadAdminCatalog("/api/admin/items"));
                }
                if (!items.length) {
                    catalogStatus.textContent = "Danh mục chưa có vật phẩm.";
                    return;
                }
                catalogStatus.textContent = "";
                if (writingCode) return;
                const row = document.createElement("div");
                row.className = "reward-code-item";
                row.innerHTML = '<label>Vật phẩm <select required></select></label>' +
                    '<label>Số lượng <input type="number" min="1" max="99999" step="1" value="1" required></label>' +
                    '<button type="button" class="btn btn-secondary btn-sm">Bỏ vật phẩm</button>';
                const select = row.querySelector("select");
                select.append(new Option("Chọn vật phẩm", ""));
                for (const item of items) select.append(new Option(item.name || item.id, item.id));
                row.querySelector("button").addEventListener("click", () => row.remove());
                itemRows.append(row);
                select.focus();
            } catch (error) {
                catalogStatus.textContent = "Không thể tải vật phẩm. Hãy bấm Thêm vật phẩm để thử lại.";
            } finally {
                addItem.disabled = false;
            }
        });

        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (writingCode || addItem.disabled) return;
            const code = form.elements.code.value.trim();
            const gold = form.elements.gold.valueAsNumber;
            const limit = form.elements.maxRedemptions.value;
            const deadline = form.elements.expiresAt.value;
            const rewardItems = Object.create(null);
            formStatus.textContent = "";
            try {
                for (const row of itemRows.children) {
                    const id = row.querySelector("select").value;
                    if (Object.hasOwn(rewardItems, id)) throw new Error("Mỗi vật phẩm chỉ dùng một dòng. Hãy gộp số lượng.");
                    rewardItems[id] = row.querySelector("input").valueAsNumber;
                }
                if (!Number.isSafeInteger(gold) || gold < 0 || (limit && !Number.isSafeInteger(Number(limit)))) {
                    throw new Error("Vàng và tổng lượt nhận phải nằm trong giới hạn số nguyên.");
                }
                if (gold === 0 && !Object.keys(rewardItems).length) throw new Error("Thêm vàng hoặc ít nhất một vật phẩm.");
                writingCode = true;
                const controls = [...form.elements];
                controls.forEach((control) => { control.disabled = true; });
                try {
                    formStatus.textContent = "Đang tạo mã thưởng…";
                    const entry = await write(endpoint, "POST", {
                        code, gold, items: rewardItems,
                        expiresAt: deadline ? new Date(deadline).toISOString() : null,
                        maxRedemptions: limit ? Number(limit) : null
                    });
                    form.reset();
                    itemRows.replaceChildren();
                    formStatus.textContent = `Đã tạo mã ${entry.code}.`;
                    await loadList();
                } finally {
                    controls.forEach((control) => { control.disabled = false; });
                    writingCode = false;
                }
            } catch (error) {
                formStatus.textContent = error.message;
            }
        });

        refresh.addEventListener("click", () => loadList());
        more.addEventListener("click", () => loadList(true));
    }

    // Khởi chạy khi DOM sẵn sàng
    document.addEventListener("DOMContentLoaded", function () {
        initTabNavigation();
        initLogoutHandler();
        initActionButtons();
        initOverviewModule();
        initPlayersModule();
        initItemEditor();
        initPokemonEditor();
        initRewardCodes();
        initMail();
        const refreshPokemon = document.getElementById("btn-refresh-pokemon-catalog");
        if (refreshPokemon) refreshPokemon.addEventListener("click", fetchPokemonCatalog);
        const refreshItems = document.getElementById("btn-refresh-item-catalog");
        if (refreshItems) refreshItems.addEventListener("click", fetchItemCatalog);
        checkAdminAuth();
    });

// Mô phỏng trên cấu hình đang xuất bản. Không thay đổi bất kỳ tài khoản nào.
function renderGrowthTools(data,reference){
    const root=document.querySelector('#growth-tools .admin-tools');
    if(!root)return;
    root.replaceChildren();
    const config=Object.fromEntries(data.growthRows.map(r=>[r.id,r.value]));
    window.PokeEvolutionRules.applyOverrides({}, {},config);
    function field(label,values,max=100){
        const el=document.createElement(Array.isArray(values)?'select':'input');
        if(Array.isArray(values))for(const [key,title] of values)el.add(new Option(title,key));
        else {el.type='number';el.min=0;el.max=max;el.value=values;}
        const wrap=document.createElement('label');
        wrap.append(label,el);root.append(wrap);return el;
    }
    const type=field('Hệ',[['','Tất cả'],...data.types.map(v=>[v,v])]);
    const species=field('Pokémon',data.profiles.map(p=>[p.id,p.id+' '+p.name]));
    type.onchange=()=>{
        for(const o of species.options)o.hidden=!!type.value&&!data.profiles.find(p=>p.id===o.value).types.includes(type.value);
        species.value=[...species.options].find(o=>!o.hidden)?.value||'';
    };
    const goal=field('Đích tiến hóa',[]);
    const start=field('Cấp đầu',1),end=field('Cấp đích',100),enemy=field('Cấp đối thủ',20);
    const source=field('Nguồn',[['wild','Hoang dã'],['training','Sân luyện'],['dungeon','Bí cảnh cơ bản']]);
    const members=field('Tham chiến',1,6),bonus=field('Bonus %',0,500),candy=field('Kẹo',0,999);
    const out=document.createElement('p');root.append(out);
    function render(){
        let s=data.profiles.find(p=>p.id===species.value);
        if(!s)return;
        const branches=data.branches.filter(b=>b.from===s.id);
        if(goal.dataset.id!==s.id){
            goal.dataset.id=s.id;goal.replaceChildren();
            for(const b of branches)goal.add(new Option(data.profiles.find(p=>p.id===b.id).name,b.id));
            goal.disabled=branches.length<2;
        }
        const fields=[start,end,enemy,members,bonus,candy];
        if(fields.some(el=>!el.value||!el.checkValidity())||+start.value<1||+end.value<+start.value||+enemy.value<1||+members.value<1){
            out.textContent='Kiểm tra cấp và số lượng.';return;
        }
        let xp=0,l=+start.value;
        const gates=[];
        // Cộng riêng từng giai đoạn vì EXP dư bị chặn khi tiến hóa.
        const segments=[];
        let segment=0;
        while(l<=+end.value){
            if(l>=s.cap){
                const b=data.branches.find(b=>b.from===s.id&&(b.id===goal.value||s.id!==species.value));
                if(!b)break;
                segments.push(segment);
                segment=0;
                gates.push('Lv.'+l+' · '+b.quantity+' × '+b.stone);
                s=data.profiles.find(p=>p.id===b.id);
                continue;
            }
            if(l===+end.value)break;
            const step=window.PokeEvolutionRules.threshold(l);
            xp+=step;segment+=step;l++;
        }
        const per=Math.floor(config[source.value]*enemy.value*(100+Number(bonus.value))/100/members.value);
        let candies=0,battles=0,available=Number(candy.value);
        for(const part of [...segments,segment]){
            const needed=Math.ceil(part/config.candy),used=Math.min(available,needed);
            candies+=needed;
            available-=used;
            if(per)battles+=Math.ceil(Math.max(0,part-used*config.candy)/per);
        }
        const {maxHp,stats}=window.PokePokemonInstance.calculateStats(s.baseStats,l,s.legendary);
        out.textContent=[s.name+' Lv.'+l,xp+' EXP',candies+' viên nếu chỉ dùng kẹo',
            per?battles+' trận ước tính':'EXP mỗi trận quá thấp',...gates,
            'HP '+maxHp,'ATK '+stats.attack,'DEF '+stats.defense,'Sp.ATK '+stats.specialAttack,
            'Sp.DEF '+stats.specialDefense,'SPD '+stats.speed].join(' · ');
    }
    root.oninput=render;type.addEventListener('change',render);render();
    if(!window.adminAccess.permissions.includes('pokemon.edit')||!data.history.length)return;
    const history=field('Phiên bản',data.history.map(h=>[h.revision,'#'+h.revision+' · '+(h.kind||'Gốc')+' '+(h.id||'')]));
    const restore=document.createElement('button');restore.type='button';restore.textContent='Khôi phục tăng trưởng';
    restore.onclick=async()=>{
        if(!await window.adminConfirm('Khôi phục EXP và tiến hóa bản '+history.value+'?'))return;
        try{
            await adminApi('pokemon/reference',{kind:'restoreGrowth',value:Number(history.value),revision:data.revision},'PATCH');
            await reference.ontoggle();
        }catch{out.textContent='Không thể khôi phục. Kiểm tra quyền và phiên bản.';}
    };
    root.append(restore);
}
document.querySelector('#growth-tools')?.addEventListener('toggle',async function(){
    if(!this.open)return;
    try{renderGrowthTools(await adminApi('pokemon/reference'),document.querySelector('#species-reference'));}
    catch{this.querySelector('div').textContent='Không tải được cấu hình.';}
});
})();
