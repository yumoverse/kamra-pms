"""Deleting a reservation removes the stay and the money posted on it."""

from __future__ import annotations

import frappe

from kamra import api
from kamra.tests.audit_fixtures import (
	PROP_A,
	TODAY,
	AuditTestCase,
	d,
	guest_folio,
	make_property,
	make_reservation,
	make_room,
	make_room_type,
)


class DeleteReservationTestCase(AuditTestCase):
	properties = (PROP_A,)

	def setUp(self):
		super().setUp()
		self.at(TODAY, "kamra.folio", "kamra.business_date", "kamra.ledger")
		make_property(PROP_A, business_date=TODAY)
		self.rt = make_room_type(PROP_A, "STD", base_price=1000)
		self.room = make_room(PROP_A, self.rt, "101")
		self.other_room = make_room(PROP_A, self.rt, "102")
		self.res = make_reservation(
			PROP_A, self.rt, d(-1), d(2), status="Checked In", room=self.room)
		self.folio = guest_folio(self.res.name)
		api.add_folio_charge(self.folio, "Laundry", "UT laundry", 200, gst_rate=0)
		api.add_folio_payment(self.folio, "Cash", 50)
		self.task = frappe.get_doc({
			"doctype": "Housekeeping Task",
			"property": PROP_A,
			"room": self.room,
			"task_type": "Checkout Clean",
			"status": "Pending",
			"reservation": self.res.name,
		}).insert(ignore_permissions=True).name
		self.other = make_reservation(
			PROP_A, self.rt, d(3), d(5), status="Confirmed", room=self.other_room)

	def test_delete_removes_the_stay_and_its_money(self):
		self.assertTrue(frappe.db.exists("Folio Ledger Entry", {"folio": self.folio}))
		self.assertEqual(
			frappe.db.get_value("Room", self.room, "occupancy_status"), "Occupied")

		out = api.delete_reservation(self.res.name)

		self.assertEqual(out["deleted"], self.res.name)
		self.assertFalse(frappe.db.exists("Reservation", self.res.name))
		self.assertFalse(frappe.db.exists("Folio", self.folio))
		self.assertFalse(frappe.db.exists("Folio Charge", {"parent": self.folio}))
		self.assertFalse(frappe.db.exists("Folio Ledger Entry", {"folio": self.folio}))
		self.assertEqual(
			frappe.db.get_value("Room", self.room, "occupancy_status"), "Vacant")
		self.assertFalse(frappe.db.get_value("Housekeeping Task", self.task, "reservation"))
		self.assertTrue(frappe.db.exists("Housekeeping Task", self.task))
		self.assertTrue(frappe.db.exists("Reservation", self.other.name))
		self.assertTrue(frappe.db.exists("Agent Action Log", {
			"action_type": "delete_reservation", "reference_name": self.res.name}))
