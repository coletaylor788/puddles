"""Gmail MCP Server implementation."""

import asyncio
import base64
import json
import os
import re
import threading
import time
from email.message import Message
from pathlib import Path
from typing import Any

from mcp.server import Server
from mcp.server.stdio import stdio_server
from mcp.types import TextContent, Tool

from ._async import run_blocking
from .auth import (
    CREDENTIAL_LOCK_TIMEOUT_S,
    HTTP_SOCKET_TIMEOUT_S,
    OAUTH_OPERATION_TIMEOUT_S,
    REFRESH_DEADLINE_S,
    OAuthFlowError,
    OAuthFlowTimeoutError,
    get_gmail_service,
    is_authenticated,
    run_oauth_flow,
)
from .compose import prepare_email
from .keychain import KeychainAccessError
from .logging_setup import log
from .readable import html_to_text
from .send import SEND_SCHEMA, send_email, send_enabled

# Initialize MCP server
server = Server("gmail-mcp")

AUTH_CHECK_TIMEOUT_S = CREDENTIAL_LOCK_TIMEOUT_S + HTTP_SOCKET_TIMEOUT_S
AUTH_SERVICE_TIMEOUT_S = (
    CREDENTIAL_LOCK_TIMEOUT_S
    + REFRESH_DEADLINE_S
    + HTTP_SOCKET_TIMEOUT_S
    + 45
)
OAUTH_WORKER_TIMEOUT_S = OAUTH_OPERATION_TIMEOUT_S + 30


class AuthenticationUnavailableError(RuntimeError):
    """Authentication work could not complete within its safety bound."""


@server.list_tools()
async def list_tools() -> list[Tool]:
    """List available Gmail tools."""
    tools = [
        Tool(
            name="authenticate",
            description="Authenticate with Gmail. Opens browser for OAuth login.",
            inputSchema={
                "type": "object",
                "properties": {},
            },
        ),
        Tool(
            name="list_emails",
            description=(
                "List emails from Gmail with optional filters. "
                "Use 'query' for advanced Gmail search syntax."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "max_results": {
                        "type": "integer",
                        "description": (
                            "Maximum number of emails to return (default: 10, max: 50)"
                        ),
                        "default": 10,
                    },
                    "label": {
                        "type": "string",
                        "description": (
                            "Filter by Gmail label: INBOX, SENT, DRAFTS, SPAM, TRASH, "
                            "STARRED, IMPORTANT, or custom label name"
                        ),
                    },
                    "category": {
                        "type": "string",
                        "enum": ["primary", "social", "promotions", "updates", "forums"],
                        "description": "Filter by Gmail category tab",
                    },
                    "unread_only": {
                        "type": "boolean",
                        "description": "Only return unread emails",
                        "default": False,
                    },
                    "query": {
                        "type": "string",
                        "description": (
                            "Raw Gmail search query. Examples: 'from:sender@example.com', "
                            "'subject:meeting', 'has:attachment', 'newer_than:7d'"
                        ),
                    },
                },
            },
        ),
        Tool(
            name="get_email",
            description="Get the full contents of an email by ID.",
            inputSchema={
                "type": "object",
                "properties": {
                    "email_id": {
                        "type": "string",
                        "description": "The email ID (from list_emails)",
                    },
                    "format": {
                        "type": "string",
                        "enum": ["readable", "text_only"],
                        "description": "Readable text, extracting HTML when needed",
                        "default": "readable",
                    },
                },
                "required": ["email_id"],
            },
        ),
        Tool(
            name="get_attachments",
            description="Download attachments from an email.",
            inputSchema={
                "type": "object",
                "properties": {
                    "email_id": {
                        "type": "string",
                        "description": "The email ID (from list_emails)",
                    },
                    "filename": {
                        "type": "string",
                        "description": (
                            "Specific attachment filename to download "
                            "(downloads all if omitted)"
                        ),
                    },
                    "save_to": {
                        "type": "string",
                        "description": "Directory to save files (default: ~/Downloads)",
                    },
                },
                "required": ["email_id"],
            },
        ),
        Tool(
            name="archive_email",
            description="Archive one or more emails (remove from inbox, keep in All Mail).",
            inputSchema={
                "type": "object",
                "properties": {
                    "email_ids": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Array of email IDs to archive",
                    },
                },
                "required": ["email_ids"],
            },
        ),
        Tool(
            name="add_label",
            description="Add a label to one or more emails.",
            inputSchema={
                "type": "object",
                "properties": {
                    "email_ids": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Array of email IDs to label",
                    },
                    "label": {
                        "type": "string",
                        "description": (
                            "Label name to apply (e.g., 'STARRED', 'IMPORTANT', "
                            "or a custom label name)"
                        ),
                    },
                },
                "required": ["email_ids", "label"],
            },
        ),
    ]

    if send_enabled():
        tools.append(Tool(
            name="send_email",
            description="Send prepared mail. Host-only; requires prior OpenClaw approval.",
            inputSchema=SEND_SCHEMA,
        ))
        tools.append(Tool(
            name="prepare_email",
            description="Host-only composition before native approval. Not an agent tool.",
            inputSchema=SEND_SCHEMA,
        ))
    return tools


