from fastapi import FastAPI

from app.api.routes.customers import router as customers_router
from app.api.routes.health import router as health_router
from app.config import get_settings

settings = get_settings()

app = FastAPI(title=settings.app_name)
app.include_router(health_router)
app.include_router(customers_router, prefix="/api/v1")
