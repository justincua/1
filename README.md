# Railway EA Mobile Dashboard

## Có gì trong bộ này
- `server.js`: backend Railway nhận heartbeat từ EA, lưu JSON, hàng đợi lệnh admin.
- `public/index.html`: giao diện mobile-first.
- `public/app.js`: realtime dashboard + gửi lệnh admin.
- `public/style.css`: giao diện tối ưu mobile.
- `data/state.json`: trạng thái tổng.
- `data/bots/*.json`: file hiện tại của từng bot.
- `data/daily/TENBOT_16042026.json`: file ngày tự tạo để giữ dữ liệu theo bot/ngày.

## Biến môi trường Railway
- `ADMIN_PIN=07072000`
- `EA_TOKEN=cua`
- `DATA_DIR=/app/data`

## Rất quan trọng
Muốn **không mất file JSON khi Railway redeploy/restart**, hãy gắn **Railway Volume** vào thư mục:
- Mount path: `/app/data`

Nếu không gắn Volume thì file local vẫn có thể mất khi container đổi phiên.

## Cách chạy local
```bash
npm install
npm start
```

## Endpoint cho EA
### Heartbeat
```text
GET /ea/heartbeat?...&ea_token=cua
```

### Poll lệnh
```text
GET /ea/next?id=ACCOUNT&bot=BOTNAME&symbol=SYMBOL&ea_token=cua
```

### Ack lệnh
```text
GET /ea/ack?id=ACCOUNT&bot=BOTNAME&symbol=SYMBOL&nonce=...&result=...&ea_token=cua
```

## Lệnh admin hỗ trợ
- `resume`
- `pause`
- `close_buy`
- `close_sell`
- `close_loss`
- `close_all`

## Gắn vào EA
Trong EA của bạn hiện đã dùng đúng kiểu bridge này:
- `/ea/heartbeat`
- `/ea/next`
- `/ea/ack`
- có gửi `ea_token`, `bot`, `symbol`, `id`, `status`, `action`, `hedge`, `sigm5`, `sigm1`, `sigall`...

Chỉ cần sửa:
- `BridgeURL = https://ten-app-railway-cua-ban.up.railway.app`
- `BridgeEaToken = cua`
