// Dùng lớp trên cùng của trình duyệt để giữ hộp xác nhận bên trên cả màn hình chiến đấu.
window.gameDialog = function (message, title = "Thông báo", action = "", danger = false) {
    if (document.querySelector("#game-dialog")) return Promise.resolve(false);
    const dialog = document.createElement("dialog");
    dialog.id = "game-dialog";
    dialog.classList.toggle("danger", danger);
    dialog.setAttribute("aria-labelledby", "game-dialog-title");
    dialog.setAttribute("aria-describedby", "game-dialog-message");
    dialog.innerHTML = `
        <h2 id="game-dialog-title"></h2>
        <p id="game-dialog-message"></p>
        <form method="dialog">
            <button value="cancel" autofocus>Hủy</button>
            <button value="accept"></button>
        </form>`;
    dialog.querySelector("h2").textContent = title;
    dialog.querySelector("p").textContent = message;
    dialog.querySelector('[value="accept"]').textContent = action || "Đã hiểu";
    dialog.querySelector('[value="cancel"]').hidden = !action;
    const game = window._pokeGameInstance;
    if (game?.key) game.key._pressed = {};

    // Chặn phím đến các listener trên document. Esc đóng riêng hộp thoại, không đóng luôn menu phía dưới.
    const isolate = event => event.stopPropagation();
    window.addEventListener("keydown", isolate, true);
    window.addEventListener("keyup", isolate, true);
    document.body.append(dialog);
    return new Promise(resolve => {
        dialog.addEventListener("close", () => {
            window.removeEventListener("keydown", isolate, true);
            window.removeEventListener("keyup", isolate, true);
            dialog.remove();
            resolve(dialog.returnValue === "accept");
        }, { once: true });
        dialog.showModal();
    });
};
