# Native child agent tools

An agent that can spawn a specialist can ask it to use tools available in the specialist’s own role and sandbox. The same rule applies to chat and scheduled work. OpenClaw checks the target against the caller’s spawn permissions. On completion the caller resumes with its original tool list.

The host records the child’s restrictions and the caller’s tool list separately when it creates the child. Sender restrictions, workspace access and action permissions still apply. The native agent rule applies to locally executed subagents. Remote placement and ACP retain their own execution policies.

OpenClaw 2026.12.2 and 2026.12.4 require a deny-only requester policy for the stock named handoff. The regression exercises an allowlisted caller, a child with distinct tools, caller resumption and revocation. Installed tests use a local recording tool to check the full scheduled round trip.
