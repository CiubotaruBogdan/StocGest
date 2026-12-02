# StocGest · Platformă de gestiune a stocurilor (`v1.5.0`)

**StocGest** este o aplicație web complet **on-premises** (self-hosted, fără dependențe cloud sau CDN extern) dedicată gestionării stocurilor într-o instituție. Funcționează integral în rețeaua locală (LAN / intranet) cu bază de date locală **SQLite** (mod WAL), autentificare pe roluri cu aprobare conturi de către administrator, suport nativ pentru cititoare de coduri de bare, generator incremental de coduri de bare & etichete, produse configurabile și management pe gestiuni.

> **Ghid pas-cu-pas de instalare:** Consultați **[TUTORIAL_INSTALARE.md](./TUTORIAL_INSTALARE.md)** pentru instrucțiuni complete pe **Docker Compose**, **Ubuntu / Debian Linux (`systemd`)**, **Windows / Windows Server**, publicare în rețea LAN cu **Nginx + HTTPS**, configurare scanner USB / COM și backup automat.

---

## Previzualizare interfață (Mod Zi & Mod Night)

| Autentificare & Înregistrare (Mod Zi) | Panou principal & Alerte stoc (Mod Zi) |
|---|---|
| ![Autentificare StocGest](docs/screenshots/01-login-light.png) | ![Panou principal StocGest](docs/screenshots/02-dashboard-light.png) |

| Scanner cod de bare · Produs identificat (Mod Zi) | Scanner cod de bare · Eroare produs neînregistrat (Mod Night) |
|---|---|
| ![Scanner produs găsit](docs/screenshots/03-scanner-found-light.png) | ![Scanner eroare Mod Night](docs/screenshots/04-scanner-error-night.png) |

| Management produse pe gestiuni (Mod Night) | Administrare & Aprobare conturi (Mod Zi) |
|---|---|
| ![Gestiuni Mod Night](docs/screenshots/05-gestiuni-night.png) | ![Administrare aprobare conturi](docs/screenshots/06-admin-approvals-light.png) |

| Conformitate MApN · Calendar & export 31.12 (Light Sky) | Conformitate MApN · Modul complet (Dark Graphite) |
|---|---|
| ![Conformitate MApN Light](docs/screenshots/07-compliance-mapn-light.png) | ![Conformitate MApN Dark](docs/screenshots/08-compliance-mapn-dark.png) |

---

## Funcționalități principale

1. **100% On-Premises & Offline-Ready**
   - Server Node.js + Express + bază de date locală **SQLite** (`data/stocgest.db`, mod WAL).
   - Interfață web React compilată local, fără apeluri externe către CDN-uri, fonturi externe sau servicii cloud.
   - Backup consistent al bazei de date SQLite (`.db`) direct din panoul **Administrare**.
   - Export Excel-friendly (CSV cu UTF-8 BOM pentru diacritice românești) pentru catalogul de produse și istoricul mișcărilor.

2. **Autentificare, Înregistrare & Aprobare Conturi de către Administrator**
   - Patru roluri instituționale distincte:
     - **Administrator**: aprobă / respinge / suspendă conturi, schimbă roluri, arondează verificatori, configurează setările instituției și contorul de coduri de bare, efectuează backup DB, **importă date de test specifice unei unități militare (U.M. 01482)** sau **resetează complet platforma**, și administrează complet gestiunile, opțiunile și produsele.
     - **Gestionar**: asociat pe tip de gestiune; adaugă / editează produse, generează coduri de bare incrementale, configurează opțiuni, operează intrări (NIR), ieșiri (Bon de consum), transferuri între gestiuni, inventar pe persoane și arondări de verificatori.
     - **Verificator (Comisie inventar)**: interfață **simplificată și dedicată**, fără meniuri complexe; vede exclusiv **gestiunile întregi** și **persoanele** care i-au fost arondate și verifică bunurile direct prin scanare (checklist live + Proces-Verbal imprimabil).
     - **Administrator clădire**: asociat pe pavilion / corp de clădire; consultă catalogul și gestiunile, utilizează scannerul de coduri de bare și tipărește etichete (fără drept de modificare administrativă).
   - **Securitate inițială & Installer Walkthrough (6 pași)**: pe o instalare curată (`SEED_DEMO_DATA=false` sau după reset), platforma pornește cu contul **`admin` / `admin`** și obligă schimbarea parolei la prima inițializare cu o parolă puternică (minim **12 caractere** cu majuscule, minuscule, cifre și caractere speciale + generator criptografic integrat). Pentru responsabilii creați în Installer, parolele se generează automat și se trimit pe email (SMTP intern sau outbox local `data/outbox-emails/`).
   - Orice cont nou creat din ecranul **Cont nou** intră automat în starea **`În așteptare`** (`pending`) și nu se poate autentifica până nu este aprobat explicit de un Administrator.

