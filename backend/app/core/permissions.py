from __future__ import annotations

from enum import StrEnum


class RoleKey(StrEnum):
    ORG_OWNER = "org_owner"
    ORG_ADMIN = "org_admin"
    SUPERVISOR = "supervisor"
    PROJECT_MANAGER = "project_manager"
    SENIOR_QS = "senior_qs"
    QS = "qs"
    CONSULTANT = "consultant"
    RESIDENT_ENGINEER = "resident_engineer"
    SITE_ENGINEER = "site_engineer"
    DOCUMENT_CONTROLLER = "document_controller"
    CONTRACTOR_REP = "contractor_rep"
    READ_ONLY_AUDITOR = "read_only_auditor"


class Cap(StrEnum):
    ORG_MANAGE = "org.manage"
    ORG_MEMBERS = "org.members"
    PROJECT_CREATE = "project.create"
    PROJECT_MANAGE = "project.manage"
    PROJECT_SETTINGS = "project.settings"
    PROJECT_VIEW = "project.view"
    TEAM_MANAGE = "team.manage"
    TEAM_VIEW = "team.view"
    DOCUMENTS_UPLOAD = "documents.upload"
    DOCUMENTS_VIEW = "documents.view"
    DOCUMENTS_DELETE = "documents.delete"
    BRAIN_SEARCH = "brain.search"
    BRAIN_VIEW = "brain.view"
    AGENTS_PERSONAL_CHAT = "agents.personal.chat"
    AGENTS_SPECIALIST_CREATE = "agents.specialist.create"
    AGENTS_SPECIALIST_CONFIGURE = "agents.specialist.configure"
    AGENTS_SPECIALIST_DISABLE = "agents.specialist.disable"
    AGENTS_VIEW_ANY = "agents.view.any"
    TASKS_CREATE = "tasks.create"
    TASKS_VIEW_OWN = "tasks.view.own"
    TASKS_VIEW_ALL = "tasks.view.all"
    TASKS_ASSIGN = "tasks.assign"
    TASKS_CANCEL = "tasks.cancel"
    APPROVALS_REQUEST = "approvals.request"
    APPROVALS_REVIEW = "approvals.review"
    APPROVALS_DECIDE = "approvals.decide"
    APPROVALS_CONFIGURE = "approvals.configure"
    APPROVALS_VIEW_ALL = "approvals.view.all"
    BOQ_VIEW = "boq.view"
    BOQ_CREATE = "boq.create"
    BOQ_ADJUST = "boq.adjust"
    BOQ_APPROVE_ADJUSTMENT = "boq.approve.adjustment"
    DRAWINGS_UPLOAD = "drawings.upload"
    DRAWINGS_VIEW = "drawings.view"
    DRAWINGS_COMPARE = "drawings.compare"
    DRAWINGS_APPROVE = "drawings.approve"
    WIR_VIEW = "wir.view"
    WIR_CREATE = "wir.create"
    WIR_REVIEW = "wir.review"
    WIR_APPROVE = "wir.approve"
    MIR_VIEW = "mir.view"
    MIR_CREATE = "mir.create"
    MIR_REVIEW = "mir.review"
    MIR_APPROVE = "mir.approve"
    VARIATIONS_VIEW = "variations.view"
    VARIATIONS_CREATE = "variations.create"
    VARIATIONS_REVIEW = "variations.review"
    VARIATIONS_APPROVE = "variations.approve"
    CLAIMS_VIEW = "claims.view"
    CLAIMS_CREATE = "claims.create"
    CLAIMS_REVIEW = "claims.review"
    CLAIMS_APPROVE = "claims.approve"
    PAYMENTS_VIEW = "payments.view"
    PAYMENTS_CREATE = "payments.create"
    PAYMENTS_AUDIT = "payments.audit"
    PAYMENTS_CERTIFY = "payments.certify"
    TIMELINE_VIEW = "timeline.view"
    AUDIT_VIEW = "audit.view"
    OFFICE_VIEW = "office.view"
    DASHBOARD_VIEW = "dashboard.view"
    SUPERVISOR_CONSOLE = "supervisor.console"


_VIEW_ONLY = {
    Cap.PROJECT_VIEW, Cap.TEAM_VIEW, Cap.DOCUMENTS_VIEW, Cap.BRAIN_VIEW,
    Cap.BOQ_VIEW, Cap.DRAWINGS_VIEW, Cap.WIR_VIEW, Cap.MIR_VIEW,
    Cap.VARIATIONS_VIEW, Cap.CLAIMS_VIEW, Cap.PAYMENTS_VIEW,
    Cap.TIMELINE_VIEW, Cap.DASHBOARD_VIEW, Cap.OFFICE_VIEW, Cap.TASKS_VIEW_OWN,
}

