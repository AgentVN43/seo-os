# SEO OS — WordPress & Rank Math Audit Dashboard

Công cụ Audit SEO toàn bộ **Pages & Posts** trên WordPress (dùng **Rank Math**), cho phép chỉnh sửa trực tiếp trên giao diện Dashboard (HTML/CSS/JS thuần), xem Diff trong Staging Queue, tự động Backup JSON và Push thẳng vào WordPress qua Application Password.

## Tính năng chính

- **Zero-Touch trên WordPress**: Không cần cài thêm plugin hay chèn code PHP vào WordPress.
  - Xác thực bằng `WP_USER` + `WP_APP_PASSWORD` trong file `.env`.
  - Kéo toàn bộ Pages & Posts (hỗ trợ phân trang tự động).
  - Đọc Rank Math Meta tự động qua REST meta → `/wp-json/rankmath/v1/getHead` → fallback đọc trực tiếp HTML live.
  - Push Rank Math SEO Title, Meta Description, Focus Keyword, Robots, Canonical qua `/wp-json/rankmath/v1/updateMeta` và cập nhật Slug qua WP REST API.
- **Full On-Page & Rank Math Audit (chấm điểm 0–100 live)**:
  - Kiểm tra độ dài SEO Title, Meta Description, Focus Keyword (trong Title, Description, Slug, đoạn mở đầu).
  - Kiểm tra cấu trúc H1/H2/H3, số từ (Thin content), danh sách ảnh thiếu Alt, Internal/External links, Robots (`noindex`), Canonical URL.
  - **Google SERP Preview** cập nhật theo thời gian thực khi gõ.
- **Staging Queue & Diff Preview**:
  - Chỉnh sửa trực tiếp trên bảng (Spreadsheet) hoặc mở Drawer chi tiết.
  - Xem bảng so sánh **Trước → Sau** trước khi Push từng trang hoặc Push hàng loạt.
- **Bulk Edit & JSON Backup/Rollback**:
  - Tìm & Thay thế, thêm hậu tố/tiền tố cho SEO Title / Description, đổi Robots hàng loạt.
  - Tự động lưu bản snapshot JSON vào `data/backups/` trước mỗi lần Push.
  - Xuất/Nhập file JSON và khôi phục snapshot bất kỳ về Staging Queue.

## Hướng dẫn cài đặt & chạy

Yêu cầu: **Node.js ≥ 18** (không cần cài `node_modules` vì dự án chạy thuần Node built-in + HTML/CSS/JS).

### 1. Tạo Application Password trong WordPress
1. Đăng nhập WordPress Admin → **Users** → **Profile**.
2. Kéo xuống mục **Application Passwords**.
3. Đặt tên (vd: `SEO OS Dashboard`) → bấm **Add New Application Password** và copy mật khẩu sinh ra.

### 2. Cấu hình file `.env`
Copy file `.env.example` thành `.env`:

```env
WP_URL=https://domain-cua-ban.com
WP_USER=ten_dang_nhap_wp
WP_APP_PASSWORD=xxxx xxxx xxxx xxxx xxxx xxxx
PORT=3456
```

### 3. Khởi chạy Dashboard

```bash
npm start
```

Mở trình duyệt tại: `http://127.0.0.1:3456`

> **Mẹo:** Bạn có thể bấm nút **Demo Data** ngay trên góc phải màn hình để trải nghiệm đầy đủ tính năng Audit, chỉnh sửa trực tiếp, Bulk Edit, Staging Diff và Push mô phỏng trước khi kết nối site thật.

## Lưu ý về Zero-Touch Rank Math
- Để đọc nhanh thẻ `<head>` qua `/wp-json/rankmath/v1/getHead`, có thể bật **Headless CMS Support** trong Rank Math → General Settings → Others (nếu không bật, SEO OS vẫn tự động fallback đọc HTML trang live bình thường).
- Mặc định Rank Math không trả về `rank_math_focus_keyword` qua WP REST API công khai; các Focus Keyword bạn nhập trên Dashboard sẽ được lưu cục bộ trong `data/workspace.json` (không bị mất khi Sync lại) và được push thẳng vào Rank Math khi bấm **Push lên WP**.
