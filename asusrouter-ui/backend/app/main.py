from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .config import load_config
from .models import (
    ActionResponse,
    AdGuardToggleRequest,
    ClientBlockRequest,
    ClientLiveDetail,
    ClientRenameRequest,
    DhcpDnsUpdateRequest,
    FirewallLoggingRequest,
    FirmwareStatus,
    HistoryOverviewResponse,
    LedActionRequest,
    PortForwardAddRequest,
    PortForwardDeleteRequest,
    PortForwardEditRequest,
    RouterSnapshot,
    SecurityUpdateRequest,
    ServiceRestartRequest,
    SpeedTestResult,
    StaticLeaseDeleteRequest,
    StaticLeaseRequest,
    SystemConfigUpdateRequest,
    VlanIptvUpdateRequest,
    VpnActionRequest,
    VpnConfigUpsertRequest,
    VpnExportResponse,
    VpnServerUserRequest,
    WifiScanResponse,
    WlanActionRequest,
    WlanEditRequest,
    WolRequest,
)
from .router_service import RouterService


config = load_config()
router_service = RouterService(config)


@asynccontextmanager
async def lifespan(_: FastAPI):
    await router_service.start()
    try:
        yield
    finally:
        await router_service.stop()


app = FastAPI(
    title="ASUS Router Studio",
    version="1.1.0",
    lifespan=lifespan,
)


@app.get("/api/health")
async def health() -> dict:
    return {
        "status": "ok",
        "mode": "demo" if router_service.is_demo_mode else "live",
        "model": config.router_model,
    }


@app.get("/api/snapshot", response_model=RouterSnapshot)
async def get_snapshot(refresh: bool = Query(default=False)) -> RouterSnapshot:
    if refresh:
        return await router_service.refresh_once(force_heavy=True)
    return await router_service.get_snapshot()


@app.websocket("/api/ws")
async def websocket_stream(websocket: WebSocket) -> None:
    await websocket.accept()
    queue = router_service.subscribe()
    try:
        initial = await router_service.get_snapshot()
        await websocket.send_text(initial.model_dump_json())
        while True:
            snap = await queue.get()
            await websocket.send_text(snap.model_dump_json())
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        router_service.unsubscribe(queue)


@app.get("/api/stream")
async def sse_stream() -> StreamingResponse:
    queue = router_service.subscribe()

    async def event_generator():
        try:
            initial = await router_service.get_snapshot()
            yield f"data: {initial.model_dump_json()}\n\n"
            while True:
                try:
                    snap = await asyncio.wait_for(queue.get(), timeout=15)
                    yield f"data: {snap.model_dump_json()}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            router_service.unsubscribe(queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/clients/{mac}/live", response_model=ClientLiveDetail)
async def get_client_live(
    mac: str,
    range_key: str = Query(default="24h", alias="range"),
) -> ClientLiveDetail:
    try:
        return await router_service.get_client_live_details(mac, range_key=range_key)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/history/overview", response_model=HistoryOverviewResponse)
async def get_history_overview(range_key: str = Query(default="1h", alias="range")) -> HistoryOverviewResponse:
    try:
        return await router_service.get_history_overview(range_key)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/wifi/scan", response_model=WifiScanResponse | None)
async def get_last_wifi_scan() -> WifiScanResponse | None:
    return router_service.get_last_wifi_scan()


@app.post("/api/wifi/scan", response_model=WifiScanResponse)
async def run_wifi_scan() -> WifiScanResponse:
    try:
        return await router_service.scan_wifi_neighbors()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/wifi/auto-fix", response_model=ActionResponse)
async def auto_fix_wifi_channels() -> ActionResponse:
    try:
        return await router_service.auto_fix_wifi_channels()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/diagnostics")
async def get_diagnostics() -> dict:
    try:
        return await router_service.get_diagnostics()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/firmware", response_model=FirmwareStatus)
async def get_firmware() -> FirmwareStatus:
    return await router_service.get_firmware_status(force=False)


@app.post("/api/firmware/check", response_model=FirmwareStatus)
async def check_firmware() -> FirmwareStatus:
    return await router_service.get_firmware_status(force=True)


@app.post("/api/speedtest/run", response_model=SpeedTestResult)
async def run_speedtest() -> SpeedTestResult:
    try:
        return await router_service.run_speedtest()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/logs")
async def get_logs(lines: int = Query(default=120, ge=10, le=500)) -> dict:
    try:
        entries = await router_service.get_logs(lines=lines)
        return {"lines": entries, "ssh_enabled": config.ssh_enabled or router_service.is_demo_mode}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/led", response_model=ActionResponse)
async def action_led(payload: LedActionRequest) -> ActionResponse:
    try:
        return await router_service.set_led(payload.enabled)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/wlan", response_model=ActionResponse)
async def action_wlan(payload: WlanActionRequest) -> ActionResponse:
    try:
        return await router_service.set_wlan(payload.id, payload.enabled)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/wlan-edit", response_model=ActionResponse)
