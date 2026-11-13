"""Development and E2E tools: the debug endpoints (wipe, seed) and ``manage.py seed_e2e``.

They delete operational data, so this app is never loaded in production: ``config.settings``
adds it to INSTALLED_APPS only with OILMILL_ENABLE_DEBUG_ENDPOINTS=true, which requires
OILMILL_DEBUG (the development and E2E stacks), and the production image does not contain it
(apps/backend/.dockerignore). The test settings install it to test it.
"""
