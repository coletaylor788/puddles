"""Forward files only after their exact descriptors have been approved."""

import base64
import copy
import hashlib
from email import policy
from email.parser import BytesParser

import pytest

from gmail_mcp.forward_attachments import MAX_BYTES, source_files, validate_manifest
from gmail_mcp.send import send_email

from . import test_compose

mailbox = test_compose.mailbox
compose = test_compose.compose


def with_files(mailbox, *, inline=False, filename="report.pdf", mime_type="application/pdf"):
    source, service, _, _ = mailbox
    original = copy.deepcopy(source["payload"])
    content = b"SYNTHETIC_FILE_BYTES"
    body = {"size": len(content), **({"data": base64.urlsafe_b64encode(content).decode()}
                                    if inline else {"attachmentId": "file1"})}
    source["payload"] = {"mimeType": "multipart/mixed", "headers": original["headers"],
                         "parts": [original, {"mimeType": mime_type, "filename": filename,
                                              "body": body}]}
    service.users().messages().attachments().get().execute.return_value = {
        "data": base64.urlsafe_b64encode(content).decode()
    }
    service.users().messages().attachments().get.reset_mock()
    return content


@pytest.mark.parametrize("include", [None, False])
async def test_forward_defaults_to_no_files_or_downloads(mailbox, include):
    with_files(mailbox)
    kwargs = {} if include is None else {"include_attachments": include}
    email = (await compose(mailbox, "forward", to=["target@example.net"], **kwargs))["email"]
    assert "_attachments" not in email
    assert (await send_email(email, mailbox[2]))["status"] == "sent"
    message = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(
        mailbox[1].users().messages().send.call_args.kwargs["body"]["raw"]))
    assert list(message.iter_attachments()) == []
    mailbox[1].users().messages().attachments().get.assert_not_called()


@pytest.mark.parametrize("inline", [False, True])
async def test_forward_approved_files_and_exact_mime(mailbox, inline):
    content = with_files(mailbox, inline=inline)
    email = (await compose(mailbox, "forward", to=["target@example.net"],
                           include_attachments=True))["email"]
    assert email["_attachments"] == [{"part_id": "0.1", "filename": "report.pdf",
                                     "mime_type": "application/pdf", "size": len(content),
                                     "sha256": hashlib.sha256(content).hexdigest()}]
    mailbox[3].assert_not_called()
    assert (await send_email(email, mailbox[2]))["status"] == "sent"
    message = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(
        mailbox[1].users().messages().send.call_args.kwargs["body"]["raw"]))
    file, = message.iter_attachments()
    assert file.get_filename() == "report.pdf"
    assert file.get_content_type() == "application/pdf"
    assert file.get_payload(decode=True) == content
    assert "Original content" in message.get_body().get_content()
    mailbox[3].assert_called_once()
    if not inline:
        for call in mailbox[1].users().messages().attachments().get.call_args_list:
            assert call.kwargs == {"userId": "me", "messageId": "source1", "id": "file1"}


@pytest.mark.parametrize("change", ["bytes", "name", "type", "removed", "added", "unavailable"])
async def test_changed_or_unavailable_approved_file_never_dispatches(mailbox, change):
    with_files(mailbox)
    email = (await compose(mailbox, "forward", to=["target@example.net"],
                           include_attachments=True))["email"]
    file = mailbox[0]["payload"]["parts"][1]
    if change == "bytes":
        mailbox[1].users().messages().attachments().get().execute.return_value = {
            "data": base64.urlsafe_b64encode(b"CHANGED_FILE_BYTES!!").decode()}
    elif change == "name":
        file["filename"] = "different.pdf"
    elif change == "type":
        file["mimeType"] = "text/plain"
    elif change == "removed":
        mailbox[0]["payload"]["parts"].pop()
    elif change == "added":
        mailbox[0]["payload"]["parts"].append(copy.deepcopy(file))
    else:
        mailbox[1].users().messages().attachments().get().execute.side_effect = RuntimeError(
            "PRIVATE_PROVIDER_ERROR")
    assert await send_email(email, mailbox[2]) == {"status": "failed_before_send"}
    mailbox[3].assert_not_called()