async def action_wlan_edit(payload: WlanEditRequest) -> ActionResponse:
    try:
        return await router_service.update_wlan_config(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/vpn", response_model=ActionResponse)
async def action_vpn(payload: VpnActionRequest) -> ActionResponse:
    try:
        return await router_service.set_vpn(payload.id, payload.enabled)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/vpn/save", response_model=ActionResponse)
async def save_vpn(payload: VpnConfigUpsertRequest) -> ActionResponse:
    try:
        return await router_service.upsert_vpn(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/vpn/{vpn_id}", response_model=ActionResponse)
async def delete_vpn(vpn_id: str) -> ActionResponse:
    try:
        return await router_service.delete_vpn(vpn_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/vpn/{vpn_id}/export", response_model=VpnExportResponse)
async def export_vpn(vpn_id: str) -> VpnExportResponse:
    try:
        return await router_service.export_vpn(vpn_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/vpn/{vpn_id}/users", response_model=ActionResponse)
async def add_vpn_user(vpn_id: str, payload: VpnServerUserRequest) -> ActionResponse:
    try:
        return await router_service.add_vpn_server_user(vpn_id, payload.username, payload.password)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/vpn/{vpn_id}/users/{username}", response_model=ActionResponse)
async def delete_vpn_user(vpn_id: str, username: str) -> ActionResponse:
    try:
        return await router_service.remove_vpn_server_user(vpn_id, username)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/client-block", response_model=ActionResponse)
async def action_client_block(payload: ClientBlockRequest) -> ActionResponse:
    try:
        return await router_service.set_client_block(payload.mac, payload.blocked)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/client-rename", response_model=ActionResponse)
async def action_client_rename(payload: ClientRenameRequest) -> ActionResponse:
    try:
        return await router_service.rename_client(payload.mac, payload.name)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/wol", response_model=ActionResponse)
async def action_wol(payload: WolRequest) -> ActionResponse:
    try:
        return await router_service.wake_on_lan(payload.mac)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/service-restart", response_model=ActionResponse)
async def action_service_restart(payload: ServiceRestartRequest) -> ActionResponse:
    try:
        return await router_service.restart_service(payload.service)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/reboot", response_model=ActionResponse)
async def action_reboot() -> ActionResponse:
    try:
        return await router_service.reboot_router()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/dhcp-dns", response_model=ActionResponse)
async def settings_dhcp_dns(payload: DhcpDnsUpdateRequest) -> ActionResponse:
    try:
        return await router_service.update_dhcp_dns(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/static-lease", response_model=ActionResponse)
async def settings_static_lease_add(payload: StaticLeaseRequest) -> ActionResponse:
    try:
        return await router_service.add_static_lease(payload.mac, payload.ip, payload.name)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/static-lease/delete", response_model=ActionResponse)
async def settings_static_lease_delete(payload: StaticLeaseDeleteRequest) -> ActionResponse:
    try:
        return await router_service.delete_static_lease(payload.mac)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/port-forward", response_model=ActionResponse)
async def settings_port_forward_add(payload: PortForwardAddRequest) -> ActionResponse:
    try:
        return await router_service.add_port_forward(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/port-forward/delete", response_model=ActionResponse)
async def settings_port_forward_delete(payload: PortForwardDeleteRequest) -> ActionResponse:
    try:
        return await router_service.delete_port_forward(payload.index)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/port-forward/edit", response_model=ActionResponse)
async def settings_port_forward_edit(payload: PortForwardEditRequest) -> ActionResponse:
    try:
        return await router_service.edit_port_forward(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/security", response_model=ActionResponse)
async def settings_security(payload: SecurityUpdateRequest) -> ActionResponse:
    try:
        return await router_service.update_security(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/firewall-logging", response_model=ActionResponse)
async def action_firewall_logging(payload: FirewallLoggingRequest) -> ActionResponse:
    try:
        return await router_service.set_firewall_logging(payload.enabled)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/adguard-protection", response_model=ActionResponse)
async def action_adguard_protection(payload: AdGuardToggleRequest) -> ActionResponse:
    try:
        return await router_service.set_adguard_protection(payload.enabled)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/ssh-reset-host-key", response_model=ActionResponse)
async def action_ssh_reset_host_key() -> ActionResponse:
    try:
        return await router_service.reset_ssh_host_key()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/system", response_model=ActionResponse)
async def settings_system(payload: SystemConfigUpdateRequest) -> ActionResponse:
    try:
        return await router_service.update_system_config(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/vlan-iptv", response_model=ActionResponse)
async def settings_vlan_iptv(payload: VlanIptvUpdateRequest) -> ActionResponse:
    try:
        return await router_service.update_vlan_iptv(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/demo/toggle", response_model=RouterSnapshot)
async def toggle_demo_mode(enabled: bool | None = Query(default=None)) -> RouterSnapshot:
    if enabled is None:
        router_service.force_demo_override = not router_service.is_demo_mode
    else:
        router_service.force_demo_override = enabled
    return await router_service.refresh_once()


def _resolve_static_dir() -> Path | None:
    candidates = [
        Path(config.static_dir) if config.static_dir else None,
        Path(__file__).resolve().parent.parent.parent / "frontend" / "dist",
        Path("/app/static"),
    ]
    for path in candidates:
        if path and path.exists() and (path / "index.html").exists():
            return path
    return None


STATIC_ROOT = _resolve_static_dir()
if STATIC_ROOT is not None:
    assets_dir = STATIC_ROOT / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        target = STATIC_ROOT / full_path
        if full_path and target.is_file():
            return FileResponse(target)
        return FileResponse(STATIC_ROOT / "index.html")
