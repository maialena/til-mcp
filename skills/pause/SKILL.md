---
name: pause
description: Stop or resume TIL capture, here or everywhere
disable-model-invocation: true
---

Arguments: $ARGUMENTS

Pause with `node "${CLAUDE_PLUGIN_ROOT}/scripts/til.mjs" set --project --capture off`.
Drop `--project` if the user said "everywhere". To resume, set `takeaways` (or
the mode they name) the same way. Confirm what changed in one line, and that
`claude plugin disable til@til` switches the whole plugin off.
