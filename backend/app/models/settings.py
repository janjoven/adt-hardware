from sqlalchemy import Boolean, CheckConstraint, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.types import UpdatedAt


class AppSettings(Base):
    """Single-row terminal + ERPNext configuration (id is always 1)."""

    __tablename__ = "settings"
    __table_args__ = (CheckConstraint("id = 1", name="settings_singleton"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    mode: Mapped[str] = mapped_column(String(8), nullable=False, default="demo")  # demo | live
    site_url: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    api_key: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    api_secret_enc: Mapped[str] = mapped_column(Text, nullable=False, default="")  # Fernet ciphertext
    company: Mapped[str] = mapped_column(String(140), nullable=False)
    warehouse: Mapped[str] = mapped_column(String(140), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="PHP")
    pos_profile: Mapped[str] = mapped_column(String(140), nullable=False)
    pos_opening_entry: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    vat_account: Mapped[str] = mapped_column(String(140), nullable=False, default="Output VAT 12% - IG")
    sync_paused: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[UpdatedAt]
