"""ERPNext outbox: list jobs, run the sync now, and requeue failed jobs."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal, get_session
from app.erpnext.sync import run_pending
from app.models import Item, SyncJob
from app.schemas.sync import RequeueOut, SyncJobList, SyncJobOut, SyncRunOut

router = APIRouter(prefix="/sync", tags=["sync"])


@router.get("/jobs", response_model=SyncJobList)
async def list_jobs(
    status: Literal["queued", "synced", "failed"] | None = None,
    limit: int = Query(100, ge=1, le=500),
    session: AsyncSession = Depends(get_session),
):
    counts = dict(
        (await session.execute(select(SyncJob.status, func.count()).group_by(SyncJob.status))).all()
    )
    stmt = select(SyncJob).order_by(SyncJob.id.desc()).limit(limit)
    if status:
        stmt = stmt.where(SyncJob.status == status)
    jobs = (await session.scalars(stmt)).all()
    return SyncJobList(queued=counts.get("queued", 0), failed=counts.get("failed", 0), jobs=jobs)


@router.post("/run", response_model=SyncRunOut)
async def run_now(limit: int = Query(50, ge=1, le=200)):
    """Push due jobs now instead of waiting for the worker's next poll."""
    r = await run_pending(SessionLocal, limit=limit)
    return SyncRunOut(
        processed=r.processed,
        synced=r.synced,
        failed=r.failed,
        retrying=r.retrying,
        skipped_reason=r.skipped_reason,
        errors=r.errors[:20],
    )


async def _requeue(session: AsyncSession, where) -> list[SyncJob]:
    jobs = (
        await session.scalars(
            update(SyncJob)
            .where(where)
            .values(status="queued", attempts=0, next_attempt_at=func.now(), last_error="")
            .returning(SyncJob)
        )
    ).all()
    item_codes = {j.ref_id for j in jobs if j.doctype == "Item"}
    if item_codes:
        await session.execute(update(Item).where(Item.item_code.in_(item_codes)).values(erp_sync_status="Queued"))
    await session.commit()
    return list(jobs)


@router.post("/jobs/{job_id}/retry", response_model=SyncJobOut)
async def retry_job(job_id: int, session: AsyncSession = Depends(get_session)):
    job = await session.get(SyncJob, job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Sync job {job_id} not found")
    if job.status == "synced":
        raise HTTPException(status.HTTP_409_CONFLICT, "Job is already synced.")
    jobs = await _requeue(session, SyncJob.id == job_id)
    return jobs[0]


@router.post("/retry-failed", response_model=RequeueOut)
async def retry_failed(session: AsyncSession = Depends(get_session)):
    jobs = await _requeue(session, SyncJob.status == "failed")
    return RequeueOut(requeued=len(jobs))
