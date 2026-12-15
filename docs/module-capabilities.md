# Module Capabilities

Modules request capabilities. The host resolves them.

Required capabilities block enablement when unavailable. Optional capabilities degrade safely.

Example requested capabilities:

```json
[
  {"id": "search", "required": false, "reason": "Index module records", "degradedBehavior": "Module remains browsable without universal search."},
  {"id": "records", "required": true, "reason": "Persist module records"}
]
```

Capability negotiation produces:

- resolved capabilities;
- missing required capabilities;
- unavailable optional capabilities;
- final `canEnable` decision.

Module capabilities are coarse (`ai`, `records`, `search`). Engine
capabilities such as `ai.generate` and `voice.transcribe` are registered by
MPS and declared in the product manifest's `capabilities.requires`; putting
one here is rejected with a message saying so. Contribution kinds include
`panel` and `navigation.tab` — surfaces a plugin or add-on ships, each
referencing a view declared in their own manifest; the validator rejects
an undeclared view, action, function or widget reference.
