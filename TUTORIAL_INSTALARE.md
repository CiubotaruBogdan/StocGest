# Tutorial complet de instalare locală · StocGest (`v2.2.0`)

Acest ghid descrie pas cu pas instalarea, configurarea, securizarea și operarea platformei **StocGest** pe un server intern sau un calculator din rețeaua locală (LAN / intranet) a instituției, fără dependențe de cloud sau servicii externe.

---

## Cuprins

1. [Cerințe de sistem](#1-cerințe-de-sistem)
2. [Descărcarea aplicației de pe GitHub](#2-descărcarea-aplicației-de-pe-github)
3. [Metoda 1 (Recomandată): Instalare cu Docker & Docker Compose](#3-metoda-1-recomandată-instalare-cu-docker--docker-compose)
4. [Metoda 2: Instalare nativă pe Linux (Ubuntu / Debian Server) ca serviciu `systemd`](#4-metoda-2-instalare-nativă-pe-linux-ubuntu--debian-server-ca-serviciu-systemd)
5. [Metoda 3: Instalare pe Windows / Windows Server](#5-metoda-3-instalare-pe-windows--windows-server)
6. [Configurarea fișierului `.env` și securitatea inițială](#6-configurarea-fișierului-env-și-securitatea-inițială)
7. [Acces din rețeaua instituției (LAN) & HTTPS local cu Nginx](#7-acces-din-rețeaua-instituției-lan--https-local-cu-nginx)
8. [Configurarea cititoarelor de coduri de bare (USB HID & Serial COM)](#8-configurarea-cititoarelor-de-coduri-de-bare-usb-hid--serial-com)
9. [Configurarea codurilor de bare incrementale & tipărirea etichetelor](#9-configurarea-codurilor-de-bare-incrementale--tipărirea-etichetelor)
10. [Backup și restaurare bază de date SQLite](#10-backup-și-restaurare-bază-de-date-sqlite)
11. [Actualizarea aplicației (`git pull`)](#11-actualizarea-aplicației-git-pull)
12. [Depanare rapidă (Troubleshooting)](#12-depanare-rapidă-troubleshooting)

---

## 1. Cerințe de sistem

| Resursă | Minim | Recomandat (producție instituție) |
|---|---|---|
| **CPU** | 1 vCPU / Dual-Core | 2+ vCPU |
| **Memorie RAM** | 512 MB (1 GB la compilare) | 2 GB RAM |
| **Spațiu disc** | 1 GB liber | 10 GB SSD (pentru DB + backup-uri) |
| **Sistem de operare** | Ubuntu 20.04+, Debian 11+, Windows 10/11, Windows Server 2019+, macOS | Ubuntu 22.04 / 24.04 LTS sau Debian 12 |
| **Software necesar** | **Docker & Docker Compose** *sau* **Node.js 18+ (recomandat v20 / v22 LTS)** | Docker Engine 24+ / Node.js 22 LTS |
| **Port implicit** | `3000/TCP` (configurabil prin `PORT`) | `80/TCP` și `443/TCP` prin Nginx reverse proxy |

> **Notă importantă despre traficul extern:** Aplicația are nevoie de acces la internet **doar la instalare / compilare** (pentru descărcarea pachetelor npm sau a imaginii de bază Docker). După compilare, **StocGest rulează 100% offline** în intranetul instituției.

---

## 2. Descărcarea aplicației de pe GitHub

Pe serverul pe care doriți să instalați aplicația, deschideți un terminal (Linux/macOS) sau PowerShell / Command Prompt (Windows) și rulați:

```bash
git clone https://github.com/CiubotaruBogdan/StocGest.git
cd StocGest
```

Dacă nu aveți `git` instalat pe un calculator Windows, puteți descărca codul direct din pagina repository-ului GitHub (**Code → Download ZIP**) și îl puteți dezarhiva într-un folder dedicat (ex. `C:\StocGest`).

---

## 3. Metoda 1 (Recomandată): Instalare cu Docker & Docker Compose

Aceasta este cea mai simplă și curată metodă pentru producție, deoarece include automat compilarea modulului nativ SQLite (`better-sqlite3`), izolarea mediului și repornirea automată a serverului.

### Pasul 3.1 · Instalare Docker (dacă nu este instalat pe Ubuntu/Debian)

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
```

> Reconectați-vă la terminal (sau rulați `newgrp docker`) pentru ca permisiunile de grup Docker să intre în vigoare. Pe Windows, instalați **Docker Desktop**.

### Pasul 3.2 · Crearea fișierului de configurare `.env`

```bash
cp .env.example .env
nano .env
```

Pentru un sistem de producție fără produse demonstrative, setați `SEED_DEMO_DATA=false` și (opțional) schimbați `PORT` sau `JWT_SECRET`.

> **Inițializare securizată (`admin` / `admin`) & Installer Walkthrough (6 pași):** Atunci când porniți platforma curat cu `SEED_DEMO_DATA=false` (sau după o resetare completă din panoul Administrator), platforma creează contul implicit **`admin` / `admin`**. La prima autentificare se deschide automat **Installer-ul ghidat în 6 pași**, unde sunteți obligat să schimbați parola `admin` cu o parolă puternică (minim **12 caractere** cu majuscule, minuscule, cifre și caractere speciale, având inclus și **generator automat de parole**), apoi configurați datele instituției, pavilioanele, tipurile de gestiuni, responsabilii (**Gestionar**, **Verificator**, **Administrator clădire** · cu parolă generată automat și expediată pe email / salvată în `./data/outbox-emails/` dacă SMTP nu este configurat), gestiunile și politicile de coduri de bare. Din **Administrare → Date test & Reset** puteți importa oricând un set complet de date de test specifice unei unități militare (**U.M. 01482**) sau puteți reseta complet platforma.

### Pasul 3.3 · Construirea și pornirea containerului

```bash
docker compose up -d --build
```

### Pasul 3.4 · Verificarea funcționării

```bash
docker compose ps
curl http://localhost:3000/api/health
```

Răspuns așteptat:
```json
{"status":"ok","service":"stocgest-onprem","version":"1.4.0","timestamp":"..."}
```

### Comenzi utile Docker

```bash
# Vizualizare loguri în timp real
docker compose logs -f stocgest

# Oprire aplicație
docker compose down

# Repornire aplicație
docker compose restart
```

> Baza de date SQLite (`stocgest.db`) și cheia locală JWT (`.jwt_secret`) sunt montate persistent în directorul `./data` de pe serverul gazdă. Oprirea sau reconstruirea containerului **nu șterge datele**.

---

## 4. Metoda 2: Instalare nativă pe Linux (Ubuntu / Debian Server) ca serviciu `systemd`

Recomandată dacă administrați servere Linux fără Docker.

### Pasul 4.1 · Instalare Node.js 22 LTS și unelte de compilare pentru SQLite

```bash
sudo apt-get update
sudo apt-get install -y curl git build-essential python3 sqlite3

# Instalare Node.js 22 LTS (NodeSource)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

# Verificare versiuni
node -v
npm -v
```

### Pasul 4.2 · Clonare în `/opt/stocgest` și compilare

```bash
sudo mkdir -p /opt/stocgest
sudo chown "$USER":"$USER" /opt/stocgest

git clone https://github.com/CiubotaruBogdan/StocGest.git /opt/stocgest
cd /opt/stocgest

cp .env.example .env
# Editați .env după necesități (PORT, SEED_DEMO_DATA, JWT_SECRET)
nano .env

# Instalare dependențe (backend + frontend) și compilare producție
npm run install:all
npm run build
```

### Pasul 4.3 · Testare rapidă manuală

```bash
npm start
```

Verificați în browser `http://<IP-SERVER>:3000`, apoi opriți cu `Ctrl + C` și configurați pornirea automată ca serviciu `systemd`.

### Pasul 4.4 · Configurare serviciu `systemd` (pornire automată la boot)

Creați un utilizator dedicat de sistem și atribuiți permisiunile:

```bash
sudo useradd --system --home /opt/stocgest --shell /usr/sbin/nologin stocgest || true
sudo chown -R stocgest:stocgest /opt/stocgest
```

Creați fișierul `/etc/systemd/system/stocgest.service`:

```bash
sudo tee /etc/systemd/system/stocgest.service > /dev/null <<'EOF'
[Unit]
Description=StocGest - Sistem local de gestiune stocuri
After=network.target

[Service]
Type=simple
User=stocgest
Group=stocgest
WorkingDirectory=/opt/stocgest
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /opt/stocgest/server/dist/index.js
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
```

Activați și porniți serviciul:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now stocgest
sudo systemctl status stocgest
```

Deschideți portul `3000` în firewall (dacă utilizați `ufw` și nu folosiți Nginx pe 80/443):

```bash
sudo ufw allow 3000/tcp
```

---

## 5. Metoda 3: Instalare pe Windows / Windows Server

### Pasul 5.1 · Instalare Node.js LTS

1. Descărcați și instalați **Node.js 22 LTS** (sau v20 LTS) de pe `https://nodejs.org/`.
2. Lăsați bifate opțiunile implicite (*Add to PATH*).

### Pasul 5.2 · Descărcare și pornire rapidă

1. Clonați sau dezarhivați proiectul în `C:\StocGest`.
2. (Opțional) Copiați `.env.example` în `.env` și editați setările cu Notepad.
3. Faceți **dublu-click pe `start.bat`** (sau rulați `.\start.bat` în PowerShell).

Scriptul `start.bat`:
- creează automat `.env` din `.env.example` (dacă nu există),
- instalează dependențele backend & frontend la prima pornire,
- compilează aplicația web și serverul,
- pornește serverul local pe `http://localhost:3000`.

### Pasul 5.3 · Permiterea accesului din rețeaua locală (Windows Firewall)

Deschideți **PowerShell ca Administrator** și rulați:

```powershell
New-NetFirewallRule -DisplayName "StocGest (TCP 3000)" `
  -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Domain,Private
```

Aflați adresa IP locală a calculatorului server cu `ipconfig` (ex. `192.168.1.50`). Celelalte calculatoare din instituție vor accesa aplicația la `http://192.168.1.50:3000`.

### Pasul 5.4 · Rulare permanentă în fundal (Windows Server)

Pentru a porni automat la pornirea serverului Windows fără fereastră de consolă deschisă, puteți folosi **NSSM** (Non-Sucking Service Manager):

```powershell
nssm install StocGest "C:\Program Files\nodejs\node.exe" "C:\StocGest\server\dist\index.js"
nssm set StocGest AppDirectory "C:\StocGest"
nssm start StocGest
```

---

## 6. Configurarea fișierului `.env` și securitatea inițială

Variabilele suportate în `.env`:

| Variabilă | Valoare implicită | Descriere |
|---|---|---|
| `PORT` | `3000` | Portul HTTP pe care ascultă aplicația |
| `HOST` | `0.0.0.0` | Interfața de rețea (`0.0.0.0` = acces LAN; `127.0.0.1` = doar prin Nginx local) |
| `NODE_ENV` | `production` | Mod de rulare server |
| `DATA_DIR` | `./data` | Directorul pentru baza de date `stocgest.db` și cheia `.jwt_secret` |
| `JWT_SECRET` | *(generat automat)* | Cheie secretă pentru token-uri JWT (minim 16 caractere; dacă lipsește, se salvează automat în `data/.jwt_secret`) |
| `JWT_EXPIRES_IN` | `12h` | Durata unei sesiuni autentificate (`8h`, `12h`, `24h`, `7d`) |
| `SEED_DEMO_DATA` | `true` | `true` = încarcă gestiuni, produse și opțiuni demo la prima pornire; `false` = bază de date goală (se creează doar conturile inițiale pentru acces) |

### Pași obligatorii imediat după instalarea în producție

1. Autentificați-vă cu contul inițial de administrator:
   - **Utilizator:** `admin`
   - **Parolă:** `admin123`
2. Accesați meniul **Administrare** și:
   - **Schimbați parola contului `admin`** (sau creați un cont nominal de Administrator și suspendați conturile demo `gestionar`, `utilizator`, `maria.ionescu`).
   - Completați **Denumirea instituției** și **Codul / Prefixul pentru coduri de bare** (ex. `INST`, `PRIM`, `SPIT`, `LICEU`).
   - Verificați numărul de pornire al **contorului incremental de coduri de bare** (implicit `1` → `INST-000001`).

---

## 7. Acces din rețeaua instituției (LAN) & HTTPS local cu Nginx

Aplicația funcționează direct pe HTTP în rețeaua locală (`http://<IP-SERVER>:3000`). Totuși, configurarea unui **reverse proxy Nginx cu HTTPS** este recomandată în producție din două motive:
1. Traficul de autentificare (parole și token-uri JWT) circulă criptat în intranet.
2. Browserul (Chrome / Edge) permite **Web Serial API (conectare cititoare pe port COM)** doar pe `http://localhost` sau pe **`https://...`**.

### Exemplu de configurare Nginx (`/etc/nginx/sites-available/stocgest`)

```nginx
server {
    listen 80;
    server_name stocuri.institutie.local;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name stocuri.institutie.local;

    # Certificat intern / CA al instituției sau self-signed
    ssl_certificate     /etc/ssl/certs/stocgest.crt;
    ssl_certificate_key /etc/ssl/private/stocgest.key;

    client_max_body_size 10M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Generare certificat self-signed rapid pentru intranet (valabil 3 ani):
```bash
sudo openssl req -x509 -nodes -days 1095 -newkey rsa:2048 \
  -keyout /etc/ssl/private/stocgest.key \
  -out /etc/ssl/certs/stocgest.crt \
  -subj "/CN=stocuri.institutie.local"
```

Activare site Nginx:
```bash
sudo ln -s /etc/nginx/sites-available/stocgest /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

---

## 8. Configurarea cititoarelor de coduri de bare (USB HID & Serial COM)

### A. Cititor USB / Wireless (Mod Tastatură HID · cel mai frecvent)

Funcționează **plug-and-play** cu orice cititor (Honeywell, Zebra, Datalogic, Symbol, cititoare generice USB / Bluetooth):
1. Conectați cititorul la portul USB al calculatorului (Windows/Linux îl recunoaște ca tastatură HID fără drivere suplimentare).
2. Verificați ca cititorul să trimită **sufix `Enter` (CR / LF)** la finalul scanării (este setarea standard din fabrică; dacă lipsește, scanați codul *"Add CR Suffix"* din manualul cititorului).
3. Deschideți **StocGest → Scanner cod bare** (sau orice altă pagină din aplicație, cu modul de ascultare globală activ) și scanați eticheta:
   - **Produs existent** → bip de confirmare + afișare fișă completă produs & stoc pe gestiuni.
   - **Produs neînregistrat** → bip de eroare + alertă roșie clară + buton pentru înregistrare rapidă cu acel cod.
4. **Inventariere pe persoană cu checklist**: din meniul **Gestiune pe persoană**, selectați angajatul și apăsați **Pornește inventariere (Scanare)**. Cât timp sesiunea este activă, fiecare scanare cu cititorul bifează direct produsul în checklist-ul persoanei (pe cod de bare sau nr. de inventar) și semnalează instant lipsurile, plusurile ori bunurile care figurează la altă persoană.

### B. Cititor Serial / USB-VCP (Port COM)

Pentru cititoare configurate în mod serial (`COM3`, `/dev/ttyACM0`, `/dev/ttyUSB0`):
1. Deschideți aplicația în **Google Chrome** sau **Microsoft Edge** (pe `http://localhost:3000` sau pe `https://...`).
2. Accesați **Scanner cod bare**, selectați viteza de comunicație (**Baud rate**, implicit `9600`) și apăsați **Conectează cititor COM**.
3. Alegeți portul cititorului din dialogul browserului și confirmați.

---

## 9. Configurarea codurilor de bare incrementale & tipărirea etichetelor

### Generare incrementală automată

Fiecare cod generat avansează atomic contorul salvat în baza de date (`barcode_next_sequence`):
- **CODE 128** / **CODE 39** / **QR Code**: `<PREFIX>-000001`, `<PREFIX>-000002`, `<PREFIX>-000003`, ...
- **EAN-13**: `2000000000015`, `2000000000022`, `2000000000039`, ... (prefix intern `20` + secvență + cifră de control calculată automat).

Administratorul poate schimba prefixul sau ajusta numărul următor din **Administrare → Setări instituție**.

### Tipărire etichete

Din pagina **Generator coduri** sau din fișa oricărui produs apăsați **Tipărește etichete**:
- **Mod coală A4**: așezare pe 3 coloane (compatibil cu coli autoadezive standard A4).
- **Mod imprimantă termică (Zebra / Brother / Xprinter / Godex)**: 1 coloană, adaptat pentru role de etichete individuale. Setați marginile de tipărire ale browserului la **None / Fără margini** și scala la **100%**.

---

## 10. Backup și restaurare bază de date SQLite

### Backup manual din interfața web

1. Autentificați-vă ca **Administrator**.
2. Mergeți la **Administrare → Backup bază de date**.
3. Apăsați **Descarcă backup SQLite (`.db`)** · serverul generează o copie consistentă (sigură chiar și în timpul utilizării active).

### Backup automat zilnic pe Linux (`cron`)

Adăugați în `crontab -e` (backup zilnic la ora `02:00`, cu păstrarea ultimelor 30 de zile):

```cron
0 2 * * * mkdir -p /var/backups/stocgest && sqlite3 /opt/stocgest/data/stocgest.db ".backup '/var/backups/stocgest/stocgest-$(date +\%Y\%m\%d).db'" && find /var/backups/stocgest -name "stocgest-*.db" -mtime +30 -delete
```

*(Pentru instalarea Docker, înlocuiți `/opt/stocgest/data/stocgest.db` cu calea către directorul `./data/stocgest.db` din folderul unde rulează `docker-compose.yml`.)*

### Restaurare dintr-un fișier backup

1. Opriți aplicația (`docker compose down` sau `sudo systemctl stop stocgest`).
2. Ștergeți fișierele temporare WAL vechi (`data/stocgest.db-wal` și `data/stocgest.db-shm`) dacă există.
3. Copiați fișierul de backup peste `data/stocgest.db`.
4. Porniți din nou aplicația (`docker compose up -d` sau `sudo systemctl start stocgest`).

---

## 11. Actualizarea aplicației (`git pull`)

### Cu Docker Compose:
```bash
cd StocGest
git pull origin main
docker compose up -d --build
```

### Pe Linux (`systemd`):
```bash
cd /opt/stocgest
sudo -u stocgest git pull origin main
sudo -u stocgest npm run install:all
sudo -u stocgest npm run build
sudo systemctl restart stocgest
```

### Pe Windows:
```bat
cd C:\StocGest
git pull origin main
npm run install:all
npm run build
start.bat
```

---

## 12. Depanare rapidă (Troubleshooting)

| Problemă | Cauză probabilă | Soluție |
|---|---|---|
| **`EADDRINUSE: address already in use :::3000`** | Alt serviciu folosește portul `3000`. | Editați `PORT=3080` în fișierul `.env` și reporniți aplicația. |
| **Eroare la compilarea `better-sqlite3` pe Linux** | Lipsesc uneltele de compilare C++/Python. | Rulați `sudo apt-get install -y build-essential python3` și apoi `npm run install:all`. |
| **Eroare de permisiuni la scrierea în `data/stocgest.db`** | Directorul `data/` aparține altui utilizator (ex. `root`). | Rulați `sudo chown -R stocgest:stocgest /opt/stocgest/data` (sau utilizatorul curent). |
| **Scannerul USB tastează codul, dar nu îl caută automat** | Cititorul nu trimite tasta `Enter` la final. | Activați *Add CR/Enter Suffix* din manualul scannerului sau apăsați manual `Enter`. |
| **Butonul „Conectează cititor COM” nu apare / dă eroare** | Browserul nu suportă Web Serial API sau pagina este accesată prin HTTP de la distanță. | Folosiți Google Chrome / Microsoft Edge și accesați prin `http://localhost:3000` sau prin **HTTPS** (Nginx). |
| **Utilizatorul nou primește mesajul că nu se poate autentifica** | Contul este în starea `În așteptare`. | Un **Administrator** trebuie să intre în **Administrare → Cereri aprobare conturi** și să aprobe contul. |

---

## 13. Configurarea emailului SMTP și a notificărilor per cont (`v2.1.0`)

Începând cu versiunea **v2.1.0**, serverul SMTP nu mai necesită editarea manuală a fișierului `.env` (deși variabilele `SMTP_*` rămân suportate ca rezervă):

1. Autentificați-vă ca **Administrator** și accesați **Administrare → Email SMTP**.
2. Introduceți gazda SMTP (`Host`), portul (`587` STARTTLS sau `465` SSL/TLS), utilizatorul, parola și adresa expeditorului (`From`).
3. Apăsați **Trimite email de test** pentru validare imediată și verificați statusul livrării în **Jurnalul de emailuri tranzacționale**.
4. În lipsa unui server SMTP extern (rețele izolate / air-gapped), toate emailurile (parole temporare, coduri de resetare parolă și alerte) se salvează automat și sigur în directorul local `data/outbox-emails/`.
5. Fiecare utilizator își poate personaliza canalele de notificare (**Aplicație** și/sau **Email**) pe categorii din iconița clopoțel **Notificări → Preferințe cont** din bara de sus.

---

## 14. Audit pe niveluri și verificarea integrității SHA-256 (`v2.2.0`)

StocGest include un jurnal imutabil de audit organizat pe **6 niveluri funcționale** (`Securitate și autentificare`, `Administrare sistem`, `Operații de stoc și documente`, `Catalog produse și gestiuni`, `Gestiune nominală și verificări`, `Conformitate MApN și casare`) și **3 grade de severitate** (`Info`, `Atenție`, `Critic`):

- **Lanț criptografic SHA-256**: fiecare înregistrare include amprenta intrării anterioare (`prev_hash`) și propriul hash (`entry_hash`), detectând orice modificare neautorizată a bazei de date SQLite.
- **Verificare rapidă**: din pagina **Audit pe niveluri**, butonul **Verifică integritate SHA-256** (sau panoul **Administrare → Verificator componente sistem**) validează integral întregul jurnal.
- **Acces separat pe roluri**: `Administrator` și `Comandant` văd toate cele 6 niveluri; `Contabil financiar` vede 4 niveluri (operații, conformitate, catalog, gestiune persoane); `Gestionar` vede 3 niveluri (operații, catalog, gestiune persoane); `Verificator` nu are acces la audit.
- **Export și arhivare**: evenimentele filtrate pot fi exportate în format **Excel (`.xlsx`)**, **CSV (UTF-8 BOM)** sau tipărite ca **Raport A4**.
