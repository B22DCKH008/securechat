# Security checklist (SC7, KF12, INF3) — điền kết quả + bằng chứng

| # | Kiểm tra | Cách | Kết quả | Bằng chứng |
|---|---|---|---|---|
| 1 | Không có plaintext trong `messages`, `outbox` | `scripts/scan-plaintext.sh MARKER` | ☑ 2026-11-28 | scan sau E2E Signal: 0 hit; đối chứng không mã hóa bị phát hiện |
| 2 | Không có plaintext trong Kafka topics | như trên | ☑ 2026-11-28 | như trên, `chat.messages` và `chat.receipts`; retry/DLQ rỗng |
| 3 | Không có plaintext trong Redis | như trên | ☐ chưa đủ | Redis không có key lúc quét |
| 4 | Logs không chứa ciphertext/token/plaintext | như trên + review `logger` | ☑ một phần | log không có marker; chưa rà token trong log proxy |
| 5 | Network payload chỉ có ciphertext | DevTools/HAR | ☑ một phần | smoke Chrome quét request và frame WS gửi đi; chưa chụp HAR/pcap chiều về |
| 6 | Private key không rời client | review code `frontend/src/crypto` | ☑ | test bundle không chứa khóa riêng; xem `signalProvider.ts` |
| 7 | Non-member không đọc/gửi được | integration test | ☑ | integration test |
| 8 | AI không gọi dịch vụ ngoài | DevTools network khi AI ON | ☐ | |
| 9 | Kafka retention ngắn đã cấu hình | `make kafka-topics` | ☐ | |
| 10 | `AUTH_DEV_LOGIN_ENABLED=false` khi demo "production" | `.env` | ☐ | |
