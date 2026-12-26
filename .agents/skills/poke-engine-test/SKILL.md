---
name: poke-engine-test
description: Kiểm thử tập trung Poké-Engine bằng các suite Node, Playwright nhiều phiên và Firebase Emulator cục bộ.
---

# Kiểm thử Poké-Engine

- Chọn suite trong `server/tests/` theo code path bị ảnh hưởng. `package.json` hiện khai báo `npm start`. Chạy suite hiện có bằng `node server/tests/<tên-suite>.js` và đọc phần khởi tạo của suite để biết cần mock, Emulator hay server HTTP.
- Với Firebase, đặt `FIREBASE_ENV=emulator`, `FIREBASE_PROJECT_ID=demo-poke-engine` và `GCLOUD_PROJECT=demo-poke-engine` trong tiến trình kiểm thử. Dùng Auth `127.0.0.1:9099` và Firestore `127.0.0.1:8080` như `firebase.json`, xác minh chúng thuộc Emulator demo trước khi chạy suite ghi dữ liệu.
- Khi cổng trống và Firebase CLI có sẵn, chạy `firebase emulators:exec --project demo-poke-engine --only auth,firestore "node server/tests/<tên-suite>.js"` từ thư mục gốc. Dùng fixture demo hoặc UID thử nghiệm riêng. Nếu cổng đã được dùng, kiểm tra tiến trình và project trước khi tái sử dụng. Dừng tiến trình Emulator do phiên khởi chạy khi xong.
- Dùng đúng biến Emulator cho cả server khi smoke test trình duyệt. Giữ thông tin xác thực production ngoài bài kiểm thử.
- Ghi lệnh, exit code, phần hành vi đã kiểm tra, lỗi còn lại và phần chưa chạy. Phân biệt fixture mô phỏng, tích hợp Emulator và thao tác trên trình duyệt.

## Chạy hồi quy toàn game

Khi được giao kiểm thử toàn diện, chạy ngay sau khi cập nhật skill nếu cùng yêu cầu.

1. Lập bảng chức năng từ public/index.html, script UI, tài nguyên map/NPC, server/routes, server/core và suite hiện có. Bổ sung các luồng phát hiện trong mã. Với yêu cầu hẹp chỉ chạy phần liên quan.
2. Tự bật firebase emulators:start --project demo-poke-engine --only auth,firestore theo cấu hình trên, kiểm tra log project và endpoint Auth demo. Khởi động node app.js với cùng môi trường và PORT trống có trong allowlist CSRF (ưu tiên 3000), đợi HTTP /login. Chặn dịch vụ ngoài local trừ tài nguyên tĩnh CDN đã kiểm tra. Nếu thiếu Playwright, tìm runtime Codex và Chrome cài sẵn trước khi thay đổi phụ thuộc.
3. Dùng Playwright với hai BrowserContext và tài khoản demo riêng. Gắn listener trên từng page trước khi điều hướng. Theo dõi console, pageerror, requestfailed, HTTP lỗi, frame Socket.IO và log server. Kiểm tra DOM, ảnh, bố cục và thao tác thật. Đăng ký, đăng nhập, chọn starter, di chuyển qua ô trống và thử ô chắn, chuyển map, nói chuyện NPC. Trên map test, đi từ (1,1) sang phải, hướng vào NPC (3,1), nhấn Space qua thoại và chọn .starter-card. Cổng tại (7,1) có thể tới từ hàng y=0 theo world.json. Đối chiếu vị trí giữa hai người chơi và khi một người rời game.
4. Kiểm tra lượt đấu, bắt quái, đội hình, Box, tiến hóa, Pokédex, kho đồ, trang bị, cửa hàng, số dư và thưởng. So sánh trước/sau và sau đăng xuất, đăng nhập lại. Với tài khoản mới có số dư 0, có thể cấp fixture tại users/{uid}/gameState/economy trên Emulator rồi reload. Dùng fixture demo khi cần, ghi rõ tầng kiểm chứng.
5. Khi lỗi, chụp page.screenshot trước khi đóng trang vào thư mục tạm, che dữ liệu nhạy cảm. Đối chiếu backend, sửa lỗi tái hiện được trong module được phép theo AGENTS.md, chạy lại ca lỗi và hồi quy liên quan. Báo từng chức năng PASS khi assertion đạt, FAIL khi sai kỳ vọng, BLOCKED khi thiếu điều kiện, kèm bằng chứng, đường dẫn ảnh và phần UI chưa thử. Dừng server do phiên tạo.
