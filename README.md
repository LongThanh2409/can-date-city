# Chat Cận Date

Ứng dụng React + TypeScript dành cho khoảng 3 người dùng kho cùng nhập và đối chiếu dữ liệu cận date. Firestore là nguồn dữ liệu chính thức; ứng dụng không giả lập lưu bằng LocalStorage.

## Kiến trúc và luồng dữ liệu

```text
Firebase Authentication
  └─ kiểm tra allowedUsers/{uid}
      ├─ products/{productId}         danh mục độc lập
      └─ dateRecords/{date_productId} một mã/ngày, chứa nhiều lots
             ↓ onSnapshot thời gian thực
      so sánh thuần theo productId + productionDate + lotLabel
             ↓
      thống kê, bộ lọc, bảng đối chiếu, CSV/XLSX
```

- `src/domain`: hàm nghiệp vụ thuần, có unit test (so sánh, kiểm tra lô, retention).
- `src/services`: truy cập Firestore, transaction chống ghi đè và batch delete.
- `src/components`: đăng nhập, bảng đối chiếu, workflow Sale, cảnh báo, lịch sử, danh mục, chọn sản phẩm và drawer nhập nhanh.
- `src/lib`: Firebase, múi giờ Việt Nam và import/export.
- `functions`: quản trị Firebase Auth an toàn, audit log và retention chạy theo lịch.

Các giả định nghiệp vụ:

- `productCode` được chuẩn hóa chữ hoa; ID sản phẩm tạo từ mã và mã không đổi sau khi tạo.
- Mỗi sản phẩm có nhóm hàng (`ambient`, `chilled`, `sterilized-sausage`, `frozen`). Hàng thường dùng `carton-only`, `box-only`, `carton-pack` hoặc `carton-bag-pack`; hàng chill dùng `basket-bag-pack` (rổ → túi → gói); xúc xích tiệt trùng dùng `box-bag-pack` hoặc `box-pack`; hàng đông lạnh dùng `carton-pack` (thùng → gói). Sản phẩm cũ chưa có các trường này được đọc với mặc định **Hàng thường · Chỉ thùng**.
- Hai lô khớp nhau khi có cùng `productionDate` và `lotLabel` sau khi chuẩn hóa chữ thường. Nếu cùng ngày sản xuất có nhiều lô, mọi lô phải có nhãn khác nhau.
- Đơn vị chỉ được coi là tương thích khi chuỗi đơn vị giống nhau (không tự quy đổi kg/thùng/hộp).
- “Không còn ghi nhận” không có nghĩa là hết hàng. Chỉ số lượng `0` do người dùng nhập mới là số 0 xác nhận.
- `RETENTION_DAYS = 5` nghĩa là giữ 5 **ngày chát có dữ liệu** gần nhất theo ngày lịch, không phải 5 ngày liên tục.

## Ẩn với Sale

- Trong vùng nhập cận date, admin bật công tắc **Ẩn với Sale** cho từng mã của từng ngày (trường `hiddenFromSale`). Tắt thì mọi thứ như cũ.
- Khi bật: tài khoản Sale không thấy mã đó (bảng, ngày gần nhất, xuất báo cáo, đối chiếu DS Sale). Admin và người xem vẫn thấy trên bảng, dòng tô tím có nhãn **ẨN VỚI SALE**.
- Phiếu in/Word/PDF vẫn có các mã này, xếp thành nhóm riêng ở **cuối phiếu**, ô tên và ô nhóm tô nền (tím khi in màu, xám khi in trắng đen), có nhãn **■ ẨN VỚI SALE**.
- Việc ẩn làm ở giao diện: dữ liệu vẫn được tải về trình duyệt của Sale, Firestore Rules chưa chặn đọc. Sao chép ngày giữ nguyên trạng thái ẩn.

## Kho ngoài có cận date

