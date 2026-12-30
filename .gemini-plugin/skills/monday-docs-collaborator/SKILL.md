---
name: monday-docs-collaborator
description: |
  Creates, reads, edits, and comments on monday.com docs - meeting notes, RFCs, runbooks, weekly
  updates, and postmortems - with live board column-value embeds and user, doc, or board mentions.
  Use when user asks to "create a doc", "make a monday doc", "draft meeting notes", "write an RFC",
  "scaffold a runbook", "summarize a meeting in a doc", "add a section to my doc", "edit my doc",
  "update the doc", "comment on a doc", "tag someone in a doc", "embed a status in a doc",
  "show live board data in a doc", "rename a doc", or "show me my docs".
  Don't use for creating or updating board items (use monday-task-management), a status report from board data (use monday-project-status-report), or building forms (use monday-forms-builder).
license: MIT
metadata:
  author: monday.com
  version: "0.3.0"
---
# Docs Collaborator

Create, read, edit, and comment on monday.com docs. **The skill is a capability surface, not a template engine.** Every doc is a stream of typed blocks (headings, paragraphs, lists, tables, code, dividers, notice boxes, layouts, embedded boards / widgets / docs / images / videos / GIFs). The named shapes listed below are starting points - compose and extend freely. The differentiators (live column-value embeds, inline mentions, notice boxes, layouts) apply to any shape, named or invented.

The platform-native value over a raw markdown editor lives in three things most builders miss: inline mentions of users / docs / boards, **live column-value embeds** that reflect the current state of a board item, and a closed-loop edit pattern that prevents corrupting the doc's block graph.

## Core constraint - read this first

**Never edit a block you have not read.** monday's `update_doc` API is block-ID-based, and block IDs are only knowable through `read_docs` with `include_blocks: true`. Skipping the read leads to operations referencing IDs that do not exist (silent failure) or - worse - reusing an ID from another doc. The closed-loop pattern is non-negotiable:

1. `read_docs` with `include_blocks: true` to get block IDs, types, and positions.
2. Identify the target block(s) by type and position or by content.
3. `update_doc` with the operation that matches the target block's type (see the routing rule below).

## Block operation routing - the non-obvious part

Each block type has a different set of allowed mutations. Picking the wrong operation is the #1 cause of "the call succeeded but the doc looks wrong" bugs. The short rule:

- **text, code, list_item:** `update_block` edits content; `replace_block` changes a text subtype or list variant, which `update_block` cannot.
- **divider, table, image, video, notice_box, layout:** `replace_block` only (their properties are immutable after creation).
- **BOARD, WIDGET and DOC embeds, GIPHY:** `delete_blocks` only. No public API creates or modifies them.

Read `references/block-operations-matrix.md` before any structural edit: it has the full routing matrix, a list_item rendering quirk, and example payloads.

## Workflow: Create a doc

### Step 1: Decide the location

monday docs live in one of two places:

- **Workspace** (most common). Requires `workspace_id`. Optional `doc_kind`: `public` (default), `private` (only the creator), `share` (specific people). Optional `folder_id` to nest under a folder.
- **Item-attached**. The doc lives in a doc-type column on a specific board item. Requires `item_id`. Optional `column_id` if the user picked a specific doc column; otherwise the tool uses the board's existing doc column, or creates one if there is none.

**Cell-limit preflight for item-attached docs.** Doc-type cells hold one doc per cell - hard API limit. Before calling `create_doc location=item`, preflight that cell via `get_board_items_page` (`boardId`, `itemIds`, `includeColumns: true`, `columnIds: [<doc_col_id>]`). If populated, do not create: the tool would return the existing doc unchanged (`existing_doc_found: true`) without applying your name or markdown. Offer to append to that doc with `add_markdown_content`, or **create a workspace-level doc with a bi-directional DOC mention cross-link** to it. Never auto-detach the existing doc.

If the user does not name a workspace, check their favorite workspaces in `get_user_context`, then `list_workspaces` (their own first). Ask once if it's still ambiguous; do not guess across multiple workspaces.

### Step 2: Plan-tier guard before creating a 4th doc

**Free and Basic plans cap at 3 docs per account.** `get_user_context` returns the plan (`account.tier`). There is no doc-count tool, so the practical guard is: if the user has hit this limit before or asks "can I create more than 3 docs?", warn them - upgrade to Standard+ removes the cap. Treat plan-tier as an open question rather than blocking the create call; the platform itself will reject if the cap is hit.

### Step 3: Compose the body - shapes are examples, not boundaries

`create_doc` takes a `markdown` parameter that is parsed into blocks on import. Keep it to a few sections; append long bodies with `add_markdown_content` (see `references/errors.md`). When the user names a use case (meeting notes, weekly update, RFC, runbook, postmortem), start from its common shape in `references/create-modes.md`, then extend freely.

