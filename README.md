# Lô tô online
## Chạy trên máy bạn (cần Node.js 18+)
    HOST_PASS=matkhaucuaban node server.js
Windows PowerShell: $env:HOST_PASS="matkhaucuaban"; node server.js
- Người chơi: http://localhost:3000
- Quản trò:   http://localhost:3000/?host
## Đưa lên mạng (Render, máy chủ Mỹ)
1. Đẩy thư mục này lên GitHub.
2. Render > New > Web Service, chọn repo, Region: Oregon hoặc Ohio.
3. Start command: npm start. Thêm biến môi trường HOST_PASS.
Điểm số lưu trong bộ nhớ: máy chủ khởi động lại (gói miễn phí sẽ ngủ khi không ai vào) là mất.
