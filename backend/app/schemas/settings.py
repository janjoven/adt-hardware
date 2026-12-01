from typing import Literal

from pydantic import BaseModel, Field, HttpUrl


class SettingsOut(BaseModel):
    mode: Literal["demo", "live"]
    site_url: str
    api_key_hint: str  # last 4 chars only
    has_api_secret: bool
    company: str
    warehouse: str
    currency: Literal["PHP", "USD"]
    pos_profile: str
    pos_opening_entry: str
    vat_account: str
    currency_symbol: str
    quick_denoms: list[int]


class SettingsUpdate(BaseModel):
    mode: Literal["demo", "live"] | None = None
    site_url: HttpUrl | Literal[""] | None = None
    api_key: str | None = Field(default=None, max_length=255)
    # Omit to keep the stored secret; send "" to clear it.
    api_secret: str | None = Field(default=None, max_length=255)
    company: str | None = Field(default=None, min_length=1, max_length=140)
    warehouse: str | None = Field(default=None, min_length=1, max_length=140)
    currency: Literal["PHP", "USD"] | None = None
    pos_profile: str | None = Field(default=None, min_length=1, max_length=140)
    vat_account: str | None = Field(default=None, min_length=1, max_length=140)


class ConnectionTestIn(BaseModel):
    """Values to test before saving. Omitted or blank fields fall back to the stored ones."""

    site_url: HttpUrl | Literal[""] | None = None
    api_key: str | None = Field(default=None, max_length=255)
    api_secret: str | None = Field(default=None, max_length=255)


class ConnectionCheck(BaseModel):
    label: str
    ok: bool
    detail: str


class ConnectionTestOut(BaseModel):
    ok: bool
    site_url: str
    user: str
    checks: list[ConnectionCheck]
