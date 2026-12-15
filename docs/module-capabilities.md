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

## Governed Record Media v1 (pending)

Governed media adds no module capability. The coarse module capability stays
`records`, and the module manifest schema is unchanged.

In the pending contract (status and gates in
`module-frontend-profile.md`), `media.recordImage@1` covers a governed image
node and `media.playback@1` a governed media node. Those versioned ids live
in the MPS frontend artifact, declared required or optional for the node to
be legal — never twice and never in both lists. Declaration is compatibility,
never permission: the server still checks grants per request,
`records:module.<id>.<collection>:read` plus, when media roles are requested,
`media:module.<id>.<collection>:read`, with write grants for binding media.

Putting either id, versioned or unversioned, in the module manifest is
rejected with `UNKNOWN_CAPABILITY` and a hint naming the MPS frontend
artifact, exactly as other dotted engine capabilities are rejected here. The
unversioned `media.recordImage` / `media.playback` ids in the pending server
host-capability registry do not make them module capabilities either.

There is no new attach capability. `ui.mediaAttach@1` pre-exists in the native
broker's supported list, but neither pending validator requires or checks its
declaration for a `mediaAttach` action, so it must not be written up as a
required, checked declaration. `media.transcode` is not part of this contract
and is not available: no transcoding, HLS or chunked upload in v1.

None of this is host support today. The declarative contract is pending its
merge, CI, compile and device gates, and the React Native host component is
the planned destination over the same server contract, not an available
capability.
