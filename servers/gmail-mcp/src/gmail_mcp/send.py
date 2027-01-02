"""Host-only Gmail sending. OpenClaw owns approval before this bridge is called."""

import base64
import os
import re
import threading
import uuid
from email.message import EmailMessage
from email.policy import SMTP
from typing import Any

from google.auth.transport.requests import AuthorizedSession

from ._async import run_blocking
from .auth import HTTP_SOCKET_TIMEOUT_S
from .logging_setup import log

SEND_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "mode": {"type": "string", "enum": ["new", "reply", "reply_all", "forward"],
                 "description": "Message operation. Defaults to new."},
        "source_email_id": {"type": "string", "pattern": "^[A-Za-z0-9_-]{1,128}$",
                            "description": "Source message for reply, reply_all, or forward."},
        "to": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 20},
        "cc": {"type": "array", "items": {"type": "string"}, "maxItems": 20},
        "bcc": {"type": "array", "items": {"type": "string"}, "maxItems": 20},
        "subject": {"type": "string", "maxLength": 200},
        "body_text": {"type": "string", "maxLength": 100000},
        "include_attachments": {
            "type": "boolean", "default": False,
            "description": "Forward source attachments. Only for forward mode.",
        },
        "_attachments": {
            "type": "array", "maxItems": 10, "readOnly": True,
            "description": "Filled by trusted Gmail preparation. Do not supply this field.",
            "items": {
                "type": "object", "additionalProperties": False,
                "required": ["part_id", "filename", "mime_type", "size", "sha256"],
                "properties": {
                    "part_id": {"type": "string", "pattern": r"^0(?:\.[0-9]+){0,30}$"},
                    "filename": {"type": "string", "minLength": 1, "maxLength": 128},
                    "mime_type": {"type": "string",
                                  "pattern": r"^[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+$"},
                    "size": {"type": "integer", "minimum": 0, "maximum": 10485760},
                    "sha256": {"type": "string", "pattern": "^[a-f0-9]{64}$"},
                },
            },
        },
        **{f"add_{key}": {"type": "array", "items": {"type": "string"}, "maxItems": 20}
           for key in ("to", "cc", "bcc")},
        "remove_recipients": {"type": "array", "items": {"type": "string"}, "maxItems": 60},
    },
    "required": ["body_text"],
}
ADDRESS = re.compile(
    r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*"
    r"@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+"
    r"[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?"
)
HEADER_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]")


def valid_mailbox(value: Any) -> bool:
    if not isinstance(value, str) or len(value) > 254 or not ADDRESS.fullmatch(value):
        return False
    local, domain = value.split("@")
    return len(local) <= 64 and all(len(label) <= 63 for label in domain.split("."))


def send_enabled() -> bool:
    return os.environ.get("GMAIL_MCP_ENABLE_SEND") == "1"


