# Blender MCP setup for Moyo

Moyo's Natalie asset pipeline uses DCC Buddy for Blender (`dcc-mcp-blender`) as its production Blender MCP adapter.

## Requirements

- Blender 4.5 or newer.
- Blender's own bundled Python interpreter.
- The adapter's compatible `dcc-mcp-core` dependency, installed according to the current upstream install guide.
- A running Blender instance with DCC Buddy enabled.

For GNM Body v4, use a Blender build whose bundled Python can load the current Google GNM package. GNM Shape currently requires Python 3.12+, so Blender 5.2+ with Python 3.13 is the preferred combination. If the Blender interpreter cannot import GNM, run GNM fitting/export in a separate Python 3.12+ environment and use Blender MCP for asset authoring.

## Install

Follow the current upstream procedure rather than pinning a stale command:

https://github.com/dcc-mcp/dcc-mcp-blender/blob/main/install.md

For the pip/startup-hook path, install into Blender's bundled interpreter, not an unrelated system Python. The upstream runbook currently specifies:

```sh
<blender-python> -m pip install --upgrade "dcc-mcp-blender"
```

Then run the upstream install/verify commands against the exact Blender executable and interpreter. Alternatively, install the current Extension ZIP through Blender 4.5+'s **Edit → Preferences → Extensions → Install from Disk** flow. Do not combine the Extension ZIP and pip/startup-hook installation paths.

## Install the Codex agent skill\n\nThe upstream DCC Buddy project publishes an agent plugin marketplace. In the local Codex environment, run:\n\n```sh\ncodex plugin marketplace add dcc-mcp/dcc-mcp-agent-plugins\ncodex plugin add dcc-mcp@dcc-mcp\n```\n\nThis installs the agent skill only; Blender and the Blender-side adapter still need to be installed and running.\n\n## Connect

The adapter exposes the local gateway at:

```
http://127.0.0.1:9765/mcp
```

For a Codex MCP client, configure the local server using the client's documented URL-based MCP configuration. Preserve unrelated MCP servers. Do not expose the Blender endpoint to the LAN for this workflow.

Verify the live Blender registration:

```sh
dccmcp list
```

The output must include an entry with `dcc_type=blender`. A package installation alone is not proof that Blender is running or connected.

## Natalie verification checklist

- Import `nat-two.glb` as a read-only reference.
- Import the generated GNM Body v4 mesh and rig.
- Inspect topology, UDIMs, materials, vertex groups, control-joint hierarchy, helper-joint mapping, and skin weights.
- Fit Natalie identity and compare against the reference.
- Retarget Walking and Running from the source 28-joint skeleton.
- Render neutral, expression, hands, and extreme-pose checks.
- Export to a new versioned asset path; never overwrite source assets.
- Re-import the exported GLB and run the runtime loader tests.

## Current session limitation

A repository document or MCP URL does not itself establish a live Blender connection. The agent must discover and call the actual Blender MCP tools in the active session before claiming scene edits, renders, or export verification.
