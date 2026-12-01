from datetime import datetime

from pydantic import BaseModel, ConfigDict


class SyncJobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    doctype: str
    method: str
    ref_id: str
    label: str
    status: str
    attempts: int
    last_error: str
    erp_name: str
    payload: dict
    created_at: datetime
    synced_at: datetime | None


class SyncJobList(BaseModel):
    queued: int
    failed: int
    jobs: list[SyncJobOut]


class SyncRunOut(BaseModel):
    processed: int
    synced: int
    failed: int
    retrying: int
    skipped_reason: str
    errors: list[str]


class RequeueOut(BaseModel):
    requeued: int