When the user invents a shape ("partner enablement page", "AI readiness snapshot", "Q3 onboarding context"), compose with judgment - sections, tables, notice boxes, embeds - rather than forcing a named template. The differentiators apply to any shape.

**Passive vs active mode.** By default, scaffold with visible slot markers (`_[embed: ...]_`, `_[mention: ...]_`) where embeds and mentions belong. Switch to active mode - wiring real embeds and mentions - when the user refers to items, boards or people by name; resolve names to IDs yourself (if a name is ambiguous, ask once with the top 3 candidates) and state what you picked. Read `references/create-modes.md` before wiring anything: it has the marker formats, escalation triggers, name-to-ID resolution chain and the communication contract.

**Put table content in the markdown.** A markdown table is the only way to get pre-filled table cells; cells cannot be populated after creation. Markdown has no syntax for notice boxes, layouts, embeds, mentions, live column values or asset images: add those with `update_doc` after the doc is created. Details in "Markdown notes" in `references/create-modes.md`.

### Step 4: Call `create_doc`

```
create_doc({
  doc_name: "<title>",
  location: "workspace",
  workspace_id: <id>,
  doc_kind: "public" | "private" | "share",  // optional
  folder_id: <id>,                            // optional
  markdown: "<full markdown body>"
})
```

For item-attached (after preflight):

```
create_doc({
  doc_name: "<title>",
  location: "item",
  item_id: <id>,
  column_id: "<doc_column_id>",  // optional
  markdown: "<full markdown body>"
})
```

Capture the returned `doc_id`, `object_id`, and `doc_url`. The user wants the URL to share or open; `update_doc` takes either `doc_id` (preferred) or `object_id`. Add `docOwnerIds` (up to 50 user ids, workspace docs only) when the user names co-owners.

### Step 5: Layer in the rich-content extras

Mentions, live column-value embeds, notice boxes, layouts, and images all need a follow-up `update_doc` call. In active mode, wire them now using the resolved IDs from Step 3. In passive mode, leave the slot markers in place - the user fills slots later by naming items. See "Common patterns" in `references/delta-format-cheatsheet.md`.

### Step 6: Confirm and suggest next steps

Plain-language confirmation: name, workspace, doc URL. State the mode used (passive scaffold or active). Then 2-3 follow-ups appropriate to the shape:

- "Want me to tag the attendees with @mentions?"
- "Want me to embed live status from the project board?"
- "Should I add a notice box at the top with the meeting outcome?"

## Workflow: Read a doc

### Step 1: Resolve the doc identifier

Four ways the user might point at a doc:

- **A doc URL** (`https://<account>.monday.com/docs/{object_id}`) - its number is an `object_id`. Default to `read_docs` with `type: "object_ids"`.
- **doc_id** (e.g., `12345678`) - the internal `id` that `create_doc` and `read_docs` return. Use `type: "ids"` only for this; it retries as `object_ids` when nothing matches.
- **A board view URL** (`https://<account>.monday.com/boards/{board_id}/views/{view_id}`) - a doc that lives as a board view. Pass `board_id` and `view_id` to `read_docs` and `update_doc` instead of `type` / `ids`; such docs can't be found by id. Omit `view_id` to read every doc view on the board.
- **doc name or fuzzy reference** ("the Q3 retro doc") - resolve via `search` with `searchType: "DOCUMENTS"` and `searchTerm: "<doc name>"`, or list a workspace's docs with `workspace_info` or `read_docs` with `type: "workspace_ids"`, then match by name.

### Step 2: Decide what to read

Two modes:

- **content** (default) - returns the doc's blocks and / or markdown projection.
  - `include_blocks: true` is **mandatory** if any edit will follow. Blocks come 25 per page; use `blocks_limit` / `blocks_page` for longer docs.
  - `include_comments: true` to fetch all comments and replies. Use `comments_limit` to cap (default 50).
- **version_history** - returns the doc's edit history (restoring points). Pass the `object_id`, not the `id`. Set `version_history_limit` for "last N changes" requests; set `include_diff: true` to see what changed (slower).

### Step 3: Render with resolved mentions and embeds, not placeholders

The API's `blocks_as_markdown` projection renders mentions as `@{USER-XXX}` placeholders and live column-value embeds as empty space. **This is not the right rendering for a "show me what's in this doc" prompt** - the user sees pills and live chips when they open the doc; the textual rendering should mirror that.

For "show me / what's in / read this doc" prompts: resolve every mention to a display name, resolve embeds to their current values when cheap, and add an enumeration table of inline non-text elements with their IDs. Read `references/read-rendering.md` for the exact rules.

Render doc content directly in chat using Markdown.

## Workflow: Edit a doc

### Step 1: Read first