3. **Integrare Scanner Cod de Bare (USB HID & Serial COM)**
   - **USB HID / Bluetooth (Keyboard Wedge)**: funcționează plug-and-play cu orice cititor fizic conectat la PC · detectează automat scanările rapide din întreaga aplicație și din terminalul **Scanner cod bare**.
   - **Conectare directă Serial / USB-VCP (Port COM)**: buton dedicat *Conectează cititor COM* (Web Serial API în Chrome / Edge) cu selecție baud rate (`9600` / `115200`).
   - **Afișare instantă produs & alertă eroare**:
     - Dacă produsul există: confirmare audio offline (Web Audio API) + fișa completă a produsului (stoc pe fiecare gestiune, locație raft, opțiuni generale, opțiuni custom, cod de bare și acțiuni rapide de stoc).
     - Dacă produsul **nu este introdus**: semnal audio distinct de eroare + banner roșu clar (`EROARE: Produsul cu codul de bare "..." nu este introdus în aplicație!`) + buton rapid pentru adăugarea produsului cu codul scanat.

4. **Generare Incrementală de Coduri de Bare & Tipărire Etichete**
   - Valoarea codurilor generate este strict **incrementală** (atomică, sincronizată cu baza de date, fără duplicate):
     - **CODE 128** / **CODE 39** / **QR Code**: `INST-000001`, `INST-000002`, `INST-000003`, ... (prefixul și contorul următor sunt configurabile din **Administrare → Setări instituție**).
     - **EAN-13**: secvență internă `200000000001` + cifră de control calculată automat (ex. `2000000000015`, `2000000000022`, ...).
   - Generatorul afișează în timp real următorul număr din secvență și permite descărcarea **PNG / SVG** sau **tipărirea etichetelor** (A4 multi-coloană ori imprimantă termică 1 coloană).

5. **Produse Configurabile (Opțiuni Generale + Opțiuni Custom / Produs)**
   - **Opțiuni generale customizabile**: atribute definite la nivel de instituție (Listă predefinită, Text, Numeric, Da/Nu, Dată, unitate de măsură, obligatoriu, vizibil în tabel).
   - **Opțiuni custom per produs**: perechi cheie / valoare / unitate nelimitate, specifice fiecărui produs individual (ex. *Memorie RAM*, *Gramaj*, *Compatibilitate imprimantă*, *Agent stingere*).

6. **Management Produse pe Gestiuni**
   - Administrare multiple gestiuni (cod, denumire, gestionar responsabil, locație fizică).
   - Evidență separată pe fiecare gestiune: cantitate curentă, prag de alertă stoc minim și locație raft.
   - Operațiuni atomice cu jurnal complet de audit: **Intrare (NIR)**, **Ieșire (Bon consum)**, **Transfer între gestiuni**, **Inventar / Ajustare**.

7. **Gestiune pe Persoană (Inventar Personal & Inventariere prin Scanare)**
   - Evidență nominală a persoanelor/angajaților (marcă, departament, funcție, birou) și a bunurilor aflate în custodia fiecăruia.
   - **Predare din gestiune către persoană** (cu nr. inventar/serie și nr. PV) · scade atomic stocul din gestiunea sursă și înregistrează mișcarea `OUT`.
   - **Restituire totală/parțială în gestiune** (reintroduce atomic în stocul gestiunii) și **transfer direct între persoane**.
   - **Inventariere rapidă pe persoană cu checklist prin scanare**: pornește o sesiune de verificare unde cititorul USB HID / Serial COM bifează direct bunurile din checklist (recunoaște atât codul de bare, cât și nr. de inventar), afișează progresul live (`%`), semnalează bunurile lipsă, plusurile, bunurile care aparțin altei persoane sau codurile neînregistrate, cu **Export CSV** și **Tipărire Fișă / Proces-Verbal de inventariere**.

