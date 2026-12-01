# Nextera

Tiện ích trình duyệt Chrome/Edge chuẩn Manifest V3 hỗ trợ điều khiển và hoàn thành tác vụ học tập trên Coursera trực tiếp trong trình duyệt thông qua popup và service worker, tận dụng phiên đăng nhập sẵn có. Không cần Python, máy chủ trung gian hay bước build.

Phiên bản hiện tại: **1.4.2**. Đây là dự án độc lập, không liên kết chính thức với Coursera.

## Chức năng

| Thao tác | Phạm vi xử lý | Yêu cầu AI |
| --- | --- | --- |
| **Skip video** | Video bài giảng (`lecture`) và bài đọc/slide (`supplement`), tự chờ và xử lý tiếp các mục khóa ngắn hạn khi Coursera mở khóa | Không |
| **Làm bài tập** | Quiz tự luận/trắc nghiệm (`ungradedAssignment`, `staffGraded`, mục tiêu 80%), thảo luận (`discussionPrompt` gửi `"me"` không cần AI) và bài tập đồng đẳng (`phasedPeer`/`gradedPeer`/`closedPeer`/`peer`: tự nộp bài + chấm bạn học); tự rà soát lại 1 lần cuối chống bỏ sót bài mở khóa trễ hoặc lỗi tạm thời | Gemini, Groq, Cerebras, OpenRouter hoặc Perplexity (chỉ dùng cho quiz và bài đồng đẳng dạng văn bản) |
| **Làm 10 điểm (bài chấm điểm)** | Quét toàn bộ bài kiểm tra chấm điểm (`staffGraded`) đang mở, bao gồm cả các bài đã qua dưới 100%, bỏ qua bài đã 100%, làm lại tới khi đạt 100% hoặc hết lượt Coursera cho phép và rà soát lại 1 lần cuối | Gemini, Groq, Cerebras, OpenRouter hoặc Perplexity |
| **Nén token phụ đề & khóa đáp án** | Chỉ lấy phụ đề video và bài đọc trong đúng module chứa bài tập (lưu tạm RAM trong phiên chạy), nén token 3 lớp (lọc khẩu ngữ/thẻ âm thanh, trích câu theo IDF từng câu hỏi, co hẹp ngữ cảnh ở lượt làm lại); khóa cứng câu `CORRECT` và giải mã `CHECKBOX` giữa các lượt | Dùng chung cấu hình AI |
| **Theo dõi tiến độ & mục còn thiếu** | Cập nhật thanh tiến trình ngay sau mỗi mục hoàn tất và hiển thị danh sách mục còn thiếu kèm tên mục, tên module, loại mục và trạng thái khóa | Không |
| **Kiểm tra & tự cập nhật** | Tự kiểm tra bản mới từ GitHub (không cần cấp thêm quyền mạng), hiển thị phiên bản + thông tin bản cập nhật, hỏi xác nhận và tự tải/cập nhật khi người dùng đồng ý (kèm nút mở thẳng `chrome://extensions/?id=<ID>`) | Không |
| **Dừng tác vụ** | Ngăn các bước tiếp theo của tác vụ đang chạy | Không |

Popup tự nhận khóa học từ URL dạng `https://www.coursera.org/learn/<slug>/...`. Khi mở nhiều tab Coursera, có thể chọn lại tại **Tùy chọn → Tab Coursera**. API key được lưu riêng cho từng nhà cung cấp trên trình duyệt khi bấm **Lưu API key**.

**Skip video** gửi sự kiện và dữ liệu tiến độ trực tiếp qua API của Coursera mà không cần phát toàn bộ video. **Làm bài tập** và **Làm 10 điểm** trực tiếp lưu bản nháp và nộp bài lên Coursera.

## Yêu cầu môi trường

- Chrome hoặc Edge hỗ trợ Manifest V3 (khai báo tối thiểu Chrome **120**).
- Tài khoản Coursera đã đăng nhập trong cùng hồ sơ trình duyệt và có quyền truy cập khóa học.
- Giữ tab `https://www.coursera.org` đã chọn mở trong suốt thời gian chạy.
- Để làm bài bằng AI: API key, model khả dụng và hạn mức tại Gemini, Groq, Cerebras, OpenRouter hoặc Perplexity.
- Để chạy bộ kiểm thử mã nguồn: Node.js **24** và npm. Người dùng cuối không cần cài Node.js.

## Cài đặt

### Lấy mã nguồn

```bash
git clone https://github.com/Quyen0305/nextera-extension.git
cd nextera-extension
```

Hoặc chọn **Code → Download ZIP** trên GitHub rồi giải nén vào một thư mục cố định.

### Nạp tiện ích

