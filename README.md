# TIL for Claude Code

While you code, Claude saves what you learned as a **private draft** in TIL. You
review and publish it in TIL. Nothing is ever published for you.

**Early access:** sign-in currently works only for invited TIL accounts.

## Install

You need a TIL account and Node 18 or later.

```
/plugin marketplace add maialena/til-mcp
/plugin install til@til
```

Then run `/mcp`, choose `til`, sign in and approve, and run `/til:setup`.

## Use

- Say "TIL …" or "log that", and a draft is saved.
- With capture on, Claude also offers up a lesson after a commit.
- Ask Claude to change a draft it saved, as long as you haven't edited it in TIL.
- Add a screenshot: Claude asks before saving, opens your file chooser, and
  sends the one you pick. PNG, JPEG or WebP, up to 10 MB, on a draft that has a
  destination. The chooser works on macOS, Windows, and Linux with `zenity` or
  `kdialog`.
- Ask to publish a draft and you get a link. Only you can press Publish.
- `/til:review` — where your drafts are.
- `/til:setup` — destination and mode. It can create a new Learning Tree; you
  only name it.
- `/til:pause` — off for this repo, including its worktrees;
  `/til:pause everywhere` for all.

| Mode | Claude saves a draft |
| --- | --- |
| `asked` | only when you ask |
| `takeaways` (default) | for real, reusable lessons |
| `everything` | for anything new to you |
| `off` | never |

## Change your settings

Run `/til:setup` again at any time. It asks for:

- **The default destination:** one of your trees or orchards, a new Learning
  Tree (you only name it), or none.
- **When to capture:** one of the modes above.
- **Whether to ask before saving** each draft.
- **Where this applies:** every project, or only this one.

To change only the default destination, run `/til:setup`, pick the new one and
keep your other answers.

A setting saved for one project wins over your setting for every project. If a
new default doesn't take effect in some repo, run `/til:setup` there and choose
"only this project".

Settings are stored in `~/.config/til-mcp/config.json`. To remove one project's
settings, delete its entry under `projects`.

### A repo's own file

A `.til.json` in a repo can turn capture off (`{"capture": "off"}`) or suggest a
destination (`{"destination": {"kind": "orchard", "id": "…"}}`). It can't turn
capture on, or choose a destination for you.

## Privacy

The draft's title and text and the destination you chose are sent to TIL, and a
screenshot only if you pick one in the file chooser. TIL removes its location and
other hidden details; what you can see in the picture is kept, and it isn't
checked for credentials. The plugin sends it only to TIL's upload address.
Claude writes the draft from your conversation, so read it before publishing,
and pause capture in repos you can't quote. Drafts that contain common credential
formats are refused, on your machine and again on the server. That check is not
exhaustive.

## Update, disable, remove

```
claude plugin marketplace update til && claude plugin update til@til
claude plugin disable til@til        # off, keeps settings
claude plugin uninstall til@til      # removes it
```

To cut access from TIL's side: Settings → Connected apps → Claude Code →
Disconnect. Settings are in `~/.config/til-mcp/`.

## Problems

- **Sign-in fails:** your account may not be invited yet.
- **No tools:** run `/mcp` and check `til` is connected.
