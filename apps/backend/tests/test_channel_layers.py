from config.channel_layers import CustomRedisChannelLayer


def test_custom_redis_channel_layer_initializes_without_connection_kwargs():
    layer = CustomRedisChannelLayer(
        hosts=[{"address": "redis://localhost:6379/0"}],
        brpop_timeout=30,
        socket_timeout=30,
        socket_connect_timeout=10,
    )

    assert layer.brpop_timeout == 30
    assert layer.hosts[0]["address"] == "redis://localhost:6379/0"
    assert layer.hosts[0]["socket_timeout"] == 30
    assert layer.hosts[0]["socket_connect_timeout"] == 10
