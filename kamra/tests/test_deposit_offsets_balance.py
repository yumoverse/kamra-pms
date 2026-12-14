"""Security deposit does not reduce folio balance when deposit_offsets_balance is off."""

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from kamra.folio import _recalculate, deposit_offsets_balance, folio_deposit_held
from kamra.tests.audit_fixtures import (
	make_property,
	make_reservation,
	make_room,
	make_room_type,
)


class TestDepositOffsetsBalance(IntegrationTestCase):
	def setUp(self):
		self.PROP = f"DEP-OFFSET-{frappe.generate_hash(length=8)}"
		make_property(self.PROP, deposit_offsets_balance=0, security_deposit_amount=1000)
		rt = make_room_type(self.PROP)
		suffix = abs(hash(self._testMethodName)) % 900 + 100
		room = make_room(self.PROP, rt, f"DO{suffix}")
		self.res = make_reservation(
			self.PROP,
			rt,
			"2026-06-01",
			"2026-06-03",
			status="Confirmed",
			room=room,
		)
		from kamra.folio import open_folio

		self.folio_name = open_folio(self.res)
		self.folio = frappe.get_doc("Folio", self.folio_name)

	def _post_sample_bill_and_deposit(self):
		self.folio.append("charges", {
			"posting_date": "2026-06-01",
			"charge_type": "Misc",
			"description": "Test",
			"qty": 1,
			"rate": 500,
			"amount": 500,
			"gst_rate": 0,
		})
		self.folio.append("payments", {
			"posting_date": "2026-06-01",
			"payment_kind": "Security Deposit",
			"mode": "Cash",
			"amount": 1000,
		})

	def test_deposit_does_not_reduce_balance_when_flag_off(self):
		self.assertFalse(deposit_offsets_balance(self.PROP))
		self._post_sample_bill_and_deposit()
		_recalculate(self.folio)
		self.assertEqual(folio_deposit_held(self.folio), 1000.0)
		self.assertEqual(self.folio.balance, 500.0)

	def test_deposit_reduces_balance_when_flag_on(self):
		self._post_sample_bill_and_deposit()
		with patch("kamra.folio.deposit_offsets_balance", return_value=True):
			_recalculate(self.folio)
		self.assertEqual(self.folio.balance, -500.0)

	def test_deposit_refund_does_not_make_the_guest_owe(self):
		from kamra.folio import folio_paid_on_bill

		self._post_sample_bill_and_deposit()
		self.folio.append("payments", {
			"posting_date": "2026-06-02",
			"payment_kind": "Payment",
			"mode": "Cash",
			"amount": 500,
		})
		self.folio.append("payments", {
			"posting_date": "2026-06-03",
			"payment_kind": "Refund",
			"mode": "Cash",
			"amount": -1000,
			"reference": "Security deposit refund DEP-1: Refund of overpayment at check-out",
		})
		_recalculate(self.folio)
		self.assertEqual(self.folio.balance, 0.0)
		self.assertEqual(folio_paid_on_bill(self.folio), 500.0)
		self.assertEqual(folio_deposit_held(self.folio), 0.0)