# ASUS Router Studio

Een moderne **Ubiquiti UniFi-stijl** webinterface en Home Assistant App (Add-on) voor **alle ASUS-routers met Asuswrt-Merlin of ASUSWRT** (zoals de RT-AC86U, RT-AX86U/Pro, RT-AX88U/Pro, GT-AX6000, GT-AX11000, GT-AXE16000, RT-BE88U, GT-BE98 en ZenWiFi-modellen).

Ontwikkeld voor directe weergave in Home Assistant via **Ingress** — live via WebSocket/SSE, zonder trage pagina-herlaadacties en zonder losse port-forwarding naar buiten.

![Overzicht Dashboard](docs/screenshots/dashboard.png)

---

## Belangrijkste functies

- **Realtime Dashboard & Hardware-telemetry:** Live WAN download/upload-grafiek, multi-provider latency (`Microsoft`, `Google`, `Cloudflare`), CPU-cores, geheugengebruik, temperaturen (CPU, 2.4 GHz & 5 GHz radio's), uptime en interactieve router-poortstatus (`WAN`, `LAN 1–8`, `USB 1–2`).
- **Diepgaande Verkeersanalyse:** Overzicht van actief verkeer en applicatie-identificatie (via `bwdpi` Traffic Analyzer of live `conntrack`-sessies), Wi-Fi generaties (`WiFi 4 / 5 / 6`), internet health-tijdlijn en ingebouwde WAN speedtest met historie.
- **Netwerktopologie & AiMesh:** Visuele weergave van Internet → Hoofdrouter → AiMesh-nodes en verbonden bekabelde en draadloze apparaten.
- **Live Apparaatbeheer & Sessie-inspectie:** Zoeken en filteren op band (`Bekabeld`, `5 GHz`, `2.4 GHz`, `Gasten`, `Geblokkeerd`), internetsnelheid per apparaat, hernoemen, internet pauzeren, Wake-on-LAN en een zijpaneel met live verbindingen (`conntrack` incl. hostnamen & dienstlabels) en verbindingsgeschiedenis.
- **Nederlandse Provider Auto-Setup (Vrije Modemkeuze) & VLANs:** 1-klik configuratie voor Nederlandse providers (**KPN**, **KPN + TV Box**, **Odido**, **Ziggo**, **Delta Fiber**, **Caiway**, **XS4ALL**, **Freedom Internet**, **Youfone**, **Budget Thuis**, **Solcon**, **TriNed**, **Kliksafe**, **SKV Veendam**, **Online.nl**). Inclusief Linux bridges (`br0`, `br1`), 802.1Q VLAN-interfaces, actieve routingtabel en `/jffs/scripts/`-overzicht.
- **Wi-Fi Beheer & Buurtscan:** Beheer hoofd- en gastnetwerken (incl. Wi-Fi QR-code) en draai een **Wi-Fi buurtscan** (`2.4 GHz` / `5 GHz` / `6 GHz`) met kanaalbezetting en kanaaladvies.
- **Losse Port Forwarding, Firewall & VPN pagina's:** Eigen **Port Forwarding**-pagina om regels toe te voegen, te bewerken en te verwijderen, losse **Firewall**-instellingen, plus OpenVPN & WireGuard clients/servers en Merlin VPN Director.
- **Universele Firmware Update Checker & Systeembeheer:** Automatische modeldetectie (`AUTO`) die voor jouw specifieke router (bijv. RT-AX88U, RT-AX86U Pro, GT-AX6000, RT-BE88U, etc.) controleert op de nieuwste officiële Asuswrt-Merlin release, live `/tmp/syslog.log` viewer, AMTM/Entware-overzicht en `/jffs/scripts/`.
- **Ingebouwde Demo-modus:** Direct klikbaar te testen zonder verbonden router.

---

## Screenshots

> Alle onderstaande voorbeelden tonen de ingebouwde **Demo-modus** met fictieve netwerkgegevens.

### Verkeersanalyse & Verbindingskwaliteit
![Verkeersanalyse](docs/screenshots/traffic.png)

### Netwerktopologie
![Netwerktopologie](docs/screenshots/topology.png)

### Apparatenlijst & Live Verbindingsinspectie
![Apparatenlijst](docs/screenshots/clients.png)
![Apparaat Details & Conntrack](docs/screenshots/client-detail.png)

### Nederlandse Provider Auto-Setup & VLAN / Bridges
![Nederlandse Provider Auto-Setup en VLAN instellingen](docs/screenshots/nl-providers-vlan.png)

---

## Installatie in Home Assistant OS

1. Ga in Home Assistant naar **Instellingen → Apps (Add-ons) → App Store**.
2. Open rechtsboven het menu (**⋮**) en kies **Opslagruimten (Repositories)**.
3. Voeg deze repository-URL toe:
   ```text
   https://github.com/vinnie1234/AsusRouter
   ```
4. Ververs de App Store, open **ASUS Router Studio** en klik op **Installeren**.
5. Open het tabblad **Configuratie** en vul minimaal in:
   - `router_host`: Het lokale IP-adres van je router (bijv. `192.168.1.1` of `192.168.50.1`).
   - `router_username` & `router_password`: Je router-inloggegevens.
   - `use_ssl` & `router_port`: Standaard `true` op poort `8443` (HTTPS), of `false` op poort `80` (HTTP).
6. Schakel **Toon in zijbalk** in en start de app. De interface opent automatisch via **Home Assistant Ingress** — ook onderweg via de Home Assistant Companion App.

---

## Optioneel: Veilige LAN-only SSH voor extra functies

De basisgegevens werken direct via de ASUS router-API. Voor geavanceerde functies — zoals live `conntrack`-sessies per apparaat, fysieke switchpoorten, Wi-Fi radio-temperaturen, Linux bridges/VLANs, DHCP/DNS/Port Forwarding opslaan, VPN Director en `/tmp/syslog.log` — gebruikt de add-on een lokale SSH-verbinding.

Zo schakel je SSH veilig in zonder toegang vanaf internet:

1. Open de webinterface van je router → **Administration → System → Service (SSH Daemon)**.
2. Zet **Enable SSH** op **`LAN only`** *(kies nooit `LAN & WAN`)*.
3. Zet **Allow SSH Port Forwarding** op **`No`**.
4. Zet **Allow SSH password login** bij voorkeur op **`No`** en gebruik een SSH-sleutel:
   ```powershell
   ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\asus_merlin_ed25519 -C "ha-asusrouter"
   ```
   - Plak de inhoud van `asus_merlin_ed25519.pub` in **Authorized Keys** op de router.
   - Plak de private key (`asus_merlin_ed25519`) bij `ssh_private_key` in de Home Assistant App-configuratie.
5. Vul bij `ssh_enabled: true`, `ssh_port` (standaard `22` of je eigen aangepaste poort) en `ssh_username` dezelfde waarden in als op de router en herstart de app.

> Omdat SSH op **LAN only** staat, blijft de SSH-poort aan de WAN-zijde volledig gesloten. Alle communicatie loopt uitsluitend over je eigen lokale netwerk tussen Home Assistant en de router.

---

## Ondersteunde hardware & firmware

- **Alle Asuswrt-Merlin routers (`386.x`, `388.x` & `3006.102.x`):** Automatische detectie van model (`router_model: AUTO`), Wi-Fi radio's (`2.4 GHz`, `5 GHz`, `6 GHz`), switch-poorten (`WAN`, `LAN`, `USB`) en bijbehorende Merlin firmware-releases (o.a. RT-AC68U/86U/88U, RT-AX56U/58U/68U/86U/88U/Pro, GT-AX6000/11000/AXE16000, RT-BE86U/88U/96U, GT-BE98, ZenWiFi XT8/XT12).
- **Stock ASUSWRT routers:** Basisstatistieken, netwerktopologie en apparatenbeheer via de `asusrouter`-integratie.

---

## Lokaal ontwikkelen

### Frontend (React + Vite + TypeScript)
```bash
cd asusrouter-ui/frontend
npm install
npm run dev
```

### Backend (FastAPI + Python 3.12+)
```bash
cd asusrouter-ui/backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8099
```
Zonder bereikbare router of met `DEMO_MODE=true` start de backend automatisch in de interactieve **Demo-modus**.
