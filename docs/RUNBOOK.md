# QUIZGEN serverini yuritish

Bu yerda serverni tayyorlash, yangi versiya chiqarish, orqaga qaytish, zaxiradan tiklash va disk to'lganda nima qilish yozilgan. Buyruqlar serverda, SSH orqali bajariladi (birinchi bo'limda alohida aytilganlaridan tashqari).

| Nima | Qayerda |
|---|---|
| Sozlamalar va maxfiy kalitlar | `/etc/quizgen/.env` |
| Baza, rasmlar, cheklar, zaxiralar | `/var/lib/quizgen` (`quizgen.db`, `media/`, `proofs/`, `backups/`) |
| Versiyalar | `/opt/quizgen/releases`, ishlab turgani `/opt/quizgen/current` |
| Sayt loglari | `sudo journalctl -u quizgen` |
| nginx loglari | `/var/log/nginx/` |

## 1. Serverni birinchi marta tayyorlash

Kerak: Ubuntu 24.04 server (1 vCPU, 1 GB RAM), domen va unga SSH kalit bilan kirish.

1. Domenning DNS A yozuvini server IP manziliga qarating. `www` yozuvi ham shu serverga qaragan bo'lsa, skript uni sertifikatga qo'shadi va asosiy manzilga yo'naltiradi. Keyin qo'shsangiz, `setup.sh` ni qayta ishga tushiring.
2. **O'z kompyuteringizda**, loyiha papkasida fayllarni serverga ko'chiring:
   ```
   ssh root@SERVER_IP mkdir -p quizgen-setup
   scp -r deploy .env.example root@SERVER_IP:quizgen-setup/
   ```
3. **Serverda** skriptni ishga tushiring:
   ```
   sudo bash quizgen-setup/deploy/setup.sh DOMEN POCHTA
   ```
   U Node 22, nginx, HTTPS sertifikat, himoya devori, fail2ban, 2 GB swap va tungi zaxirani sozlaydi. JWT va webhook kalitlarini o'zi yaratadi. Xato chiqsa, sababini tuzatib, qayta ishga tushiring: bor narsaga tegmaydi.
4. Sozlamalarni to'ldiring: `sudo nano /etc/quizgen/.env`. Kamida `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `ADMIN_TELEGRAM_IDS`, `GEMINI_API_KEY`, `BACKUP_CHAT_ID`. Har birining izohi faylning o'zida.

**Zaxira kanali.** Telegram'da yopiq kanal oching, botni unga admin qiling. Kanalni kompyuterda https://web.telegram.org/a/ orqali oching: manzil oxiridagi `-100` bilan boshlanadigan raqam `BACKUP_CHAT_ID` bo'ladi. Kanalda sizdan boshqa odam bo'lmasin: zaxirada hamma foydalanuvchi va to'lov ma'lumoti bor.

**BotFather.** Telegram'da @BotFather ga yozib, bot uchun bir marta qilinadi:

| Buyruq | Nima uchun |
|---|---|
| `/setinline` | "Guruhga yuborish" va inline qidiruv. Yoqilmasa, tugma oddiy havola yuboradi |
| Bot Settings, Configure Mini App | Guruhdagi "Testni yechish" tugmasi ilovani ochadi. Manzil: `https://DOMEN` |
| `/setdomain` | Saytdagi Telegram orqali kirish. Qiymat: `DOMEN` |
| `/setjoingroups` | Guruh xonasi. `Enable` turishi kerak, aks holda botni guruhga qo'shib bo'lmaydi |

Buyruqlar ro'yxati va "Ochish" menyu tugmasini server o'zi qo'yadi. Yuqoridagilardan biri o'zgargach, `sudo systemctl restart quizgen`. Yetishmayotgani bo'lsa, logda `[DIQQAT]` bilan yoziladi.

**Kartaga o'tkazish.** Admin panel, "To'lov" bo'limi: raqam, karta egasi, bank. Serverni qayta yoqish kerak emas, saqlangan zahoti saytda, botda va Mini App'da shu karta chiqadi. Karta o'zgarsa, `ADMIN_TELEGRAM_IDS` dagi hamma odamga bot xabar beradi: o'zgartirishni siz qilmagan bo'lsangiz, darhol panelga kirib kartani o'chiring. `.env` dagi `MANUAL_PAYMENT_*` faqat zaxira, panelda karta saqlangach ishlatilmaydi.