1. Mở `chrome://extensions` hoặc `edge://extensions`.
2. Bật **Developer mode / Chế độ nhà phát triển**.
3. Chọn **Load unpacked / Tải tiện ích đã giải nén**.
4. Chọn thư mục chứa trực tiếp [manifest.json](manifest.json).
5. Ghim **Nextera** lên thanh công cụ nếu cần.

Không cần chạy `npm install` hoặc bước build. Giữ nguyên thư mục nguồn sau khi cài.

### Cập nhật

Nextera tự kiểm tra phiên bản mới từ `https://github.com/Quyen0305/nextera-extension` mỗi 6 giờ và ngay khi bấm **Kiểm tra cập nhật** trong **Tùy chọn**. Khi có bản mới, biểu tượng tiện ích hiện dấu `!` và popup hiện khung xác nhận gồm số phiên bản mới, ngày phát hành, mô tả thay đổi (từ GitHub Release hoặc commit mới nhất trên nhánh `main`) cùng hai nút **Cho phép cập nhật** và **Để sau**.

- **Tự tải và tự nạp lại ngay trong popup (Windows, bản Load unpacked):** bấm đúp [setup-autoupdate.bat](setup-autoupdate.bat) **1 lần duy nhất** (không cần quyền Admin) để đăng ký cầu nối Native Messaging (`com.nextera.updater`) cho Chrome và Edge. Từ đó về sau, mỗi khi bấm **Cho phép cập nhật**, Nextera tự tải gói mới, xác thực `manifest.json`, chép đè tệp (giữ nguyên API key đã lưu trong trình duyệt) và tự `chrome.runtime.reload()`. Gỡ cầu nối bất cứ lúc nào bằng `powershell -File setup-autoupdate.ps1 -Uninstall`.
- **Cập nhật thủ công:** chạy [update.bat](update.bat) trong thư mục tiện ích hoặc bấm **Tải ZIP thủ công**, sau đó bấm **Reload / Tải lại** trong `chrome://extensions`.
- **Nếu cài qua Chrome Web Store / Edge Add-ons:** trình duyệt tự cập nhật ngầm và service worker tự nạp lại ngay khi không có tác vụ nào đang chạy (`chrome.runtime.onUpdateAvailable`).

## Sử dụng

1. Đăng nhập Coursera và mở trang khóa học.
2. Bấm biểu tượng **Nextera** trên thanh công cụ; popup tự nhận URL và tải tiến độ khóa học.
3. Nếu đổi khóa học hoặc chuyển tab, bấm **Tải** để cập nhật danh sách mục.
4. Chọn **Skip video**, **Làm bài tập** hoặc **Làm 10 điểm (bài chấm điểm)**. Mỗi thời điểm chỉ chạy một tác vụ.
5. Có thể đóng popup trong khi chạy; tác vụ tiếp tục trong service worker. Mở lại popup để xem tiến độ, nhật ký hoặc bấm **Dừng tác vụ**.

Bộ đếm **Đã hoàn tất** lấy trực tiếp từ dữ liệu tiến độ của Coursera trên toàn bộ nội dung khóa học. Nhật ký **đã gửi yêu cầu** xác nhận yêu cầu đã xử lý xong ở tầng API; với bài tập đồng đẳng, mục chỉ chuyển sang hoàn tất sau khi nhận đủ điểm chấm từ học viên khác.

Dừng tác vụ không hoàn tác các yêu cầu đã gửi trước đó. Sau khi dừng, bấm **Tải** để đọc lại trạng thái thực tế.

## Cấu hình AI

Mở **Tùy chọn**, chọn nhà cung cấp và model, bấm **Cho phép kết nối AI**, nhập API key rồi bấm **Lưu API key** nếu muốn dùng lại ở các lần mở popup sau.

| Nhà cung cấp | Model mặc định | Endpoint | Ghi chú hạn mức |
| --- | --- | --- | --- |
| Gemini | `gemini-3.1-flash-lite` | `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | Miễn phí qua Google AI Studio, ngữ cảnh lớn |
| Groq | `openai/gpt-oss-120b` | `https://api.groq.com/openai/v1/chat/completions` | Gói miễn phí: 30 RPM, 1.000 RPD, 8K TPM, 200K TPD (model khác: `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`) |
| Cerebras | `qwen-3.8-27b` | `https://api.cerebras.ai/v1/chat/completions` | Free Trial: tới 300 RPM, 150K uncached TPM, không giới hạn token/ngày trên `qwen-3.8-27b` (model khác: `gpt-oss-120b`) |
| OpenRouter | `openrouter/free` | `https://openrouter.ai/api/v1/chat/completions` | Router model `:free`: 20 RPM, 50 RPD không cần nạp (1.000 RPD khi có ≥10 credits) |
| Perplexity | `sonar-pro` | `https://api.perplexity.ai/v1/sonar` | Trả phí theo mức dùng (Sonar API) |