`read_docs` with `include_blocks: true`. This is the closed-loop precondition. Capture every block's `id`, `type`, and position.

### Step 2: Pick the right operation

Reach for the simplest one that does the job:

- **Add new content at the end:** `add_markdown_content` (no block IDs needed; supports text, lists, tables, code; optional `after_block_id`).
- **Add images:** `create_block` with `block_type: "image"` and `public_url`, or `asset_id` of an existing monday file (see `references/create-modes.md`).
- **Edit existing text / code / list_item content in place:** `update_block` with the matching `block_content_type` (`text`, `code`, or `list_item`).
- **Change a block's subtype** (paragraph -> H2, bulleted -> numbered, INFO notice -> WARNING notice): `replace_block`. Pass `after_block_id` (the preceding block), or the new block lands at the end.
- **Insert a block at a precise position:** `create_block` with `after_block_id` set. There is no `before_block_id` operation - to insert at the very top of a doc, the only path is to insert after the doc's first block.
- **Delete:** `delete_blocks` with `block_ids: ["<id1>", ...]` (1-100 IDs in one operation). The only path for BOARD / WIDGET / DOC embed / GIPHY blocks.
- **Comment:** `add_comment` - HTML body; tag people via `mentions_list`, not `@` in the body (see "Comments" in `references/rich-content.md`).
- **Rename the doc:** `set_name`.

The full type-to-operation routing lives in `references/block-operations-matrix.md`.

### Step 3: Compose the delta_format (for text / code / list_item)

`update_block` and `create_block` for content blocks take a `delta_format` array of insert ops. Three rules govern every delta:

1. The last op MUST be `{insert: {text: "\n"}}`. Always. No exceptions.
2. Plain text uses `{insert: {text: "..."}}` with optional `attributes` (`bold`, `italic`, `underline`, `strike`, `code`, `link`, `color`, `background`).
3. Two non-text inserts unlock the differentiators:
   - Mention: `{insert: {mention: {id: <numeric-id>, type: "USER" | "DOC" | "BOARD"}}}`. Resolve user IDs via `list_users_and_teams` (always pass `name` to scope the call).
   - Live column-value embed: `{insert: {column_value: {item_id: <id>, column_id: "<column_id>"}}}`. Renders the current value of that column on that item, live, every time the doc is opened.

Worked examples and the full attribute table live in `references/delta-format-cheatsheet.md`.

### Step 4: Batch operations carefully

`update_doc` accepts up to 25 operations in one call, executed in order, stopping at the first failure. Four gotchas:

- **Notice box nesting requires two calls.** A notice_box created in the same call cannot be referenced by `parent_block_id` in a later operation in the same call. Create the notice_box, capture the returned ID, then make a second `update_doc` call to nest children.
- **Position dependencies.** If operation B references the position of a block created by operation A, prefer two calls. Failures partway through the array leave the doc in a partial state.
- **Same-block conflict detection.** When multiple operations in the same call (or the same user turn) target the same `block_id`, surface the conflict to the user before executing - "last write wins" is the observed behavior. Example: `update_block` adds a mention to paragraph X, then a later `update_block` replaces paragraph X entirely. The second wins; the mention is lost.
- **Comment anchors and `update_block`.** `update_block` replaces the whole `delta_format` and detaches block-anchored comments (the comment survives, but loses its block link). Never send a `comments` attribute - it is ignored, and cannot keep the anchor. Warn the user before rewriting a block with anchored comments, or add content beside it instead.

### Step 5: Verify and confirm

After a non-trivial edit, re-read with `include_blocks: true` to confirm the blocks landed as intended. Plain-language confirmation: what changed, the doc URL. Do not narrate the API calls.

## Rich content: tables, notice boxes, layouts, mentions, live embeds, comments

Live column-value embeds are the differentiator: they keep a doc in sync with real board data. Before adding any of these elements, read `references/rich-content.md`. It covers table constraints, notice-box nesting, layouts, mention types, live column-value embeds and comments.

## Smart defaults

When the user does not specify all values:

- **Workspace**: a favorite workspace from `get_user_context`. State the default. Ask once if multiple workspaces are plausible.
- **doc_kind**: `public` (the platform default).
- **Folder**: none (root of the workspace).
- **Doc shape**: if the user names a use case ("meeting notes", "RFC", "weekly update"), scaffold the matching shape as a starting point and extend per the user's specific asks. If the user invents a shape, compose with judgment - no template needed.
- **Mode**: passive scaffold (slot markers) by default. Escalate to active mode (real embeds / mentions / cross-links) only when name-based intent signals are present.
- **Embeds and mentions in active mode**: state the resolved choices and reasoning before wiring. Offer override.

State every default in the response so the user can override.

## Validate preconditions before writing

