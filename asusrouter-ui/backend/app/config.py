from __future__ import annotations

import json
import os
from pathlib import Path
from pydantic import BaseModel, Field


HA_OPTIONS_PATH = Path("/data/options.json")


class AppConfig(BaseModel):
    router_host: str = Field(default="192.168.1.1")
    router_username: str = Field(default="admin")
    router_password: str = Field(default="")
    router_model: str = Field(default="AUTO")
    use_ssl: bool = Field(default=True)
    router_port: int = Field(default=8443)
    poll_interval_seconds: int = Field(default=2, ge=1, le=60)
    demo_mode: bool = Field(default=False)

    ssh_enabled: bool = Field(default=False)
    ssh_port: int = Field(default=22, ge=1, le=65535)
    ssh_username: str = Field(default="admin")
    ssh_password: str = Field(default="")
    ssh_private_key: str = Field(default="")

    adguard_url: str = Field(default="")
    adguard_username: str = Field(default="")
    adguard_password: str = Field(default="")

    static_dir: str = Field(default="")

    @property
    def is_configured(self) -> bool:
        return bool(self.router_host.strip() and self.router_password.strip())

    @property
    def effective_demo_mode(self) -> bool:
        return self.demo_mode or not self.is_configured

    @property
    def effective_port(self) -> int | None:
        if self.router_port and self.router_port > 0:
            return self.router_port
        return 8443 if self.use_ssl else 80

    @property
    def web_ui_url(self) -> str:
        scheme = "https" if self.use_ssl else "http"
        port = self.effective_port
        if (self.use_ssl and port == 443) or (not self.use_ssl and port == 80):
            return f"{scheme}://{self.router_host}"
        return f"{scheme}://{self.router_host}:{port}"


def _parse_bool(val: str | bool | None, default: bool) -> bool:
    if isinstance(val, bool):
        return val
    if val is None:
        return default
    return str(val).strip().lower() in {"1", "true", "yes", "on"}


def load_config() -> AppConfig:
    data: dict = {}

    if HA_OPTIONS_PATH.exists():
        try:
            data = json.loads(HA_OPTIONS_PATH.read_text(encoding="utf-8"))
        except Exception:
            data = {}

    env_map = {
        "router_host": os.getenv("ROUTER_HOST"),
        "router_username": os.getenv("ROUTER_USERNAME"),
        "router_password": os.getenv("ROUTER_PASSWORD"),
        "router_model": os.getenv("ROUTER_MODEL"),
        "use_ssl": os.getenv("USE_SSL"),
        "router_port": os.getenv("ROUTER_PORT"),
        "poll_interval_seconds": os.getenv("POLL_INTERVAL_SECONDS"),
        "demo_mode": os.getenv("DEMO_MODE"),
        "ssh_enabled": os.getenv("SSH_ENABLED"),
        "ssh_port": os.getenv("SSH_PORT"),
        "ssh_username": os.getenv("SSH_USERNAME"),
        "ssh_password": os.getenv("SSH_PASSWORD"),
        "ssh_private_key": os.getenv("SSH_PRIVATE_KEY"),
        "adguard_url": os.getenv("ADGUARD_URL"),
        "adguard_username": os.getenv("ADGUARD_USERNAME"),
        "adguard_password": os.getenv("ADGUARD_PASSWORD"),
        "static_dir": os.getenv("STATIC_DIR"),
    }

    for key, env_val in env_map.items():
        if env_val is not None and env_val != "":
            data[key] = env_val

    if "use_ssl" in data:
        data["use_ssl"] = _parse_bool(data["use_ssl"], True)
    if "demo_mode" in data:
        data["demo_mode"] = _parse_bool(data["demo_mode"], False)
    if "ssh_enabled" in data:
        data["ssh_enabled"] = _parse_bool(data["ssh_enabled"], False)

    for int_key in ("router_port", "poll_interval_seconds", "ssh_port"):
        if int_key in data and data[int_key] is not None:
            try:
                data[int_key] = int(data[int_key])
            except (TypeError, ValueError):
                data.pop(int_key, None)

    return AppConfig(**{k: v for k, v in data.items() if v is not None})