Tên model có thể tự chỉnh sửa. Lưu key không gọi API kiểm tra trước; lỗi xác thực hoặc hạn mức sẽ hiển thị khi chạy bài tập.

### Lượt nộp bài

**Lượt / bài** cho phép chọn **1**, **2**, **3** (mặc định), **5** hoặc **10**. Khi điểm dưới mục tiêu (**80%** với **Làm bài tập**, **100%** với **Làm 10 điểm**), Nextera dùng phản hồi chấm điểm (`AssignmentFeedback`) để giữ lại các câu đã đúng và sửa các câu sai ở lượt kế tiếp. Chế độ **Làm 10 điểm** chạy tối đa 10 lượt mỗi bài hoặc dừng sớm khi Coursera hết lượt/bật thời gian chờ (và tự chuyển tiếp sang các bài chấm điểm còn lại).

### Dạng câu hỏi và bài tập hỗ trợ

- **Quiz / bài kiểm tra:** `MULTIPLE_CHOICE`, `CHECKBOX`, `CHECKBOX_REFLECT`, `TEXT_REFLECT`, `TEXT_EXACT_MATCH`, `NUMERIC`.
- **Thảo luận:** `discussionPrompt` (gửi `"me"`, không gọi AI).
- **Bài tập đồng đẳng:** `phasedPeer`, `gradedPeer`, `closedPeer`, `peer` — hỗ trợ nộp `plainText`, `richText`, `offPlatform`, `fileUpload`/`url` không bắt buộc (hoặc giữ nguyên bản nháp đã tải sẵn nếu bắt buộc) và chấm bạn học với tiêu chí `yesNo`, `options`, `singleLineInput`, `multiLineInput` ở cả chế độ ẩn danh (`limit=1`) lẫn công khai.

Đáp án AI luôn được kiểm tra hợp lệ trước khi lưu; tiện ích không tự nộp đáp án trống cho các dạng câu hỏi chưa hỗ trợ.

## Kiến trúc

```text
Popup (runner.html / runner.js)
    | chrome.runtime.sendMessage: state, load, start, stop, checkUpdate, applyUpdate
    v
Service worker (background.js)
    | JobController
    +-- transport.js -- script trong tab Coursera -- Coursera REST / GraphQL
    +-- assessment.js + study.js -- llm.js --------- Gemini / Perplexity
    +-- peer.js ------------------------------------ Coursera Peer Review APIs
    +-- updater.js -- native-host.bat/ps1 ---------- GitHub Releases / Contents API
    +-- chrome.storage.session --------------------- trạng thái tác vụ
```

- **Popup** hiển thị tiến độ, cấu hình, thông báo cập nhật và gửi lệnh; không giữ vòng đời tác vụ.
- **Service worker** điều phối tác vụ, chống chạy trùng, duy trì keep-alive mỗi 20 giây khi chạy và xử lý kiểm tra/áp dụng cập nhật.
- **Transport** thực thi yêu cầu cùng nguồn trong tab Coursera với `credentials: include` và cookie CSRF; không xuất cookie ra ngoài.
- **Study loader** tải và cache phụ đề video (`subtitlesTxt`/`subtitlesVtt`) cùng nội dung bài đọc (`onDemandSupplements.v1`) theo từng module, chọn đoạn liên quan nhất tới câu hỏi để gửi kèm cho AI.

### Cấu trúc mã nguồn

| File / thư mục | Trách nhiệm |
| --- | --- |
| [manifest.json](manifest.json) | Metadata, quyền, popup, service worker và CSP |
| [runner.html](runner.html), [runner.js](runner.js), [style.css](style.css) | Giao diện popup, cấu hình và hộp thoại xác nhận cập nhật |
| [background.js](background.js) | Nhận lệnh, quản lý trạng thái, badge và vòng đời service worker |
| [job.js](job.js) | Điều phối tải khóa học, chạy tác vụ và dừng tác vụ |
| [core.js](core.js) | Chuẩn hóa slug, lọc tiến độ, xác thực đáp án và tác vụ video/reading |
| [transport.js](transport.js) | Giao tiếp REST/GraphQL/text với tab Coursera |
| [assessment.js](assessment.js) | Đọc câu hỏi, khóa câu đúng, giải mã câu nhiều lựa chọn, nộp bài và thảo luận |
| [study.js](study.js) | Đọc phụ đề video và bài đọc cùng module làm ngữ cảnh AI |
| [peer.js](peer.js) | Nộp bài tập đồng đẳng và đánh giá bạn học |
| [updater.js](updater.js), [update.ps1](update.ps1), [update.bat](update.bat) | Kiểm tra phiên bản/changelog từ GitHub và cập nhật gói |
| [native-host.ps1](native-host.ps1), [native-host.bat](native-host.bat), [setup-autoupdate.ps1](setup-autoupdate.ps1), [setup-autoupdate.bat](setup-autoupdate.bat) | Cầu nối Chrome/Edge Native Messaging cho cập nhật ngay trong popup |
| [llm.js](llm.js) | Client Gemini và Perplexity |
| [queries.js](queries.js), [materials.js](materials.js) | Truy vấn GraphQL và tham số nội dung khóa học |
| [tests/](tests/) | Bộ kiểm thử tự động bằng `node:test` |

