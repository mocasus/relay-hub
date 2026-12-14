# RelayHub X Cookie Auto-Sync (Chrome / Edge Extension)

Ekstensi lokal super ringan (Manifest V3, tanpa server pihak ketiga) untuk menyinkronkan cookie `x.com` (`auth_token`, `ct0`, `twid`) secara otomatis ke server RelayHub lokal (`http://localhost:3001`).

## Cara Pasang (30 detik)

1. Buka `chrome://extensions` (atau `edge://extensions` di Microsoft Edge).
2. Aktifkan **Developer mode** di pojok kanan atas.
3. Klik **Load unpacked** lalu pilih folder `extensions/x-cookie-sync` di dalam repo `relay-hub`.
4. Pastikan kamu sudah login di `https://x.com`, lalu klik ikon ekstensi → **Sync Cookie X Sekarang**.

Setelah itu, setiap kali X memutar token `ct0` atau `auth_token` di browser, ekstensi akan otomatis menyinkronkannya ke RelayHub di latar belakang.