@server.call_tool()
async def call_tool(name: str, arguments: dict[str, Any]) -> list[TextContent]:
    """Handle tool calls."""
    start = time.monotonic()
    log("info", "tool_start", tool=name,
        args={} if name in ("send_email", "prepare_email") else arguments)
    ok = False
    try:
        if name == "send_email":
            receipt = await send_email(arguments, _get_gmail_service_async)
            result = [TextContent(type="text", text=json.dumps(receipt))]
        elif name == "prepare_email":
            receipt = await prepare_email(arguments, _get_gmail_service_async, _extract_body_parts)
            result = [TextContent(type="text", text=json.dumps(receipt))]
        elif name == "authenticate":
            result = await _authenticate()
        elif name == "list_emails":
            result = await _list_emails(arguments)
        elif name == "get_email":
            result = await _get_email(arguments)
        elif name == "get_attachments":
            result = await _get_attachments(arguments)
        elif name == "archive_email":
            result = await _archive_email(arguments)
        elif name == "add_label":
            result = await _add_label(arguments)
        else:
            raise ValueError(f"Unknown tool: {name}")
        ok = True
        return result
    except (AuthenticationUnavailableError, KeychainAccessError) as e:
        return [
            TextContent(
                type="text",
                text=json.dumps({"error": f"Authentication unavailable: {e}"}),
            )
        ]
    finally:
        log(
            "info",
            "tool_done",
            tool=name,
            ok=ok,
            elapsed_ms=int((time.monotonic() - start) * 1000),
        )


async def _authenticate() -> list[TextContent]:
    """Handle authenticate tool call."""
    try:
        deadline = time.monotonic() + OAUTH_OPERATION_TIMEOUT_S
        cancellation = threading.Event()
        email = await run_blocking(
            lambda: run_oauth_flow(
                deadline=deadline,
                cancellation=cancellation,
            ),
            op="auth.oauth_flow",
            timeout=OAUTH_WORKER_TIMEOUT_S,
            cancellation=cancellation,
        )
        return [
            TextContent(
                type="text",
                text=f"Successfully authenticated as {email}\nGmail MCP is ready to use.",
            )
        ]
    except FileNotFoundError as e:
        return [TextContent(type="text", text=f"Error: {e}")]
    except KeychainAccessError:
        raise
    except (asyncio.TimeoutError, OAuthFlowTimeoutError) as exc:
        raise AuthenticationUnavailableError(
            "Gmail OAuth flow timed out"
        ) from exc
    except OAuthFlowError as exc:
        raise AuthenticationUnavailableError(str(exc)) from exc
    except Exception as e:
        return [TextContent(type="text", text=f"Error during authentication: {e}")]


async def _is_authenticated_async() -> bool:
    try:
        return await run_blocking(
            is_authenticated,
            op="auth.is_authenticated",
            timeout=AUTH_CHECK_TIMEOUT_S,
        )
    except asyncio.TimeoutError as exc:
        raise AuthenticationUnavailableError(
            "Gmail authentication check timed out"
        ) from exc


async def _get_gmail_service_async():
    deadline = time.monotonic() + AUTH_SERVICE_TIMEOUT_S - 10
    cancellation = threading.Event()
    try:
        return await run_blocking(
            lambda: get_gmail_service(
                deadline=deadline,
                cancellation=cancellation,
            ),
            op="auth.get_service",
            timeout=AUTH_SERVICE_TIMEOUT_S,
            cancellation=cancellation,
        )
    except asyncio.TimeoutError as exc:
        raise AuthenticationUnavailableError(
            "Gmail authentication timed out"
        ) from exc


