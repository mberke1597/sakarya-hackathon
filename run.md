# Nasıl çalıştırılır

Tüm komutlar repo kökünde (`sakarya-hackathon/`). Ayrıntı: [DOCKER.md](DOCKER.md), [backend/SETUP.md](backend/SETUP.md).

## 1. Gerçek model (Docker, önerilen)

Önce: Docker Desktop açık, NVIDIA GPU çalışıyor, `flame/` klasöründe FLAME zip'leri var.

```
docker compose up --build      # ilk seferde; sonraki başlatmalar: docker compose up
```

- Hazır olma: 2–5 dk. `http://localhost:8000/health` içinde `"ready": true` görünce hazır.
- Uygulama: **http://localhost:5173** (telefon: `http://<pc-ip>:5173`)
- Log: `docker compose logs -f backend`
- Durdur: `docker compose down`
- FLAME yoksa: `docker compose run --rm backend fetch-flame`
- Durum kontrolü: `docker compose run --rm backend check`

## 2. Hızlı deneme (GPU yok, sahte model)

İki terminal:

```
node tools/mock-backend/server.mjs
```
```
cd frontend
npm install                    # yalnızca ilk seferde
$env:API_TARGET="http://localhost:8001"; npm run dev
```

cmd kullanıyorsan son satır: `set API_TARGET=http://localhost:8001 && npm run dev`. Uygulama: **http://localhost:5173**

## 3. Docker olmadan (WSL + GPU)

```
wsl -d Ubuntu -- bash /mnt/c/Users/sahin/Desktop/sakarya-hackathon1/sakarya-hackathon/backend/run_server.sh
```
```
cd frontend
npm run dev
```

Uygulama: **http://localhost:5173**. Backend `"ready": true` olmadan "Modeli oluştur" düğmesi pasif kalır.

## Notlar

- Fotoğraf ve videolar yalnızca backend'in diskinde durur (Docker'da `p3dmm_data` volume'u). Etkinlik sonunda `DELETE /jobs` ile silinir.
- "8001 kullanımda" hatası: mock zaten açık demektir.
- `package.json` hatası: `npm` komutlarını `frontend/` klasöründe çalıştır.
