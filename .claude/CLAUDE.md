# til-mcp

The Claude Code plugin for TIL. The server is `/api/mcp` in the private `til`
repo; the ticket there (`docs/backlog/mcp-server-post-a-til-from-your-assistant.md`)
holds the security requirements.

- **This repo is public.** No personal names or addresses, no internal URLs
  beyond the server's, no credentials, not even in commit metadata.
- **Bump `version` in `.claude-plugin/plugin.json` with every change**, or
  installed copies never update.
- Test with `node --test test/` and `claude plugin validate --strict .`.
- The secret patterns here mirror `apps/web/lib/mcp/draftContent.ts` in `til`.
  Change both.
- A repo's `.til.json` is hostile input: it may only turn capture off or suggest.
- Changes land as pull requests.
