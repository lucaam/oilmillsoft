#!/usr/bin/env python3
"""Fake Web Push endpoint for E2E tests.

Records every POST it receives and serves them back on GET /log.
The backend sends encrypted Web Push payloads here instead of real
push services (OILMILL_PUSH_ALLOWED_HOSTS=push-sink, DEBUG=true).

Endpoints:
  POST  /*      record the request; return 201
  GET   /log    return JSON array of received pushes
  DELETE /log   clear the log; return 200
"""
from http.server import BaseHTTPRequestHandler
from socketserver import TCPServer, ThreadingMixIn
import json
import threading
import time

PORT = 9999
_log = []
_lock = threading.Lock()


class ThreadedTCPServer(ThreadingMixIn, TCPServer):
    allow_reuse_address = True
    daemon_threads = True


class PushSink(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass  # silence access log on stdout

    def _send(self, status, body=b'', content_type='text/plain'):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', len(body))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(length) if length > 0 else b''
        entry = {
            'at': time.time(),
            'path': self.path,
            'method': 'POST',
            'content_encoding': self.headers.get('Content-Encoding', ''),
            'content_type': self.headers.get('Content-Type', ''),
            'authorization': self.headers.get('Authorization', ''),
            'ttl': self.headers.get('TTL', ''),
            'urgency': self.headers.get('Urgency', ''),
            'topic': self.headers.get('Topic', ''),
            'body_length': len(body),
        }
        with _lock:
            _log.append(entry)
        self._send(201)

    def do_GET(self):
        if self.path.rstrip('/') == '/log':
            with _lock:
                data = json.dumps(list(_log)).encode()
            self._send(200, data, 'application/json')
        else:
            self._send(404)

    def do_DELETE(self):
        if self.path.rstrip('/') == '/log':
            with _lock:
                _log.clear()
            self._send(200)
        else:
            self._send(404)


if __name__ == '__main__':
    with ThreadedTCPServer(('', PORT), PushSink) as server:
        print(f'push-sink listening on port {PORT}', flush=True)
        server.serve_forever()
