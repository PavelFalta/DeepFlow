from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    PROJECT_NAME: str = "DeepFlow Backend"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"
    EXTERNAL_API_URL: str = "http://sensor-api:8001" # Default fallback placeholder

    model_config = SettingsConfigDict(env_file=".env")

settings = Settings()

