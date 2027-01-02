"""Source-only forward files. Approvals contain descriptors, never file bytes."""

import base64
import hashlib
import re

MAX_FILES = 10
MAX_BYTES = 10 * 1024 * 1024
_TYPE = re.compile(r"[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+")
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]")


def source_files(service, source: dict) -> list[tuple[dict, bytes]]:
    files = []
    total = 0

    def visit(part, path):
        nonlocal total
        disposition = next((h.get("value", "") for h in part.get("headers", [])
                            if h.get("name", "").lower() == "content-disposition"), "")
        is_file = (part.get("filename")
                   or disposition.split(";", 1)[0].strip().lower() == "attachment"
                   or part.get("mimeType") == "message/rfc822")
        if is_file:
            if len(files) >= MAX_FILES:
                raise ValueError("Too many forward attachments")
            body = part.get("body", {})
            size = body.get("size")
            if type(size) is not int or size < 0 or total + size > MAX_BYTES:
                raise ValueError("Forward attachments too large")
            data = body.get("data")
            if data is None:
                attachment_id = body.get("attachmentId")
                if not isinstance(attachment_id, str) or not attachment_id:
                    raise ValueError("Missing source attachment")
                data = service.users().messages().attachments().get(
                    userId="me", messageId=source["id"], id=attachment_id,
                ).execute(num_retries=0).get("data")
            if not isinstance(data, str) or len(data) > (MAX_BYTES + 2) // 3 * 4:
                raise ValueError("Invalid source attachment")
            content = base64.b64decode(data + "=" * (-len(data) % 4), altchars=b"-_",
                                       validate=True)
            if len(content) != size:
                raise ValueError("Source attachment size changed")
            total += len(content)
            source_type = part.get("mimeType", "")
            extension = ".eml" if source_type == "message/rfc822" else ""
            filename = part.get("filename") or f"attachment-{len(files) + 1}{extension}"
            if not isinstance(filename, str):
                raise ValueError("Invalid source filename")
            filename = _CONTROL.sub("", filename).replace("/", "_").replace("\\", "_")
            filename = filename[:128].strip() or f"attachment-{len(files) + 1}"
            mime_type = source_type
            # Opaque attached-message bytes must not become a base64 message/rfc822
            # container. Keep them downloadable as an exact file instead.
            if (not isinstance(mime_type, str) or not _TYPE.fullmatch(mime_type)
                    or mime_type.lower().startswith(("message/", "multipart/"))):
                mime_type = "application/octet-stream"
            files.append(({"part_id": path, "filename": filename, "mime_type": mime_type,
                           "size": size, "sha256": hashlib.sha256(content).hexdigest()}, content))
            return  # An attached message is one file, not its nested parts too.
        for index, child in enumerate(part.get("parts", [])):
            visit(child, f"{path}.{index}")

    visit(source["payload"], "0")
    return files


def validate_manifest(value):
    if not isinstance(value, list) or len(value) > MAX_FILES:
        raise ValueError("Invalid attachment manifest")
    total, seen = 0, set()
    for file in value:
        if not isinstance(file, dict) or set(file) != {
            "part_id", "filename", "mime_type", "size", "sha256"
        }:
            raise ValueError("Invalid attachment descriptor")
        if (not isinstance(file["part_id"], str)
                or not re.fullmatch(r"0(?:\.[0-9]+){0,30}", file["part_id"])
                or file["part_id"] in seen
                or not isinstance(file["filename"], str) or not 1 <= len(file["filename"]) <= 128
                or _CONTROL.search(file["filename"]) or "/" in file["filename"]
                or "\\" in file["filename"]
                or not isinstance(file["mime_type"], str)
                or not _TYPE.fullmatch(file["mime_type"])
                or type(file["size"]) is not int or file["size"] < 0
                or not isinstance(file["sha256"], str)
                or not re.fullmatch(r"[a-f0-9]{64}", file["sha256"])):
            raise ValueError("Invalid attachment descriptor")
        seen.add(file["part_id"])
        total += file["size"]
    if total > MAX_BYTES:
        raise ValueError("Forward attachments too large")