_ALL = set(Cap)

ROLE_CAPABILITIES: dict[RoleKey, set[Cap]] = {
    RoleKey.ORG_OWNER: _ALL,
    RoleKey.ORG_ADMIN: _ALL - {Cap.ORG_MANAGE},
    RoleKey.SUPERVISOR: _VIEW_ONLY
    | {
        Cap.PROJECT_MANAGE, Cap.TEAM_MANAGE, Cap.DOCUMENTS_UPLOAD,
        Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT, Cap.AGENTS_SPECIALIST_CREATE,
        Cap.AGENTS_SPECIALIST_CONFIGURE, Cap.AGENTS_SPECIALIST_DISABLE,
        Cap.AGENTS_VIEW_ANY, Cap.TASKS_CREATE, Cap.TASKS_VIEW_ALL, Cap.TASKS_ASSIGN,
        Cap.TASKS_CANCEL, Cap.APPROVALS_REQUEST, Cap.APPROVALS_REVIEW,
        Cap.APPROVALS_DECIDE, Cap.APPROVALS_CONFIGURE, Cap.APPROVALS_VIEW_ALL,
        Cap.BOQ_CREATE, Cap.BOQ_ADJUST, Cap.BOQ_APPROVE_ADJUSTMENT,
        Cap.DRAWINGS_UPLOAD, Cap.DRAWINGS_COMPARE, Cap.DRAWINGS_APPROVE,
        Cap.WIR_CREATE, Cap.WIR_REVIEW, Cap.WIR_APPROVE,
        Cap.MIR_CREATE, Cap.MIR_REVIEW, Cap.MIR_APPROVE,
        Cap.VARIATIONS_CREATE, Cap.VARIATIONS_REVIEW, Cap.VARIATIONS_APPROVE,
        Cap.CLAIMS_CREATE, Cap.CLAIMS_REVIEW, Cap.CLAIMS_APPROVE,
        Cap.PAYMENTS_CREATE, Cap.PAYMENTS_AUDIT, Cap.PAYMENTS_CERTIFY,
        Cap.AUDIT_VIEW, Cap.SUPERVISOR_CONSOLE,
    },
    RoleKey.PROJECT_MANAGER: _VIEW_ONLY
    | {
        Cap.TEAM_VIEW, Cap.DOCUMENTS_UPLOAD, Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT,
        Cap.TASKS_CREATE, Cap.TASKS_VIEW_ALL, Cap.TASKS_ASSIGN, Cap.TASKS_CANCEL,
        Cap.APPROVALS_REQUEST, Cap.APPROVALS_VIEW_ALL,
        Cap.BOQ_CREATE, Cap.BOQ_ADJUST,
        Cap.DRAWINGS_UPLOAD, Cap.DRAWINGS_COMPARE,
        Cap.WIR_CREATE, Cap.MIR_CREATE,
        Cap.VARIATIONS_CREATE, Cap.CLAIMS_CREATE, Cap.PAYMENTS_CREATE,
        Cap.SUPERVISOR_CONSOLE,
    },
    RoleKey.SENIOR_QS: _VIEW_ONLY
    | {
        Cap.DOCUMENTS_UPLOAD, Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT,
        Cap.TASKS_CREATE, Cap.TASKS_VIEW_ALL, Cap.APPROVALS_REQUEST, Cap.APPROVALS_REVIEW,
        Cap.APPROVALS_DECIDE, Cap.APPROVALS_VIEW_ALL,
        Cap.BOQ_CREATE, Cap.BOQ_ADJUST, Cap.BOQ_APPROVE_ADJUSTMENT,
        Cap.DRAWINGS_UPLOAD, Cap.DRAWINGS_COMPARE,
        Cap.WIR_CREATE, Cap.WIR_REVIEW, Cap.MIR_CREATE, Cap.MIR_REVIEW,
        Cap.VARIATIONS_CREATE, Cap.VARIATIONS_REVIEW, Cap.VARIATIONS_APPROVE,
        Cap.CLAIMS_CREATE, Cap.CLAIMS_REVIEW,
        Cap.PAYMENTS_CREATE, Cap.PAYMENTS_AUDIT, Cap.PAYMENTS_CERTIFY,
    },
    RoleKey.QS: _VIEW_ONLY
    | {
        Cap.DOCUMENTS_UPLOAD, Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT,
        Cap.TASKS_CREATE, Cap.APPROVALS_REQUEST, Cap.APPROVALS_REVIEW,
        Cap.BOQ_CREATE, Cap.BOQ_ADJUST,
        Cap.DRAWINGS_UPLOAD, Cap.DRAWINGS_COMPARE,
        Cap.WIR_CREATE, Cap.MIR_CREATE,
        Cap.VARIATIONS_CREATE, Cap.CLAIMS_CREATE,
        Cap.PAYMENTS_CREATE, Cap.PAYMENTS_AUDIT,
    },
    RoleKey.CONSULTANT: _VIEW_ONLY
    | {
        Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT, Cap.TASKS_CREATE,
        Cap.APPROVALS_REVIEW, Cap.APPROVALS_DECIDE, Cap.APPROVALS_VIEW_ALL,
        Cap.DRAWINGS_COMPARE, Cap.DRAWINGS_APPROVE,
        Cap.WIR_REVIEW, Cap.WIR_APPROVE, Cap.MIR_REVIEW, Cap.MIR_APPROVE,
        Cap.VARIATIONS_REVIEW, Cap.VARIATIONS_APPROVE,
        Cap.CLAIMS_REVIEW, Cap.CLAIMS_APPROVE,
    },
    RoleKey.RESIDENT_ENGINEER: _VIEW_ONLY
    | {
        Cap.DOCUMENTS_UPLOAD, Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT,
        Cap.TASKS_CREATE, Cap.TASKS_VIEW_ALL,
        Cap.APPROVALS_REVIEW, Cap.APPROVALS_DECIDE, Cap.APPROVALS_VIEW_ALL,
        Cap.WIR_REVIEW, Cap.WIR_APPROVE, Cap.MIR_REVIEW, Cap.MIR_APPROVE,
        Cap.VARIATIONS_REVIEW, Cap.CLAIMS_REVIEW,
    },
    RoleKey.SITE_ENGINEER: _VIEW_ONLY
    | {
        Cap.DOCUMENTS_UPLOAD, Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT,
        Cap.TASKS_CREATE, Cap.WIR_CREATE, Cap.MIR_CREATE,
        Cap.VARIATIONS_CREATE, Cap.APPROVALS_REQUEST,
    },
    RoleKey.DOCUMENT_CONTROLLER: _VIEW_ONLY
    | {
        Cap.DOCUMENTS_UPLOAD, Cap.DOCUMENTS_DELETE, Cap.DRAWINGS_UPLOAD,
        Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT, Cap.TASKS_CREATE,
    },
    RoleKey.CONTRACTOR_REP: _VIEW_ONLY
    | {
        Cap.DOCUMENTS_UPLOAD, Cap.BRAIN_SEARCH, Cap.AGENTS_PERSONAL_CHAT,
        Cap.TASKS_CREATE, Cap.APPROVALS_REQUEST,
        Cap.WIR_CREATE, Cap.VARIATIONS_CREATE, Cap.CLAIMS_CREATE, Cap.PAYMENTS_CREATE,
    },
    RoleKey.READ_ONLY_AUDITOR: _VIEW_ONLY | {Cap.AUDIT_VIEW, Cap.TASKS_VIEW_ALL, Cap.APPROVALS_VIEW_ALL},
}

_HIGH_IMPACT_CAPS = {
    Cap.BOQ_APPROVE_ADJUSTMENT, Cap.VARIATIONS_APPROVE, Cap.PAYMENTS_CERTIFY,
    Cap.WIR_APPROVE, Cap.MIR_APPROVE, Cap.CLAIMS_APPROVE, Cap.DRAWINGS_APPROVE,
}


def capabilities_for_roles(roles: list[RoleKey]) -> set[Cap]:
    caps: set[Cap] = set()
    for role in roles:
        caps |= ROLE_CAPABILITIES.get(role, set())
    return caps


def role_rank(role: RoleKey) -> int:
    order = [
        RoleKey.READ_ONLY_AUDITOR, RoleKey.CONTRACTOR_REP, RoleKey.SITE_ENGINEER,
        RoleKey.DOCUMENT_CONTROLLER, RoleKey.QS, RoleKey.CONSULTANT,
        RoleKey.RESIDENT_ENGINEER, RoleKey.PROJECT_MANAGER, RoleKey.SENIOR_QS,
        RoleKey.SUPERVISOR, RoleKey.ORG_ADMIN, RoleKey.ORG_OWNER,
    ]
    return order.index(role)
