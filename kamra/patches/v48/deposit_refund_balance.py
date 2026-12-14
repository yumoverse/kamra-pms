"""A deposit refund must not leave the guest owing the deposit.

When the deposit does not reduce the folio balance, giving it back was
counted as a refund of the room payment. Open folios on those properties
are recalculated so a returned deposit is not a balance due.
"""

import frappe


def execute():
	if not frappe.db.has_column("Property", "deposit_offsets_balance"):
		return
	props = frappe.get_all(
		"Property", filters={"deposit_offsets_balance": 0}, pluck="name")
	if not props:
		return
	from kamra.folio import _recalculate

	for name in frappe.get_all(
		"Folio",
		filters={"property": ("in", props), "status": "Open"},
		pluck="name",
	):
		doc = frappe.get_doc("Folio", name)
		_recalculate(doc)
		doc.db_update()
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- patch persists corrected folio balances
