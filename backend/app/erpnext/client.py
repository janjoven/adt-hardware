"""Thin async client for the Frappe / ERPNext REST API (token auth, v14/v15)."""

import json
import re
from dataclasses import dataclass
from urllib.parse import quote

import httpx

TIMEOUT = httpx.Timeout(20.0, connect=10.0)
_TAG = re.compile(r"<[^>]+>")


class ErpError(Exception):
    """A failed ERPNext call. `retryable` errors are worth trying again later."""

    def __init__(self, message: str, *, status: int | None = None, retryable: bool = False):
        super().__init__(message)
        self.status = status
        self.retryable = retryable


@dataclass(frozen=True)
class ErpCredentials:
    site_url: str
    api_key: str
    api_secret: str

    @property
    def complete(self) -> bool:
        return bool(self.site_url and self.api_key and self.api_secret)


def _is_retryable(status: int) -> bool:
    # 429 rate limit, 5xx server trouble. 417 is Frappe's ValidationError: retrying won't help.
    return status == 429 or (status >= 500 and status != 501)


def frappe_error_message(res: httpx.Response) -> str:
    """Best human-readable message from a Frappe error response."""
    try:
        data = res.json()
    except ValueError:
        text = _TAG.sub("", res.text or "").strip()
        return f"HTTP {res.status_code}: {text[:300]}" if text else f"HTTP {res.status_code}"

    messages: list[str] = []
    raw = data.get("_server_messages")
    if raw:
        try:
            for entry in json.loads(raw):
                try:
                    msg = json.loads(entry).get("message", "")
                except (ValueError, AttributeError):
                    msg = str(entry)
                if msg:
                    messages.append(_TAG.sub("", msg).strip())
        except ValueError:
            pass
    if not messages and data.get("exception"):
        # "frappe.exceptions.ValidationError: Item Group Foo not found"
        messages.append(str(data["exception"]).strip().splitlines()[-1])
    if not messages and isinstance(data.get("message"), str):
        messages.append(data["message"])
    if not messages and data.get("exc_type"):
        messages.append(str(data["exc_type"]))
    detail = "; ".join(m for m in messages if m) or res.reason_phrase
    return f"HTTP {res.status_code}: {detail}"[:1000]


class ErpClient:
    """Token auth when the credentials carry an API key; otherwise call login() first (session cookie)."""

    def __init__(self, creds: ErpCredentials, transport: httpx.AsyncBaseTransport | None = None):
        headers = {"Accept": "application/json"}
        if creds.api_key:
            headers["Authorization"] = f"token {creds.api_key}:{creds.api_secret}"
        self._http = httpx.AsyncClient(
            base_url=creds.site_url.rstrip("/"),
            headers=headers,
            timeout=TIMEOUT,
            transport=transport,
        )

    async def __aenter__(self) -> "ErpClient":
        return self

    async def __aexit__(self, *exc) -> None:
        await self._http.aclose()

    async def _call(self, method: str, path: str, body: dict | None = None, params: dict | None = None) -> dict:
        try:
            res = await self._http.request(method, path, json=body, params=params)
        except httpx.TimeoutException as e:
            raise ErpError(f"Timed out reaching ERPNext ({type(e).__name__})", retryable=True) from e
        except httpx.TransportError as e:
            raise ErpError(f"Could not reach ERPNext: {e}", retryable=True) from e
        if res.is_success:
            try:
                return res.json()
            except ValueError as e:
                raise ErpError("ERPNext returned a non-JSON response; check the site URL.", status=res.status_code) from e
        raise ErpError(frappe_error_message(res), status=res.status_code, retryable=_is_retryable(res.status_code))

    @staticmethod
    def _resource(doctype: str, name: str | None = None) -> str:
        path = f"/api/resource/{quote(doctype)}"
        return f"{path}/{quote(name, safe='')}" if name is not None else path

    async def logged_user(self) -> str:
        return (await self._call("GET", "/api/method/frappe.auth.get_logged_user")).get("message", "")

    async def login(self, user: str, password: str) -> None:
        """Password login (session cookie). Used by the one-time ERPNext setup, not by the sync."""
        try:
            res = await self._http.post("/api/method/login", data={"usr": user, "pwd": password, "device": "mobile"})  # mobile: API session, no CSRF token
        except httpx.TransportError as e:
            raise ErpError(f"Could not reach ERPNext: {e}", retryable=True) from e
        if not res.is_success:
            raise ErpError(frappe_error_message(res), status=res.status_code)

    async def post_method(self, method: str, **params) -> object:
        """POST a whitelisted server method; returns its `message`."""
        return (await self._call("POST", f"/api/method/{method}", body=params)).get("message")

    async def get_list(self, doctype: str, filters: list | dict | None = None, fields: list[str] | None = None, limit: int = 0) -> list[dict]:
        params = {"fields": json.dumps(fields or ["name"]), "limit_page_length": limit}
        if filters:
            params["filters"] = json.dumps(filters)
        return (await self._call("GET", self._resource(doctype), params=params)).get("data", [])

    async def exists(self, doctype: str, name: str) -> bool:
        try:
            await self.get_doc(doctype, name)
            return True
        except ErpError as e:
            if e.status == 404:
                return False
            raise

    async def call_method(self, method: str, **params) -> object:
        """GET a whitelisted server method; returns its `message`."""
        return (await self._call("GET", f"/api/method/{method}", params=params)).get("message")

    async def get_doc(self, doctype: str, name: str) -> dict:
        return (await self._call("GET", self._resource(doctype, name))).get("data", {})

    async def insert(self, doctype: str, doc: dict) -> dict:
        return (await self._call("POST", self._resource(doctype), doc)).get("data", {})

    async def update(self, doctype: str, name: str, doc: dict) -> dict:
        return (await self._call("PUT", self._resource(doctype, name), doc)).get("data", {})
