"""Turn off deposit-offset balance for Spuds and Bunks; recalc open folios."""

import frappe


def execute():
	frappe.reload_doc("Kamra", "doctype", "Property")
	if not frappe.db.has_column("Property", "deposit_offsets_balance"):
		return
	name = "Spuds and Bunks"
	if not frappe.db.exists("Property", name):
		return
	frappe.db.set_value(
		"Property", name, "deposit_offsets_balance", 0, update_modified=False)
	from kamra.folio import _recalculate

	for row in frappe.get_all(
		"Folio", filters={"property": name, "status": "Open"}, pluck="name"
	):
		doc = frappe.get_doc("Folio", row)
		_recalculate(doc)
		doc.db_update()
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- patch persists property default and folio balances