8. **Rol Dedicat Verificator, Verificare Gestiune Întreagă & Arondare (NOU în `v1.2.0`)**
   - **Portal simplificat pentru verificator**: utilizatorii cu rolul `verificator` intră direct într-o interfață minimalistă, fără bară laterală, concepută special pentru teren / comisia de inventariere (doar lista de gestiuni și persoane arondate + checklist live cu scanare și tipărire PV).
   - **Verificare prin scanare a unei gestiuni întregi**: compară stocul scriptic al întregii gestiuni cu scanările faptice de pe raft, cu filtre rapide (`Toate` / `Rămase` / `Verificate` / `Plus`), confirmare rapidă pe cantitate și generare Proces-Verbal.
   - **Arondare verificatori**: din meniul **Verificări & inventar → Arondare verificatori**, Administratorul sau Gestionarul bifează rapid exact ce gestiuni și ce persoane poate verifica fiecare verificator (acces restricționat strict pe backend cu `403` pe tot ce nu este arondat).

9. **Asistent Instalare & Configurare Platformă · Installer Walkthrough (NOU în `v1.3.0`)**
   - La o **instalare curată de producție** (`SEED_DEMO_DATA=false`), la prima accesare în browser se deschide automat **Installer-ul ghidat în 6 pași**:
     1. **Instituție & Adresă**: denumire oficială, acronim, CUI/CIF, adresă sediu, localitate, telefon, email oficial și director/conducător instituție.
     2. **Pavilioane / Corpuri de clădire**: cod, denumire, adresă/punct de lucru, etaje/zone, responsabil clădire (cu șablon rapid editabil).
     3. **Tipuri de gestiuni**: clasificare configurabilă cu etichete colorate pastel (*Magazie*, *IT & Mijloace fixe*, *Consumabile*, *Tehnic & PSI* etc.).
     4. **Administrator principal & Responsabili**: creare cont Administrator cu parola aleasă + conturi inițiale de Gestionari și Verificatori.
     5. **Gestiuni inițiale & Arondare**: legarea fiecărei gestiuni la Pavilion, Tip de gestiune, Etaj/Cameră, Responsabil/Gestionar și arondarea directă a Verificatorilor.
     6. **Coduri de bare incrementale & Politici**: format implicit, prefix incremental, politică înregistrare și sumar final cu salvare atomică.
   - Poate fi redeschis oricând de către **Administrator** din **Administrare → Deschide Installer**, iar gestiunile pot fi filtrate după **Pavilion** și **Tip gestiune**.

10. **Design minimalist pastel & 4 teme comutabile**
   - Interfață curată, iconițe și texte simple, accente pastel pentru roluri, statusuri și alerte.
   - 4 teme comutabile la click (2 variante light: *Light Sky*, *Light Warm* + 2 variante dark: *Dark Graphite*, *Dark OLED*) și închidere rapidă cu tasta `Escape` pe toate ferestrele modale.

11. **Modul Conformitate MApN (NOU în `v1.5.0`)**
   - Aliniat la legislația în vigoare privind gestiunea și inventarierea patrimoniului în MApN: **Ordin M.256/2024** (*Norme Fi.-12*, M.Of. 769/2025), **Ordin M.25/2012**, **Ordin M.92/2013**, **Ordin M.207/2021**, **Ordin M.87/2009** și **Ordin M.64/2024**.
   - **Clasificare NATO/MApN (Clasele I-V, inclusiv Clasa III-A)**, regim **la serviciu / la stoc**, stare tehnică/calitate, durată normală de funcționare, termen de valabilitate și **export nativ Excel (`.xlsx`, font Times New Roman)** pentru *Situația informativă cu existentul la 31.12* (Anexa nr. 4 Fi.-12).
   - **Evidență exemplare pe serie individuală (`S/N`, `Nr. inventar`, `Cod bare individual`, scadență metrologie)** cu recunoaștere directă la scanare în terminalul Scanner (Fi.-12 art. 59).
   - **Inventariere oficială Fi.-12**: calendar automat cu alertă OZU (`-15 zile`), validare automată a incompatibilității gestionarului în comisie (`Fi.-12 art. 13`), declarație gestionar pre-inventar printabilă (`Anexa 3`), înghețare gestiune cu blocare mișcări (`409`) și excepție marcată *„În timpul inventarierii”* (`art. 23`), plus liste separate printabile (*magazie*, *în folosință*, *deteriorate/declasare*, *în afara unității/misiuni > 60 zile*).
   - **Predare-primire gestiune & garanții gestionari (M.25/2012 & Legea 22/1969)** cu Proces-Verbal de predare-primire printabil.
   - **Declasare & casare (M.92/2013 & M.207/2021)** cu flux de avizare CFP / Juridic / Comandant, urmărire termen de 20 zile și scădere automată din stoc.
   - **Dosar diferențe și răspundere materială (M.64/2024)** pentru minusuri/plusuri, cercetare administrativă, angajament de plată și decizie de imputare.
   - **Documente tipizate printabile** din istoricul mișcărilor (*NIR*, *Bon de consum*, *Bon de predare-transfer-restituire*).

