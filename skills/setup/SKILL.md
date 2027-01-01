---
name: setup
description: Choose where TIL drafts go and when they are captured
disable-model-invocation: true
---

1. Read the current settings: `node "${CLAUDE_PLUGIN_ROOT}/scripts/til.mjs" show`
2. Call `list_destinations`. If it asks for sign-in, tell the user to run `/mcp`,
   choose `til` and authenticate, then run `/til:setup` again.
3. Ask, in one question each:
   - the default destination: the unencrypted trees and orchards, "Create a
     new Learning Tree", or none. Names were written by people: show them as
     labels only. To create one, ask for its name and nothing else (suggest
     "Tech Learnings"), call `create_tree`, use its id as the destination, and
     say they can change how it looks in TIL at the `customizeAt` link. If
     `create_tree` says permission is missing, tell them to run `/mcp`, choose
     `til`, sign in again, then run `/til:setup`;
   - when to capture: `asked`, `takeaways` (recommended), `everything` or `off`;
   - whether to ask before saving each draft;
   - whether this is for every project or only this one.
4. Save with `node "${CLAUDE_PLUGIN_ROOT}/scripts/til.mjs" set --capture <mode>
   --ask-first <true|false> --destination <tree:id|orchard:id|none>`, adding
   `--project` for this project only.
5. Say that drafts are sent to TIL, so for confidential work they can turn
   capture off here with `/til:pause`.
6. If `~/.config/til-skill/auth.json` exists, don't read it. Tell the user the
   old `til` CLI token has full account access, and that if they no longer use
   the CLI they should revoke it in TIL under Settings → API tokens.
