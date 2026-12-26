# Chuyển đổi đăng nhập GVCN theo tên lớp

- Tên đăng nhập là tên lớp đang hoạt động trong năm học hiện hành (không phân biệt chữ hoa/thường).
- Quản trị đăng nhập bằng tài khoản quản trị đã được xác thực trên máy chủ. Vào **Quản lý tài khoản và phân quyền → Cấp mật khẩu mặc định toàn trường**, nhập một mật khẩu chung tối thiểu 10 ký tự. Chức năng cấp hàng loạt chỉ cấp cho tài khoản chưa được cấp, không đặt lại mật khẩu riêng đã có.
- Sau khi nhận mật khẩu chung, GVCN đăng nhập bằng tên lớp, buộc phải đặt mật khẩu riêng khác mật khẩu khởi tạo. Trình duyệt hỗ trợ lưu mật khẩu bằng trình quản lý mật khẩu (người dùng chọn lưu); ứng dụng không lưu mật khẩu trong localStorage/sessionStorage.
- Chức năng cấp/đặt lại từng GVCN áp dụng lại yêu cầu đổi mật khẩu lần đầu. Không công khai mật khẩu chung trên website hoặc nhóm có người ngoài; cấp ở thời điểm giáo viên có thể đổi ngay.
- Trong giai đoạn chuyển đổi, lớp chưa được cấp vẫn chọn lớp tạm thời; lớp đã được cấp thực tế không thể mở phiên chọn lớp qua API. Các phiên cũ bị vô hiệu khi cấp/đặt lại mật khẩu. Lớp chưa có phân công hồ sơ phù hợp phải được quản trị xử lý trước khi cấp.
- GVCN dùng phiên được xác thực và lớp máy chủ trả về khi gửi báo cáo sĩ số và báo ăn. Các tài khoản BGH hiện có được giữ nguyên.

## Kiểm tra trước khi áp dụng trên dữ liệu thật
1. Giữ nguyên cấu hình Vercel/Supabase hiện có, xác nhận API staff-chat hoạt động và tài khoản quản trị có quyền cấp tài khoản qua máy chủ.
2. Xác nhận danh sách lớp, hồ sơ GVCN và năm học hiện hành khớp, không trùng tên lớp.
3. Dùng một lớp thử trước khi cấp hàng loạt. Kiểm tra sai mật khẩu, lần đầu bắt buộc đổi, đăng nhập lại bằng mật khẩu mới, không đăng nhập chọn lớp đối với lớp đã cấp.
4. Không thử gửi báo cáo giả trong cơ sở dữ liệu thật. Kiểm thử dữ liệu mẫu cục bộ.

## Phạm vi bảo mật
Mật khẩu được lưu bởi Supabase Auth; cookie phiên HttpOnly, xác thực phía API và có thời hạn. Bản này không thay quyền RLS của các bảng dữ liệu cũ hoặc thay cách đăng nhập BGH. Cần một đợt chuyển đổi RLS và xác thực cho toàn bộ quyền đọc/ghi Supabase (bao gồm các ứng dụng cũ) để khóa dữ liệu ở cấp cơ sở dữ liệu; không tự thay chính sách trên hệ thống đang vận hành khi chưa kiểm tra toàn bộ luồng quản trị và sao lưu. Không coi việc khóa màn hình đăng nhập là thay thế cho RLS.
