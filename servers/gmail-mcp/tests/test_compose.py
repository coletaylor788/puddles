"""Reply/forward behavior uses only synthetic messages and a recording transport."""

import base64
import copy
import json
from email import policy
from email.parser import BytesParser
from unittest.mock import AsyncMock, Mock

import pytest

from gmail_mcp.compose import prepare_email
from gmail_mcp.send import send_email
from gmail_mcp.server import _extract_body_parts, call_tool, list_tools


@pytest.fixture
def mailbox(monkeypatch):
    monkeypatch.setenv("GMAIL_MCP_ENABLE_SEND", "1")
    source = {
        "id": "source1",
        "threadId": "thread1",
        "labelIds": ["INBOX"],
        "payload": {
            "mimeType": "text/plain",
            "headers": [
                {"name": name, "value": value}
                for name, value in [
                    ("fRoM", "Sender Person <sender@example.net>"),
                    ("Reply-To", '"Reply Person" <reply@example.net>'),
                    ("To", "Owner <owner@example.org>, alias@example.org, other@example.net"),
                    ("Cc", "copied@example.net, other@example.net, reply@example.net"),
                    ("Bcc", "private@example.net"),
                    ("Subject", "Café plans"),
                    ("Date", "Thu, 24 Dec 2026 10:00:00 +0000"),
                    ("Message-ID", "<source@example.net>"),
                    ("References", "<root@example.net>"),
                ]
            ],
            "body": {"data": base64.urlsafe_b64encode(b"Original content").decode()},
        },
    }
    service = Mock()
    users = service.users.return_value
    users.getProfile.return_value.execute.return_value = {"emailAddress": "owner@example.org"}
    users.settings.return_value.sendAs.return_value.list.return_value.execute.return_value = {
        "sendAs": [
            {"sendAsEmail": "owner@example.org", "isPrimary": True},
            {"sendAsEmail": "alias@example.org", "verificationStatus": "accepted"},
            {"sendAsEmail": "other@example.net", "verificationStatus": "pending"},
        ]
    }
    users.messages.return_value.get.return_value.execute.side_effect = lambda **_: copy.deepcopy(
        source
    )
    transport = Mock(return_value={"id": "sent1", "threadId": "thread1"})
    monkeypatch.setattr("gmail_mcp.send._send_once", transport)
    return source, service, AsyncMock(return_value=service), transport


def set_header(source, name, value):
    source["payload"]["headers"] = [
        h for h in source["payload"]["headers"] if h["name"].lower() != name.lower()
    ]
    if value is not None:
        source["payload"]["headers"].append({"name": name, "value": value})


async def compose(mailbox, mode="reply_all", **edits):
    return await prepare_email(
        {"mode": mode, "source_email_id": "source1", "body_text": "My response", **edits},
        mailbox[2],
        _extract_body_parts,
    )


async def test_reply_all_defaults_and_threaded_send(mailbox):
    source, service, _, transport = mailbox
    prepared = await compose(mailbox)
    assert prepared == {
        "status": "prepared",
        "email": {
            "mode": "reply_all",
            "source_email_id": "source1",
            "body_text": "My response",
            "to": ["reply@example.net", "other@example.net"],
            "cc": ["copied@example.net"],
            "bcc": [],
            "subject": "Café plans",
        },
    }
    transport.assert_not_called()
    assert (await send_email(prepared["email"], mailbox[2]))["status"] == "sent"
    body = service.users().messages().send.call_args.kwargs["body"]
    assert body["threadId"] == source["threadId"]
    message = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(body["raw"]))
    assert str(message["In-Reply-To"]) == "<source@example.net>"
    assert str(message["References"]) == "<root@example.net> <source@example.net>"
    assert str(message["Subject"]) == prepared["email"]["subject"]
    assert str(message["To"]) == ", ".join(prepared["email"]["to"])
    assert str(message["Cc"]) == "copied@example.net"
    assert message["Bcc"] is None
    assert message.get_content().strip() == "My response"
    transport.assert_called_once()


