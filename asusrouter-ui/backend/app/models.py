from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class TelemetryPoint(BaseModel):
    timestamp: str
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0
    cpu_percent: float = 0.0
    ram_percent: float = 0.0
    temp_cpu: float | None = None
    temp_2g: float | None = None
    temp_5g: float | None = None
    clients_online: int = 0


class WanInfo(BaseModel):
    connected: bool = False
    ip: str = "—"
    gateway: str = "—"
    dns: list[str] = Field(default_factory=list)
    connection_type: str = "DHCP"
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0
    total_rx_gb: float = 0.0
    total_tx_gb: float = 0.0
    link_speed_mbps: int | None = None
    ddns_host: str | None = None


class SystemMetrics(BaseModel):
    model: str = "RT-AX88U"
    hostname: str = "RT-AX88U"
    firmware: str = "—"
    merlin_build: str = "—"
    uptime_seconds: int = 0
    boot_time: str | None = None
    cpu_percent: float = 0.0
    cpu_cores: list[float] = Field(default_factory=list)
    ram_percent: float = 0.0
    ram_used_mb: float = 0.0
    ram_total_mb: float = 1024.0
    temp_cpu: float | None = None
    temp_2g: float | None = None
    temp_5g: float | None = None
    led_enabled: bool = True
    load_avg: list[float] = Field(default_factory=list)


class ClientDevice(BaseModel):
    mac: str
    name: str
    ip: str = "—"
    connection_type: Literal["wired", "2.4GHz", "5GHz", "6GHz", "unknown"] = "unknown"
    node_mac: str | None = None
    rssi: int | None = None
    tx_rate_mbps: float | None = None
    rx_rate_mbps: float | None = None
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0
    online: bool = True
    blocked: bool = False
    vendor: str | None = None
    guest: bool = False


class WlanNetwork(BaseModel):
    id: str
    band: Literal["2.4GHz", "5GHz", "6GHz"]
    slot: int = 0
    ssid: str
    enabled: bool = True
    is_guest: bool = False
    hidden: bool = False
    auth_mode: str = "WPA2/WPA3-Personal"
    password: str | None = None
    clients_count: int = 0
    channel: int | None = None
    bandwidth: str | None = None


class VpnItem(BaseModel):
    id: str
    unit: int = 1
    kind: Literal["openvpn_client", "openvpn_server", "wireguard_client", "wireguard_server"]
    name: str
    enabled: bool = False
    state: str = "disconnected"
    ip: str | None = None
    remote: str | None = None
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0
    description: str | None = None


class MeshNode(BaseModel):
    mac: str
    name: str
    model: str
    ip: str = "—"
    firmware: str = "—"
    is_main: bool = False
    online: bool = True
    backhaul_type: str = "Root"
    rssi: int | None = None
    clients_count: int = 0


class PortForwardRule(BaseModel):
    name: str
    protocol: str = "TCP"
    external_port: str
    internal_ip: str
    internal_port: str
    enabled: bool = True


class VpnDirectorRule(BaseModel):
    enabled: bool = True
    description: str
    local_ip: str
    remote_ip: str = ""
    iface: str = "OVPN1"


class FirmwareStatus(BaseModel):
    model: str = "RT-AX88U"
    current_version: str = "—"
    is_merlin: bool = True
    latest_version: str | None = None
    update_available: bool = False
    release_url: str = "https://www.asuswrt-merlin.net/download"
    download_url: str = "https://sourceforge.net/projects/asuswrt-merlin/files/RT-AX88U/Release/"
    release_notes: str | None = None
    web_upgrade_url: str = "https://192.168.1.1:8443/Advanced_FirmwareUpgrade_Content.asp"
    checked_at: str | None = None
    source: str = "sourceforge"
    error: str | None = None


class SshStatus(BaseModel):
    enabled: bool = False
    connected: bool = False
    entware_installed: bool = False
    host_fingerprint: str | None = None
    error: str | None = None
    vpn_director_rules: list[VpnDirectorRule] = Field(default_factory=list)


class ConnectionInfo(BaseModel):
    mode: Literal["live", "demo"] = "demo"
    demo_reason: str | None = None
    connected: bool = True
    last_updated: str
    poll_interval_seconds: int = 5
    router_host: str = "192.168.1.1"
    web_ui_url: str = "https://192.168.1.1:8443"
    last_error: str | None = None


class RouterSnapshot(BaseModel):
    connection: ConnectionInfo
    system: SystemMetrics
    wan: WanInfo
    telemetry: list[TelemetryPoint] = Field(default_factory=list)
    clients: list[ClientDevice] = Field(default_factory=list)
    wlans: list[WlanNetwork] = Field(default_factory=list)
    vpns: list[VpnItem] = Field(default_factory=list)
    mesh_nodes: list[MeshNode] = Field(default_factory=list)
    port_forwards: list[PortForwardRule] = Field(default_factory=list)
    ssh: SshStatus = Field(default_factory=SshStatus)


class LedActionRequest(BaseModel):
    enabled: bool


class WlanActionRequest(BaseModel):
    id: str
    enabled: bool


class VpnActionRequest(BaseModel):
    id: str
    enabled: bool


class ClientBlockRequest(BaseModel):
    mac: str
    blocked: bool


class WolRequest(BaseModel):
    mac: str


class ServiceRestartRequest(BaseModel):
    service: Literal["wireless", "firewall", "httpd", "dnsmasq", "wan"]


class ActionResponse(BaseModel):
    ok: bool
    message: str
