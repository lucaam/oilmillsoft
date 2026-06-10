"""
Socket server for continuous reading from digital scales/weighing devices.
Follows the pattern from forklift-weighs-reader.

This service:
1. Listens on a socket port for raw data from weighing devices (e.g., serial/TCP)
2. Parses the data according to device-specific format
3. Sends parsed data to the Django backend via REST API
4. Handles duplicate detection and error recovery

Device data format (configurable):
  <weight>;<tare>;<customer_code>[;<customer_name>]\r\n\r\n

Example:
  90.0 kg;10.0 kg;C001;John Doe\r\n\r\n
"""

import socket
import select
import datetime
import requests
import json
import logging
import os
from typing import Optional, Dict, List

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


class WeighingDeviceReader:
    """
    Socket server that reads and parses weighing device data.
    """

    def __init__(
        self,
        host: str = "0.0.0.0",
        port: int = 9001,
        backend_url: str = "http://backend:8000/api/v1",
        buffer_size: int = 4096,
        delimiter: str = "\r\n\r\n",
    ):
        self.host = host
        self.port = port
        self.backend_url = backend_url
        self.buffer_size = buffer_size
        self.delimiter = delimiter
        self.connection_list: List[socket.socket] = []
        self.server_socket: Optional[socket.socket] = None
        self.prev_weigh: Optional[Dict] = None
        self.complete_data = ""

    def start(self):
        """Start listening for device connections."""
        self.server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server_socket.bind((self.host, self.port))
        self.server_socket.listen(10)
        self.connection_list.append(self.server_socket)

        logger.info(f"Weighing device server started on {self.host}:{self.port}")

        try:
            self._listen_loop()
        except KeyboardInterrupt:
            logger.info("Shutting down...")
            self.stop()
        except Exception as e:
            logger.error(f"Error in listen loop: {e}")
            self.stop()
            raise

    def stop(self):
        """Stop the server and close all connections."""
        for sock in self.connection_list:
            try:
                sock.close()
            except Exception as e:
                logger.error(f"Error closing socket: {e}")
        self.connection_list.clear()
        logger.info("Server stopped")

    def _listen_loop(self):
        """Main loop: read from devices and process data."""
        while True:
            read_sockets, _, _ = select.select(self.connection_list, [], [])

            for sock in read_sockets:
                now = datetime.datetime.now()
                today = datetime.date.today()
                current_time = now.strftime("%H:%M:%S")
                current_date = today.strftime("%d/%m/%Y")

                if sock == self.server_socket:
                    # New client connection
                    client_sock, addr = self.server_socket.accept()
                    self.connection_list.append(client_sock)
                    logger.info(f"Device connected: {addr}")
                else:
                    # Data from device
                    try:
                        data_encoded = sock.recv(self.buffer_size)
                        if not data_encoded:
                            # Connection closed
                            logger.info("Device disconnected")
                            self.connection_list.remove(sock)
                            sock.close()
                            continue

                        data = data_encoded.decode("utf-8")
                        self.complete_data += data
                        logger.debug(f"Received: {data}")

                    except Exception as e:
                        logger.error(f"Error receiving data: {e}")
                        if sock in self.connection_list:
                            self.connection_list.remove(sock)
                        try:
                            sock.close()
                        except:
                            pass
                        continue

                # Process complete records
                if self.delimiter in self.complete_data:
                    self._process_records(current_date, current_time)

    def _process_records(self, current_date: str, current_time: str):
        """Parse and process complete weighing records."""
        records = self.complete_data.split(self.delimiter)

        # Keep the last incomplete record (if any)
        self.complete_data = records[-1]

        # Process complete records
        for record in records[:-1]:
            if not record.strip():
                continue

            try:
                self._process_record(record, current_date, current_time)
            except Exception as e:
                logger.error(f"Error processing record '{record}': {e}")

    def _process_record(self, record: str, current_date: str, current_time: str):
        """Parse a single weighing record and send to backend."""
        # Format: <weight>;<tare>;<customer_code>[;<customer_name>]
        parts = record.strip().split(";")

        if len(parts) < 3:
            logger.warning(f"Invalid record format: {record}")
            return

        weight_str = parts[0].strip()
        tare_str = parts[1].strip()
        customer_code = parts[2].strip()
        customer_name = parts[3].strip() if len(parts) > 3 else ""

        # Parse weight and tare (remove "kg" suffix if present)
        net_kg = self._parse_weight(weight_str)
        tare_kg = self._parse_weight(tare_str)

        if net_kg is None or tare_kg is None:
            logger.warning(f"Could not parse weight/tare: {weight_str}, {tare_str}")
            return

        # Build payload
        payload = {
            "records": [
                {
                    "occurred_at": f"{current_date}T{current_time}",
                    "net_kg": net_kg,
                    "tare_kg": tare_kg,
                    "customer_code": customer_code,
                    "source": "scale_device",
                    "source_ref": f"{current_date}_{current_time}_{customer_code}",
                    "raw": {
                        "weight_str": weight_str,
                        "tare_str": tare_str,
                        "customer_name": customer_name,
                    }
                }
            ]
        }

        # Duplicate check
        if self.prev_weigh == payload:
            logger.info(f"Duplicate record skipped: {customer_code}")
            return

        # Send to backend
        self._send_to_backend(payload)
        self.prev_weigh = payload

    @staticmethod
    def _parse_weight(weight_str: str) -> Optional[float]:
        """Parse weight string, removing units."""
        # Remove common units
        for unit in ["kg", "g", "lbs", "lb"]:
            weight_str = weight_str.replace(unit, "").strip()

        try:
            return float(weight_str)
        except ValueError:
            return None

    def _send_to_backend(self, payload: Dict):
        """Send weighing data to backend via REST API."""
        try:
            url = f"{self.backend_url}/weighings/ingest/"
            response = requests.post(url, json=payload, timeout=5)

            if response.status_code in [200, 201]:
                logger.info(f"Record sent successfully: {payload['records'][0]['customer_code']}")
            else:
                logger.warning(f"Backend returned {response.status_code}: {response.text}")

        except requests.ConnectionError as e:
            logger.error(f"Connection error to backend: {e}")
        except requests.Timeout:
            logger.error("Timeout connecting to backend")
        except Exception as e:
            logger.error(f"Error sending to backend: {e}")


def main():
    """Main entry point."""
    host = os.getenv("SCALE_HOST", "0.0.0.0")
    port = int(os.getenv("SCALE_PORT", 9001))
    backend_url = os.getenv("BACKEND_URL", "http://backend:8000/api/v1")

    reader = WeighingDeviceReader(
        host=host,
        port=port,
        backend_url=backend_url,
    )
    reader.start()


if __name__ == "__main__":
    main()
