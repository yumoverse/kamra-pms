"""Hotel branding for the address bar, the install icon, and the app shell.

The staff app is the site root, so the browser shows ``http://sp.hostel:8000/``
and not ``/kamra``. "Install as app" reads ``/manifest.webmanifest``. The name
and the PNG icons come from Website Settings (the hotel's own name and logo),
which travel with a site backup. A second computer that restores that backup
installs the same icon.
"""

from __future__ import annotations

import io
import os
import re
from html import escape

import frappe
from werkzeug.wrappers import Response

# These paths are served here, not by the SPA shell.
BRAND_PATHS = frozenset({
	"manifest.webmanifest",
	"brand-icon-192.png",
	"brand-icon-512.png",
})

# Frappe pages that must keep working beside the staff app.
_RESERVED = frozenset({
	"desk", "app", "printview", "printpreview", "qrcode", "mcp",
	"logout", "me", "portal", "error", "404", "message",
	"confirm_workflow_action", "complete_signup", "about", "contact",
	"third_party_apps", "studio", "profile", "list", "flow",
	"attribution", "sitemap", "robots", "website_script",
})


def resolve_website_path(path: str) -> str:
	"""Serve the staff app for its own routes. Leave Desk, print, and MCP alone."""
	from frappe.website.path_resolver import resolve_path

	clean = (path or "").strip("/")
	if clean in ("", "index"):
		return "kamra"
	if clean in BRAND_PATHS:
		return clean
	leaf = clean.rsplit("/", 1)[-1]
	if "." in leaf:
		return resolve_path(clean)
	head = clean.split("/", 1)[0]
	if head in _RESERVED or clean.startswith("mcp/"):
		return resolve_path(clean)
	resolved = resolve_path(clean)
	if resolved not in (None, "", clean):
		return resolved
	return "kamra"


class BrandAssetRenderer:
	"""``/manifest.webmanifest`` and the 192/512 install icons."""

	def __init__(self, path, http_status_code=None):
		self.path = (path or "").lstrip("/")
		self.http_status_code = http_status_code

	def can_render(self):
		return self.path in BRAND_PATHS

	def render(self):
		if self.path == "manifest.webmanifest":
			body = frappe.as_json(manifest(), indent=2).encode()
			response = Response(body, mimetype="application/manifest+json")
		else:
			size = 512 if "512" in self.path else 192
			response = Response(icon_png(size), mimetype="image/png")
		response.headers["Cache-Control"] = "no-cache"
		return response


def manifest() -> dict:
	"""Web app manifest. Chrome uses the PNG icons when installing the site."""
	name = _brand_name() or "PMS"
	stamp = _logo_stamp()
	icon = f"/brand-icon-{{size}}.png?v={stamp}"
	return {
		"id": "/",
		"name": name,
		"short_name": name,
		"description": name,
		"start_url": "/",
		"scope": "/",
		"display": "standalone",
		"background_color": "#ffffff",
		"theme_color": "#ffffff",
		"icons": [
			{"src": icon.format(size=192), "sizes": "192x192", "type": "image/png", "purpose": "any"},
			{"src": icon.format(size=512), "sizes": "512x512", "type": "image/png", "purpose": "any"},
		],
	}


def inject_brand(html: str) -> str:
	"""Point the shell at the hotel manifest and icon before the page script runs.

	Guest booking pages already have their own title from ``_with_meta``; leave
	those titles in place.
	"""
	name = _brand_name()
	html = re.sub(
		r'<link rel="manifest" href="[^"]*"\s*/?>',
		'<link rel="manifest" href="/manifest.webmanifest" />',
		html,
		count=1,
	)
	html = re.sub(r'<link rel="(?:shortcut )?icon"[^>]*>', "", html)
	html = re.sub(r'<link rel="apple-touch-icon"[^>]*>', "", html)
	icons = (
		'<link rel="icon" href="/brand-icon-192.png" />'
		'<link rel="apple-touch-icon" href="/brand-icon-192.png" />'
	)
	html = html.replace("</head>", icons + "</head>", 1)
	if name:
		def _title(match: re.Match) -> str:
			current = re.sub(r"\s+", " ", match.group(1)).strip()
			if current and current not in {"Kamra", "Kamra PMS", "PMS"}:
				return match.group(0)
			return f"<title>{escape(name)}</title>"

		html = re.sub(r"<title>(.*?)</title>", _title, html, count=1, flags=re.S)
	return html


def icon_png(size: int) -> bytes:
	"""A square PNG of the hotel logo, or the shipped mark when none is set."""
	size = 512 if int(size) >= 512 else 192
	logo = _logo_file()
	key = f"kamra-brand-icon-{size}-{logo or 'fallback'}-{_mtime(logo)}"
	cached = frappe.cache.get_value(key)
	if isinstance(cached, bytes) and cached:
		return cached
	data = _render_icon(logo, size)
	try:
		frappe.cache.set_value(key, data, expires_in_sec=24 * 3600)
	except Exception:
		pass
	return data


def _brand_name() -> str:
	from kamra.public_api import _brand

	return (_brand().get("brand_name") or "").strip()


def _logo_file() -> str | None:
	"""Absolute path of the public logo file. Private files are not used."""
	from kamra.public_api import _brand

	logo = (_brand().get("brand_logo") or "").strip()
	if not logo.startswith("/files/"):
		return None
	name = logo[len("/files/"):]
	if not name or ".." in name.replace("\\", "/").split("/"):
		return None
	path = frappe.get_site_path("public", "files", name)
	return path if os.path.isfile(path) else None


def _logo_stamp() -> str:
	return str(_mtime(_logo_file()))


def _mtime(path: str | None) -> int:
	try:
		return int(os.path.getmtime(path)) if path else 0
	except OSError:
		return 0


def _render_icon(logo: str | None, size: int) -> bytes:
	from PIL import Image

	src = logo
	if not src:
		for candidate in (
			frappe.get_app_path("kamra", "public", "frontend", "spuds-bunks-mark.png"),
		):
			if os.path.isfile(candidate):
				src = candidate
				break
	if not src:
		image = Image.new("RGBA", (size, size), (255, 255, 255, 255))
	else:
		image = Image.open(src).convert("RGBA")
		width, height = image.size
		if max(width, height) == 0:
			image = Image.new("RGBA", (size, size), (255, 255, 255, 255))
		elif abs(width - height) / max(width, height) < 0.08:
			image = image.resize((size, size), Image.Resampling.LANCZOS)
		else:
			side = max(width, height)
			background = image.getpixel((0, 0))
			canvas = Image.new("RGBA", (side, side), background)
			canvas.paste(image, ((side - width) // 2, (side - height) // 2), image)
			image = canvas.resize((size, size), Image.Resampling.LANCZOS)
	buffer = io.BytesIO()
	image.save(buffer, format="PNG")
	return buffer.getvalue()
