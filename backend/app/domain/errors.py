from __future__ import annotations


class MaterialError(ValueError):
    """materials/order.json (or the attached invoice) violates the expected invariants."""


class ScenarioConfigError(ValueError):
    """backend/data/demo_states.json or the demo invoices are inconsistent."""


class OrderNotFoundError(LookupError):
    """Requested order number does not exist in this prototype."""


class StateNotFoundError(LookupError):
    """Requested demo state id is not in the whitelist."""


class InvoiceNotIssuedError(LookupError):
    """The requested demo state has no invoice yet."""


class DemoDisabledError(PermissionError):
    """Demo mode is switched off: only the default state is exposed."""
