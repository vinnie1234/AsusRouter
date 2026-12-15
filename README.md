# ASUS Router Studio — Home Assistant App (Add-on)

Een moderne, **Ubiquiti UniFi-stijl** interface en controller voor ASUS-routers met **ASUSWRT** of **Asuswrt-Merlin** (specifiek geoptimaliseerd voor de **RT-AX88U**), verpakt als een **Home Assistant App (Add-on)** met **Ingress**-ondersteuning.

---

## Functies (alles in 1 versie)
- **UniFi-stijl Dashboard:** Live WAN download/upload-grafiek, CPU/RAM/temperatuur-telemetry, uptime, publiek IP en snelle toggles.
- **Topologie & AiMesh:** Overzicht van Internet → RT-AX88U → AiMesh-nodes en draadloze/bekabelde apparaten.
- **Apparatenbeheer (Clients):** Zoeken, filteren op Wi-Fi band (2.4 GHz / 5 GHz / Bekabeld), signaalsterkte (RSSI), link-snelheid, internet pauzeren/blokkeren en Wake-on-LAN.
- **Wi-Fi & Gastnetwerken:** Radio's en gastnetwerken schakelen + directe **Wi-Fi QR-code** om te scannen.
- **VPN & Netwerk:** OpenVPN & WireGuard clients/servers schakelen, Port Forwarding, DDNS en (via optionele SSH) Merlin VPN Director-status.
- **Firmware Update Checker (RT-AX88U):** Vergelijkt je huidige Asuswrt-Merlin versie automatisch met de nieuwste officiële release, toont release notes en geeft een veilige downloadlink + directe link naar het officiële upgrade-scherm.
- **Merlin Syslog & Services:** Live router-logs (via LAN-only SSH), services herstarten (`wireless`, `firewall`, `dnsmasq`, `httpd`), LEDs schakelen en router rebooten.
- **Demo-modus:** Volledig klikbare preview-modus als je nog geen routergegevens hebt ingevuld.

---

## Installatie in Home Assistant OS
1. Ga in Home Assistant naar **Instellingen → Apps (Add-ons) → App Store**.
2. Klik rechtsboven op het menu (**⋮**) → **Opslagruimten (Repositories)**.
3. Voeg deze repository toe:
   ```text
   https://github.com/vinnie1234/AsusRouter
   ```
4. Ververs / open **ASUS Router Studio** in de store en klik op **Installeren**.
5. Vul bij **Configuratie** je router-IP (meestal `192.168.1.1`), gebruikersnaam en wachtwoord in.
6. Zet **Toon in zijbalk** aan en start de app. Hij opent via **Ingress** direct in Home Assistant én in de Home Assistant Companion App!

---

## Veilige SSH instellen op Asuswrt-Merlin (geen toegang van buitenaf)
SSH is **optioneel**, maar geeft toegang tot je Merlin systeemlogs (`/tmp/syslog.log`), exacte temperaturen, VPN Director-regels en extra netwerkstats.

Zo zet je SSH veilig aan op je **RT-AX88U** zodat niemand vanaf internet erbij kan:
1. Open je router → **Administration → System → Service (SSH Daemon)**.
2. **Enable SSH:** Kies **`LAN only`** *(zet dit NOOIT op `LAN & WAN`)*.
3. **Allow SSH Port Forwarding:** **`No`**.
4. **Allow SSH password login:** **`No`** *(als je een SSH-sleutel gebruikt — sterk aanbevolen)*.
5. Genereer op je pc (PowerShell) een sleutelpaar:
   ```powershell
   ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\asus_merlin_ed25519 -C "ha-asusrouter"
   ```
   - Plak de inhoud van `asus_merlin_ed25519.pub` in het veld **Authorized Keys** op de router.
   - Plak de inhoud van `asus_merlin_ed25519` (de private key) in de Home Assistant App-configuratie bij `ssh_private_key` en zet `ssh_enabled: true`.

> Omdat SSH op **LAN only** staat, is poort 22 op het internet volledig dicht. Al het SSH-verkeer blijft lokaal tussen Home Assistant en je router — ook als je zelf buitenshuis via Home Assistant kijkt.

---

## Lokaal ontwikkelen / testen (Windows)

### Frontend
```bash
cd asusrouter-ui/frontend
npm install
npm run dev
```

### Backend (optioneel met lokale Python 3.12+)
```bash
cd asusrouter-ui/backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8099
```
Zonder routerverbinding of met `DEMO_MODE=true` draait de backend automatisch in Demo-modus.
