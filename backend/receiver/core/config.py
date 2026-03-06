from pydantic_settings import BaseSettings, SettingsConfigDict
from urllib.parse import urlparse

class Settings(BaseSettings):
    PROJECT_NAME: str = "DeepFlow Backend"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"
    EXTERNAL_API_URL: str = "http://sensor-api:8001" # Default fallback placeholder

    model_config = SettingsConfigDict(env_file=".env")

settings = Settings()


def external_api_ws_base_url(external_api_url: str | None = None) -> str:
    """
    Convert EXTERNAL_API_URL (http[s]://host:port) into ws[s]://host:port.
    """
    u = external_api_url or settings.EXTERNAL_API_URL
    p = urlparse(u)
    if not p.scheme or not p.netloc:
        raise ValueError(f"Invalid EXTERNAL_API_URL: {u!r}")
    scheme = "wss" if p.scheme == "https" else "ws"
    return f"{scheme}://{p.netloc}"