- Trong vùng nhập cận date, admin tích ô **Kho ngoài có cận date** cho từng mã của từng ngày (trường `outsideWarehouse`).
- Mọi tài khoản, kể cả Sale, thấy nhãn cam **KHO NGOÀI CÒN CẬN DATE** dưới mã sản phẩm (trên điện thoại: trong thẻ của mã) và tổng số mã như vậy ở đầu bảng.
- Excel có thêm cột **Kho ngoài** khi có ít nhất một mã được tích. Phiếu in, Word và PDF không ghi thông tin này.
- Sao chép ngày giữ nguyên ô đã tích.

## Tab Cận date NM2 (nhà máy 2)

- Chỉ lưu **ảnh** cận date của nhà máy 2, không có bảng số liệu, ghi chú hay đối chiếu.
- Chỉ **admin** tải ảnh lên (chọn tệp, kéo thả hoặc Ctrl+V); mọi tài khoản được cấp quyền đều xem, phóng to và tải ảnh về.
- Không dùng Firebase Storage (không cần gói Blaze): ảnh được nén JPEG trên trình duyệt và lưu thẳng trong Firestore:
  - `nm2Images/{id}`: thông tin ảnh + ảnh thu nhỏ (cạnh dài 480px) cho lưới ảnh, tải rất nhẹ.
  - `nm2ImageData/{id}`: ảnh gốc (cạnh dài tối đa 2048px, dưới ~900KB), chỉ tải khi bấm mở ảnh.
  - `nm2Days/{ngày}`: số ảnh mỗi ngày.
- Trình xem ảnh: lăn chuột để phóng to tại con trỏ, kéo để di chuyển, nhấp đúp để phóng/thu, phím ←/→ để chuyển ảnh.
- Chỉ giữ **2 ngày có ảnh gần nhất** (NM1 vẫn giữ 5 ngày); ngày cũ hơn tự dọn khi admin mở tab NM2.
- Cần deploy lại Firestore Rules: `firebase deploy --only firestore:rules`.

## Chuyển tab và bộ nhớ đệm

- Hai tab NM1/NM2 được giữ trong trang: chuyển qua lại tức thì, giữ nguyên bộ lọc và vị trí cuộn. Phím tắt `Alt+1` / `Alt+2`; link `…/#nm2` mở thẳng NM2; app nhớ tab dùng lần trước.
- Firestore bật bộ nhớ đệm trên máy (IndexedDB, tối đa 200MB): mở lại app hiện dữ liệu ngay rồi đồng bộ phần thay đổi. Dữ liệu được lưu trên máy đã đăng nhập, nên chỉ dùng trên máy tin cậy.

## Chạy trên Windows

Yêu cầu Node.js 20 trở lên và npm.

```powershell
git clone <repository-url>
cd toolDateCity
copy .env.example .env.local
npm install
npm run dev
```

Mở địa chỉ Vite in ra, thường là `http://localhost:5173`.

Kiểm tra trước khi phát hành:

```powershell
npm test
npm run lint
npm run build
```

## Thiết lập Firebase

1. Tạo project tại Firebase Console.
2. Trong **Build → Authentication → Sign-in method**, bật **Email/Password**.
3. Trong **Authentication → Users**, tạo từng tài khoản cho người được phép dùng. Không có màn hình tự đăng ký trong app.
4. Trong **Project settings → Your apps**, tạo Web app và chép cấu hình public vào `.env.local` theo `.env.example`. Firebase Web config không phải server secret; tuyệt đối không thêm service-account/Admin SDK vào frontend.
5. Tạo Cloud Firestore ở production mode, chọn khu vực gần người dùng (ví dụ Singapore nếu phù hợp chính sách tổ chức).
6. Với từng Firebase Authentication user, lấy UID và tạo document `allowedUsers/{uid}`. Nội dung nên là `{ "email": "user@example.com", "active": true, "role": "user" }`. Dùng `"role": "admin"` cho tài khoản toàn quyền, `"role": "sale"` cho tài khoản cập nhật quy trình và ghi chú Sale, và `"role": "user"` cho tài khoản chỉ xem/xuất báo cáo. Nếu không có trường `role`, ứng dụng mặc định là `user`. Rules dùng sự tồn tại của document làm allowlist.
7. Bật **App Check** cho Web app bằng reCAPTCHA Enterprise, chép site key public vào `VITE_FIREBASE_APPCHECK_SITE_KEY` trong `.env.local`.
8. Cài Firebase CLI và đăng nhập để deploy Rules/Indexes:

