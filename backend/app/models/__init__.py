"""All ORM models. Importing this package registers every table on Base.metadata."""

from app.models.catalog import Item, ItemGroup
from app.models.customer import Customer, PosProfile
from app.models.held_order import HeldOrder
from app.models.invoice import CustomerPayment, Invoice, InvoiceLine, InvoicePayment, PaymentAllocation
from app.models.settings import AppSettings
from app.models.shift import Shift
from app.models.sync_job import SyncJob
from app.models.user import User

__all__ = [
    "AppSettings",
    "Customer",
    "CustomerPayment",
    "HeldOrder",
    "Invoice",
    "InvoiceLine",
    "InvoicePayment",
    "Item",
    "ItemGroup",
    "PaymentAllocation",
    "PosProfile",
    "Shift",
    "SyncJob",
    "User",
]
