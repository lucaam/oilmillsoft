from fastapi import APIRouter
from pydantic import BaseModel, Field

router = APIRouter(prefix="/customers", tags=["customers"])


class CustomerIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    tax_code: str | None = Field(default=None, max_length=32)


class CustomerOut(CustomerIn):
    id: int


_customers: list[CustomerOut] = []


@router.get("", response_model=list[CustomerOut])
def list_customers() -> list[CustomerOut]:
    return _customers


@router.post("", response_model=CustomerOut)
def create_customer(payload: CustomerIn) -> CustomerOut:
    new_customer = CustomerOut(id=len(_customers) + 1, **payload.model_dump())
    _customers.append(new_customer)
    return new_customer
