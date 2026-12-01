from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SyncJob


def enqueue(session: AsyncSession, *, doctype: str, method: str, ref_id: str, label: str, payload: dict) -> SyncJob:
    """Add an outbox row in the caller's transaction; the worker picks it up after commit."""
    job = SyncJob(doctype=doctype, method=method, ref_id=ref_id, label=label, payload=payload)
    session.add(job)
    return job
