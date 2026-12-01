"""ERPNext client + push logic against a stubbed ERPNext (httpx.MockTransport). No DB needed."""

import json

import httpx
import pytest

from app.erpnext.client import ErpClient, ErpCredentials, ErpError, frappe_error_message
from app.erpnext.sync import _push, backoff
from app.models import SyncJob

CREDS = ErpCredentials("https://erp.example.com", "key123", "sec456")


def _job(method="POST", doctype="Item", ref_id="HW-EL-010") -> SyncJob:
    return SyncJob(doctype=doctype, method=method, ref_id=ref_id, label="x", payload={"item_code": ref_id})


def _server_error(status: int, msg: str, exc_type="ValidationError") -> httpx.Response:
    return httpx.Response(
        status,
        json={"exc_type": exc_type, "_server_messages": json.dumps([json.dumps({"message": f"<b>{msg}</b>"})])},
    )


@pytest.mark.anyio
async def test_token_header_and_logged_user():
    seen = {}

    def handler(req: httpx.Request):
        seen["auth"] = req.headers["authorization"]
        seen["path"] = req.url.path
        return httpx.Response(200, json={"message": "pos@irongrid.ph"})

    async with ErpClient(CREDS, httpx.MockTransport(handler)) as c:
        assert await c.logged_user() == "pos@irongrid.ph"
    assert seen == {"auth": "token key123:sec456", "path": "/api/method/frappe.auth.get_logged_user"}


def test_frappe_error_message_prefers_server_messages():
    assert frappe_error_message(_server_error(417, "Item Group Foo not found")) == "HTTP 417: Item Group Foo not found"
    res = httpx.Response(500, json={"exception": "Traceback...\nfrappe.exceptions.LinkValidationError: Bad link"})
    assert frappe_error_message(res) == "HTTP 500: frappe.exceptions.LinkValidationError: Bad link"
    assert frappe_error_message(httpx.Response(502, text="<h1>Bad Gateway</h1>")) == "HTTP 502: Bad Gateway"


@pytest.mark.anyio
@pytest.mark.parametrize(("status", "retryable"), [(417, False), (403, False), (429, True), (503, True)])
async def test_error_classification(status, retryable):
    async with ErpClient(CREDS, httpx.MockTransport(lambda r: _server_error(status, "nope"))) as c:
        with pytest.raises(ErpError) as ei:
            await c.insert("Item", {})
    assert ei.value.status == status and ei.value.retryable is retryable


@pytest.mark.anyio
async def test_network_error_is_retryable():
    def handler(req):
        raise httpx.ConnectError("refused", request=req)

    async with ErpClient(CREDS, httpx.MockTransport(handler)) as c:
        with pytest.raises(ErpError) as ei:
            await c.logged_user()
    assert ei.value.retryable and ei.value.status is None


@pytest.mark.anyio
async def test_item_post_falls_back_to_put_on_duplicate():
    calls = []

    def handler(req: httpx.Request):
        calls.append((req.method, req.url.raw_path.decode()))
        if req.method == "POST":
            return _server_error(409, "Duplicate", "DuplicateEntryError")
        return httpx.Response(200, json={"data": {"name": "HW-EL-010"}})

    async with ErpClient(CREDS, httpx.MockTransport(handler)) as c:
        data = await _push(c, _job("POST"))
    assert data["name"] == "HW-EL-010"
    assert calls == [("POST", "/api/resource/Item"), ("PUT", "/api/resource/Item/HW-EL-010")]


@pytest.mark.anyio
async def test_item_put_falls_back_to_post_when_missing():
    calls = []

    def handler(req: httpx.Request):
        calls.append(req.method)
        if req.method == "PUT":
            return _server_error(404, "Not found", "DoesNotExistError")
        return httpx.Response(200, json={"data": {"name": "HW/1 #2"}})

    async with ErpClient(CREDS, httpx.MockTransport(handler)) as c:
        assert (await _push(c, _job("PUT", ref_id="HW/1 #2")))["name"] == "HW/1 #2"
    assert calls == ["PUT", "POST"]


@pytest.mark.anyio
async def test_non_item_doctypes_do_not_fall_back():
    async with ErpClient(CREDS, httpx.MockTransport(lambda r: _server_error(409, "dup"))) as c:
        with pytest.raises(ErpError):
            await _push(c, _job("POST", doctype="POS Invoice", ref_id="INV-1"))


def test_name_with_slash_is_escaped():
    assert ErpClient._resource("POS Invoice", "A/B") == "/api/resource/POS%20Invoice/A%2FB"


def test_backoff_grows_and_caps():
    assert [backoff(n).total_seconds() for n in (1, 2, 3)] == [30, 60, 120]
    assert backoff(20).total_seconds() == 3600