async def _list_emails(arguments: dict[str, Any]) -> list[TextContent]:
    """Handle list_emails tool call."""
    if not await _is_authenticated_async():
        return [
            TextContent(
                type="text",
                text="Error: Not authenticated. Please call the 'authenticate' tool first.",
            )
        ]

    service = await _get_gmail_service_async()
    if not service:
        return [
            TextContent(
                type="text",
                text="Error: Failed to connect to Gmail. Please re-authenticate.",
            )
        ]

    max_results = min(arguments.get("max_results", 10), 50)

    # Build query string from filters
    query_parts = []
    label_ids = []

    # Handle label filter
    label = arguments.get("label")
    if label:
        # System labels can be used directly as labelIds
        system_labels = [
            "INBOX", "SENT", "DRAFTS", "SPAM", "TRASH",
            "STARRED", "IMPORTANT", "UNREAD",
        ]
        if label.upper() in system_labels:
            label_ids.append(label.upper())
        else:
            # Custom labels need to use label: query syntax
            query_parts.append(f"label:{label}")

    # Handle category filter
    category = arguments.get("category")
    if category:
        query_parts.append(f"category:{category}")

    # Handle unread_only filter
    if arguments.get("unread_only"):
        query_parts.append("is:unread")

    # Handle raw query
    raw_query = arguments.get("query")
    if raw_query:
        query_parts.append(raw_query)

    # Combine query parts
    query = " ".join(query_parts) if query_parts else None

    try:
        # Build API request
        request_kwargs = {"userId": "me", "maxResults": max_results}
        if label_ids:
            request_kwargs["labelIds"] = label_ids
        if query:
            request_kwargs["q"] = query

        results = await run_blocking(
            lambda: service.users().messages().list(**request_kwargs).execute(),
            op="messages.list",
        )

        messages = results.get("messages", [])
        if not messages:
            return [TextContent(type="text", text=json.dumps({"count": 0, "emails": []}))]

        emails = []
        for msg in messages:
            msg_id = msg["id"]
            msg_data = await run_blocking(
                lambda mid=msg_id: service.users()
                .messages()
                .get(userId="me", id=mid, format="metadata")
                .execute(),
                op="messages.get.metadata",
            )
            headers = {h["name"]: h["value"] for h in msg_data["payload"]["headers"]}
            emails.append(
                {
                    "id": msg["id"],
                    "from": headers.get("From", "Unknown"),
                    "subject": headers.get("Subject", "No Subject"),
                    "date": headers.get("Date", "Unknown"),
                    "snippet": msg_data.get("snippet", ""),
                }
            )

        payload = {"count": len(emails), "emails": emails}
        return [TextContent(type="text", text=json.dumps(payload, ensure_ascii=False, indent=2))]

    except Exception as e:
        return [
            TextContent(type="text", text=json.dumps({"error": f"Error listing emails: {e}"}))
        ]


def _extract_body_parts(
    payload: dict,
) -> tuple[str | None, tuple[bytes, str | None] | None, list[dict]]:
    """Extract text, HTML body, and attachments from email payload.

    Args:
        payload: Gmail API message payload

    Returns:
        Tuple of (text_body, html_body, attachments_list)
    """
    text_body = None
    html_body = None
    attachments = []

    def part_charset(part: dict) -> str | None:
        mime = Message()
        mime["Content-Type"] = next((h["value"] for h in part.get("headers", [])
                                    if h["name"].lower() == "content-type"), "text/plain")
        return mime.get_content_charset()

    def part_bytes(data: str) -> bytes:
        return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))

    def process_part(part: dict) -> None:
        nonlocal text_body, html_body
        mime_type = part.get("mimeType", "")
        filename = part.get("filename", "")

        # Check if this part is an attachment
        if filename:
            body = part.get("body", {})
            if body.get("attachmentId"):
                attachments.append({
                    "id": body["attachmentId"],
                    "filename": filename,
                    "mimeType": mime_type,
                    "size": body.get("size", 0),
                })
            return

        # Extract body content
        if mime_type == "text/plain" and not (text_body or "").strip():
            body_data = part.get("body", {}).get("data")
            if body_data:
                text_body = part_bytes(body_data).decode(part_charset(part) or "utf-8")
        elif mime_type == "text/html" and not html_body:
            body_data = part.get("body", {}).get("data")
            if body_data:
                html_body = (part_bytes(body_data), part_charset(part))

        # Recursively process multipart content
        if "parts" in part:
            for subpart in part["parts"]:
                process_part(subpart)

    # Process the payload (may be single part or multipart)
    process_part(payload)

    return text_body, html_body, attachments


