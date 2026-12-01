from sqlalchemy import Boolean, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.types import CreatedAt, Money


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (Index("ux_customers_name_lower", text("lower(name)"), unique=True),)

    name: Mapped[str] = mapped_column(String(140), primary_key=True)
    price_list: Mapped[str] = mapped_column(String(80), nullable=False, default="Standard Selling")
    terms: Mapped[str] = mapped_column(String(20), nullable=False, default="COD")
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    customer_type: Mapped[str] = mapped_column(String(12), nullable=False, default="Company")  # Company | Individual
    phone: Mapped[str] = mapped_column(String(40), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(140), nullable=False, default="")
    address: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # 0 = cash only. Charge-to-account sales are allowed up to this outstanding balance (base currency).
    credit_limit: Mapped[Money]
    erp_name: Mapped[str] = mapped_column(String(140), nullable=False, default="")  # ERPNext docname once synced
    erp_sync_status: Mapped[str] = mapped_column(String(16), nullable=False, default="Queued")
    created_at: Mapped[CreatedAt]


class PosProfile(Base):
    __tablename__ = "pos_profiles"

    name: Mapped[str] = mapped_column(String(140), primary_key=True)
    warehouse: Mapped[str] = mapped_column(String(140), nullable=False)