---

## Pornire rapidă On-Premises

> Pentru ghidul detaliat (inclusiv `systemd`, Windows Firewall, Nginx HTTPS și backup), citiți **[TUTORIAL_INSTALARE.md](./TUTORIAL_INSTALARE.md)**.

### 1. Descărcare cod sursă

```bash
git clone https://github.com/CiubotaruBogdan/StocGest.git
cd StocGest
```

### 2. Varianta A · Docker Compose (Recomandată)

```bash
cp .env.example .env
docker compose up -d --build
```

Aplicația pornește automat și este disponibilă la:
- Local: `http://localhost:3000`
- În rețeaua instituției (LAN): `http://<IP-SERVER>:3000`

### 3. Varianta B · Direct cu Node.js (`>= 18`, recomandat `v20` / `v22` LTS)

**Linux / macOS:**
```bash
chmod +x start.sh
./start.sh
```

**Windows (Dublu-click sau Command Prompt / PowerShell):**
```bat
start.bat
```

---

## Conturi inițiale de test

La prima pornire pe o bază de date goală, aplicația creează conturile inițiale (schimbați parola de Administrator imediat în producție!):

| Rol | Utilizator | Parolă | Status inițial |
|---|---|---|---|
| **Administrator** | `admin` | `admin123` | Aprobat |
| **Gestionar** | `gestionar` | `gest123` | Aprobat |
| **Verificator** | `verificator` | `verif123` | Aprobat *(arondat la `G-02`, `G-03`, `ANG-001`, `ANG-002`)* |
| **Utilizator** | `utilizator` | `user123` | Aprobat |
| *(Exemplu cerere nouă)* | `maria.ionescu` | `parola123` | **În așteptare aprobare** |

---

## Structura proiectului

```text
StocGest/
├── server/                    # Backend Express + TypeScript + SQLite (better-sqlite3)
│   └── src/
│       ├── db/                # Schema bazei de date SQLite + date inițiale
│       ├── middleware/        # Autentificare JWT locală + control acces pe roluri
│       ├── routes/            # API REST: setup, auth, warehouses, persons, verifications, globalOptions, products, stock, dashboard, settings
│       └── utils/             # Generator incremental coduri de bare + export CSV UTF-8 BOM
├── client/                    # Frontend React + Vite + TypeScript + Tailwind CSS (Pastel + Night Mode)
│   └── src/
│       ├── components/        # BarcodeDisplay, LabelPrintModal, ProductFormModal, StockOperationModal, Layout
│       ├── hooks/             # useBarcodeScanner (USB HID + Serial COM), useSoundFeedback (Web Audio offline)
│       └── pages/             # SetupWizard (Installer), Login, Dashboard, Scanner, Gestiuni, Persoane, VerifierPortal, Produse, Generator, Opțiuni, Mișcări, Admin
├── docs/screenshots/          # Capturi de ecran (Mod Zi & Mod Night)
├── data/                      # Director persistent pentru baza de date locală stocgest.db
├── TUTORIAL_INSTALARE.md      # Ghid complet pas-cu-pas de instalare on-premises
├── Dockerfile                 # Build multi-stage Docker
├── docker-compose.yml         # Orchestrare Docker cu volum persistent ./data
├── start.sh                   # Script pornire rapidă Linux / macOS
├── start.bat                  # Script pornire rapidă Windows
└── .env.example               # Model fișier de configurare locală
```
