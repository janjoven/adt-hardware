from datetime import datetime

from sqlalchemy import DateTime, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.types import CreatedAt, UpdatedAt


class SyncJob(Base):
    """Outbox row: one ERPNext REST call waiting to be made by the worker."""

    __tablename__ = "sync_jobs"
    __table_args__ = (Index("ix_sync_jobs_status_next", "status", "next_attempt_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    doctype: Mapped[str] = mapped_column(String(40), nullable=False)  # Item | Customer | Sales Invoice | Payment Entry
    method: Mapped[str] = mapped_column(String(6), nullable=False)  # POST | PUT
    ref_id: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="queued")  # queued | synced | failed
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    next_attempt_at: Mapped[CreatedAt]
    last_error: Mapped[str] = mapped_column(Text, nullable=False, default="")
    erp_name: Mapped[str] = mapped_column(String(140), nullable=False, default="")
    synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]
