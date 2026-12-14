"""Remove a stay and the money posted on it.

Cancellation keeps the booking and its bill. Deleting a reservation is the
other path: the stay leaves the system, and every charge, payment, folio,
ledger line and till entry that belongs to it leaves with it. The room is
released if the guest was still checked in. Night-audit packs are property
history and are left as they were.
"""

from __future__ import annotations

import frappe
from frappe.utils import flt

# Money documents that point at the stay itself.
_BY_RESERVATION = (
	"Security Deposit",
	"External POS Charge",
	"Allowance Request",
	"Proforma Folio",
	"Laundry Order",
	"POS Order",
)

# Money documents that point at one of the stay's folios.
_BY_FOLIO = (
	"Tax Withheld",
	"Credit Note",
	"Exchange Transaction",
	"City Ledger Entry",
	"Cancelled Invoice",
	"Cashier Transaction",
	"Folio Reprint",
	"Folio Ledger Entry",
	"Allowance Request",
	"External POS Charge",
	"Proforma Folio",
)

# Not money. The link is cleared so the reservation can go; the record stays.
_UNLINK = (
	"Housekeeping Task",
	"Room Discrepancy",
	"Service Ticket",
	"WhatsApp Message",
	"Recreation Visit",
	"Recreation Booking",
)


def purge_stay(res) -> dict:
	"""Delete this stay's financial documents and free its room.

	Called from Reservation.on_trash, before Frappe checks links, so a
	normal delete succeeds. Does not delete the reservation itself.
	"""
	folios = frappe.get_all("Folio", filters={"reservation": res.name}, pluck="name")
	orders = frappe.get_all("POS Order", filters={"reservation": res.name}, pluck="name")
	sessions = _cashier_sessions(folios, orders)

	for doctype in _UNLINK:
		for name in frappe.get_all(doctype, filters={"reservation": res.name}, pluck="name"):
			frappe.db.set_value(doctype, name, "reservation", None, update_modified=False)
	for name in frappe.get_all(
			"Group Booking", filters={"master_reservation": res.name}, pluck="name"):
		frappe.db.set_value("Group Booking", name, "master_reservation", None,
		                    update_modified=False)
	if folios:
		for name in frappe.get_all(
				"Venue Booking", filters={"folio": ("in", folios)}, pluck="name"):
			frappe.db.set_value("Venue Booking", name, "folio", None, update_modified=False)

	_lift_charges_on_other_folios(res.name, set(folios))

	for order in orders:
		for job in frappe.get_all("Print Job", filters={"pos_order": order}, pluck="name"):
			_drop("Print Job", job)
		for txn in frappe.get_all(
				"Cashier Transaction", filters={"pos_order": order}, pluck="name"):
			_drop("Cashier Transaction", txn)
	for doctype in _BY_RESERVATION:
		for name in frappe.get_all(doctype, filters={"reservation": res.name}, pluck="name"):
			_drop(doctype, name)
	if folios:
		for doctype in _BY_FOLIO:
			for name in frappe.get_all(doctype, filters={"folio": ("in", folios)}, pluck="name"):
				_drop(doctype, name)
		for name in folios:
			_drop("Folio", name)

	_refresh_cashier_sessions(sessions)
	_release_rooms(res)
	from kamra.channel_manager import on_reservation_change
	on_reservation_change(res, "on_trash")
	from kamra.savings import log_action
	log_action(
		"delete_reservation", "Reservation", res.name, res.property,
		rationale=(f"Deleted {res.name} ({res.guest_name}) and "
		           f"{len(folios)} folio(s) with their charges and payments"),
	)
	return {"folios": folios}


def _cashier_sessions(folios: list[str], orders: list[str]) -> set[str]:
	sessions: set[str] = set()
	if folios:
		sessions.update(s for s in frappe.get_all(
			"Cashier Transaction", filters={"folio": ("in", folios)}, pluck="session") if s)
	if orders:
		sessions.update(s for s in frappe.get_all(
			"Cashier Transaction", filters={"pos_order": ("in", orders)}, pluck="session") if s)
	return sessions


def _refresh_cashier_sessions(sessions: set[str]) -> None:
	"""The till total is the sum of its transactions. Once this stay's
	receipts are gone, the session's expected cash has to match."""
	if not sessions:
		return
	from kamra.cashier import _recompute_session_totals
	for name in sessions:
		if not frappe.db.exists("Cashier Session", name):
			continue
		totals = _recompute_session_totals(name)
		counted = frappe.db.get_value("Cashier Session", name, "counted_cash")
		if counted is None:
			continue
		frappe.db.set_value(
			"Cashier Session", name, "variance",
			flt(counted) - flt(totals["expected_cash"]), update_modified=False)


def _lift_charges_on_other_folios(reservation: str, own_folios: set[str]) -> None:
	"""A line posted for this stay that now sits on someone else's folio
	is still this stay's money. Take the line and its ledger entries off
	that bill and let the bill add up again."""
	rows = frappe.get_all(
		"Folio Charge",
		filters={"reservation": reservation, "parenttype": "Folio"},
		fields=["name", "parent"],
	)
	by_parent: dict[str, list[str]] = {}
	for row in rows:
		if row.parent in own_folios:
			continue
		by_parent.setdefault(row.parent, []).append(row.name)
	if not by_parent:
		return
	frappe.flags.kamra_purge_stay = True
	try:
		for parent, names in by_parent.items():
			wanted = set(names)
			for name in names:
				for entry in frappe.get_all("Folio Ledger Entry", filters={
						"source_doctype": "Folio Charge", "source_name": name}, pluck="name"):
					_drop("Folio Ledger Entry", entry)
			if not frappe.db.exists("Folio", parent):
				continue
			doc = frappe.get_doc("Folio", parent)
			doc.charges = [c for c in doc.charges if c.name not in wanted]
			from kamra.folio import _recalculate
			_recalculate(doc)
			doc.save(ignore_permissions=True)
	finally:
		frappe.flags.kamra_purge_stay = False


def _release_rooms(res) -> None:
	if res.status != "Checked In":
		return
	for room in res._occupied_rooms(checking_in=False):
		other = frappe.db.exists("Reservation", {
			"name": ("!=", res.name), "room": room, "status": "Checked In"})
		if other:
			continue
		if frappe.db.get_value("Room", room, "occupancy_status") == "Occupied":
			frappe.db.set_value("Room", room, "occupancy_status", "Vacant")


def _drop(doctype: str, name: str) -> None:
	if name and frappe.db.exists(doctype, name):
		frappe.delete_doc(doctype, name, force=True, ignore_permissions=True)