async def _get_email(arguments: dict[str, Any]) -> list[TextContent]:
    """Handle get_email tool call."""
    if not await _is_authenticated_async():
        return [
            TextContent(
                type="text",
                text="Error: Not authenticated. Please call the 'authenticate' tool first.",
            )
        ]

    service = await _get_gmail_service_async()
    if not service:
        return [
            TextContent(
                type="text",
                text="Error: Failed to connect to Gmail. Please re-authenticate.",
            )
        ]

    email_id = arguments.get("email_id")
    if not email_id:
        return [TextContent(type="text", text="Error: email_id is required.")]

    format_type = arguments.get("format", "readable")
    if format_type not in {"readable", "text_only"}:
        return [TextContent(type="text", text='{"error":"Only readable text is available"}')]

    try:
        msg = await run_blocking(
            lambda: service.users()
            .messages()
            .get(userId="me", id=email_id, format="full")
            .execute(),
            op="messages.get.full",
        )

        headers = {h["name"]: h["value"] for h in msg["payload"]["headers"]}
        text_body, html_body, attachments = _extract_body_parts(msg["payload"])

        payload: dict[str, Any] = {
            "from": headers.get("From", "Unknown"),
            "to": headers.get("To", "Unknown"),
            "subject": headers.get("Subject", "No Subject"),
            "date": headers.get("Date", "Unknown"),
        }
        cc = headers.get("Cc")
        if cc:
            payload["cc"] = cc

        payload["format"] = "readable"
        payload["body_text"] = text_body if (text_body or "").strip() else (
            await asyncio.to_thread(html_to_text, *html_body) if html_body else "")

        if attachments:
            payload["attachments"] = [
                {
                    "filename": att["filename"],
                    "mime_type": att["mimeType"],
                    "size_bytes": att["size"],
                }
                for att in attachments
            ]

        return [TextContent(type="text", text=json.dumps(payload, ensure_ascii=False, indent=2))]

    except Exception:
        return [
            TextContent(type="text", text='{"error":"Email read failed"}')
        ]


def _sanitize_filename(filename: str) -> str:
    """Sanitize filename to prevent path traversal and invalid characters.

    Args:
        filename: Original filename

    Returns:
        Sanitized filename safe for filesystem
    """
    # Remove path separators and null bytes
    filename = filename.replace("/", "_").replace("\\", "_").replace("\x00", "")
    # Remove other potentially problematic characters
    filename = re.sub(r'[<>:"|?*]', "_", filename)
    # Limit length
    if len(filename) > 255:
        name, ext = os.path.splitext(filename)
        filename = name[: 255 - len(ext)] + ext
    # Ensure non-empty
    if not filename or filename.startswith("."):
        filename = "attachment" + filename
    return filename


async def _get_attachments(arguments: dict[str, Any]) -> list[TextContent]:
    """Handle get_attachments tool call."""
    if not await _is_authenticated_async():
        return [
            TextContent(
                type="text",
                text="Error: Not authenticated. Please call the 'authenticate' tool first.",
            )
        ]

    service = await _get_gmail_service_async()
    if not service:
        return [
            TextContent(
                type="text",
                text="Error: Failed to connect to Gmail. Please re-authenticate.",
            )
        ]

    email_id = arguments.get("email_id")
    if not email_id:
        return [TextContent(type="text", text="Error: email_id is required.")]

    filename_filter = arguments.get("filename")
    save_to = arguments.get("save_to", "~/Downloads")
    save_dir = Path(save_to).expanduser()

    # Ensure save directory exists
    try:
        save_dir.mkdir(parents=True, exist_ok=True)
    except Exception as e:
        return [TextContent(type="text", text=f"Error creating directory: {e}")]

    try:
        # Get email to find attachments
        msg = await run_blocking(
            lambda: service.users()
            .messages()
            .get(userId="me", id=email_id, format="full")
            .execute(),
            op="messages.get.full",
        )

        _, _, attachments = _extract_body_parts(msg["payload"])

        if not attachments:
            return [TextContent(type="text", text="No attachments found in this email.")]

        # Filter to specific attachment if filename specified
        if filename_filter:
            attachments = [a for a in attachments if a["filename"] == filename_filter]
            if not attachments:
                return [
                    TextContent(
                        type="text",
                        text=f"Attachment '{filename_filter}' not found.",
                    )
                ]

        saved_files = []
        for att in attachments:
            att_id = att["id"]
            # Download attachment
            att_data = await run_blocking(
                lambda aid=att_id: service.users()
                .messages()
                .attachments()
                .get(userId="me", messageId=email_id, id=aid)
                .execute(),
                op="attachments.get",
            )

            # Decode and save
            file_data = base64.urlsafe_b64decode(att_data["data"])
            safe_filename = _sanitize_filename(att["filename"])
            file_path = save_dir / safe_filename

            # Handle duplicate filenames
            counter = 1
            while file_path.exists():
                name, ext = os.path.splitext(safe_filename)
                file_path = save_dir / f"{name}_{counter}{ext}"
                counter += 1

            file_path.write_bytes(file_data)
            saved_files.append(str(file_path))

        output = [f"Downloaded {len(saved_files)} attachment(s):"]
        for path in saved_files:
            output.append(f"  - {path}")

        return [TextContent(type="text", text="\n".join(output))]

    except Exception as e:
        return [TextContent(type="text", text=f"Error downloading attachments: {e}")]


