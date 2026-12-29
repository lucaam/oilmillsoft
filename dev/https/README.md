# HTTPS in sviluppo

Serve solo per provare la PWA (installazione, push, ricaricamento offline) su un telefono o un tablet della LAN. Su `http://localhost:5176` il browser considera già sicuro il contesto: lì non serve.

```sh
OILMILL_DEV_HOST=192.168.1.10 \
VITE_ALLOWED_HOSTS=192.168.1.10 \
OILMILL_CSRF_TRUSTED_ORIGINS=https://192.168.1.10:8443 \
docker compose -f docker-compose.yml -f dev/https/compose.yml up -d
```

- Sul dispositivo apri `http://192.168.1.10:8081/oilmill-ca.crt` e installa il certificato come spiegato in `infra/https/README.md` ("Modalità internal"), poi apri `https://192.168.1.10:8443`.
- Con la rete dell'host (`dev/compose.linux.yml`) aggiungi `OILMILL_DEV_UPSTREAM=host.docker.internal:5176` e, solo su Linux, `extra_hosts: ["host.docker.internal:host-gateway"]` nel servizio `https`.
- Il push in sviluppo vuole le chiavi VAPID nel `.env` (`manage.py generate_vapid_keys`) e internet.
