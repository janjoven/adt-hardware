"""ERPNext outbox sync worker: polls `sync_jobs` and pushes due jobs to ERPNext."""

import asyncio
import logging

from app.config import settings
from app.db import SessionLocal
from app.erpnext.sync import run_pending

logging.basicConfig(level=logging.INFO, format="%(asctime)s [worker] %(message)s")
log = logging.getLogger(__name__)


async def run() -> None:
    log.info("ERPNext sync worker started (poll every %ss)", settings.worker_poll_seconds)
    last_skip = ""
    while True:
        try:
            result = await run_pending(SessionLocal)
            if result.processed:
                log.info(
                    "batch: %s processed, %s synced, %s retrying, %s failed",
                    result.processed, result.synced, result.retrying, result.failed,
                )
            if result.skipped_reason != last_skip:
                if result.skipped_reason:
                    log.info("idle: %s", result.skipped_reason)
                last_skip = result.skipped_reason
            # A full batch means more may be waiting: go again straight away.
            if result.processed >= 50:
                continue
        except Exception:  # keep the worker alive through DB restarts etc.
            log.exception("sync batch crashed")
        await asyncio.sleep(settings.worker_poll_seconds)


if __name__ == "__main__":
    asyncio.run(run())
