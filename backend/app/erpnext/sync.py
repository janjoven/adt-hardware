"""Outbox processing: claim queued sync_jobs and push them to ERPNext.

Shared by the background worker and POST /sync/run. Claims use FOR UPDATE SKIP LOCKED, so
several processes can run this at once without sending a job twice. Jobs for the same record
go out in order: a job waits while an earlier one for the same doctype + ref_id is queued.
A job whose payload holds `{"$erp": <job id>}` placeholders also waits until those jobs have
synced, then gets their ERPNext names substituted in (see app.erpnext.mappers).
"""

import logging
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import and_, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import aliased

from app.erpnext.client import ErpClient, ErpCredentials, ErpError
from app.models import AppSettings, Customer, CustomerPayment, Invoice, Item, SyncJob
from app.services.crypto import decrypt

log = logging.getLogger(__name__)

MAX_ATTEMPTS = 8
BASE_BACKOFF_SECONDS = 30
MAX_BACKOFF_SECONDS = 3600
DEPENDENCY_WAIT_SECONDS = 15
INVOICE_DOCTYPES = ("POS Invoice", "Sales Invoice")  # POS Invoice: jobs queued before 0005
# Master data: create and update fall back to each other, so a replay stays idempotent.
UPSERT_DOCTYPES = ("Item", "Customer")


class Waiting(Exception):
    """The job depends on another job that has not synced yet. Not counted as an attempt."""


def _placeholder_ids(value) -> set[int]:
    if isinstance(value, dict):
        if set(value) == {"$erp"}:
            return {int(value["$erp"])}
        return set().union(*(_placeholder_ids(v) for v in value.values()))
    if isinstance(value, list):
        return set().union(*(_placeholder_ids(v) for v in value))
    return set()


def _substitute(value, names: dict[int, str]):
    if isinstance(value, dict):
        if set(value) == {"$erp"}:
            return names[int(value["$erp"])]
        return {k: _substitute(v, names) for k, v in value.items()}
    if isinstance(value, list):
        return [_substitute(v, names) for v in value]
    return value


async def _resolve_payload(session: AsyncSession, job: SyncJob) -> dict:
    ids = _placeholder_ids(job.payload)
    if not ids:
        return job.payload
    deps = {d.id: d for d in (await session.scalars(select(SyncJob).where(SyncJob.id.in_(ids)))).all()}
    names = {i: d.erp_name for i, d in deps.items() if d.status == "synced" and d.erp_name}
    missing = sorted(ids - names.keys())
    if missing:
        what = ", ".join(
            f"{deps[i].doctype} {deps[i].ref_id} ({deps[i].status})" if i in deps else f"job #{i} (missing)"
            for i in missing
        )
        raise Waiting(f"Waiting for {what} to sync first")
    return _substitute(job.payload, names)


def backoff(attempts: int) -> timedelta:
    return timedelta(seconds=min(BASE_BACKOFF_SECONDS * 2 ** max(attempts - 1, 0), MAX_BACKOFF_SECONDS))


def credentials(cfg: AppSettings) -> ErpCredentials:
    return ErpCredentials(cfg.site_url, cfg.api_key, decrypt(cfg.api_secret_enc))


@dataclass
class RunResult:
    processed: int = 0
    synced: int = 0
    failed: int = 0
    retrying: int = 0
    waiting: int = 0
    skipped_reason: str = ""
    errors: list[str] = field(default_factory=list)