def validate_email(args: dict[str, Any], *, resolved: bool = True) -> None:
    allowed = SEND_SCHEMA["properties"].keys() | {"_attachments"}
    if not isinstance(args, dict) or set(args) - allowed:
        raise ValueError("Invalid email input")
    mode = args.get("mode", "new")
    if mode not in ("new", "reply", "reply_all", "forward"):
        raise ValueError("Invalid mode")
    include = args.get("include_attachments", False)
    if type(include) is not bool or (include and mode != "forward"):
        raise ValueError("Invalid attachment option")
    if "_attachments" in args and (not resolved or not include):
        raise ValueError("Unexpected attachment manifest")
    if resolved and include:
        from .forward_attachments import validate_manifest

        validate_manifest(args.get("_attachments"))
    source = args.get("source_email_id")
    if ((mode == "new" and source is not None)
            or (mode != "new" and (not isinstance(source, str)
                or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", source)))):
        raise ValueError("Invalid source")
    edits = ("add_to", "add_cc", "add_bcc", "remove_recipients")
    if resolved and any(key in args for key in edits):
        raise ValueError("Unresolved recipient edits")
    for key in ("to", "cc", "bcc", *edits):
        required = key == "to" and (resolved or mode in ("new", "forward"))
        if not required and key not in args:
            continue
        values = args.get(key)
        if (
            not isinstance(values, list)
            or len(values) > (60 if key == "remove_recipients" else 20)
            or (key == "to" and not values)
            or not all(map(valid_mailbox, values))
        ):
            raise ValueError("Invalid recipients")
    subject, body = args.get("subject"), args.get("body_text")
    if (subject is not None or resolved or mode == "new") and (
        not isinstance(subject, str)
        or HEADER_CONTROL.search(subject)
        or len(subject.encode("utf-16-le")) // 2 > 200
    ):
        raise ValueError("Invalid subject")
    if not isinstance(body, str) or "\0" in body or len(body.encode("utf-8")) > 100000:
        raise ValueError("Invalid body")


def _send_once(request):
    # httplib2 can repeat a POST after a lost response even with num_retries=0.
    # Requests' default adapter has no retries. Also disable credential-response
    # retries and redirects so this write has exactly one transport attempt.
    with AuthorizedSession(request.http.credentials, max_refresh_attempts=0) as session:
        response = session.post(
            request.uri,
            data=request.body,
            headers=request.headers,
            timeout=HTTP_SOCKET_TIMEOUT_S,
            allow_redirects=False,
        )
        if not 200 <= response.status_code < 300:
            raise RuntimeError("Gmail send was not accepted")
        return response.json()


async def send_email(args: dict[str, Any], get_service) -> dict[str, str]:
    try:
        if not send_enabled():
            raise ValueError("Sending disabled")
        validate_email(args)
        service = await get_service()
    except Exception:
        return {"status": "failed_before_send"}

    cancellation = threading.Event()
    dispatched = threading.Event()
    request_id = uuid.uuid4().hex

    def dispatch():
        try:
            # The existing authenticated account owns the sender, never the model.
            profile = service.users().getProfile(userId="me").execute(num_retries=0)
            mailbox = profile.get("emailAddress")
            if not valid_mailbox(mailbox):
                return {"status": "failed_before_send"}
            context = None
            if args.get("mode") in ("reply", "reply_all"):
                from .compose import reply_context

                context = reply_context(service, args["source_email_id"])
                if args["subject"] != context["subject"]:
                    return {"status": "failed_before_send"}
            message = EmailMessage(policy=SMTP)
            message["From"] = mailbox
            for key, header in (("to", "To"), ("cc", "Cc"), ("bcc", "Bcc")):
                if args.get(key):
                    message[header] = ", ".join(args[key])
            message["Subject"] = args["subject"]
            if context:
                message["In-Reply-To"] = context["message_id"]
                message["References"] = context["references"]
            message.set_content(args["body_text"])
            if args.get("include_attachments"):
                from .compose import source_message
                from .forward_attachments import source_files

                source = source_message(service, args["source_email_id"], full=True)
                files = source_files(service, source)
                if [descriptor for descriptor, _ in files] != args["_attachments"]:
                    return {"status": "failed_before_send"}
                for descriptor, content in files:
                    maintype, subtype = descriptor["mime_type"].split("/")
                    message.add_attachment(content, maintype=maintype, subtype=subtype,
                                           filename=descriptor["filename"])
            raw = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")
            body = {"raw": raw}
            if context:
                body["threadId"] = context["thread_id"]
            request = service.users().messages().send(userId="me", body=body)
            if cancellation.is_set():
                return {"status": "failed_before_send"}
            log("info", "send_dispatch", request_id=request_id)
            dispatched.set()
            reply = _send_once(request)
            if not all(
                isinstance(reply.get(k), str) and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", reply[k])
                for k in ("id", "threadId")
            ):
                return {"status": "unknown"}
            return {"status": "sent", "id": reply["id"], "threadId": reply["threadId"]}
        except Exception:
            # Do not let run_blocking log a provider exception that echoes the MIME.
            return {"status": "unknown" if dispatched.is_set() else "failed_before_send"}

    try:
        result = await run_blocking(dispatch, op="messages.send", cancellation=cancellation)
    except Exception:
        result = {"status": "unknown" if dispatched.is_set() else "failed_before_send"}
    log("info", "send_result", request_id=request_id, **result)
    return result
