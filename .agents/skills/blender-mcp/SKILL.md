---
name: blender-mcp
description: Use DCC Buddy's Blender MCP adapter for inspectable, reproducible character modeling, rigging, animation, materials, and rendering tasks.
---

# Blender MCP workflow for Moyo

## Preferred adapter

Use `dcc-mcp-blender` (DCC Buddy) as the production Blender MCP adapter. The Blender Authors' `blender_mcp` also works: its `execute_blender_code_for_cli` tool runs a script in `blender --background`, which is how doc 38 section 9 was verified. If its live-GUI tools time out, the add-on's socket listener is stuck; restart Blender or use the `_for_cli` tools. It runs inside Blender and exposes typed, schema-validated operations. Do not assume a Blender MCP server is connected merely because the package or configuration exists.

Official references:
- https://github.com/dcc-mcp/dcc-mcp-blender
- https://github.com/dcc-mcp/dcc-mcp-blender/blob/main/install.md

## Codex agent skill installation

The upstream project publishes a Codex plugin marketplace and agent skill. Install it in the local Codex environment when available:

```sh
codex plugin marketplace add dcc-mcp/dcc-mcp-agent-plugins
codex plugin add dcc-mcp@dcc-mcp
```

This installs agent guidance; it does not install Blender or start a Blender host.

## Connection verification

1. Require Blender 4.5 or newer; Blender 5.2+ is preferred where its bundled Python is compatible with GNM's Python 3.12+ requirement.
2. Install the adapter into the selected Blender interpreter or install the Extension ZIP using Blender's Extensions UI. Do not mix the Extension ZIP path with the legacy pip/startup-hook path.
3. Start Blender and enable DCC Buddy.
4. Verify the live host with `dccmcp list`; the result must include `dcc_type=blender`.
5. Connect through the local MCP gateway `http://127.0.0.1:9765/mcp`.
6. Discover the actual tool inventory and schemas before invoking tools.

## Safety and reproducibility

- Prefer typed operations for scene, object, mesh, UV, rig, animation, material, and render work.
- Use `execute_script_file` or `execute_python` only when no typed operation covers the operation. Keep scripts in the repo, pass explicit paths, and make operations idempotent.
- Do not install assets or marketplace integrations without checking their current catalog and license.
- Do not use a remote/LAN listener for a local character pipeline. Keep the MCP endpoint loopback-only.
- Save checkpointed `.blend` files before destructive edits.
- Preserve source GLBs and all original Natalie assets.
- Verify exported GLBs by re-importing and checking mesh, skin, morph targets, animations, materials, transforms, and asset hashes.
- Render evidence for neutral, facial, hand, and full-body pose checks.

## Moyo-specific rule

For Natalie, use this adapter to inspect and author the GNM Body v4 rig and retarget the 28-joint `nat-two.glb` animation rig to GNM's 64 control joints / 88 deformation joints. Do not infer joint mapping from indices. Use semantic names, rest-pose transforms, and measured motion validation.

A missing Blender host is a blocker for live scene authoring, not permission to claim success based on a static file parser.
