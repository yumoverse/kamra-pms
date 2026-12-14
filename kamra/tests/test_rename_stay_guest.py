"""The name typed at booking can be corrected later, on the profile and
on every stay and folio that copies it."""

from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, nowdate

import frappe

from kamra.api import rename_stay_guest


class RenameStayGuestTest(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")  # nosemgrep: frappe-setuser -- test fixture
		self.property = frappe.get_doc({
			"doctype": "Property",
			"property_name": "TEST Rename " + frappe.generate_hash(length=6),
		}).insert(ignore_permissions=True).name
		self.room_type = frappe.get_doc({
			"doctype": "Room Type", "property": self.property,
			"room_type_code": "STD", "room_type_name": "Standard",
			"base_price": 1000,
		}).insert(ignore_permissions=True).name
		self.guest = frappe.get_doc({
			"doctype": "Guest", "first_name": "No", "last_name": "Name",
		}).insert(ignore_permissions=True).name

	def stay(self):
		doc = frappe.get_doc({
			"doctype": "Reservation", "property": self.property,
			"room_type": self.room_type, "guest": self.guest, "status": "Confirmed",
			"check_in_date": nowdate(), "check_out_date": add_days(nowdate(), 2),
			"adults": 1,
		})
		doc.insert(ignore_permissions=True)
		return doc.name

	def test_rename_updates_the_profile_and_every_stay(self):
		a = self.stay()
		b = self.stay()
		out = rename_stay_guest(a, "  Ada  Lovelace ")
		self.assertEqual(out["full_name"], "Ada Lovelace")
		self.assertEqual(out["stays"], 2)
		guest = frappe.db.get_value(
			"Guest", self.guest, ["first_name", "last_name", "full_name"], as_dict=True)
		self.assertEqual((guest.first_name, guest.last_name, guest.full_name),
		                 ("Ada", "Lovelace", "Ada Lovelace"))
		for name in (a, b):
			self.assertEqual(frappe.db.get_value("Reservation", name, "guest_name"),
			                 "Ada Lovelace")

	def test_a_blank_name_is_refused(self):
		stay = self.stay()
		self.assertRaises(frappe.ValidationError, rename_stay_guest, stay, " ")
		self.assertEqual(frappe.db.get_value("Guest", self.guest, "full_name"), "No Name")
