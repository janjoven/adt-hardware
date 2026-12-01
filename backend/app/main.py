from fastapi import Depends, FastAPI

from app.config import settings as app_config
from app.deps import get_current_user
from app.routers import auth, customers, health, invoices, items, reference, reports, settings, sync, users

# The interactive docs list every endpoint; keep them off a live server.
_docs = not app_config.is_production

app = FastAPI(
    title="IRONGRID POS API",
    version="0.2.0",
    docs_url="/api/docs" if _docs else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if _docs else None,
)

API_PREFIX = "/api/v1"
# Open: health check and login. auth.router guards its own routes.
app.include_router(health.router, prefix=API_PREFIX)
app.include_router(auth.router, prefix=API_PREFIX)

# Everything else needs a logged-in cashier (manager-only routes check the role themselves).
_logged_in = [Depends(get_current_user)]
for r in (items, customers, invoices, reports, reference, settings, sync, users):
    app.include_router(r.router, prefix=API_PREFIX, dependencies=_logged_in)
