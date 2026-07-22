"""
Custom channel layer configuration for Channels + Redis.
Extends channels_redis to support longer brpop_timeout and extended socket timeouts
to prevent spurious timeout errors during WebSocket inactivity and network delays.
"""
from channels_redis.core import RedisChannelLayer as BaseRedisChannelLayer


class CustomRedisChannelLayer(BaseRedisChannelLayer):
    """
    Redis channel layer with configurable brpop_timeout and socket timeouts.

    The default brpop_timeout=5 causes issues with long-lived WebSocket
    connections that may not receive messages for extended periods.
    This implementation increases the default to 30 seconds and adds socket
    timeout configuration to handle network delays gracefully.
    """

    brpop_timeout = 30  # Increased from default 5 seconds

    def __init__(self, *args, brpop_timeout=None, socket_timeout=None, socket_connect_timeout=None, **kwargs):
        # Ensure timeouts and brpop_timeout are included in the configuration
        # passed to the base class so that connection pools are created with
        # the desired socket timeouts instead of mutating them after init.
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
                    # Improve resiliency on intermittent network/redis stalls.
                    host_cfg.setdefault("retry_on_timeout", True)
                    host_cfg.setdefault("health_check_interval", 30)
                    host_cfg.setdefault("socket_keepalive", True)
                    new_hosts.append(host_cfg)
                else:
                    # Convert URL/string hosts to dict so socket options are applied.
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

        # Do not pass `brpop_timeout` to the base constructor (it doesn't
        # accept it as a kwarg). Preserve the value and apply it after base
        # initialization so tests and runtime can observe it on the instance.
        preserved_brpop = brpop_timeout

        super().__init__(*args, **kwargs)

        if preserved_brpop is not None:
            self.brpop_timeout = preserved_brpop

        # Keep hosts updated on the instance as well for any runtime checks.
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
