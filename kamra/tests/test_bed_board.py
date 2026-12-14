"""Availability board: beds, physical rooms, and what's left after a booking."""

from __future__ import annotations

import frappe

from kamra import api
from kamra.tests.audit_fixtures import (
	PROP_A,
	TODAY,
	AuditTestCase,
	d,
	make_property,
	make_reservation,
	make_room,
	make_room_type,
)


class TestBedBoard(AuditTestCase):
	properties = (PROP_A,)

	def setUp(self):
		super().setUp()
		self.at(TODAY, "kamra.api")
		make_property(PROP_A)
		self.rt = make_room_type(PROP_A, "DORM4", base_price=250, room_category="Shared")
		for number, group in (("1", "A"), ("2", "A"), ("3", "B"), ("4", "B")):
			room = make_room(PROP_A, self.rt, number)
			frappe.db.set_value("Room", room, "dorm_group", group, update_modified=False)

	def test_a_booking_takes_one_bed_and_the_dorm_stays_two_rooms(self):
		make_reservation(PROP_A, self.rt, d(0), d(2))
		board = api.bed_board(PROP_A, d(0), 3)
		self.assertEqual(board["dates"][0], TODAY)
		row = next(r for r in board["room_types"] if r["room_type"] == self.rt)
		self.assertEqual(row["room_category"], "Shared")
		self.assertEqual(row["beds"], 4)
		self.assertEqual(row["physical_rooms"], 2)
		self.assertEqual(row["cells"][0]["available"], 3)
		self.assertEqual(row["cells"][0]["rate"], 250)