## Quyền và lưu trữ dữ liệu

### Quyền trình duyệt

| Quyền | Mục đích |
| --- | --- |
| `storage` | Lưu cấu hình, API key do người dùng chọn lưu, trạng thái tác vụ và thông tin kiểm tra cập nhật |
| `scripting` | Thực thi yêu cầu API trong tab Coursera đang mở |
| `cookies` | Đọc cookie CSRF của Coursera |
| `nativeMessaging` | Kết nối trình cập nhật cục bộ `com.nextera.updater` khi người dùng bấm **Cho phép cập nhật** |
| `https://www.coursera.org/*` | Truy cập tab và API Coursera |
| `https://generativelanguage.googleapis.com/*` | Quyền tùy chọn cho Gemini |
| `https://api.groq.com/*` | Quyền tùy chọn cho Groq |
| `https://api.cerebras.ai/*` | Quyền tùy chọn cho Cerebras |
| `https://openrouter.ai/*` | Quyền tùy chọn cho OpenRouter |
| `https://api.perplexity.ai/*` | Quyền tùy chọn cho Perplexity |

### Nơi lưu dữ liệu

| Vị trí | Nội dung | Thời gian lưu |
| --- | --- | --- |
| `chrome.storage.local`: `popupPrefs` | Nhà cung cấp, model và số lượt nộp | Qua các phiên trình duyệt |
| `chrome.storage.local`: `apiKey_<provider>` | API key lưu riêng theo từng nhà cung cấp (`gemini`, `groq`, `cerebras`, `openrouter`, `perplexity`) | Đến khi xóa key hoặc dữ liệu tiện ích |
| `chrome.storage.local`: `updateInfo` | Kết quả kiểm tra phiên bản gần nhất từ GitHub | Qua các phiên trình duyệt (làm mới mỗi 6 giờ) |
| `chrome.storage.session`: `jobState` | ID người dùng/khóa học, snapshot nội dung, tiến độ và tối đa 100 dòng nhật ký | Bộ nhớ phiên trình duyệt |

`storage.local` được đặt ở mức `TRUSTED_CONTEXTS`. Key không đồng bộ lên tài khoản trình duyệt, không ghi vào nhật ký và không nằm trong repository. Tiện ích không có telemetry hay máy chủ thu thập dữ liệu riêng.

## Phát triển và kiểm thử

Mã nguồn dùng ES modules thuần, không phụ thuộc gói npm ngoài và không cần bundler.

```bash
npm test
```

Lệnh trên chạy `node --test tests/*.test.js` (hiện gồm **67 ca kiểm thử** cho lọc nội dung, xác thực đáp án, chế độ 10 điểm, câu nhiều lựa chọn, đọc phụ đề/bài đọc, bài tập đồng đẳng, các nhà cung cấp AI, lỗi mạng/timeout và giao thức Native Messaging).

## Xử lý sự cố

| Hiện tượng | Cách kiểm tra |
| --- | --- |
| Không nhận khóa học | Mở URL `/learn/<slug>/...`, kiểm tra tab trong **Tùy chọn** rồi bấm **Tải** |
| Báo `Lệnh không hợp lệ.` sau khi sửa mã | Vào `chrome://extensions` bấm **Reload** để service worker nạp bản mới |
| Coursera HTTP 401/403 | Kiểm tra phiên đăng nhập/xác minh trên tab Coursera rồi bấm **Tải** lại |
| Coursera HTTP 429 | Chờ hết giới hạn tần suất rồi chạy lại |
| AI HTTP 401/403/404/429 | Kiểm tra API key, tên model, quyền kết nối AI và hạn mức tài khoản |
| Chưa tự cập nhật trong popup | Chạy [setup-autoupdate.bat](setup-autoupdate.bat) 1 lần (không cần Admin) hoặc dùng [update.bat](update.bat) |
| Tác vụ bị gián đoạn | Giữ tab Coursera mở, bấm **Tải** để đọc lại tiến độ rồi chạy tiếp |

Yêu cầu Coursera mặc định có timeout 30 giây (60 giây riêng cho các yêu cầu bài tập đồng đẳng); yêu cầu AI có timeout 120 giây. Phiên bản tiện ích được quản lý tại [manifest.json](manifest.json) và [package.json](package.json).
