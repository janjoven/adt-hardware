from decimal import Decimal
from typing import Annotated

from pydantic import PlainSerializer

# Exact Decimal inside Python, plain JSON number on the wire (Pydantic defaults to a string).
JsonNum = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]
