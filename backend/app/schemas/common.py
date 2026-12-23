from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class ErrorBody(BaseModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class BootstrapIn(BaseModel):
    organization_name: str = Field(min_length=2, max_length=200)
    full_name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)
    full_name: str = Field(min_length=2, max_length=200)
    invite_token: str | None = None


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: "UserOut"


class UserOut(ORMModel):
    id: uuid.UUID
    email: EmailStr
    full_name: str
    title: str | None = None
    is_platform_admin: bool = False
    created_at: datetime


class SessionOut(ORMModel):
    id: uuid.UUID
    user_agent: str | None = None
    ip_address: str | None = None
    created_at: datetime
    expires_at: datetime
    revoked_at: datetime | None = None


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str
    new_password: str = Field(min_length=10, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=10, max_length=200)


class OrganizationOut(ORMModel):
    id: uuid.UUID
    name: str
    slug: str
    country: str | None = None
    settings: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class OrgCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    country: str | None = Field(default="AE", min_length=2, max_length=2)


class OrgUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    country: str | None = Field(default=None, min_length=2, max_length=2)
    settings: dict[str, Any] | None = None


class MemberOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: EmailStr
    role: str
    created_at: datetime | None = None


class MemberUpdateIn(BaseModel):
    role: str


class InviteCreateIn(BaseModel):
    email: EmailStr
    role: str = "member"
    project_id: uuid.UUID | None = None
    project_role: str | None = None


class InviteOut(ORMModel):
    id: uuid.UUID
    email: EmailStr
    role: str
    created_at: datetime
    expires_at: datetime
    accepted_at: datetime | None = None
    invite_token: str | None = None


class InviteAcceptIn(BaseModel):
    token: str
    full_name: str | None = None
    password: str | None = Field(default=None, min_length=10, max_length=200)


class ProjectCreateIn(BaseModel):
    organization_id: uuid.UUID
    name: str = Field(min_length=2, max_length=250)
    code: str = Field(min_length=2, max_length=40)
    description: str | None = None
    contract_value: Decimal | None = None
    currency: str = "AED"
    start_date: date | None = None
    end_date: date | None = None
    client_name: str | None = None
    contractor_name: str | None = None
    consultant_name: str | None = None
    location: str | None = None
    contract_type: str | None = None


class ProjectUpdateIn(BaseModel):
    name: str | None = None
    description: str | None = None
    status: str | None = None
    contract_value: Decimal | None = None
    currency: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    client_name: str | None = None
    contractor_name: str | None = None
    consultant_name: str | None = None
    location: str | None = None
    contract_type: str | None = None
    retention_percent: Decimal | None = None
    vat_percent: Decimal | None = None
    advance_recovery_percent: Decimal | None = None
    settings: dict[str, Any] | None = None


class ProjectOut(ORMModel):
    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    code: str
    description: str | None = None
    status: str
    contract_value: Decimal | None = None
    currency: str
    start_date: date | None = None
    end_date: date | None = None
    client_name: str | None = None
    contractor_name: str | None = None
    consultant_name: str | None = None
    location: str | None = None
    contract_type: str | None = None
    retention_percent: Decimal
    vat_percent: Decimal
    created_at: datetime


class ProjectMemberIn(BaseModel):
    user_id: uuid.UUID
    role: str


class ProjectMemberOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: EmailStr
    role: str
    created_at: datetime


class MeContextOut(BaseModel):
    user: UserOut
    organizations: list[OrganizationOut]
    project_count: int = 0
