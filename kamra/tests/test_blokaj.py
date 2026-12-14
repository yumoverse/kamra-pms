"""Blokaj: one calendar month, room by room, including guests who left.

Placing a guest uses move_reservation (the room-move writer). This test
only checks the read: who occupied which room, and who still has no room.
"""

from __future__ import annotations

import frappe

from kamra import api
from kamra.tests.audit_fixtures import (
	PROP_A,
	TODAY,
	AuditTestCase,
	d,
	make_guest,
	make_property,
	make_reservation,
	make_room,
	make_room_type,
)


class TestBlokaj(AuditTestCase):
	properties = (PROP_A,)

	def setUp(self):
		super().setUp()
		self.at(TODAY, "kamra.api")
		make_property(PROP_A)
		self.rt = make_room_type(PROP_A, "STD", base_price=1000)
		self.r1 = make_room(PROP_A, self.rt, "101")
		self.r2 = make_room(PROP_A, self.rt, "102")

	def test_the_month_shows_who_occupied_the_room(self):
		guest = make_guest("Ada", last_name="Blokaj")
		stay = make_reservation(
			PROP_A, self.rt, d(-10), d(-7), room=self.r1, guest=guest)
		frappe.db.set_value("Reservation", stay.name, "status", "Checked Out",
		                    update_modified=False)
		waiting = make_guest("No", last_name="Room")
		open_stay = make_reservation(
			PROP_A, self.rt, d(-1), d(2), guest=waiting)

		chart = api.blokaj_chart(PROP_A)
		self.assertEqual(chart["start"], "2031-03-01")
		self.assertEqual(chart["end"], "2031-03-31")
		self.assertEqual(chart["dates"][0], "2031-03-01")
		self.assertEqual(chart["dates"][-1], "2031-03-31")
		self.assertEqual(len(chart["dates"]), 31)

		room = next(r for r in chart["rooms"] if r["name"] == self.r1)
		hit = next(b for b in room["bookings"] if b["name"] == stay.name)
		self.assertEqual(hit["status"], "Checked Out")
		self.assertEqual(hit["guest_name"], "Ada Blokaj")
		self.assertIn(d(-8), self._nights(hit, chart["dates"]))
		self.assertNotIn(d(-7), self._nights(hit, chart["dates"]))

		names = {s["name"] for s in chart["unassigned"]}
		self.assertIn(open_stay.name, names)
		self.assertNotIn(stay.name, names)

	def _nights(self, stay, dates):
		ci, co = stay["check_in_date"], stay["check_out_date"]
		return [day for day in dates if ci <= day < co]

	def test_a_future_window_shows_upcoming_stays(self):
		guest = make_guest("Cem", last_name="Soon")
		stay = make_reservation(
			PROP_A, self.rt, d(25), d(28), room=self.r1, guest=guest)
		chart = api.blokaj_chart(PROP_A, d(30))
		self.assertEqual(chart["start"], "2031-04-01")
		self.assertEqual(chart["end"], "2031-04-30")
		room = next(r for r in chart["rooms"] if r["name"] == self.r1)
		self.assertIn(stay.name, {b["name"] for b in room["bookings"]})

	def test_assigning_the_guest_uses_the_room_move(self):
		guest = make_guest("Bea", last_name="Waiting")
		stay = make_reservation(PROP_A, self.rt, d(0), d(3), guest=guest)
		api.move_reservation(stay.name, self.r2, reason="Assigned from Room Chart",
		                     rate_mode="source")
		self.assertEqual(frappe.db.get_value("Reservation", stay.name, "room"), self.r2)
		chart = api.blokaj_chart(PROP_A)
		room = next(r for r in chart["rooms"] if r["name"] == self.r2)
		self.assertIn(stay.name, {b["name"] for b in room["bookings"]})
		self.assertFalse(any(s["name"] == stay.name for s in chart["unassigned"]))