```powershell
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy --only firestore:rules,firestore:indexes
```

Trong môi trường local khi App Check đã enforce, đặt `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=true`, mở DevTools lấy token được in ra, safelist token đó trong Firebase Console rồi có thể thay `true` bằng chính token để dùng ổn định. Không khai báo biến debug này trên Production.

Project Spark không cần deploy Functions. Nếu sau này nâng lên Blaze và deploy Functions quản trị, đặt `VITE_USE_ADMIN_FUNCTIONS=true` trên môi trường frontend để tạo/sửa/xóa tài khoản đồng bộ cả Firebase Authentication và `allowedUsers`; nếu không ứng dụng vẫn dùng luồng tương thích hiện tại.

Functions yêu cầu Node.js 22. Scheduled function chạy lúc 01:00 theo múi giờ Việt Nam để giữ 5 ngày dữ liệu gần nhất. Firestore triggers ghi 100% thay đổi của `dateRecords`, `products` và `allowedUsers` vào `auditLogs`; chỉ admin được đọc lịch sử này.

### Kiểm tra Security Rules

Trong Firestore Rules Playground hoặc Emulator Suite, kiểm tra tối thiểu:

- Không đăng nhập: đọc/ghi `products` và `dateRecords` bị từ chối.
- Đăng nhập nhưng không có `allowedUsers/{uid}`: bị từ chối.
- UID có trong allowlist: đọc và CRUD dữ liệu hợp lệ thành công.
- Client không thể tự tạo/sửa `allowedUsers`.

Chạy emulator (tùy chọn):

```powershell
firebase emulators:start --only auth,firestore
```

## Cấu trúc Firestore

### `products/{productId}`

```json
{
  "productCode": "SP001",
  "productName": "Original product name",
  "vietnameseName": "Tên sản phẩm",
  "aliases": ["từ khóa", "tên khác"],
  "productGroup": "chilled",
  "packaging": {
    "type": "basket-bag-pack",
    "bagsPerBasket": 6,
    "packsPerBag": 10,
    "note": "Bảo quản mát"
  },
  "active": true,
  "createdAt": "server timestamp",
  "updatedAt": "server timestamp"
}
```

### `dateRecords/{yyyy-MM-dd_productId}`

```json
{
  "chatDate": "2026-10-21",
  "productId": "sp001",
  "productCode": "SP001",
  "productName": "Original product name",
  "vietnameseName": "Tên sản phẩm",
  "isNewDate": false,
  "saleWorkflow": {
    "status": "pending",
    "priority": "normal",
    "assigneeUid": "firebase uid",
    "dueDate": "2026-10-25"
  },
  "lots": [{
    "lotId": "uuid",
    "productionDate": "2026-09-10",
    "quantity": 12,
    "unit": "thùng",
    "datePercent": 68,
    "lotLabel": "L01"
  }],
  "createdAt": "server timestamp",
  "updatedAt": "server timestamp",
  "createdBy": "firebase uid",
  "updatedBy": "firebase uid"
}
```

## Nhập và xuất dữ liệu

Danh mục nhận `.csv`, `.xlsx`, `.xls`. Dòng đầu hỗ trợ: `Mã sản phẩm`, `Tên sản phẩm`, `Tên tiếng Việt`, `Nhóm hàng`, `Kiểu quy cách`, `Gói/thùng`, `Túi/thùng`, `Gói/túi`, `Túi/rổ`, `Túi/hộp`, `Gói/hộp`, `Ghi chú quy cách`, `Từ khóa`, `Hoạt động`. Chỉ **Mã sản phẩm** là bắt buộc; tên và thông tin quy cách có thể để trống rồi bổ sung sau. Nhóm hàng và quy cách độc lập, mọi nhóm đều dùng được mọi kiểu quy cách. Màn hình xem trước sẽ phân biệt cảnh báo với lỗi và vẫn cho nhập các dòng thiếu dữ liệu không bắt buộc. Mã đã tồn tại được cập nhật; danh mục khác không bị xóa. File cũ không có cột quy cách vẫn nhập được và nhận mặc định **Hàng thường · Chỉ thùng**.

