"""The Redis channel layer with its socket timeouts and blocking-pop timeout set from the settings."""

from channels_redis.core import RedisChannelLayer as BaseRedisChannelLayer


class CustomRedisChannelLayer(BaseRedisChannelLayer):
    """``brpop_timeout`` (30 s, not channels_redis' 5: long-lived sockets wait long for a message) and
    the socket timeouts of every host, passed to the connection pools."""

    brpop_timeout = 30

    def __init__(self, *args, brpop_timeout=None, socket_timeout=None, socket_connect_timeout=None, **kwargs):
        hosts = kwargs.get("hosts")
        if hosts is not None:
            new_hosts = []
            for host in hosts:
                if isinstance(host, dict):
                    host_cfg = host.copy()
                    if socket_timeout is not None:
                        host_cfg["socket_timeout"] = socket_timeout
                    if socket_connect_timeout is not None:
                        host_cfg["socket_connect_timeout"] = socket_connect_timeout
                    host_cfg.setdefault("retry_on_timeout", True)
                    host_cfg.setdefault("health_check_interval", 30)
                    host_cfg.setdefault("socket_keepalive", True)
                    new_hosts.append(host_cfg)
                else:
                    host_cfg = {
                        "address": host,
                        "retry_on_timeout": True,
                        "health_check_interval": 30,
                        "socket_keepalive": True,
                    }
                    if socket_timeout is not None:
                        host_cfg["socket_timeout"] = socket_timeout
                    if socket_connect_timeout is not None:
                        host_cfg["socket_connect_timeout"] = socket_connect_timeout
                    new_hosts.append(host_cfg)
            kwargs["hosts"] = new_hosts

        preserved_brpop = brpop_timeout  # not a keyword of the base class

        super().__init__(*args, **kwargs)

        if preserved_brpop is not None:
            self.brpop_timeout = preserved_brpop

        if socket_timeout is not None or socket_connect_timeout is not None:
            for host_config in self.hosts:
                if not isinstance(host_config, dict):
                    continue
                if socket_timeout is not None:
                    host_config["socket_timeout"] = socket_timeout
                if socket_connect_timeout is not None:
                    host_config["socket_connect_timeout"] = socket_connect_timeout
                host_config.setdefault("retry_on_timeout", True)
                host_config.setdefault("health_check_interval", 30)
                host_config.setdefault("socket_keepalive", True)