async def _archive_email(arguments: dict[str, Any]) -> list[TextContent]:
    """Handle archive_email tool call."""
    if not await _is_authenticated_async():
        return [
            TextContent(
                type="text",
                text="Error: Not authenticated. Please call the 'authenticate' tool first.",
            )
        ]

    service = await _get_gmail_service_async()
    if not service:
        return [
            TextContent(
                type="text",
                text="Error: Failed to connect to Gmail. Please re-authenticate.",
            )
        ]

    email_ids = arguments.get("email_ids", [])
    if not email_ids:
        return [TextContent(type="text", text="Error: email_ids is required.")]

    successes = []
    failures = []

    for email_id in email_ids:
        try:
            await run_blocking(
                lambda eid=email_id: service.users()
                .messages()
                .modify(
                    userId="me",
                    id=eid,
                    body={"removeLabelIds": ["INBOX"]},
                )
                .execute(),
                op="messages.modify.archive",
            )
            successes.append(email_id)
        except Exception as e:
            failures.append(f"{email_id}: {e}")

    # Build response
    lines = []
    if successes:
        lines.append(f"Archived {len(successes)} email(s).")
    if failures:
        lines.append(f"Failed to archive {len(failures)} email(s):")
        for failure in failures:
            lines.append(f"  - {failure}")

    return [TextContent(type="text", text="\n".join(lines))]


async def _get_label_id(service, label_name: str) -> str | None:
    """Get the label ID for a given label name.

    System labels (INBOX, SENT, TRASH, SPAM, STARRED, IMPORTANT, etc.)
    have IDs matching their uppercase names.
    Custom labels need to be looked up via the API.
    """
    # System labels have IDs matching their names
    system_labels = {
        "INBOX",
        "SENT",
        "DRAFTS",
        "SPAM",
        "TRASH",
        "STARRED",
        "IMPORTANT",
        "UNREAD",
        "CATEGORY_PERSONAL",
        "CATEGORY_SOCIAL",
        "CATEGORY_PROMOTIONS",
        "CATEGORY_UPDATES",
        "CATEGORY_FORUMS",
    }

    upper_name = label_name.upper()
    if upper_name in system_labels:
        return upper_name

    # Look up custom label
    results = await run_blocking(
        lambda: service.users().labels().list(userId="me").execute(),
        op="labels.list",
    )
    labels = results.get("labels", [])
    for label in labels:
        if label["name"].lower() == label_name.lower():
            return label["id"]

    return None


async def _add_label(arguments: dict[str, Any]) -> list[TextContent]:
    """Handle add_label tool call."""
    if not await _is_authenticated_async():
        return [
            TextContent(
                type="text",
                text="Error: Not authenticated. Please call the 'authenticate' tool first.",
            )
        ]

    service = await _get_gmail_service_async()
    if not service:
        return [
            TextContent(
                type="text",
                text="Error: Failed to connect to Gmail. Please re-authenticate.",
            )
        ]

    email_ids = arguments.get("email_ids", [])
    if not email_ids:
        return [TextContent(type="text", text="Error: email_ids is required.")]

    label_name = arguments.get("label", "")
    if not label_name:
        return [TextContent(type="text", text="Error: label is required.")]

    # Look up label ID
    label_id = await _get_label_id(service, label_name)
    if not label_id:
        return [
            TextContent(
                type="text",
                text=f"Error: Label '{label_name}' not found. Check the label name and try again.",
            )
        ]

    successes = []
    failures = []

    for email_id in email_ids:
        try:
            await run_blocking(
                lambda eid=email_id, lid=label_id: service.users()
                .messages()
                .modify(
                    userId="me",
                    id=eid,
                    body={"addLabelIds": [lid]},
                )
                .execute(),
                op="messages.modify.add_label",
            )
            successes.append(email_id)
        except Exception as e:
            failures.append(f"{email_id}: {e}")

    # Build response
    lines = []
    if successes:
        lines.append(f"Added label '{label_name}' to {len(successes)} email(s).")
    if failures:
        lines.append(f"Failed to label {len(failures)} email(s):")
        for failure in failures:
            lines.append(f"  - {failure}")

    return [TextContent(type="text", text="\n".join(lines))]


async def main():
    """Run the MCP server."""
    async with stdio_server() as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


if __name__ == "__main__":
    asyncio.run(main())