async def test_reply_respects_reply_to_and_falls_back_to_sender(mailbox):
    assert (await compose(mailbox, "reply"))["email"]["to"] == ["reply@example.net"]
    set_header(mailbox[0], "Reply-To", None)
    result = (await compose(mailbox, "reply"))["email"]
    assert result["to"] == ["sender@example.net"]
    assert result["cc"] == result["bcc"] == []


async def test_recipient_add_remove_replace_and_case_insensitive_dedup(mailbox):
    prepared = await compose(
        mailbox,
        to=["replacement@example.net"],
        cc=[],
        add_to=["extra@example.net"],
        add_cc=["Alex@example.net"],
        add_bcc=["alex@example.net", "hidden@example.net"],
        remove_recipients=["extra@example.net"],
    )
    assert prepared == {"status": "failed_before_send"}  # contradictory edits
    prepared = await compose(
        mailbox,
        to=["replacement@example.net"],
        cc=[],
        add_to=["replacement@example.net"],
        add_cc=["Alex@example.net"],
        add_bcc=["alex@example.net", "hidden@example.net"],
        remove_recipients=["other@example.net"],
    )
    assert prepared["email"]["to"] == ["replacement@example.net"]
    assert prepared["email"]["cc"] == ["Alex@example.net"]
    assert prepared["email"]["bcc"] == ["hidden@example.net"]
    assert not any(key.startswith("add_") for key in prepared["email"])
    assert "remove_recipients" not in prepared["email"]
    assert (await compose(mailbox, add_cc=["owner@example.org"]))["email"]["cc"][
        -1
    ] == "owner@example.org"


@pytest.mark.parametrize(
    "mode, expected_cc", [("reply", []), ("reply_all", ["copied@example.net", "reply@example.net"])]
)
async def test_reply_to_own_sent_message_uses_original_recipients(mailbox, mode, expected_cc):
    source = mailbox[0]
    source["labelIds"] = ["SENT"]
    set_header(source, "From", "alias@example.org")
    set_header(source, "Reply-To", "alias@example.org")
    result = (await compose(mailbox, mode))["email"]
    assert result["to"] == ["other@example.net"]
    assert result["cc"] == expected_cc
    assert result["bcc"] == []


async def test_forward_quotes_text_without_bcc_attachments_or_threading(mailbox):
    source, service, get_service, _ = mailbox
    source["payload"]["parts"] = [
        {
            "filename": "private.pdf",
            "mimeType": "application/pdf",
            "body": {"attachmentId": "attachment1", "size": 12},
        }
    ]
    result = (await compose(mailbox, "forward", to=["forward@example.net"]))["email"]
    assert result["subject"] == "Fwd: Café plans"
    assert result["body_text"].startswith("My response\n\n---------- Forwarded message")
    assert "Original content" in result["body_text"]
    assert "private@example.net" not in result["body_text"]
    assert "private.pdf" not in result["body_text"]
    assert (await send_email(result, get_service))["status"] == "sent"
    body = service.users().messages().send.call_args.kwargs["body"]
    assert "threadId" not in body
    message = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(body["raw"]))
    assert message["In-Reply-To"] is None
    assert message.get_content().replace("\r\n", "\n").strip() == result["body_text"]


async def test_html_forward_uses_existing_converter_and_fails_closed(mailbox, monkeypatch):
    source = mailbox[0]
    source["payload"]["mimeType"] = "text/html"
    source["payload"]["body"]["data"] = base64.urlsafe_b64encode(b"<p>Safe text</p>").decode()
    converter = Mock(return_value="Safe text")
    monkeypatch.setattr("gmail_mcp.compose.html_to_text", converter)
    result = await compose(mailbox, "forward", to=["forward@example.net"])
    assert result["email"]["body_text"].endswith("Safe text")
    converter.assert_called_once_with(b"<p>Safe text</p>", None)
    converter.side_effect = RuntimeError("PRIVATE_SOURCE")
    assert await compose(mailbox, "forward", to=["forward@example.net"]) == {
        "status": "failed_before_send"
    }