Trong màn hình **Danh mục sản phẩm**, nút **File mẫu** tạo tệp `mau-import-danh-muc-san-pham.xlsx` gồm sheet dữ liệu đúng định dạng, các dòng minh họa và sheet hướng dẫn. Người dùng có thể xóa các dòng mẫu, giữ nguyên hàng tiêu đề rồi điền dữ liệu thật để import.

Danh mục sản phẩm vẫn hỗ trợ xuất Excel để quản trị dữ liệu. Báo cáo cận date trên màn hình chính xuất Excel/Word/PDF theo ngày, bộ lọc và thứ tự đang hiển thị. Mỗi mã là một khối riêng, ghi chú Sale áp dụng cho cả mã; từng dòng NSX giữ số lượng gói và `% date` riêng, không hiển thị mã lô.

File Excel có hai sheet: **Cận date** (gộp ô theo mã, chia theo nhóm hàng, có tổng số lượng từng mã, in A4 ngang) và **Dữ liệu lọc** (mỗi dòng NSX đủ thông tin, không gộp ô, để lọc và sắp xếp). Cột ghi chú lưu ý chỉ có khi admin xuất. Lô chưa quy đổi được ra gói thì ghi theo đơn vị đã nhập, ví dụ `2 rổ + 3 túi`.

Số lượng cận date được chuẩn hóa về **gói**. Khi quy cách có đủ hệ số, form nhập cho phép cộng đồng thời nhiều đơn vị (ví dụ `2 rổ + 3 túi + 2 gói`) và tự lưu tổng số gói; bảng và file xuất chỉ hiển thị số lượng gói.

Mã có quy cách **Chỉ thùng** hoặc **Chỉ hộp** không quy đổi ra gói: số lượng nhập, lưu và hiển thị theo thùng hoặc hộp ở mọi nơi (bảng, tin nhắn gửi Sale, Excel, Word, PDF). Vì **Chỉ thùng** cũng là mặc định của mã chưa khai báo quy cách, form nhập của các mã này vẫn có thêm ô **gói**; mỗi lô chỉ nhập một trong hai đơn vị. Lô cũ đã lưu theo gói vẫn hiện là gói cho đến khi được sửa. Kiểu **Chỉ hộp** chỉ lưu được sau khi deploy Firestore Rules: `firebase deploy --only firestore:rules`.

## Triển khai Vercel

1. Đẩy project lên GitHub/GitLab/Bitbucket và import vào Vercel.
2. Framework preset: **Vite**; Build command: `npm run build`; Output directory: `dist`.
3. Trong **Project Settings → Environment Variables**, khai báo toàn bộ biến `VITE_FIREBASE_*` trong `.env.example` cho Production/Preview.
4. Deploy. `vercel.json` đã cấu hình SPA rewrite và các security header cơ bản.
5. Trong Firebase Authentication → Settings → Authorized domains, thêm domain Vercel (ví dụ `chat-can-date.vercel.app`).

Không đưa `.env.local`, service-account JSON hay Firebase Admin credentials lên Git hoặc Vercel frontend.

## Kiểm thử thủ công quan trọng

Ngoài unit test, dùng Firebase project thử nghiệm riêng để kiểm tra: realtime giữa hai trình duyệt; xung đột khi cùng sửa một bản ghi; refresh vẫn còn dữ liệu; tài khoản ngoài allowlist; lỗi mạng; xóa một ngày không ảnh hưởng danh mục/ngày khác; retention chỉ xóa ngày thứ 6 trở về trước.

Không có dữ liệu mẫu nào tự động ghi vào production. Có thể import một CSV thử nghiệm và xóa thủ công sau khi kiểm tra.
