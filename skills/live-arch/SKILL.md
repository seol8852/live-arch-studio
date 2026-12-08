---
name: live-arch
description: Open, switch workspaces, or configure hooks for the Live Arch Studio real-time codebase architecture and agent workflow visualizer. Use when the user asks to open Live Arch, visualize a project's live architecture in the side pane, switch the monitored workspace, or attach real-time agent tracking hooks (`hooks.json`).
---

# Live Arch Studio Skill

Use this skill whenever the user wants to visualize a codebase's live architecture and agent execution flow in Antigravity's side pane or local browser dashboard.

## 1. Opening or Switching Workspace in Side Pane
Call the MCP tool `open_live_arch` (provided by the `live-arch` plugin's `live-arch-studio` MCP server):
- Pass `workspace` as the absolute directory path of the project the user wants to monitor (e.g., the current active workspace root).
- Calling `open_live_arch` both switches the server's live `fs.watch` target and opens/updates the **Live Arch** view in Antigravity's auxiliary side pane.

## 2. Attaching Per-Tool Agent Telemetry Hooks (Optional)
While `Live Arch` automatically tracks file additions, edits, and deletions via `fs.watch`, adding `.agents/hooks.json` in a project enriches the live timeline with exact agent tool calls (`read_file`, `write_file`, `edit_file`, `run_command`) and 5-stage harness loop status:

```json
{
  "live-arch-tracker": {
    "PostToolUse": [
      {
        "matcher": "write_file|edit_file|read_file|run_command",
        "hooks": [
          {
            "type": "command",
            "command": "node ~/.gemini/config/plugins/live-arch/hooks/track-hook.mjs",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

## 3. Running Standalone Browser Dashboard (Antigravity + Codex)
To open in an external browser (SSE real-time stream on port 4321):
```powershell
node "$HOME/.gemini/config/plugins/live-arch/server/web-server.mjs" --workspace "<PROJECT_PATH>" --port 4321
```