@pytest.mark.parametrize(
    "attachment",
    [
        {
            "mimeType": "text/plain",
            "headers": [{"name": "Content-Disposition", "value": "attachment"}],
        },
        {
            "mimeType": "message/rfc822",
            "parts": [
                {
                    "mimeType": "text/plain",
                    "body": {"data": base64.urlsafe_b64encode(b"PRIVATE_ATTACHMENT").decode()},
                }
            ],
        },
    ],
)
async def test_forward_excludes_unnamed_text_and_embedded_message_attachments(mailbox, attachment):
    source = mailbox[0]
    normal = copy.deepcopy(source["payload"])
    attachment["body"] = {"data": base64.urlsafe_b64encode(b"PRIVATE_ATTACHMENT").decode()}
    source["payload"] = {
        "mimeType": "multipart/mixed",
        "headers": normal["headers"],
        "parts": [attachment, normal],
    }
    email = (await compose(mailbox, "forward", to=["forward@example.net"]))["email"]
    assert email["body_text"].endswith("Original content")
    assert "PRIVATE_ATTACHMENT" not in email["body_text"]


@pytest.mark.parametrize(
    "change",
    [
        {"mode": "bad"},
        {"source_email_id": "../source"},
        {"subject": "Different subject"},
        {"cc": ["bad\r\nBcc: other@example.net"]},
        {"body_text": "界" * 40000},
        {"remove_recipients": ["reply@example.net", "other@example.net"]},
    ],
)
async def test_invalid_requests_never_send(mailbox, change):
    assert await compose(mailbox, **change) == {"status": "failed_before_send"}
    mailbox[3].assert_not_called()


@pytest.mark.parametrize(
    "name, value",
    [
        ("Message-ID", "bad"),
        ("References", "<ok@example.net>\r\nBcc: stolen@example.net"),
        ("From", "bad"),
        ("Reply-To", "bad"),
        ("Subject", "x\r\nBcc: stolen@example.net"),
    ],
)
async def test_invalid_source_fails_before_approval(mailbox, name, value):
    set_header(mailbox[0], name, value)
    assert await compose(mailbox) == {"status": "failed_before_send"}
    mailbox[3].assert_not_called()


async def test_changed_or_missing_thread_context_fails_after_approval(mailbox):
    prepared = (await compose(mailbox))["email"]
    mailbox[0]["threadId"] = "invalid/thread"
    assert await send_email(prepared, mailbox[2]) == {"status": "failed_before_send"}
    mailbox[3].assert_not_called()


async def test_no_alias_guessing_or_provider_echo_on_failure(mailbox, capsys):
    mailbox[1].users().settings().sendAs().list().execute.side_effect = RuntimeError(
        "PRIVATE_SOURCE"
    )
    assert await compose(mailbox) == {"status": "failed_before_send"}
    assert "PRIVATE_SOURCE" not in capsys.readouterr().err


async def test_prepare_opt_in_and_safe_logging(mailbox, monkeypatch, capsys):
    monkeypatch.setattr("gmail_mcp.server._get_gmail_service_async", mailbox[2])
    args = {
        "to": ["PRIVATE_RECIPIENT@example.net"],
        "subject": "PRIVATE_SUBJECT",
        "body_text": "PRIVATE_BODY",
    }
    result = await call_tool("prepare_email", args)
    assert json.loads(result[0].text)["status"] == "prepared"
    assert "PRIVATE_" not in capsys.readouterr().err
    mailbox[3].assert_not_called()
    monkeypatch.delenv("GMAIL_MCP_ENABLE_SEND")
    assert "prepare_email" not in [tool.name for tool in await list_tools()]
    assert json.loads((await call_tool("prepare_email", args))[0].text) == {
        "status": "failed_before_send"
    }


async def test_new_mail_remains_compatible_and_requires_no_reads(mailbox):
    args = {"to": ["new@example.net"], "subject": "New", "body_text": "Hello"}
    result = await prepare_email(args, mailbox[2], _extract_body_parts)
    assert result == {"status": "prepared", "email": {**args, "cc": [], "bcc": []}}
    mailbox[2].assert_not_called()
    assert (await send_email(result["email"], mailbox[2]))["status"] == "sent"
