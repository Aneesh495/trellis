"""
HTTP and WebSocket client for Trellis real-time collaboration daemon.
"""

import io
import json
import math
import urllib.request
import urllib.error
from typing import Dict, List, Any, Optional


class TrellisClient:
    def __init__(self, host: str = "127.0.0.1", port: int = 8080, *, timeout: float = 10.0):
        """Limit how long each blocking socket operation may wait, in seconds."""
        if not math.isfinite(timeout) or timeout <= 0:
            raise ValueError("Trellis timeout must be finite and positive.")
        self.timeout = timeout
        self.host = host
        self.port = port
        # A URL authority must enclose an IPv6 literal in brackets.
        authority_host = f"[{host}]" if ":" in host and not host.startswith("[") else host
        self.base_url = f"http://{authority_host}:{port}"

    def get_health(self) -> Dict[str, Any]:
        """
        Queries server health status and version.
        """
        url = f"{self.base_url}/health"
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=self.timeout) as response:
            return json.loads(response.read().decode("utf-8"))

    def get_sessions(self) -> List[Dict[str, Any]]:
        """
        Retrieves active collaboration session summaries.
        """
        url = f"{self.base_url}/api/sessions"
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=self.timeout) as response:
            return json.loads(response.read().decode("utf-8"))

    def eval(self, formula: str, session_id: str = "default", sheet_name: Optional[str] = None) -> Any:
        """
        Evaluates a formula remotely on the server.
        """
        url = f"{self.base_url}/api/eval"
        payload = {
            "formula": formula,
            "sessionId": session_id
        }
        if sheet_name:
            payload["sheetName"] = sheet_name

        data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST"
        )

        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as response:
                res_data = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            # The daemon sends evaluation errors as JSON on HTTP 400.
            content_type = (exc.headers or {}).get("Content-Type", "").partition(";")[0].strip().lower()
            if exc.code == 400 and content_type == "application/json" and exc.fp is not None:
                original_body = exc.read()
                try:
                    problem = json.loads(original_body)
                except (UnicodeError, ValueError):
                    problem = None
                if isinstance(problem, dict) and isinstance(problem.get("error"), str) and problem["error"]:
                    exc.close()
                    raise RuntimeError(f"Server evaluation error: {problem['error']}") from exc
                # Preserve the HTTPError body for other kinds of 400 responses.
                exc.close()
                raise urllib.error.HTTPError(
                    exc.url, exc.code, exc.reason, exc.headers, io.BytesIO(original_body)
                ) from exc
            raise
        if isinstance(res_data, dict) and "error" in res_data:
            raise RuntimeError(f"Server evaluation error: {res_data['error']}")
        if not isinstance(res_data, dict) or "result" not in res_data:
            raise RuntimeError("Invalid server evaluation response: missing a result field")
        return res_data["result"]
