"""Create the Extra Room transaction code and fill it on charges that
were posted without one.

Extra Room was a folio charge type before Transaction Code listed it.
Seeding every missing code then failed on that select, so Towel and the
other codes that did not exist yet could not be posted either.
"""

import frappe


def execute():
	from kamra.ledger import CHARGE_TYPE_TO_CODE, ensure_default_transaction_codes
	ensure_default_transaction_codes()
	for charge_type, (code, *_rest) in CHARGE_TYPE_TO_CODE.items():
		if not frappe.db.exists("Transaction Code", code):
			continue
		frappe.db.sql(
			"""
			UPDATE `tabFolio Charge`
			SET transaction_code = %s
			WHERE charge_type = %s
			  AND (transaction_code IS NULL OR transaction_code = '')
			""",
			(code, charge_type),
		)