**Chekni tasdiqlash.** Xaridor chekni saytda yuklaydi yoki botga rasm qilib yuboradi. Adminlarga bot orqali keladi. Tasdiqlash botdagi tugma bilan yoki admin panel, "Buyurtmalar" bo'limida. Avval bank ilovasida pul tushganini ko'ring: chek rasmini yasash oson. Bir xil rasm ikkinchi marta kelsa, "Takror chek" belgisi chiqadi. Adashib rad etilgan buyurtma "Ko'rikka qaytarish" bilan ochiladi. Kartaga pul qaytarish: avval pulni bank ilovangizdan o'tkazing, keyin "Pulni qaytarish" ni bosing, tarif yopiladi.

**Telegram Stars.** Standart holatda o'chiq. Yoqish va narxlar: admin panel, "To'lov" bo'limi. Narxi bo'sh tarifda tugma ko'rinmaydi. Pulni qaytarish: admin panelda buyurtmani ochib "Pulni qaytarish" yoki botga admin hisobidan `/refund BUYURTMA_RAQAMI`, tarif ham yopiladi. Foydalanuvchining `/paysupport` xabarlari `ADMIN_TELEGRAM_IDS` dagi odamlarga keladi.

### GitHub'ni ulash

1. **O'z kompyuteringizda** alohida kalit yarating: `ssh-keygen -t ed25519 -f quizgen-deploy -N ""`.
2. `quizgen-deploy.pub` ichidagi qatorni serverdagi `/home/deploy/.ssh/authorized_keys` fayliga qo'shing, boshiga `restrict ` so'zini yozing:
   ```
   restrict ssh-ed25519 AAAA... quizgen-deploy
   ```
3. GitHub'da repozitoriy, Settings, Secrets and variables, Actions bo'limiga kiriting:

   | Nom | Qiymat |
   |---|---|
   | `SSH_HOST` | server IP manzili |
   | `SSH_KEY` | `quizgen-deploy` faylining to'liq matni |
   | `SSH_KNOWN_HOSTS` | `ssh-keyscan -t ed25519 SERVER_IP` chiqargan qator (port 22 bo'lmasa, `-p PORT` qo'shing) |
   | `SSH_PORT` | faqat SSH porti 22 bo'lmasa |

4. `quizgen-deploy` faylini kompyuteringizdan o'chiring.

## 2. Yangi versiya chiqarish

`main` ga push qilinsa, o'zi boshlanadi. Qo'lda: GitHub, Actions, **Serverga chiqarish**, Run workflow, `main`.

Avval lint, build va testlar yuradi. Keyin server bazaning zaxirasini oladi, yangi versiyani yoqadi va `/api/health` ni tekshiradi. 40 soniyada javob bo'lmasa, oldingi versiya o'zi qaytadi va GitHub'da xato ko'rinadi. Almashish paytida sayt bir necha soniya "Server yangilanmoqda" deb javob beradi.

`.env` o'zgargan bo'lsa, qayta yoqing: `sudo systemctl restart quizgen`.

`deploy/` papkasidagi fayl o'zgargan bo'lsa yoki `MAX_UPLOAD_MB` almashtirilsa, 1-bo'limdagi 2 va 3-qadamni takrorlang (`setup.sh` ga domen yozish shart emas).

### GitHub ishlamasa

O'z kompyuteringizda, Git Bash'da:

```
npm ci && npm run build && npm run size
tar -czf qolda-1.tar.gz dist package.json package-lock.json
scp qolda-1.tar.gz root@SERVER_IP:/opt/quizgen/incoming/
ssh root@SERVER_IP "chown deploy: /opt/quizgen/incoming/qolda-1.tar.gz && quizgen-release deploy qolda-1"
```

## 3. Oldingi versiyaga qaytish

```
sudo quizgen-release list        # qaysi versiyalar bor
sudo quizgen-release rollback    # oldingisiga
sudo quizgen-release rollback NOM
```

Baza orqaga qaytarilmaydi va bunga hojat yo'q: yangi versiya bazaga faqat ustun va jadval qo'shadi, eski kod ular bilan ishlayveradi. Serverda ishlab turgani, oldingisi va eng yangi uchta versiya saqlanadi.

v6/F7 dan **oldingi** versiyaga qaytilsa, saytdagi hamma odam bir marta qayta kirishi kerak bo'ladi: eski versiya kirish kalitini brauzer xotirasidan qidiradi, yangisi esa uni u yerda saqlamaydi. Mini App'ga ta'siri yo'q.

