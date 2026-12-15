import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("keeps access-group shared ingress separate from native approval authority", async () => {
  const candidate = process.env.OPENCLAW_CANDIDATE_DIR;
  expect(candidate).toBeTruthy();
  const { imessagePlugin } = await import(pathToFileURL(resolve(candidate!, "dist/extensions/imessage/channel-plugin-api.js")).href);
  const owner = "+15555550100", partner = "+15555550101";
  const cfg = {
    accessGroups: { household: { type: "message.senders", members: { imessage: [partner] } } },
    channels: { imessage: { allowFrom: [owner, "accessGroup:household"] } },
    commands: { ownerAllowFrom: [owner] },
  };
  expect(imessagePlugin.approvalCapability!.authorizeActorAction({ cfg, senderId: owner, action: "approve", approvalKind: "plugin" }))
    .toEqual({ authorized: true });
  expect(imessagePlugin.approvalCapability!.authorizeActorAction({ cfg, senderId: partner, action: "approve", approvalKind: "plugin" }))
    .toMatchObject({ authorized: false });
}, 30_000);
