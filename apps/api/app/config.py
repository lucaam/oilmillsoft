from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Oil Mill API"
    environment: str = "dev"
    database_url: str = "postgresql+psycopg://oilmill:oilmill@localhost:5432/oilmill"

    model_config = SettingsConfigDict(env_prefix="OILMILL_", env_file=".env")


@lru_cache
def get_settings() -> Settings:
    return Settings()