## 4. Zaxira

Har kecha 03:30 da (Toshkent) bazadan nusxa olinadi, siqiladi, tekshiriladi va kanalga yuboriladi. Serverda 14 kunlik nusxa turadi. Muammo bo'lsa, `ADMIN_TELEGRAM_IDS` dagi odamlarga bot yozadi.

```
sudo systemctl start quizgen-backup              # hozir zaxira olish
sudo journalctl -u quizgen-backup -n 20          # natijasi
systemctl list-timers quizgen-backup.timer       # keyingisi qachon
```

Savollardagi rasmlar (`/var/lib/quizgen/media`) va to'lov cheklari (`/var/lib/quizgen/proofs`) haftada bir marta, shu ishning ichida ketadi: faqat hali yuborilmagan fayllar, `quizgen_files_SANA_01.tar` ko'rinishidagi arxivlarda. Arxiv serverda qolmaydi, shuning uchun kanaldagi xabarlarni o'chirmang. Birinchi marta ko'p bo'lsa, bir necha kechaga bo'linadi.

- Navbatdagi kechada albatta ketsin desangiz: `sudo rm /var/lib/quizgen/backups/yuborilgan-fayllar.vaqti`
- Hammasini qaytadan yuborish: `sudo rm /var/lib/quizgen/backups/yuborilgan-fayllar.*`

Server butunlay yo'qolsa, oxirgi arxivdan keyingi (ko'pi bilan bir haftalik) rasm va cheklar tiklanmaydi. Buni ham yopish uchun hosting panelida serverning haftalik nusxasini (snapshot) yoqing. `BACKUP_CHAT_ID` bo'lmasa, rasm va cheklar hech qayerga yuborilmaydi.

### Zaxiradan tiklash

Tiklangandan keyin zaxiradan so'ng yozilgan hamma narsa (yangi testlar, natijalar, to'lovlar) yo'qoladi. Avval haqiqatan kerakligiga ishonch hosil qiling.

Hamma buyruq root nomidan: avval `sudo -i`.

1. Nusxani tanlang: `ls -lh /var/lib/quizgen/backups/`. Server yangi bo'lsa, faylni Telegram kanalidan yuklab, serverdagi `/root` ga ko'chiring. Bo'laklab kelgan bo'lsa (`.01`, `.02`), birlashtiring: `cat NOM.db.gz.* > NOM.db.gz`.
2. Tiklang (`NUSXA` o'rniga fayl yo'li):
   ```
   systemctl stop quizgen
   gunzip -c NUSXA > /root/tiklash.db
   mkdir -p /var/lib/quizgen/eski
   mv /var/lib/quizgen/quizgen.db* /var/lib/quizgen/eski/
   install -o quizgen -g quizgen -m 640 /root/tiklash.db /var/lib/quizgen/quizgen.db
   systemctl start quizgen
   sleep 5; curl -s http://127.0.0.1:3000/api/health
   ```
3. Javobda `"ok":true` bo'lsin.
4. Server yangi bo'lsa, rasm va cheklarni ham tiklang. Kanaldagi hamma `quizgen_files_*.tar` faylni `/root/fayllar` ga ko'chiring, keyin:
   ```
   for f in /root/fayllar/quizgen_files_*.tar; do tar -xf "$f" -C /var/lib/quizgen; done
   chown -R quizgen:quizgen /var/lib/quizgen/media /var/lib/quizgen/proofs
   ```
   Eski serverning o'zida tiklayotgan bo'lsangiz, bu kerak emas: fayllar joyida.
5. Saytga kirib, testlar, rasmli savol va obunalarni ko'ring. Rasmi tiklanmagan savolda "Savol rasmi ochilmadi" chiqadi: test egasi muharrirda rasmni qayta qo'shadi.
6. Hammasi joyida bo'lsa, `/root/tiklash.db` ni o'chiring. `eski` papkasini bir hafta saqlang.

Yilda bir necha marta tiklashni boshqa kompyuterda sinab ko'ring: sinalmagan zaxiraga ishonib bo'lmaydi.

## 5. Disk to'lganda

Belgisi: bot "joy qoldi" deb yozadi, fayl yuklash yoki saqlash xato beradi, logda `SQLITE_FULL` yoki `ENOSPC` chiqadi.

```
df -h /                                                            # qancha joy qoldi
sudo du -xh / --max-depth=3 2>/dev/null | sort -rh | head -20      # nima egallagan
```

