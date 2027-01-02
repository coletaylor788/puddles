"""Read-only composition for the trusted host's native approval hook."""

import re
from email.message import EmailMessage
from email.policy import SMTP

from ._async import run_blocking
from .readable import html_to_text
from .send import HEADER_CONTROL, send_enabled, valid_mailbox, validate_email

_ID = re.compile(r"[A-Za-z0-9_-]{1,128}")
_MESSAGE_ID = re.compile(r"<[^<>\s@]+@[^<>\s@]+>")
_EDITS = ("add_to", "add_cc", "add_bcc", "remove_recipients")
_METADATA = ["From", "Reply-To", "To", "Cc", "Subject", "Message-ID", "References", "In-Reply-To"]


async def read(call, *, op: str):
    def safe_call():
        try:
            return call()
        except Exception:
            raise RuntimeError("Email preparation failed") from None

    return await run_blocking(safe_call, op=op)


def header(source: dict, name: str) -> str:
    values = [
        entry["value"]
        for entry in source["payload"]["headers"]
        if entry["name"].lower() == name.lower()
    ]
    if not values:
        return ""
    if len(values) != 1 or not isinstance(values[0], str):
        raise ValueError("Invalid source header")
    value = re.sub(r"\r?\n[ \t]+", " ", values[0])
    if HEADER_CONTROL.search(value):
        raise ValueError("Invalid source header")
    message = EmailMessage(policy=SMTP)
    message[name] = value
    parsed = message[name]
    if parsed.defects:
        raise ValueError("Invalid source header")
    return str(parsed)


def addresses(source: dict, name: str) -> list[str]:
    value = header(source, name)
    if not value:
        return []
    message = EmailMessage(policy=SMTP)
    message["To"] = value
    parsed = message["To"]
    if parsed.defects:
        raise ValueError("Invalid source recipients")
    result = [address.addr_spec for address in parsed.addresses]
    if not all(map(valid_mailbox, result)):
        raise ValueError("Invalid source recipients")
    return result


def source_message(service, email_id: str, *, full: bool = False) -> dict:
    kwargs = {"userId": "me", "id": email_id, "format": "full" if full else "metadata"}
    if not full:
        kwargs["metadataHeaders"] = _METADATA
    source = service.users().messages().get(**kwargs).execute(num_retries=0)
    if source.get("id") != email_id:
        raise ValueError("Invalid source message")
    return source


def reply_context(service, email_id: str, source: dict | None = None) -> dict[str, str]:
    if source is None:
        source = source_message(service, email_id)
    thread_id, message_id = source.get("threadId"), header(source, "Message-ID")
    if (
        not isinstance(thread_id, str)
        or not _ID.fullmatch(thread_id)
        or not _MESSAGE_ID.fullmatch(message_id)
    ):
        raise ValueError("Invalid reply context")
    chain = header(source, "References") or header(source, "In-Reply-To")
    references = chain.split() if chain else []
    if any(not _MESSAGE_ID.fullmatch(value) for value in references):
        raise ValueError("Invalid reply references")
    if message_id not in references:
        references.append(message_id)
    references = " ".join(references)
    if len(references) > 8000:
        raise ValueError("Reply references too large")
    return {
        "thread_id": thread_id,
        "message_id": message_id,
        "references": references,
        "subject": header(source, "Subject"),
    }


def own_addresses(service) -> set[str]:
    mailbox = service.users().getProfile(userId="me").execute(num_retries=0)["emailAddress"]
    aliases = service.users().settings().sendAs().list(userId="me").execute(num_retries=0)
    values = [
        mailbox,
        *(
            item["sendAsEmail"]
            for item in aliases["sendAs"]
            if item.get("isPrimary") or item.get("verificationStatus") == "accepted"
        ),
    ]
    if not all(map(valid_mailbox, values)):
        raise ValueError("Invalid account identity")
    return {value.casefold() for value in values}


