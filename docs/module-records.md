# Module Records

Records are module-owned data contracts.

Every record definition must declare:

- JSON schema;
- ownership;
- visibility;
- indexes;
- uniqueness;
- retention;
- AI policy;
- search policy;
- audit policy;
- export policy.

Record bodies are never placed in audit events by default. Sensitive fields must be identified for search and AI use.

## Governed Record Media bindings (pending)

Status, gates and frontend boundaries are in `module-frontend-profile.md`;
nothing here is merged or available today. The pending contract adds no
collection media-role schema, and this standard invents none: the module
manifest and record schemas are unchanged, and the coarse module capability
stays `records`. Roles are named in the MPS frontend — in a node's
`recordMedia` and covered by its binding's `query.mediaRoles` (1–4 unique
roles; a detail binding takes `mediaRoles` only). Role-to-kind authority is
the probed attachment row, the bind-time `accept` check and resolution by
node kind, so a poster image and a video attach action sharing one role are
not caught statically; the wrong-kind binding simply renders unavailable.

Grants are checked per request, never conferred by declaring
`media.recordImage@1` or `media.playback@1` in the frontend:
`records:module.<id>.<collection>:read`, plus
`media:module.<id>.<collection>:read` when roles are requested, and the
matching write grants to bind. The join is owner-scoped, own records only,
with no cross-account path; missing or non-ready assets are not joined. The
media DTO carries ids and probed facts only — no URL, filename, storage key
or `progress` — and bytes stay behind the existing authenticated attachment
content, thumbnail and preview routes with ranges. Probe or derivative
absence stays visible rather than being papered over.

Query shape is MPS-authoritative. Two record-side consequences matter here:
a bare route-parameter record id in a reference filter is accepted only when
the collection definition names `referenceCollection` for that field, and
typed filter equality comes from the collection definition, so a tags/json
or non-canonical-date filter is refused rather than text-compared.

Account progress does not exist in the pending server — no progress table,
endpoint or DTO field — and `continueWatching` list requests are refused with
`CAPABILITY_UNAVAILABLE`, so no record design may assume a continue shelf or
cross-device resume. There is no transcoding, HLS or chunked upload in v1;
the server signature probe and policy remain the authority over any client
pre-check, and a missing poster is said plainly.