Xavfsiz tozalash, shu tartibda:

1. Loglar: `sudo journalctl --vacuum-size=50M`
2. O'rnatuvchi keshi: `sudo apt-get clean`
3. Siqilgan eski nginx loglari: `sudo rm /var/log/nginx/*.gz`
4. Eski zaxiralar: kanalga yetib borganini tekshirib, eng eskilarini `/var/lib/quizgen/backups` dan o'chiring. Oxirgi uchtasi qolsin.

`quizgen.db`, `quizgen.db-wal`, `quizgen.db-shm`, `proofs/` va `media/` ga tegmang: bular ma'lumotning o'zi. Joy bo'shagach: `sudo systemctl restart quizgen`. Baribir yetmasa, hosting panelida diskni kattalashtiring.

### "Rasmlar uchun joy tugadi" xabari

Savollardagi rasmlar 3 GB ga yetgan. Sayt ishlayveradi, yangi fayllarning matni saqlanadi, rasmi esa qo'shilmaydi.

1. Qancha ekanini ko'ring: `sudo du -sh /var/lib/quizgen/media` va `df -h /`.
2. Diskda joy bo'lsa, chegarani ko'taring: `src/lib/media.ts` dagi `MEDIA_LIMITS.totalBytes`, so'ng yangi versiya chiqaring. Kamida 5 GB bo'sh joy qolsin.
3. Joy bo'lmasa, avval hosting panelida diskni kattalashtiring.

Rasmlarni qo'lda o'chirmang: test o'chirilganda ortiqchasini serverning o'zi tozalaydi.

### Fayl keshi

Bir xil fayl ikkinchi marta yuklansa, qaytadan o'qilmasligi uchun natijasi bazada 200 MB gacha saqlanadi. Shu chegaraga yetsa, 60 kun ishlatilmagan yozuvlar o'zi o'chadi (yarim soatda bir tekshiriladi). Testlar va savollarga tegmaydi: o'chgan fayl keyingi safar qaytadan o'qiladi, xolos. Bo'shagan joy bazaning ichida qoladi, `quizgen.db` hajmi kichraymaydi.

## 6. Sayt ishlamayapti

```
curl -s http://127.0.0.1:3000/api/health      # sayt o'zi ishlayaptimi
systemctl status quizgen nginx                # xizmatlar
sudo journalctl -u quizgen -n 50              # oxirgi loglar
```

| Holat | Nima qilish |
|---|---|
| Logda ".env tekshiruvidan o'tmadi" | Pastida qaysi qator xatoligi yozilgan. Tuzatib, `sudo systemctl restart quizgen` |
| Yangi versiyadan keyin buzildi | `sudo quizgen-release rollback` |
| Health yaxshi, sayt ochilmaydi | `sudo nginx -t`, `sudo systemctl restart nginx`, DNS yozuvini tekshiring |
| Sertifikat muddati o'tgan | `sudo certbot renew`, sababi `/var/log/letsencrypt/` da |
| Bot javob bermaydi | Logda `bot` so'zini qidiring. "webhook rejimi" qatori yo'q bo'lsa, server yonayotganda Telegram'ga ulanolmagan: `sudo systemctl restart quizgen`. Token almashgan bo'lsa, `.env` ga yangisini yozing |
| Sayt o'zi qayta yonaveradi | `journalctl` da `oom` yoki `Failed with result` ni qidiring: xotira 600 MB dan oshgan |

### Xato haqida xabar

Serverda kutilmagan xato chiqsa, bot `ADMIN_TELEGRAM_IDS` dagi odamlarga yozadi. Bir xil xato bir soatda bir marta keladi, orada necha marta chiqqani xabarda. Xatoning matni xabarga qo'shilmaydi: unda odam yozgan gap yoki kalit bo'lishi mumkin. To'liq matn serverda, xabardagi belgi bilan topiladi (`a1b2c3` o'rniga o'sha belgi):

```
sudo journalctl -u quizgen --since "2 days ago" | grep -A 12 "Xato a1b2c3"
```