def edit_recipients(args: dict, defaults: dict[str, list[str]]) -> dict[str, list[str]]:
    removed = {value.casefold() for value in args.get("remove_recipients", [])}
    added = {
        value.casefold() for key in ("to", "cc", "bcc") for value in args.get(f"add_{key}", [])
    }
    if removed & added:
        raise ValueError("Conflicting recipient edits")
    result, seen = {}, set()
    for key in ("to", "cc", "bcc"):
        values = [*args.get(key, defaults.get(key, [])), *args.get(f"add_{key}", [])]
        result[key] = []
        for value in values:
            identity = value.casefold()
            if identity not in removed and identity not in seen:
                seen.add(identity)
                result[key].append(value)
    return result


def body_without_attachments(payload: dict) -> dict:
    disposition = next(
        (
            entry["value"]
            for entry in payload.get("headers", [])
            if entry["name"].lower() == "content-disposition"
        ),
        "",
    )
    if (
        payload.get("filename")
        or disposition.split(";", 1)[0].strip().lower() == "attachment"
        or payload.get("mimeType") == "message/rfc822"
    ):
        return {}
    return {
        **payload,
        "parts": [body_without_attachments(part) for part in payload.get("parts", [])],
    }


async def prepare_email(args: dict, get_service, extract_body_parts) -> dict:
    """Return final parameters or a content-free failure. Never performs a write."""
    try:
        if not send_enabled():
            raise ValueError("Sending disabled")
        validate_email(args, resolved=False)
        mode = args.get("mode", "new")
        source, defaults = None, {}
        if mode != "new":
            service = await get_service()
            source = await read(
                lambda: source_message(service, args["source_email_id"], full=mode == "forward"),
                op="messages.get.compose",
            )
        if mode in ("reply", "reply_all"):
            # Validate thread metadata before approval, as well as before dispatch.
            context = reply_context(service, args["source_email_id"], source)
            own = await read(lambda: own_addresses(service), op="settings.sendAs.list")
            sender = addresses(source, "From")
            if not sender:
                raise ValueError("Missing sender")
            sent_by_us = "SENT" in source.get("labelIds", []) or all(
                value.casefold() in own for value in sender
            )
            target = (
                addresses(source, "To") if sent_by_us else (addresses(source, "Reply-To") or sender)
            )
            to = list(target)
            cc = []
            if mode == "reply_all":
                if not sent_by_us:
                    to.extend(addresses(source, "To"))
                cc = addresses(source, "Cc")
            defaults = {
                "to": [v for v in to if v.casefold() not in own],
                "cc": [v for v in cc if v.casefold() not in own],
            }
            if not defaults["to"] and defaults["cc"]:
                defaults["to"], defaults["cc"] = defaults["cc"], []
            subject = args.get("subject", context["subject"])
            if subject != context["subject"]:
                raise ValueError("Replies retain their subject")
        else:
            subject = args.get("subject", f"Fwd: {header(source, 'Subject')}" if source else "")
        final = {key: value for key, value in args.items() if key not in _EDITS}
        final.update(edit_recipients(args, defaults))
        final["subject"] = subject
        if mode == "forward":
            if args.get("include_attachments"):
                from .forward_attachments import source_files

                files = await read(lambda: source_files(service, source), op="compose.attachments")
                final["_attachments"] = [descriptor for descriptor, _ in files]
            text, html, _attachments = extract_body_parts(
                body_without_attachments(source["payload"])
            )
            if not (text or "").strip():
                text = await read(lambda: html_to_text(*html), op="compose.html") if html else ""
            lines = ["---------- Forwarded message ----------"]
            for name in ("From", "Date", "Subject", "To", "Cc"):
                value = header(source, name)
                if value:
                    lines.append(f"{name}: {value}")
            final["body_text"] = (
                args["body_text"] + "\n\n" + "\n".join(lines) + "\n\n" + (text or "")
            )
        validate_email(final)
        return {"status": "prepared", "email": final}
    except Exception:
        return {"status": "failed_before_send"}