- **Doc exists:** `read_docs` succeeded for the target ID before any write.
- **Block IDs are real:** every `block_id` (or ID in `block_ids`) in the operations array came from the most recent `read_docs` call.
- **User IDs for mentions:** resolved via `list_users_and_teams` (always with a `name` or `userIds` filter).
- **Item IDs and column IDs for embeds:** `get_board_info` and `get_board_items_page` confirm both before the write. Use the column ID exactly as `get_board_info` returns it (for example, `status` on older boards or `color_mk...` on newer ones) — never guess without checking `get_board_info`.
- **Workspace exists:** `search` with `searchType: "WORKSPACES"` if the user named one but did not provide an ID.
- **Cell capacity for item-attached docs:** preflight the target doc column via `get_board_items_page` before `create_doc location=item` (see Step 1).
- **Empty-data fallback for active mode:** when the user's intent references a column with no values set (e.g. "top priorities" but the Priority column is entirely null), do NOT silently pick. Detect the empty state, disclose to the user ("no Priority values set on any items"), offer a fallback heuristic with explicit reasoning ("picking by Status + Due Date proximity instead"), and offer override.

## Duplicate detection before writing

**Before any `create_block`, `add_markdown_content`, `add_comment`, or content-replacing `update_block`, compare the proposed content against existing blocks in the doc.** On a match, skip and report it, then offer the user: skip, duplicate, replace, or move (move only when the request names a position). Never silently duplicate. Comments are excluded except for a repeat within 60 seconds. Read `references/duplicate-detection.md` for the match heuristic per block type and the full exclusions.

## Surface errors with remediation

When a call fails, tell the user what went wrong and how to fix it. The catalog of common failures and their remediation (malformed or stale block IDs, schema mismatches, nesting in one call, cell limits, blank embeds, plan limits, unsupported block types, orphan comment anchors) is in `references/errors.md`.

## Be conservative on destructive operations

Require explicit confirmation for:

- Deleting 3+ blocks in one call (use a single `delete_blocks` operation with all IDs in `block_ids`, up to 100 per call).
- Deleting a block that is the only content in its parent (deletes the parent's only content; the parent stays as an empty shell).
- Deleting a notice_box, table, or layout - children are NOT auto-deleted; they become orphaned. Either delete children first or accept the orphan state.
- Bulk `replace_block` operations (each replace is a delete + create; non-reversible).
- Renaming a doc that has live external references (chat messages, other docs, item updates).

Single block edits, single block creates, and single comments need no extra confirmation - the user already asked.

## Output format

The doc is the UI: do not use `show-table` or `show-chart` for doc content. Confirm in plain language, not API calls ("Updated the second paragraph of your runbook with the new escalation contact."), and always include the doc URL.

## Tools used

- `get_user_context` - favorite workspaces and plan tier
- `list_workspaces` - list workspaces when the user names none
- `workspace_info` - list a workspace's boards, docs and folders (up to 100 of each)
- `create_doc` - create a doc in a workspace or attached to an item; markdown body imported as blocks on creation
- `read_docs` - fetch docs (`object_ids` for a doc URL, `board_id` + `view_id` for a board-view doc) or version history; `include_blocks: true` is mandatory before any edit; `include_comments: true` for comment threads
- `update_doc` - by `doc_id`, `object_id`, or `board_id` + `view_id`; sequential operations: `set_name`, `add_markdown_content`, `update_block`, `create_block`, `delete_blocks`, `replace_block`, `add_comment`
- `list_users_and_teams` - resolve user IDs for mentions and `mentions_list` (always pass `name` or `userIds` to scope)
- `get_board_info` - validate column IDs before writing live column-value embeds; preflight board structure for active-mode embed wiring
- `get_board_items_page` - validate item IDs before writing live column-value embeds; preflight doc-column cells for item-attached create; resolve item names to IDs in active mode
- `search` - fuzzy-resolve a doc (`searchType: "DOCUMENTS"`, `searchTerm`) or board (`searchType: "BOARD"`, `searchTerm`) or workspace (`searchType: "WORKSPACES"`) by name

## Additional resources

- **`references/block-operations-matrix.md`** - per-block-type allowed operations, gotchas, and example payloads.
- **`references/create-modes.md`** - passive-scaffold slot markers, active-mode triggers, name-to-ID resolution, the communication contract, common doc shapes and markdown notes.
- **`references/duplicate-detection.md`** - match heuristics per block type, what to offer on a match, and when duplication is normal.
- **`references/rich-content.md`** - tables, notice boxes, layouts, mentions, live column-value embeds and comments.
- **`references/read-rendering.md`** - how to render mentions, embeds and inline elements when reading a doc.
- **`references/errors.md`** - common failures and how to remediate them.
- **`references/delta-format-cheatsheet.md`** - delta_format insert ops, attributes, mentions, column_value embeds, the terminator rule, common patterns, and the passive-mode slot marker format.