| Xabarda | Ma'nosi va nima qilish |
|---|---|
| "Server yiqildi va qayta yoqildi" | Server o'zi qayta yongan. Takrorlansa, `sudo quizgen-release rollback` |
| "Server ishga tushmadi" | Yangi versiya yoki sozlama xato. Chiqarish paytida bo'lsa, eski versiya o'zi qaytadi |
| "To'lovni yakunlash" | Odam to'lagan, tarif ochilmagan bo'lishi mumkin. Admin panel, "Buyurtmalar": odamni topib ko'ring |
| `database is locked`, `disk I/O error`, `disk is full` | 5-bo'lim: diskda joy bormi |
| Boshqa hammasi | Xabarni va yuqoridagi buyruq chiqarganini dasturchiga yuboring. Bitta odamda bir marta chiqqani shoshilinch emas |

Bu xabarga kirmaydi: odamning o'z xatosi (buzuq fayl, eskirgan havola), botni bloklaganlar, AI xatolari (ular admin panelda, "Tariflar va AI" bo'limida). Sayt butunlay o'chib qolsa ham xabar kelmaydi: uni tashqi kuzatuvchi aytadi (masalan, UptimeRobot `/api/health` ga qarab tursin).

### "Majburiy obuna tekshirilmayapti" xabari

Bot kanaldagi a'zolikni bila olmayapti. Shu paytda odamlar a'zo bo'lmasdan o'tadi, bot va sayt ishlayveradi.

- "Bot u yerda admin emas yoki kanal topilmadi": kanal sozlamalari, Administratorlar, botni qayta qo'shing. Keyin admin panel, `Majburiy obuna`, shu kanalda `Tekshirish`.
- "Telegram javob bermadi": hech narsa qilish shart emas.
- Kanal kerak bo'lmay qolgan bo'lsa: admin panelda `O'chirish` yoki `Olib tashlash`.

### Haftalik hisobot

Dushanba 09:00 da (Toshkent) bitta xabar: yangi odam, qaytganlar, yuklangan fayl, to'lov, AI xarajati va disk. Qavs ichida undan oldingi hafta. "Qaytganlar" shu haftadan oldin ro'yxatdan o'tib, shu haftada test yechgan, fayl yuklagan yoki xonaga kirganlar. Shu paytda server o'chiq bo'lsa, dushanba kuni yongan zahoti yuboriladi.

### AI ishlayaptimi

Serverda bitta kichik so'rov yuboradi (narxi 0.001 dollardan kam). Kalit ekranga chiqmaydi:

```
cd /opt/quizgen/current && sudo -u quizgen env NODE_ENV=production DATA_DIR=/var/lib/quizgen DOTENV_CONFIG_PATH=/etc/quizgen/.env node dist/check-ai.js
```

"Model topilmadi" chiqsa, javobda `.env` ning qaysi qatorini nimaga almashtirish yozilgan. Saytda birinchi marta shunday xato chiqsa, bot adminga ham xuddi shu xabarni yuboradi (kuniga bir marta).

### Savolga AI izoh

Odatda o'chiq. Admin panelda "Tariflar va AI" bo'limidan yoqiladi, kunlik limit shu yerda har tarifga alohida yoziladi. Avval yuqoridagi AI tekshiruvi o'tsin.

- Xarajat umumiy kunlik budjetdan (`AI_DAILY_BUDGET_USD`) ketadi. Budjet tugasa, izoh ham, AI test ham ertagacha to'xtaydi.
- Yozilgan izohlar bazada qoladi. Bitta savolning izohi noto'g'ri bo'lsa, test egasi yoki talaba o'z izohini yozsa kifoya: AI izohi o'sha savolda boshqa taklif qilinmaydi.

## 7. Kalit oshkor bo'lsa

| Kalit | Nima qilish |
|---|---|
| Bot tokeni | BotFather, `/revoke`, yangisi `.env` ga |
| Gemini | aistudio.google.com da eskisini o'chirib, yangisini yarating |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | `openssl rand -hex 32` bilan yangisini yozing. Hamma foydalanuvchi qayta kiradi |
| GitHub SSH kaliti | `/home/deploy/.ssh/authorized_keys` dan qatorni o'chirib, yangi kalit yarating |

Keyin `sudo systemctl restart quizgen`.

## 8. Har oyda

- `sudo apt update && sudo apt upgrade`, keyin `sudo reboot`. Sayt o'zi yonadi.
- Zaxira kanaliga nusxa kelayotganini va `df -h /` ni ko'ring.
- SSH'ga parol bilan kirishni o'chirib qo'ying (kalit bilan kira olayotganingizni boshqa oynada tekshirib): `/etc/ssh/sshd_config.d/99-quizgen.conf` ga `PasswordAuthentication no` yozib, `sudo systemctl restart ssh`.