@pytest.mark.parametrize("kind", ["size", "count", "bad_encoding", "wrong_size", "missing"])
async def test_invalid_files_fail_before_approval(mailbox, kind):
    with_files(mailbox)
    file = mailbox[0]["payload"]["parts"][1]
    if kind == "size":
        file["body"]["size"] = MAX_BYTES + 1
    elif kind == "count":
        mailbox[0]["payload"]["parts"] += [copy.deepcopy(file) for _ in range(10)]
    elif kind == "bad_encoding":
        mailbox[1].users().messages().attachments().get().execute.return_value = {"data": "!bad!"}
    elif kind == "wrong_size":
        file["body"]["size"] = 1
    else:
        del file["body"]["attachmentId"]
    assert await compose(mailbox, "forward", to=["target@example.net"],
                         include_attachments=True) == {"status": "failed_before_send"}
    mailbox[3].assert_not_called()


async def test_unnamed_attached_message_and_safe_filename(mailbox):
    with_files(mailbox, inline=True, filename="", mime_type="message/rfc822")
    files = source_files(mailbox[1], mailbox[0])
    assert files[0][0]["filename"] == "attachment-1.eml"
    mailbox[0]["payload"]["parts"][1]["filename"] = "../report\r\n.pdf"
    files = source_files(mailbox[1], mailbox[0])
    assert files[0][0]["filename"] == ".._report.pdf"


async def test_attached_message_remains_a_readable_exact_email_file(mailbox):
    content = b"From: a@example.net\r\nSubject: Nested email\r\n\r\nNested content\r\n"
    with_files(mailbox, inline=True, filename="", mime_type="message/rfc822")
    mailbox[0]["payload"]["parts"][1]["body"] = {
        "size": len(content), "data": base64.urlsafe_b64encode(content).decode()}
    email = (await compose(mailbox, "forward", to=["target@example.net"],
                           include_attachments=True))["email"]
    assert email["_attachments"][0]["mime_type"] == "application/octet-stream"
    assert (await send_email(email, mailbox[2]))["status"] == "sent"
    message = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(
        mailbox[1].users().messages().send.call_args.kwargs["body"]["raw"]))
    file, = message.iter_attachments()
    assert file.get_filename() == "attachment-1.eml"
    assert file.get_payload(decode=True) == content
    nested = BytesParser(policy=policy.default).parsebytes(file.get_payload(decode=True))
    assert nested["Subject"] == "Nested email"
    assert nested.get_content().strip() == "Nested content"


async def test_no_files_is_an_explicit_empty_approved_manifest(mailbox):
    email = (await compose(mailbox, "forward", to=["target@example.net"],
                           include_attachments=True))["email"]
    assert email["_attachments"] == []
    assert (await send_email(email, mailbox[2]))["status"] == "sent"


@pytest.mark.parametrize("fields", [
    {"include_attachments": "true"}, {"include_attachments": 1},
    {"include_attachments": None}, {"mode": "reply", "include_attachments": True},
    {"include_attachments": True, "_attachments": []}, {"_attachments": []},
])
async def test_only_host_can_prepare_forward_manifests(mailbox, fields):
    fields = dict(fields)
    mode = fields.pop("mode", "forward")
    assert await compose(mailbox, mode, to=["target@example.net"], **fields) == {
        "status": "failed_before_send"}
    mailbox[3].assert_not_called()


def test_manifest_bounds_and_metadata():
    file = {"part_id": "0.1", "filename": "file", "mime_type": "text/plain", "size": 2,
            "sha256": "a" * 64}
    validate_manifest([file])
    for fields in ({"size": True}, {"size": MAX_BYTES + 1}, {"sha256": "wrong"},
                   {"filename": "x\ny"}, {"filename": "../x"}, {"part_id": "arbitrary"}):
        with pytest.raises(ValueError):
            validate_manifest([{**file, **fields}])
    with pytest.raises(ValueError):
        validate_manifest([file, file])
