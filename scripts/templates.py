import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from io import BytesIO

import settings

BASE_DIR = settings.BASE_DIR
TEMPLATES_DIR = os.path.join(BASE_DIR, "templates")

if getattr(sys, "frozen", False):
    BUNDLED_DIR = os.path.join(sys._MEIPASS, "public", "templates-bundled")
else:
    BUNDLED_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "templates-bundled")

MAX_ZIP_SIZE = 10 * 1024 * 1024

# Three kinds of template folder live under templates/:
#
#   "css"      manifest.json + style.css. Rendered through the shared
#              public/overlay/chat/chat-template.html host, which builds the
#              `.cs-row` DOM (same as the chat_skins OneComme templates).
#   "onecomme" A OneComme (わんコメ) custom template: its own index.html that
#              loads ../__origin/js/onesdk.js. The server answers that path
#              with Chatterbox's OneSDK shim, so it runs unmodified.
#              manifest.json is optional (OneComme doesn't use one).
#   "custom"   Its own index.html that doesn't use OneSDK; it gets the same
#              shim if it loads /overlay/chat/onesdk.js itself.
#
# Folders whose name starts with "__" are reserved (import scratch space,
# backups, the virtual __origin path) and never listed.

# Lives under BUNDLED_DIR as a copy-paste starting point for theme authors
# (see THEME_AUTHORING.md) — not a selectable theme, so it's excluded from
# both seeding into the user's templates/ dir and the gallery listing.
STARTER_THEME_DIR = "starter-theme"
BACKUP_DIR = os.path.join(TEMPLATES_DIR, "__backup__")

_ORIGIN_REF_RE = re.compile(r"""__origin/([^"'\s)>?#]+)""")
SHIMMED_ORIGIN_FILES = {"js/onesdk.js"}


def _manifest_version(manifest):
    try:
        return int((manifest or {}).get("version") or 1)
    except (TypeError, ValueError):
        return 1


def ensure_seeded():
    """Copy bundled themes into templates/, and replace an installed copy
    whose manifest "version" is older than the bundled one (the old copy is
    kept under templates/__backup__/ in case it had local edits)."""
    os.makedirs(TEMPLATES_DIR, exist_ok=True)
    if not os.path.isdir(BUNDLED_DIR):
        return
    for entry in os.listdir(BUNDLED_DIR):
        if entry == STARTER_THEME_DIR:
            continue
        src = os.path.join(BUNDLED_DIR, entry)
        dst = os.path.join(TEMPLATES_DIR, entry)
        if not os.path.isdir(src):
            continue
        if not os.path.exists(dst):
            shutil.copytree(src, dst)
            continue
        installed = _manifest_version(_read_manifest(dst))
        if _manifest_version(_read_manifest(src)) > installed:
            backup = os.path.join(BACKUP_DIR, f"{entry}-v{installed}")
            if os.path.exists(backup):
                shutil.rmtree(backup)
            os.makedirs(BACKUP_DIR, exist_ok=True)
            shutil.move(dst, backup)
            shutil.copytree(src, dst)


def _read_manifest(folder):
    manifest_path = os.path.join(folder, "manifest.json")
    try:
        with open(manifest_path, "r", encoding="utf-8-sig") as f:
            manifest = json.load(f)
        if not isinstance(manifest, dict) or not isinstance(manifest.get("name"), str):
            return None
        return manifest
    except Exception:
        return None


def has_custom_html(folder):
    return os.path.isfile(os.path.join(folder, "index.html"))


