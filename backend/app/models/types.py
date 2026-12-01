from datetime import datetime
from decimal import Decimal
from typing import Annotated

from sqlalchemy import DateTime, Numeric, func
from sqlalchemy.orm import mapped_column

# Money in base currency (PHP), 2 dp.
Money = Annotated[Decimal, mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))]
# Quantities allow decimals (meters of wire, kg of nails).
Qty = Annotated[Decimal, mapped_column(Numeric(14, 3), nullable=False, default=Decimal("0"))]
CreatedAt = Annotated[datetime, mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)]
UpdatedAt = Annotated[
    datetime,
    mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False),
]