async def _claim(session: AsyncSession) -> SyncJob | None:
    earlier = aliased(SyncJob)
    blocked = exists().where(
        and_(
            earlier.doctype == SyncJob.doctype,
            earlier.ref_id == SyncJob.ref_id,
            earlier.id < SyncJob.id,
            earlier.status == "queued",
        )
    )
    stmt = (
        select(SyncJob)
        .where(SyncJob.status == "queued", SyncJob.next_attempt_at <= func.now(), ~blocked)
        .order_by(SyncJob.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    return await session.scalar(stmt)


async def _fill_payment_account(client: ErpClient, payload: dict) -> dict:
    """Payment Entry needs the cash/bank account to deposit into; ERPNext keeps it on the Mode of Payment."""
    if payload.get("paid_to"):
        return payload
    res = await client.call_method(
        "erpnext.accounts.doctype.sales_invoice.sales_invoice.get_bank_cash_account",
        mode_of_payment=payload["mode_of_payment"],
        company=payload["company"],
    )
    account = res.get("account") if isinstance(res, dict) else None
    if not account:
        mode, company = payload["mode_of_payment"], payload["company"]
        raise ErpError(f"Mode of Payment {mode!r} has no default account for {company!r} in ERPNext.")
    return {**payload, "paid_to": account}


async def _push(client: ErpClient, job: SyncJob, payload: dict | None = None) -> dict:
    """Send one job (`payload` = job.payload with placeholders resolved)."""
    payload = job.payload if payload is None else payload
    if job.doctype == "Payment Entry":
        payload = await _fill_payment_account(client, payload)
    if job.method == "PUT":
        try:
            return await client.update(job.doctype, job.ref_id, payload)
        except ErpError as e:
            if job.doctype in UPSERT_DOCTYPES and e.status == 404:
                return await client.insert(job.doctype, payload)
            raise
    try:
        return await client.insert(job.doctype, payload)
    except ErpError as e:
        # 409 DuplicateEntryError: the record already exists in ERPNext (created there, or a replay).
        if job.doctype in UPSERT_DOCTYPES and e.status == 409:
            return await client.update(job.doctype, job.ref_id, payload)
        raise


async def _set_record_status(session: AsyncSession, job: SyncJob) -> None:
    """Mirror the job outcome onto the POS record it came from."""
    if job.status not in ("synced", "failed"):
        return
    model = {"Item": Item, "Customer": Customer, "Payment Entry": CustomerPayment}.get(job.doctype)
    if job.doctype in INVOICE_DOCTYPES:
        model = Invoice
    if model is None:
        return
    record = await session.get(model, job.ref_id)
    if record is None:
        return
    if job.status == "failed":
        record.erp_sync_status = "Failed"
        return
    if job.doctype == "Customer":
        record.erp_name = job.erp_name
    pending = await session.scalar(
        select(func.count())
        .select_from(SyncJob)
        .where(SyncJob.doctype == job.doctype, SyncJob.ref_id == job.ref_id, SyncJob.status == "queued", SyncJob.id != job.id)
    )
    record.erp_sync_status = "Queued" if pending else "Synced"


async def _process_one(session: AsyncSession, transport: httpx.AsyncBaseTransport | None, result: RunResult) -> bool:
    """Claim and handle one job in its own transaction. Returns False when nothing is left."""
    async with session.begin():
        cfg = await session.get(AppSettings, 1)
        if cfg is None or cfg.sync_paused:
            result.skipped_reason = "Sync is paused."
            return False
        creds = credentials(cfg)
        if cfg.mode == "live" and not creds.complete:
            result.skipped_reason = "Live mode is missing the site URL, API key or API secret."
            return False

        job = await _claim(session)
        if job is None:
            return False

        now = datetime.now(timezone.utc)
        job.attempts += 1
        result.processed += 1
        err: ErpError | None = None
        try:
            payload = await _resolve_payload(session, job)
            if cfg.mode == "demo":
                data = {"name": job.ref_id}
            else:
                async with ErpClient(creds, transport) as client:
                    data = await _push(client, job, payload)
        except Waiting as w:
            job.attempts -= 1
            job.last_error = str(w)
            job.next_attempt_at = now + timedelta(seconds=DEPENDENCY_WAIT_SECONDS)
            result.processed -= 1
            result.waiting += 1
            return True
        except ErpError as e:
            err = e
        except Exception as e:  # a bug here must not wedge the queue on one job
            log.exception("job %s crashed", job.id)
            err = ErpError(f"Unexpected error: {type(e).__name__}: {e}", retryable=True)

        if err is not None:
            job.last_error = str(err)
            if err.retryable and job.attempts < MAX_ATTEMPTS:
                job.next_attempt_at = now + backoff(job.attempts)
                result.retrying += 1
            else:
                job.status = "failed"
                result.failed += 1
            result.errors.append(f"#{job.id} {job.label}: {err}")
            log.warning("job %s (%s %s %s) attempt %s: %s", job.id, job.method, job.doctype, job.ref_id, job.attempts, err)
        else:
            job.status = "synced"
            job.synced_at = now
            job.last_error = ""
            job.erp_name = str(data.get("name") or job.ref_id)[:140]
            result.synced += 1
            log.info("job %s synced: %s %s -> %s", job.id, job.doctype, job.ref_id, job.erp_name)
        await _set_record_status(session, job)
    return True


async def run_pending(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    limit: int = 50,
    transport: httpx.AsyncBaseTransport | None = None,
) -> RunResult:
    """Process up to `limit` due jobs. `transport` lets tests stub ERPNext."""
    result = RunResult()
    async with session_factory() as session:
        for _ in range(limit):
            if not await _process_one(session, transport, result):
                break
    return result