def _read_index(folder):
    try:
        with open(os.path.join(folder, "index.html"), "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return ""


def template_kind(folder):
    if not has_custom_html(folder):
        return "css"
    return "onecomme" if "__origin/js/onesdk.js" in _read_index(folder) else "custom"


def unsupported_origin_files(folder):
    """OneComme's own __origin/ assets (other than onesdk.js) that the
    template's index.html references. Chatterbox can't provide those."""
    refs = set(_ORIGIN_REF_RE.findall(_read_index(folder)))
    return sorted(refs - SHIMMED_ORIGIN_FILES)


def _pretty_name(folder_name):
    name = re.sub(r"^(chatskin|onecomme|template)[-_]", "", folder_name, flags=re.I)
    name = re.sub(r"^\d+[-_]", "", name)
    return " ".join(w.capitalize() for w in re.split(r"[-_\s]+", name) if w) or folder_name


def _describe(entry, folder):
    """Gallery entry for a template folder, or None if it isn't one."""
    if not has_custom_html(folder) and not os.path.isfile(os.path.join(folder, "style.css")):
        return None
    kind = template_kind(folder)
    manifest = _read_manifest(folder)
    if manifest is None:
        if kind == "css":
            return None  # a bare style.css needs a manifest to be a theme
        manifest = {}
    icon = manifest.get("icon")
    if not isinstance(icon, str) or not icon:
        icon = "mdi:message-badge-outline" if kind == "onecomme" else "mdi:monitor-screenshot"
    return {
        "id": entry,
        "name": manifest.get("name") or _pretty_name(entry),
        "icon": icon,
        "kind": kind,
    }


def list_templates():
    result = []
    if not os.path.isdir(TEMPLATES_DIR):
        return result
    for entry in sorted(os.listdir(TEMPLATES_DIR)):
        if entry.startswith("__"):
            continue
        folder = os.path.join(TEMPLATES_DIR, entry)
        if not os.path.isdir(folder):
            continue
        info = _describe(entry, folder)
        if info:
            result.append(info)
    return result


def _safe_extract(zf, dest_dir):
    dest_dir = os.path.abspath(dest_dir)
    for info in zf.infolist():
        name = info.filename
        if not name or name.endswith("/"):
            continue
        target = os.path.abspath(os.path.join(dest_dir, name))
        if not (target == dest_dir or target.startswith(dest_dir + os.sep)):
            raise ValueError(f"Unsafe path in zip: {name}")
    zf.extractall(dest_dir)


def _package_root(extracted_dir):
    """The folder holding the template's files. OneComme zips wrap everything
    in one top-level folder (e.g. chatskin-neon_cyber/), Chatterbox zips put
    files at the root; both are accepted. Returns (root, wrapper_name)."""
    def is_root(d):
        return any(os.path.isfile(os.path.join(d, f)) for f in ("index.html", "style.css", "manifest.json"))

    if is_root(extracted_dir):
        return extracted_dir, None
    entries = [e for e in os.listdir(extracted_dir) if e not in ("__MACOSX", ".DS_Store")]
    if len(entries) == 1 and os.path.isdir(os.path.join(extracted_dir, entries[0])):
        inner = os.path.join(extracted_dir, entries[0])
        if is_root(inner):
            return inner, entries[0]
    raise ValueError("Package must have index.html or style.css at its root (or inside a single top-level folder)")


def _slug(text):
    slug = str(text or "").strip().lower().replace(" ", "-")
    return "".join(c for c in slug if c.isalnum() or c in "-_").lstrip("_") or "template"


def import_template(zip_bytes, filename=None):
    if len(zip_bytes) > MAX_ZIP_SIZE:
        raise ValueError("Template package is too large (max 10MB)")

    try:
        zf = zipfile.ZipFile(BytesIO(zip_bytes))
    except zipfile.BadZipFile:
        raise ValueError("Not a valid .zip file")

    os.makedirs(TEMPLATES_DIR, exist_ok=True)
    tmp_dir = os.path.join(TEMPLATES_DIR, "__import_tmp__")
    if os.path.exists(tmp_dir):
        shutil.rmtree(tmp_dir)
    os.makedirs(tmp_dir)

    try:
        _safe_extract(zf, tmp_dir)
        root, wrapper = _package_root(tmp_dir)

        has_index = has_custom_html(root)
        if not has_index and not os.path.isfile(os.path.join(root, "style.css")):
            raise ValueError("Package must include either index.html or style.css")

        manifest = _read_manifest(root)
        if manifest is None:
            if os.path.isfile(os.path.join(root, "manifest.json")):
                raise ValueError("manifest.json is invalid")
            if not has_index:
                raise ValueError("A style.css-only package needs a manifest.json")
            # OneComme templates have no manifest; write one so the gallery
            # has a name to show and the folder survives being re-zipped.
            source = wrapper or os.path.splitext(os.path.basename(filename or ""))[0] or "template"
            manifest = {"id": _slug(source), "name": _pretty_name(source)}
            with open(os.path.join(root, "manifest.json"), "w", encoding="utf-8") as f:
                json.dump(manifest, f, ensure_ascii=False, indent=2)

        base_id = _slug(manifest.get("id") or manifest["name"])
        candidate = base_id
        n = 2
        while os.path.exists(os.path.join(TEMPLATES_DIR, candidate)):
            candidate = f"{base_id}-{n}"
            n += 1

        final_dir = os.path.join(TEMPLATES_DIR, candidate)
        shutil.move(root, final_dir)
        result = _describe(candidate, final_dir) or {"id": candidate, "name": manifest["name"]}
        missing = unsupported_origin_files(final_dir)
        if missing:
            result["warning"] = (
                "This template also loads OneComme files Chatterbox doesn't provide ("
                + ", ".join(missing) + "); parts of it may not work."
            )
        return result
    finally:
        if os.path.exists(tmp_dir):
            shutil.rmtree(tmp_dir, ignore_errors=True)


def _resolve_template_dir(template_id):
    if not template_id or template_id.startswith("__") or any(c in template_id for c in ("/", "\\", "..")):
        raise ValueError("Invalid template id")
    folder = os.path.join(TEMPLATES_DIR, template_id)
    if not os.path.isdir(folder):
        raise ValueError("Template not found")
    return folder


def delete_template(template_id):
    shutil.rmtree(_resolve_template_dir(template_id))


def reveal_in_explorer(template_id):
    folder = _resolve_template_dir(template_id)
    if sys.platform == "win32":
        subprocess.Popen(["explorer", os.path.normpath(folder)])
    elif sys.platform == "darwin":
        subprocess.Popen(["open", folder])
    else:
        subprocess.Popen(["xdg-open", folder])
