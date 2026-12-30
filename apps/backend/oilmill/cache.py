"""Shared cache on Redis that never turns a Redis outage into a 500.

The cache holds only throttling state (rate limits, login failure counters), so when Redis
is unreachable reads return the default and writes are dropped, with a warning: requests
keep working (fail-open) instead of failing. Only a slot (``add``) is not granted then.
"""

import logging

from django.core.cache.backends.base import DEFAULT_TIMEOUT
from django.core.cache.backends.redis import RedisCache
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

_ERRORS = (RedisError, OSError)


class FailOpenRedisCache(RedisCache):
    def _warn(self, operation):
        logger.warning("Cache %s failed: Redis unreachable, continuing without it", operation, exc_info=True)

    def get(self, key, default=None, version=None):
        try:
            return super().get(key, default, version)
        except _ERRORS:
            self._warn("get")
            return default

    def get_many(self, keys, version=None):
        try:
            return super().get_many(keys, version)
        except _ERRORS:
            self._warn("get_many")
            return {}

    def set(self, key, value, timeout=DEFAULT_TIMEOUT, version=None):
        try:
            return super().set(key, value, timeout, version)
        except _ERRORS:
            self._warn("set")
            return None

    def add(self, key, value, timeout=DEFAULT_TIMEOUT, version=None):
        try:
            return super().add(key, value, timeout, version)
        except _ERRORS:
            self._warn("add")
            return None  # unknown, falsy: a slot is not granted without the cache that counts it (the address lookup's)

    def incr(self, key, delta=1, version=None):
        try:
            return super().incr(key, delta, version)
        except _ERRORS:
            self._warn("incr")
            return 0

    def delete(self, key, version=None):
        try:
            return super().delete(key, version)
        except _ERRORS:
            self._warn("delete")
            return False
