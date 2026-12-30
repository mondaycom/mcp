# Changelog

## 5.82.2

Fixed: the onboarding guide now says to search for the board's name when checking for a name clash before creating a board.

## 5.82.1

- **board-setup 0.3.1:** the skill deletes a board's `topics` group only when it is still titled "Group Title" and has no items. In every other case the group is kept. It also says where to place each new group.

No tool, schema or annotation changes.

## 5.82.0

- Added the `@mondaydotcomorg/agent-toolkit/skills` entry point. It exports `skills`: the text of every packaged skill file, by skill name and file path.

## 5.81.4

- `create_update`'s description now points to `create_updates` when posting on more than one item.

## 5.81.3

- No functional changes. Versions and CHANGELOG entries are now created automatically when a PR is merged.

## 5.81.2

### The skills use newer tools and parameters

Each skill keeps working on a server without the newer tools: the skills say "if X is in your tool list" for tools that may be missing.

- **task-management 0.3.0:**
  - `get_board_info` with `filters.columns.only` before writes, and `includeKnowledge` when the user names a status by intent ("mark it blocked") rather than by its exact label.
  - Finding an item by its exact name uses a `name` filter (`any_of` for whole names, `contains_text` / `starts_with` for part of one). `searchTerm` is for vague wording: it is capped at 20 items and can't be paged. `search` ITEMS with `boardIds` / `workspaceIds` finds items when the board is unknown.
  - Comments on several items go through `create_updates` (up to 40 per call), and `create_update` / `create_updates` take `parentId` for replies.
  - Multi-level boards: `hierarchy_type`, `hierarchyScope`, `parent_item_id` and `includeIsLeaf`.
  - `update_items` can rename items.
- **project-status-report 0.2.0:**
  - Recent activity comes from `get_activity_logs` when it is available: one call for up to 100 boards, with `last_hours` and `event_types`. `get_board_activity` stays as the fallback.
  - Overdue items are filtered on the server: date `lower_than` `"TODAY"` plus status `not_any_of` the done label **ids**. The label-name fallback for "done" stays, because `is_done` is often unset, and `includeKnowledge` comes before asking the user.
  - Blockers and a team's items across boards come from `get_board_items_page` on each board, or from one filter-only `search` ITEMS call when `search` has `statusLabels` / `personIds` / `teamIds` (this package's `search` doesn't). That call returns at most 20 items, so it finds items but doesn't count them.
  - On multi-level boards the overdue and blocker filters pass `hierarchyScope: "allItems"` when the tool has it, so a nested item is reported as itself and not as its top-level parent. The page size is "up to the tool's maximum" (500 in this package, not 2000).
  - `get_board_info` with `filters.columns.only`; `board_insights` returns the label color that `show-battery` needs.
- **board-setup 0.3.0:**
  - `create_board` options: `boardKind: "share"`, `boardDescription`, `boardOwnerIds`, and `useMlsTemplate` for hierarchies such as epics > stories > tasks, with the required warning that multi-level boards are limited to 5,000 items. Also `update_column` `rollupFunction` on those boards.
  - The proposal is shown with `show-table-preview` when the client has it, with the text proposal as the fallback (the same flow as onboard-to-monday Step 3).
  - `conditional_coloring` on `create_view_table` / `update_view_table`.
  - The new detail is in `references/board-options.md`. The group patterns and reference label sets moved to `references/board-templates.md` to keep `SKILL.md` under the word limit.
- **docs-collaborator 0.3.0:**
  - Docs that live as a board view are read and edited with `board_id` + `view_id`.
  - A doc URL is read with `type: "object_ids"` first. `update_doc` takes `object_id` as well as `doc_id`. `workspace_info` lists a workspace's docs.
  - `page_break` can be created with `create_block`, and is changed with `delete_blocks` and `create_block`, not `replace_block`; `create_block` tables take 1-10 columns and 1-25 rows; `create_doc` takes `docOwnerIds`.
- **forms-builder 0.2.0:**
  - The `HOUR` and `Subitems` question types.
  - `updateFeatures` settings: the after-submission view (thank-you text, resubmit, edit, https-only redirect), a welcome screen (`preSubmissionView`), drafts, response limit, login with redirect, and the `monday` settings (`itemGroupId`, `allow_create_item`, `includeNameQuestion`, `includeUpdateQuestion`).
  - `updateAppearance` settings: progress bar, submit button text, background, logo and text.
- **onboard-to-monday 0.2.2:** `get_board_info` with `filters.columns.only` in Step 5 (also in `references/tool-guide.md`), and the `show-table-preview` limits (20 columns, 50 items).
- **Raw GraphQL calls** name `all_api_write` (or `all_api_read`) next to `all_monday_api`, because a server may have only one of them.
- **board-setup** lists `bright_green` under "Done / success", not "Critical / blocked".

No tool, schema, annotation or behavior changes.

## 5.81.1

### First skills: six general monday skills

- `skills/` now holds the six general skills from `mondaycom/skills` (main at `811894dc`), each keeping its own version: board-setup, docs-collaborator 0.2.4, forms-builder, project-status-report 0.1.5, task-management, and onboard-to-monday.
- Fixes found by checking the skills against the current tools:
  - **forms-builder 0.1.5:** setting a form password is gone (`setFormPassword` / `formPassword` were removed in 5.80.5); the skill points the user to the monday UI and still turns a password off through `updateFeatures`. `update_form` has 10 actions, not 11. A named form's `formToken` now comes from the FORM view in `get_board_info` instead of asking the user for the URL.
  - **board-setup 0.2.5** and **onboard-to-monday 0.2.1:** `creationPrompt` is used only when `create_board` has it. This package's own `create_board` doesn't, so on such a server the skills create an empty board and build its groups, columns and items step by step. board-setup passes `folderId` only when the tool has it.
  - **task-management 0.2.4:** a status `{"index": N}` takes the label's id, not its position, and `{"index": 5}` clears the status. `update_items` on a subitem takes the subitems board's id. `long_text` stays within 2,000 characters.
- **onboard-to-monday** merges in the hosted MCP server's version of the flow, so one copy serves every client:
  - the proposal is shown with `show-table-preview` when the client has it, with the text proposal as the fallback;
  - an optional dashboard step (`create_dashboard`, `create_widget`, previews with `show-chart` and `show-battery`);
  - a closing step that invites the user's teammates with `invite_users`, or suggests sharing the board link without it;
  - one question per message, nothing created before the user confirms, and signup's sample boards don't count as the user's own;
  - `references/tool-guide.md`, the compact version of the flow that the MCP server's `onboard_to_monday` tool returns. It starts from the server's current guide, with the same fallbacks as the skill and one correction: value formats come from the write tools' `columnValues` description, not from `get_column_type_info`;
  - an existing user is asked whether they want a new board instead of being turned away, unrequested automations are mentioned rather than asked about, and the dashboard and invite questions never share a message with another question.

No tool, schema, annotation or behavior changes.

## 5.81.0

### `get_type_details` and `get_graphql_schema` can filter by name

- Both tools take an optional `search`. `get_type_details` returns only the fields, input fields and enum values whose name contains it, and `get_graphql_schema` only the matching queries, mutations and types. Case and underscores are ignored.
- Before, looking up one mutation through `get_type_details` with `typeName: "Mutation"` returned every mutation with all its arguments.
- Without `search`, the results are unchanged.

## 5.80.12

### The package can carry skills

- `skills/` is now in the published files, and `@mondaydotcomorg/agent-toolkit/package.json` is exported, so a consumer can find the package folder with `require.resolve`. There are no skills in it yet.
- `npm run validate:skills` checks every skill under `skills/<skill>/` against the rules of the MCP server's skill loader (frontmatter, folder name, no symlinks, file limits), plus no `mcp__` tool ids or `allowed-tools`, the host size limits on `SKILL.md` (24,000 bytes, 500 lines, a body under 3,000 words), and the security checks from the Gemini partner rules, extended to Unicode Tag characters and bidi isolates. Every file must be valid UTF-8 (only images and PDFs may be binary), so no file can skip the content checks. It runs on every pull request and as the `prepack` hook, so `npm publish` fails on a broken skill.
- A pull request that changes anything under `packages/agent-toolkit/` must bump this package's version and add a CHANGELOG entry for it, because every such merge publishes.

No tool, schema, annotation or behavior changes.

## 5.80.11

### Status `index` is explained in the column values format guide

- The guide shared by `create_item`, `create_items`, `change_item_column_values` and `update_items` now says that a status `index` is the id of an existing label, not its position, and that `index` 5 clears the status.

No schema, annotation or behavior changes.

## 5.80.10

### Tool descriptions no longer point to tools the MCP server doesn't publish

- `change_item_column_values` and `update_items`: dropped the instruction to call `link_board_items_workflow` first.
- `update_column`: the column revision now comes from `get_board_info`; the `get_board_schema` reference is gone.
- `create_column`: dropped the pointer to `configure_ai_column`.
- `get_column_type_info`: the list of tools that write column settings no longer names `manage_object_schema_columns`.
- `get_board_activity`: dropped the `undo_action` precondition.

### `update_doc` no longer describes block operations it can't do

- `create_block`: the tool description said `parent_block_id` nests into table and layout cells. Only a `notice_box` takes children, as the `parent_block_id` field already said.
- `update_block`: the operations list included divider blocks. `update_block` takes text, code and list_item content only; a divider is changed with `replace_block`.

No schema, annotation or behavior changes.

## 5.80.9

### `update_column` is marked destructive

- `update_column`: `destructiveHint` is now `true`. New `columnSettings` replace the column's current settings, so labels left out of a status or dropdown column can be removed, and `rollupFunction: null` turns rollup off. The old settings are not kept.
- No schema or behavior changes.

## 5.80.8

### Tool annotations match what the tools do

- `submit_bug_or_feature_request`: `readOnlyHint` and `idempotentHint` are now `false`. Each call files a new report, so it has a side effect and repeating it files a duplicate. `ToolType` stays `READ`, so the tool is still available in read-only mode.
- `change_item_column_values` and `update_items`: `destructiveHint` is now `true`. Both overwrite existing column values, and the old values are not kept.
- No schema or behavior changes.

## 5.80.7

### `submit_bug_or_feature_request` reports missing tools again, and says which case a tool problem is

- Reverts the 5.80.4 guidance that told the model not to report a write tool that is only absent from its tool list. Client-side problems are worth reporting even when the cause is not in this integration.
- When the model reports a problem with any tool, the description now asks it to set `tool_name` and say which case it is: a call it made returned an error, the tool returned a wrong or unexpected result, or the tool was missing or unavailable in its tool list and it made no call. It also says whether it used that tool earlier in the conversation. A host can withhold tools from a turn on purpose, for example write tools in a read-only or parallel pass, so these details let the receiving side tell a failure in this integration from one on the client side.
- The tool's schema and behavior are unchanged.

## 5.80.6

### Guidance for writing `long_text` values

- `create_item`, `create_items`, `change_item_column_values` and `update_items` now recommend keeping `long_text` values within 2,000 characters and considering an item update or a doc for longer content. Write behavior is unchanged.

## 5.80.5

### `create_form_submission` no longer sends requests to arbitrary hosts, and passwords are removed from the chat tools

- **BREAKING:** `password` (`create_form_submission`) and `setFormPassword` / `formPassword` (`update_form`) are removed. Passwords must not be typed into an AI chat. Password-protected forms cannot be submitted through `create_form_submission`; the user should open the form link. A password is set in the WorkForms UI. Turning the password off (`features.password.enabled: false` through `updateFeatures`) still works.
- `form_token` was treated as a short link whenever it contained the text `wkf.ms`, and the whole value was then requested with a HEAD call, so inputs such as `https://evil.com/wkf.ms` or `http://169.254.169.254/?wkf.ms` made the server request an attacker-chosen address (SSRF). The input is now parsed with `new URL()`, and a request is made only for `https://wkf.ms/...` with exactly that hostname (case-insensitive), no username or password and no explicit port. The request keeps `maxRedirects: 0` and now has a 5000 ms timeout. The `Location` header is only parsed, never requested.
- Now rejected with "Could not resolve a WorkForm token", with no request and no API call: look-alike hosts (`wkf.ms.evil.com`, `https://wkf.ms@evil.com/x`), `http://wkf.ms/...`, `wkf.ms` URLs with a port or credentials, non-http(s) schemes, strings that are neither a URL nor a valid token, and any resolved token that does not match `^[A-Za-z0-9_-]+$`.
- Still work: a bare token and `https://wkf.ms/...` short links (a relative `Location` such as `/forms/abc123` is resolved against the short link and only parsed). A full URL on any host still yields a token with no request, but the token is now read only when the path starts with `/forms/`. Tokens containing characters outside `[A-Za-z0-9_-]` (for example percent-encoded ones) are no longer accepted.

## 5.80.4

### `submit_bug_or_feature_request` no longer reports write tools that are only absent from the tool list

- The description now tells the model not to report a write tool as missing or unavailable only because it is absent from its current tool list. A host can withhold tools from a turn on purpose, for example write tools in a read-only or parallel pass.
- A tool the model used earlier in the conversation, or that a tool result or description names, exists. If it is absent now, it was withheld, so the model does not file a bug or feature request for it. A capability nothing names is still reported as a gap.
- A write problem is reported only when a write call returned an error, or the user says an expected change did not happen. The tool's schema and behavior are unchanged.

## 5.80.3

### WorkForms tool parameters are now documented, and `redirectUrl` is restricted to https

- `get_form`, `form_questions_editor` and `update_form`: `formToken` now has a description (the bare WorkForm token returned by `create_form` or `get_form`) and must match `^[A-Za-z0-9_-]+$`. URLs and empty strings are rejected.
- `create_form`: `destination_workspace_id`, `destination_folder_id`, `destination_folder_name`, `board_kind`, `board_owner_ids` and `board_owner_team_ids` now have descriptions.
- `update_form`: `features.afterSubmissionView.redirectAfterSubmission.redirectUrl` must now match `^https://\S+$`, and the `updateFeatures` handler rejects any non-https scheme too. `http:`, `javascript:` and `data:` values are rejected. Behavior change: a form whose saved redirect is `http://`, or a call that sends `redirectUrl: ''` while disabling the redirect, is now rejected; omit `redirectUrl` instead.

## 5.80.2

### `update_form` is marked destructive

- `update_form` now sets `destructiveHint: true`. Its `deactivate` action takes a live form offline and `deleteTag` removes a tag, so clients should ask the user before calling it. The tool's behavior and schema are unchanged.

## 5.80.1

### `get_user_context` no longer fails on unresolved relevant people or docs

- When an `intelligence` entry (`relevant_boards`, `relevant_docs` or `relevant_people`) points at an item the API can't resolve (deleted or moved), the API returns the data with `NOT_FOUND` errors under `intelligence`. The tool used to fail as a whole. It now keeps that partial data and leaves those entries out, so the user, account, favorites and `notetaker` blocks still come back. Each time this happens it logs a warning through the toolkit logger, with the error count and the distinct paths.
- Any other error still fails the tool as before: an error without the `NOT_FOUND` code (for example a timeout or permission error, even under `intelligence`), an error outside `intelligence`, or a response with no `me`.

## 5.80.0

### `get_user_context` includes the user's Notetaker setup

- Adds an optional `notetaker` block: `status`, `has_access`, `reason` (why the user has no access), `calendar_connected`, `setup_url` (link to set up Notetaker when no calendar is connected) and `auto_join` (with admin locks), from `notetaker { settings }` at API version `2027-01`.
- Fetched in a separate call with a 1.5s timeout, in parallel with favorites. On a timeout, an error, or `null` (feature off for the account), the block is left out and the rest of the context is unchanged.
- The block includes `instructions`: what the agent should do next for the user's current status (for example, connecting a calendar with `show_connect_integration`, or asking which meetings to auto-join). The Notetaker service writes it, so the wording changes without a toolkit release. It is `null` when nothing needs doing. The tool description only points agents to it.
- This takes effect once `notetaker.settings` is deployed (DaPulse/monday-meetings#740).

## 5.79.1

### Name filter guidelines document `any_of`, `not_any_of` and `starts_with`

- `get_column_type_info` guidelines for the `name` column listed only `contains_text` and `not_contains_text`. They now also list `any_of` and `not_any_of`, which match an array of whole item names ignoring case, and `starts_with`.
- Several exact names fit in one `any_of` rule. A part of a name matches nothing with `any_of`, so it stays a `contains_text` value.

## 5.79.0

### `fetch_file_content` reads one file per call

- When a files column holds several files, `file_name` now picks the file to read (exact name, case-insensitive). A call without `file_name`, or with a name that matches no file, downloads nothing and returns `message` plus `files` with each file's `file_name` and `file_extension`. A column with one file works as before, and `file_name` is still used there only to determine the file type.
- Before, every call downloaded and extracted every file in the column at once, and paging with `offset` repeated that for the whole column on each page. On a column with dozens of .xlsx files, one call used 25-60 seconds of CPU and over 2 GB of memory.
- `.xlsx` files are always read with the streaming reader. The `mcp-fetch-file-content-xlsx-streaming` flag and the full-workbook loader are removed.

## 5.78.14

### `create_doc` / `update_doc` schema and description fixes (Docs MCP review findings)

- `create_doc`: `docOwnerIds` is limited to 50 ids. Its description no longer says it bypasses permission checks or mentions `add_subscribers_to_object`, and it states that owners apply to workspace docs only and are ignored for `location="item"`. The item-docs line in the tool description no longer lists `docOwnerIds`.
- `update_doc`: image `public_url` and video `raw_url` must be `https://` URLs; `http`, `file` and `ftp` are rejected at validation. The `column_id` description points to `get_board_info` instead of the hidden `get_board_schema`.

## 5.78.13

### `read_docs` returns comments for docs attached to an item

- `GetDocComments` no longer passes `limit: 1` to `boards()`. With that limit, the boards resolver skipped the hidden boards behind item-attached docs, so `read_docs` returned `comments: []` for them. The query still filters by a single board id.

## 5.78.12

### `get_automation_runs` sends `automation_ids` / `workflow_entity_ids` as IDs

- The `automationIds` and `workflowEntityIds` filters are now sent as `automation_ids` and `workflow_entity_ids`, as arrays of strings. The camelCase API fields are `[Int]` and reject ids above 2^31-1 (signed 32-bit), and most workflow and automation ids are larger.
- The tool input schema is unchanged.

## 5.78.11

### `get_automation_statistics` sends `board_id` as an ID on API version `2027-04`

- The request is pinned to API version `2027-04`, where `board_id` is an `ID`. The toolkit default stays `2027-01`, and that version still types `board_id` as `Int`, which rejects board ids above 2^31.
- `board_id` is sent as a validated digit string. Blank values, `0`, and values above `Number.MAX_SAFE_INTEGER` are rejected before the API call.

## 5.78.10

### `get_board_info` input schema no longer depends on the `mcp-get-board-info-v2` flag

- The `filters.views.names` description differed with the flag on and off. A host that caches its tool list could serve both versions within one agent run, which changed the tool schema mid-run and caused prompt-cache misses.
- The description is now the same in both flows. The tool's behavior is unchanged.

## 5.78.9

### FORM views: `formToken` is returned, and `update_view` points FORM settings to the form tools

- `create_view` and `get_board_info` (both the default and the `mcp-get-board-info-v2` flows) select `view_specific_data_str` and return `formToken` on each FORM view, so `get_form`, `update_form` and `form_questions_editor` can be called on a form that was created or found as a board view. The raw `view_specific_data_str` is not returned.
- The monday API accepts no `settings` for FORM, DASHBOARD or APP views on `update_view` (the update schema for those types is an empty object with `additionalProperties: false`). The `settings` description no longer points to `get_view_schema_by_type`, which is not a tool, and says only TABLE views accept settings.
- When `update_view` fails for a FORM view called with `settings`, the error keeps the API message and adds which tool to use instead: `update_form` for the title, description, name question and question order, and `form_questions_editor` for the questions. Successful calls are unchanged and no API call is added.

## 5.78.8

### `get_board_info` v2 flow behind the `mcp-get-board-info-v2` feature flag

- With the flag on, `get_board_info` makes a single board request (API `2027-04`) and reads subitem columns from `subitem_columns`, instead of a second request to the subitems board.
- View-name filters are resolved from one full views fetch, instead of an id/name index query followed by a filtered fetch.
- The tool input and output are unchanged. The flag is off by default, including for hosts that pass no `flagChecker`, so the existing flow is used until it is turned on.

## 5.78.7

### `get_board_activity` sends the `activity_logs` query in its 2026-10 shape

- The request uses the page-based `activity_logs` query (ISO8601DateTime `from`/`to`, `page`, flat list of logs) and is pinned to API version `2026-10`, so it keeps working however the 2027-01 `activity_logs` field changes.
- The tool input and output are unchanged. The toolkit's default API version stays `2027-01`.

## 5.78.6

### `create_doc` recovers an existing item doc on `CellLimitExceededException`

- The occupied-cell recovery now matches the code the API sends, `CellLimitExceededException`, as well as `CellLimitExceeded`.
- The returned document is unchanged. The result says the requested `doc_name` and markdown were not applied, and that `add_content_to_doc` with the returned `doc_id` adds the markdown (`update_doc` sets the name).

## 5.78.5

### `create_item` and `create_items` duplicates set the name and group in one call

- A duplicate sends `item_name` and `group_id` to `duplicate_item` on API version 2027-04. The copy is created with that name and in that group, instead of being renamed or moved afterwards.
- If that call returns the requested name plus " (copy)", a follow-up rename restores the requested name. Column values are included in that follow-up when present.
- When the returned name already matches, column values are applied only if they contain values other than the name.

## 5.78.4

### `update_form` layout uses `type` (CARD/FLAT), matching the API

- `form.appearance.layout` now takes `type` (`CARD` or `FLAT`), the field `FormLayoutInput` defines and `get_form` returns.
- The old `format` field (`OneByOne`/`Classic`) is removed. The API rejected it on every call with `Field "format" is not defined by type "FormLayoutInput"`, and the schema rejected the `type` value that `get_form` returns.
- A cached schema that still sends `format` has that field ignored. It is not mapped to `type`: `OneByOne` and `Classic` are not `CARD` or `FLAT`.

## 5.78.3

### `get_board_info` keeps the board when the creator cannot be resolved

- The board request uses API version `2027-04`, where `Board.creator` is nullable. An unresolved creator comes back as `null` instead of failing the whole board.
- This takes effect once that API version is deployed.

## 5.78.2

### Document writes return structured failures and existing item docs

- Document block-limit failures preserve the API's `ACTIVE_BLOCKS_PER_DOC` code, while partial writes retain completed document or operation details.
- `create_doc` returns an existing item-attached document unchanged when its target doc column is occupied, including when concurrent creation produces `CellLimitExceeded`.

## 5.78.1

### `get_board_items_page` returns a status label or null

- A status cell returns its label, including a blank label. A status with no label returns `null` instead of the raw index payload.
- Rollup `BatteryValue` cells and other column types are unchanged.

## 5.78.0

### Item write tools return relation details

- `change_item_column_values` and `update_items` return linked item IDs for board-relation and dependency columns.

## 5.77.3

### `get_board_info` handles a subitems column with no linked board

- A subitems column whose settings have no `boardIds`, an empty list, or no settings at all no longer fails the call. The tool returns the board without subitem columns instead of throwing a `TypeError` or sending the subitems query with a null board id.

## 5.77.2

### `read_docs`, `update_doc` and `add_content_to_doc` resolve docs that live as a board view

- The three tools now accept `board_id` and `view_id`, taken straight out of a board view URL (`boards/<board_id>/views/<view_id>`), for docs created from a board via `+ → Doc` that have no usable `doc_id`/`object_id`.
- `read_docs` with `board_id` and no `view_id` returns every doc view on the board; the write tools require a single match and error naming the candidates when a board has several.
- `doc_id` and `object_id` still take priority when provided, so nothing existing changes (#500).

## 5.77.1

### `update_items` finds a missing board from the item

- When an update has no `boardId` (neither on the update nor at batch level), the tool now looks up the item's board in one batched query instead of failing with "Missing boardId". This also covers subitems, whose board is the subitems board rather than the parent item's board. Calls that pass a board are unchanged.
- Each lookup records `board_ids_resolved_from_items` in the tool's session metadata, so the rate of calls that omit the board stays measurable.
- The `boardId` descriptions now say the board is required (batch-level or per update) and explain where to find a subitem's board. The schema still marks both fields optional so Copilot Studio keeps sending the call (#499).

## 5.77.0

### `update_column` can turn rollup on and off

- New optional `rollupFunction` input, mapped to `capabilities: { calculated: ... }` on the GraphQL `update_column` mutation. A function (`MIN`, `MAX`, `SUM`, `MIN_MAX`, `COUNT_KEYS`, `NONE`) turns rollup on, `null` turns it off, and omitting it leaves rollup unchanged.

## 5.76.0

### Agent management tools removed

- Agent management tools removed from the toolkit. `manage_agent`, `manage_agent_triggers`, `manage_agent_skills`, `manage_agent_knowledge` and `agent_catalog` are no longer registered or exported. The hosted monday MCP still serves them. Local monday-api-mcp users lose these 5 tools.

## 5.75.3

### Reduce subitem lock contention

- `create_items` now keeps at most five subitem creates in flight per parent while retaining the overall concurrency limit of 15 across different parents and regular items.
- Item-link `FIELD_LIMIT_EXCEEDED` responses use the standard 429 circuit and preserve `retry_in_seconds`. Parent subitems Redlock failures tell callers to wait and retry only the failed items.
- The tool description directs callers to batch each parent's subitems in groups of up to 20 and finish one batch before starting the next for that parent.

### Report all-failed bulk operations as errors

- `create_items`, `create_updates`, and `update_items` now return a batch where every entry fails as an MCP error while preserving its summary, per-entry results, and structured errors. Partial successes remain successful MCP responses to avoid encouraging a retry of entries that were already created or updated.

## 5.75.2

### `get_updates` accepts `objectId` again

- `objectId` is back as an optional alias: a single ID, treated as `objectIds: [objectId]`. Clients that cache tool schemas kept sending `objectId` after 5.75.0 removed it, and those calls were rejected before reaching the tool.
- `objectIds` is optional again. Both can be sent and are merged, up to 25 IDs. A call with neither gets an `INVALID_TOOL_ARGS` validation error.

## 5.75.1

### `fetch_file_content` reads .xlsx files without stalling

- Full-column data validations and large merged ranges in a workbook made the full-workbook loader expand them into millions of cells, so a small .xlsx could block the server for minutes. `.xlsx` files are now read with a streaming reader that skips those parts and only reads cell values, with the same cell text as before.
- Sheets are read straight from the file, without temporary copies on disk. Workbooks with more than 5,000 zip entries are refused.
- Reading rows stops at 5,000,000 characters or after 20 seconds of reading, whichever comes first. Trailing empty cells in a row no longer add commas, and rows that only carry formatting are skipped.
- When extraction stops early, the file result has `extraction_truncated: true` and a `message` saying why; `total_length`, `has_more` and `next_offset` paging work on the text that was read.
- The streaming reader is behind the `mcp-fetch-file-content-xlsx-streaming` flag, checked through `deps.flagChecker`. When the flag is off, `.xlsx` files use the old full-workbook loader. Hosts that pass no `flagChecker` get the streaming reader.

## 5.75.0

### `get_updates` takes ids only in `objectIds`

- **Breaking for callers:** `objectId` is removed. `objectIds` is now required: up to 25 item IDs for Item, or exactly one board ID for Board. With `objectId` optional, models sent Board queries with no ID at all and got "Provide exactly one of objectId or objectIds".
- Item queries always return the per-item shape (`items[]` with `item_id`, `url`, `updates`, `count`, plus `not_found`), for one item or many.
- `fromDate` / `toDate` now work for Item queries too. They filter the fetched page by each update's `created_at`.
- Invalid input (a half date range, more than one board ID) throws a `ToolValidationError` with code `INVALID_TOOL_ARGS` instead of a generic execution failure.

## 5.74.3

### Make `update_items` work in Copilot Studio

- Update rows no longer declare `required` fields in the JSON Schema. Copilot Studio never sent calls whose array rows had required fields, and asked the user for values the model had already filled (#499).
- `itemId` is still required: updates without one are rejected before any API request, with one `MISSING_REQUIRED_PARAMETER` entry per update in `structuredContent.errors[]`.
- `columnValues` now defaults to `"{}"`.

## 5.74.2

### Narrower guidance for `get_updates`' `includeFullText`

- `includeFullText` is now described as off by default and only for re-reading one item whose body came back with `text_body_truncated`. The tool description says to call again for that item only. Agents were setting it on their first call, which skipped truncation and returned very large responses, especially with `objectIds`.

## 5.74.1

### Clearer trigger for `get_board_info`'s `includeKnowledge`

- The description of `includeKnowledge`, in the tool description and the parameter, now names when to set it: when the agent has to interpret the board, for example to choose a status, label or column value from the user's intent rather than an exact name they gave, or to explain what statuses, columns or roles mean. It stays off for structural work such as column ids, types, revisions or views. The previous wording described only what knowledge contains, so agents rarely set it, even when the answer depended on the board's workflow.

## 5.74.0

### Opt-in board subscribers in `get_board_info`

- New optional `includeSubscribers` returns the board's `subscribers` and `team_subscribers` (id and name). `subscribers` includes both people and AI agents subscribed to the board, with agents listed by their agent user id. It defaults to false, so the default payload is unchanged.

## 5.73.0

### Read several items in one `get_updates` call, and fix date-only ranges

- New optional `objectIds` (up to 25 item ids, Item objectType only) fetches updates for several items in one request, instead of `objectId`. Exactly one of the two must be set, so `objectId` is now optional. Results are grouped per item (`item_id`, `url`, `updates`, `count`). Requested ids the API doesn't return are listed in `not_found`. `limit` and `page` apply to each item, and `limit` defaults to 10 per item with `objectIds`.
- A date-only `toDate` now means the end of that day (`T23:59:59Z`). It used to mean the start of the day, so the last day of a range was left out and a same-day range was empty.
- Update and reply bodies over 2000 characters are truncated and flagged with `text_body_truncated: true`. The new `includeFullText` returns them in full.
- The description suggests a date range for Board queries that include item updates.

## 5.72.1

### Agent mentions and agent assignment in people columns

- `create_update`, `create_updates`, `create_update_in_monday` and `update_doc` comments: mention an AI agent with type `User` and the agent's user id. Type `Agent` creates the update without a mention.
- The people column format guide used by `change_item_column_values`, `update_items`, `create_item` and `create_items` now lists kind `"agent"`, with the agent's user id. Kind `"person"` with an agent's user id is rejected.

## 5.72.0

### Add `create_updates` and resolve reply-to-reply in `create_update`

- New `create_updates` tool posts up to 40 updates per call, 10 at a time, with per-entry results like `update_items`. Each entry uses the `create_update` schema.
- `create_update` with a `parentId` that is itself a reply (`REPLY_TO_REPLY_NOT_ALLOWED`) now posts on the top-level update that contains it.

## 5.71.9

### Clearer `move_item_to_group` description and error context

- Failed moves now report as `Failed to move item to group: ...` and keep the API error code and `error_data`.
- Fixed the `itemId` description, which was copied from `create_update`, and stated that the tool cannot move items between boards.

## 5.71.8

### Default omitted GraphQL variables

- `all_monday_api`, `all_api_read`, and `all_api_write` now default omitted `variables` to `"{}"`.

## 5.71.7

### Make board knowledge opt-in

- `get_board_info` now fetches generated board knowledge only when `includeKnowledge` is true.
- The optional input remains in the tool schema during gradual rollout so cached schemas stay stable.

## 5.71.5

### Reuse the `create_items` per-item error shape for missing names

- Missing-name errors in `create_items` now use path `["results", <index>]`, the same shape as the tool's other per-item errors, instead of `["items", <index>, "name"]`.
- Per-item `ToolValidationError`s in `create_items` (for example, both `parentItemId` and `duplicateFromItemId` set) now include their `code` in `errors[]`.

## 5.71.4

### Make `create_items` work in Copilot Studio

- Item rows no longer declare `required` fields in the JSON Schema. Copilot Studio never sent calls whose array rows had required fields, and asked the user for values the model had already filled (#499).
- `name` is still required: items without one are rejected before any API request, with one `MISSING_REQUIRED_PARAMETER` entry per item in `structuredContent.errors[]`, at path `["items", <index>, "name"]`.
- `ToolValidationError` takes optional per-field error entries.
- `columnValues` now defaults to `"{}"`.

## 5.71.3

### Fix column-value failures in `change_item_column_values`, `update_items`, `create_item` and `create_items`

- Unwrap double-encoded `columnValues` (a JSON string whose content is itself a JSON string) before sending it to the API. These calls previously never succeeded.
- Share one column-value format guide across the four tools. Dropdowns use `{"labels": [...]}` even for one value; the old `update_items`, `create_item` and `create_items` text said `{"label": "..."}`, which the API rejects.
- Document the people, board_relation, tags, long_text, timeline, checkbox, link, location, email and phone formats, status `index` and dropdown `ids`, and clearing with `null`. Column ids and labels must come from `get_board_info`, and people ids from `list_users_and_teams`.
- `create_item` now reports invalid JSON as `Invalid columnValues JSON`, the same text as `change_item_column_values`.
- Replace the escaped-quote example, which encouraged double encoding, with a plain JSON object.

### Clarify `move_item_to_group.groupId` and `read_docs.type`

- `groupId` must be a group on the item's board, read from `get_board_info`.
- `read_docs` defaults to `object_ids`, the number in a doc URL.

### Make `board_insights.aggregations[].columnId` optional for `COUNT_ITEMS`

- A plain item count no longer needs a column. Every other function still requires `columnId`, and the tool rejects the call before any API request if it is missing.

## 5.71.2

### Validate `appVersionId` in `monday_apps_get_deployment_status`

- Require a positive integer, so invalid IDs are rejected before any API request is made.
- Emit `type: integer` with `minimum: 1` rather than `exclusiveMinimum`, keeping the schema Copilot Studio compatible.

## 5.71.1

### Make `get_asset_upload_url` compatible with Copilot Studio

- Emit `minimum: 1` for `fileSize` instead of the unsupported numeric `exclusiveMinimum`.

## 5.71.0

### Add generated board knowledge to `get_board_info`

- Fetches `entity_knowledge` in parallel with the existing board query.
- Returns available business context, workflow meanings, column purposes, people roles, and related boards as structured JSON.
- Treats missing or failed knowledge reads as optional so board metadata remains available.
- Supports optional toolkit dependencies for rollout flag checks and structured logging of failed knowledge reads.

## 5.70.2

### Document supported board filter operators

- Added filter guidelines for timeline, location, connect boards and subitems columns.
- Documented the date-range format and compare attributes for date, timeline, creation log and last-updated
  filters.
- Expanded the date guidelines with the supported range and empty-value operators.
- Clarified board-specific column ids and the virtual ids available for filtering and sorting.

## 5.70.1

Re-publish: `5.70.0` never reached the npm registry due to a CI publishing pipeline issue (npm trusted-publishing/2FA-bypass token migration, then a stale `repository.url` failing provenance verification). No functional changes from `5.70.0`.

## 5.70.0

### search — scope DOCUMENTS search to specific documents with `docIds`

`search` accepts a new optional `docIds` argument, forwarded to `search.docs(ids:)`. It scopes a DOCUMENTS search to the given documents (ids as they appear in document URLs, at most 512), which lets a caller ask which of a known set of documents mention a term instead of searching the whole account. It combines with `workspaceIds`, and like the other id filters an empty array or `null` means "no filter".

`search.docs(ids:)` exists from API version `2026-10`, which is the version the toolkit pins.

## 5.69.1

### Default `retrieval_only` to `true` for `get_monday_knowledge` developer docs queries

`ask_developer_docs` now defaults to `retrieval_only: true`, returning the most relevant documentation content directly instead of a summarized AI answer.

## 5.69.0

### Document the virtual column ids and the [UNIT, AMOUNT] rolling window

Descriptions only, no schema or behavior change.

- `filters[].columnId` and `orderBy[].columnId` name the virtual column ids `__creation_log__`, `__last_updated__`, `__item_id__` and `group`, which `get_board_info` does not return.
- `get_column_type_info` gains filter guidelines for `creation_log` and `item_id`, and the `last_updated` examples now use `__last_updated__` instead of the bare enum name.
- The operator guidelines state the `[UNIT, AMOUNT]` contract for `within_the_last` and `within_the_next`, with UNIT one of `DAYS`, `WORKDAYS`, `WEEKS`, `MONTHS`. Both operators were documented nowhere before, so models invented shapes like a bare `7`, which returns `INTERNAL_SERVER_ERROR`.
- `date`, `creation_log` and `last_updated` list the two window operators and show one example each.
- The `get_board_items_page` description replaces its GROUP FILTERING paragraph with a shorter VIRTUAL COLUMNS line pointing at `get_column_type_info`.
- `LAST_WEEK` and `LAST_MONTH` are no longer listed as valid `compareValue` keywords for `creation_log` and `last_updated`. Verified against production: both return zero items on boards that do have matching items, while `TODAY`, `YESTERDAY`, `THIS_WEEK` and `THIS_MONTH` return the right ones. Models are pointed at `within_the_last` with `["WEEKS", 1]` or `["MONTHS", 1]` instead, which does work.
- `compareAttribute` is no longer described as required on those two types. Omitting it returns the same correct results, so the guidelines now present it as optional and say what it selects.
- The VIRTUAL COLUMNS line said "the latter three are also valid in orderBy", which wrongly excluded `group`. All four are valid in `orderBy` - confirmed in `sort_settings_service.rb` and against production.

## 5.68.0

### Make the "group" filter column discoverable

Filtering items by board group has always worked - `filters: [{"columnId": "group", "compareValue": ["group_mm6wsvcc"]}]` - but it was documented nowhere: not in the tool description, not in the input schema, and `get_board_info` does not return `group` among a board's columns. Models could only get it right from prior knowledge of the monday API.

This produced 21% of `get_board_items_page`'s `ResourceNotFoundException` errors across 191 accounts: `includeGroup` hands the model each item's `group.id`, and with no documented way to filter on it, models put the group id in `filters[].columnId` and got "Column not found". In 81% of those cases the model then abandoned filtering and paged through the whole board.

Descriptions only, no filtering behavior or schema-shape change:

- `get_board_items_page` description gains a GROUP FILTERING section with the exact filter rule to use, and states that a group id is never a valid `columnId`.
- `filters[].columnId` states that `group` is accepted alongside real board column ids.
- `get_column_type_info` returns filter guidelines for `columnType: "group"`, which previously returned `filter: null` even though `group` is a member of the column-type enum.

## 5.67.0

### get_user_context — include relevant docs

`get_user_context` now returns `relevantDocs` alongside `relevantBoards` and `relevantPeople`: the user's most loaded docs ranked by frequency and recency. Each entry includes `id` (document ID for API calls), `name`, and `objectId` (the identifier in the doc URL).

## 5.66.0

### search — expose highlights on DOCUMENTS results

DOCUMENTS search now returns `highlights`: an array of `{ field, fragments }` entries, where `fragments` contain matched text snippets with `<em>` tags around matched terms. `field` is one of `name` or `content`. `highlights` is omitted when there's no lexical match.

## 5.65.1

### create_notification — report failures instead of swallowing them

`create_notification` caught every error and returned the plain string `Failed to send notification to user <id>` as its result. Because the MCP layer only marks a call as an error when the tool *throws*, that string was delivered as a **success** — callers could not distinguish a delivered notification from a failed one, and the underlying cause was discarded entirely.

- Errors now go through `rethrowWithContext(error, 'send notification to user <id>')`, the same path already used by `create_update` and `delete_update`. GraphQL failures surface their real messages plus `extensions.code` / `error_data`, and reach the client as `isError: true` with JSON `structuredContent`: `{ message, tool, status, errors: [{ code, message, path }] }`
- Added an empty-response guard — the API can return `create_notification: null` with no GraphQL error, which previously reported success. It now throws a `ToolValidationError` coded `EMPTY_API_RESPONSE` naming the likely cause: a `target_id` / `target_type` mismatch (`Post` expects an update/reply id, `Project` expects an item/board id)
- Success output is a JSON object with `notification_id`, `user_id`, `target_id`, `target_type`, and `text` (previously only `message`, `user_id`, `text`). The mutation now selects `id` so the created notification can be identified
- No input schema changes. Callers that treated the old failure string as a soft failure will now see a thrown error

### all_api_read — drop get_graphql_schema from the stated prerequisites

- `all_api_read` no longer names `get_graphql_schema` as a prerequisite, leaving `get_type_details` as the single lookup to call before crafting a query (and fixing the plural "tools" left behind by the removal). `all_api_write` and `all_monday_api` still name both tools

## 5.65.0

### Short, self-explaining first sentence for every monday tool description

Deferred-tool listings show only the first sentence of a tool's description, so that sentence has to say what the tool does on its own. Audited every monday tool description (platform API + monday-dev; app tools untouched) and fixed the ones that opened with something else:

- `create_item` — was `[IMPORTANT] use create_items instead…`; now leads with what the tool creates
- `change_item_column_values` — was `[IMPORTANT] use update_items instead…`; now leads with what it changes
- `get_asset_upload_url` — was a capability precondition; the presigned-URL summary moved to the front
- `link_board_items_workflow` — was `When to use: …`; now leads with a one-line statement of what it returns
- `get_sprints_metadata` — was one long sentence running into a markdown section list; now a one-line summary followed by the details

No behavior changes — descriptions only; all the original guidance is kept, just reordered.

## 5.64.7

### get_board_info — nested filters to shrink large responses

On boards with hundreds of columns or views, a full `get_board_info` payload can be multi-MB (mostly `views[].settings`). Callers can now shape the response with nested filters:

- `filters.columns.ids` — return only those columns
- `filters.columns.only` — omit views and return only columns (`@include` skips the views selection in GraphQL)
- `filters.views.ids` — return only those views
- `filters.views.names` — resolve names via a lean id/name index query, then fetch only matching views (avoids downloading every view's settings)
- `filters.views.only` — omit columns and return only views (`@include` skips the columns selection in GraphQL)
- Unmatched view names are reported; if none match, the tool lists available view names

Related tool descriptions now tell the model to pass `filters.views.names` when the user named specific views (`update_view`, `update_view_table`, `get_board_items_page`) and to use `filters.columns.only` when they only need columns (`create_view`, `create_view_table`, `board_insights`, `create_item`, `create_items`, `update_items`, `change_item_column_values`, `update_column`, `get_board_schema`).

## 5.64.6

### Spell out prerequisite tool ordering for board, view, and column tools

Discovery tools (schema/id/revision lookups) and the write tools that depend on them often didn't state the ordering between them, so callers guessed column ids, revisions, and settings shapes instead of fetching them first. Prerequisites are now stated on both sides of each pair — the upstream tool says what it should be called before, the downstream tool says what to call first. No input schemas or behavior changed.

- `get_column_type_info` — now names all three settings writers it precedes (`create_column`, `update_column`, `manage_object_schema_columns`) instead of only `create_column`
- `create_column` / `update_column` — call `get_column_type_info` before populating `columnSettings` (previously only stated on the field description). `update_column` keeps the existing revision precondition
- `get_board_schema` / `delete_column` — `get_board_schema` documents the column id + revision it supplies to `update_column`, `delete_column`, `configure_ai_column`, and `remove_ai_from_column`, and points to `get_board_info` for broader metadata. `delete_column` now requires resolving the id first and notes the deletion is irreversible
- `get_board_info` — states it is the required precondition already declared by `get_board_items_page`, `board_insights`, `create_item`, `create_items`, `update_items`, and `change_item_column_values`, and that its views are the source of view ids
- `get_board_info` — also warns that a column's returned `settings` value is the raw API shape for that existing column and must not be copied verbatim into the `columnSettings` parameter of `create_column` / `update_column`, which was producing doubly-nested `{"settings": {...}}` payloads and schema validation failures
- `create_view` / `create_view_table` / `update_view` / `update_view_table` — call `get_board_info` first for column ids, status label indexes, and (for updates) the `viewId`
- `create_view` — fetch filter guidelines via `get_column_type_info` with `fetchMode: "guidelines"` (`data.guidelines.filter`) before sending filter rules, matching the precondition already stated on `get_board_items_page` and `board_insights`

## 5.64.5

### Spell out prerequisite tool ordering for object schema, form, automation, sprint, and dynamic API tools

Discovery tools (schema/id/revision lookups) and the write tools that depend on them often didn't state the ordering between them, so callers guessed schema ids, column ids, revisions, question ids, tag ids, automation ids, and sprint ids instead of fetching them first. Prerequisites are now stated on both sides of each pair — the upstream tool says what it should be called before, the downstream tool says what to call first. No input schemas or behavior changed.

- `get_object_schemas` — listed as the resolver for schema ids, column ids, and revisions ahead of `update_object_schema`, `manage_object_schema_columns`, `set_object_schema_column_active_state`, `delete_object_schema_columns`, `delete_object_schema`, and `manage_object_schema_board_connection`. The matching precondition was added to `manage_object_schema_columns` (update), `set_object_schema_column_active_state`, and `delete_object_schema_columns`
- `create_object_schema` — resolve `parentId` via `get_object_schemas`, and notes columns/boards are added afterwards
- `get_form` / `update_form` / `form_questions_editor` — `get_form` states it precedes `create_form_submission`, `form_questions_editor`, and `update_form`, and the two writers now require it for question ids, tag ids, and current settings
- `get_type_details` — documents that it returns fields, input fields, and enum values, and that it should be used to confirm a type's shape before referencing that type in an operation for `all_monday_api`, `all_api_read`, or `all_api_write`. It takes a known type name and is not gated on any other lookup. `get_graphql_schema` is unchanged
- `list_automations` — stated as the only way to resolve an automation id before `manage_automations`
- `get_board_activity` — call with `includeData=true` before `undo_action` to get the `action_record_uuid`
- `get_sprints_metadata` / `get_sprint_summary` — `get_sprints_metadata` points back to `get_monday_dev_sprints_boards` for the board id and forward to `get_sprint_summary` for the sprint ids it supplies. `get_sprint_summary` now requires resolving `sprintId` there

## 5.64.4

### search — scope UPDATES and TIMELINE_ITEMS search by workspaceIds

- UPDATES and TIMELINE_ITEMS search now accept `workspaceIds` to scope results to specific workspaces (the corresponding GraphQL queries already supported `workspace_ids`)
- Updated the `workspaceIds` field description to list UPDATES and TIMELINE_ITEMS alongside the existing entity types
- Updated the UPDATES and TIMELINE_ITEMS lines in the tool description to mention optional `workspaceIds` scoping

## 5.64.2

### get_board_items_page — return BatteryValue rollup status on MLS parent items

- Status columns that roll up from subitems on MLS boards are returned as `BatteryValue` (`battery_value: [{ key, count }, ...]`), not flattened to text or raw JSON
- The query now requests `column_values` with `capabilities: [CALCULATED]`, plus `is_leaf` and the `BatteryValue` fragment
- Leaf/subitem status columns are unchanged and still resolve via `text`

## 5.64.1

### search — scope BOARD and TIMELINE_ITEMS search by boardIds

- BOARD and TIMELINE_ITEMS search now accept `boardIds` to scope results to specific boards (the corresponding GraphQL queries already supported `board_ids`)
- Updated the `boardIds` field description to list BOARD, ITEMS, UPDATES, and TIMELINE_ITEMS
- Updated the BOARD and TIMELINE_ITEMS lines in the tool description to mention optional `boardIds` scoping

## 5.64.0

### send_feedback renamed to submit_bug_or_feature_request (breaking)

- **Breaking:** the `send_feedback` tool is now `submit_bug_or_feature_request`. The name leads with the two intents callers most often have, so it is picked up more reliably than the vaguer "send feedback"
- Renamed to match across the codebase: `SendFeedbackTool` → `SubmitBugOrFeatureRequestTool`, `sendFeedbackToolSchema` → `submitBugOrFeatureRequestToolSchema`, annotation title `Send Feedback` → `Submit Bug or Feature Request`, and the directory/files `send-feedback-tool/` → `submit-bug-or-feature-request-tool/`
- Rewrote the tool description: it now covers the monday.com product as well as this integration, leads the proactive-call signals with tool errors and capability gaps (frustration and retry signals moved last), spells out the parameters inline, and folds the non-monday.com and PII restrictions into a single closing line
- Input schema and behavior are unchanged — `kind` still accepts `feedback`, `feature_request`, and `bug`

## 5.62.1

### get_asset_upload_url — require capability check before calling

- Prepended a precondition to the tool description: only call `get_asset_upload_url` if the caller can execute a direct HTTP PUT with binary data and read response headers; otherwise it should tell the user direct file upload isn't supported instead of calling the tool
- Addresses a metrics gap where `get_asset_upload_url` was called far more often than `finalize_asset_upload` completed, consistent with callers (e.g. plain conversational chat agents without shell/HTTP execution) generating presigned URLs they have no way to actually use

## 5.62.0

### search — filter ITEMS search by creatorIds

- ITEMS search now accepts `creatorIds` to filter results to items created by specific users, alongside the existing `workspaceIds` and `boardIds` scoping
- `creatorIds` now applies to ITEMS, UPDATES, and DASHBOARDS (field description updated accordingly)
- `search.items(creator_ids:)` is only available from the `dev` API version, so a creator-filtered ITEMS search uses a dev-only `SearchItemsByCreatorDev` operation with `versionOverride: 'dev'`; unfiltered ITEMS searches stay on the stable version. Fold this back into `searchItems` and drop the override once the arg reaches a dated version
- Requires DaPulse/search#2707, which removes the `public-internal` tag that kept `creator_ids` out of the public schema

## 5.61.7

### search — scope ITEMS search by boardIds; accurate scoping docs

- ITEMS search now accepts `boardIds` to scope results to specific boards (the `search.items` GraphQL query already supported `board_ids`); pass alongside or instead of `workspaceIds`
- Fixed the `workspaceIds` field description, which omitted ITEMS even though ITEMS search already honored it — it now lists ITEMS alongside BOARD, DOCUMENTS, and DASHBOARDS
- Updated the `boardIds` field description (now ITEMS and UPDATES) and the ITEMS line in the tool description to mention `workspaceIds`/`boardIds` scoping

## 5.61.5

### update_doc — bulk-only delete via delete_blocks (breaking)

- **Breaking:** `update_doc` operation `delete_block` renamed to `delete_blocks` and always takes `block_ids: string[]` (1–100)
- All public delete operations now use the `delete_doc_blocks` GraphQL mutation (single-block deletes included)
- `replace_block` internally still uses `delete_doc_block` (no external impact)

## 5.61.4

### search — clearer searchTerm guidance and an actionable missing-searchTerm error

- Strengthened the tool description and the `searchTerm` field description to define `searchTerm` as the phrase the search matches against (the text/keywords to look for), state that it is required and non-empty, and clarify it is not a filter or an id. Directly targets the largest residual validation-error bucket: callers omitting the term or sending the wrong field
- A missing `searchTerm` now returns an actionable, browse-oriented message pointing callers at `workspace_info` (boards/docs/folders) and `get_board_items_page` (items) instead of the generic "Required", so callers trying to list rather than search can self-correct. An empty/whitespace `searchTerm` keeps its existing non-empty message
- Both the description and the error name the browse alternatives, so a caller with browse intent (no search phrase) is steered to the right tool

## 5.61.3

### search — propagate location ids (board/workspace/item) across entities

- ITEMS search now returns `boardId` and `workspaceId` for each result, so callers can locate an item's board and workspace without a follow-up lookup
- BOARD, DOCUMENTS, and DASHBOARDS search now return `workspaceId`
- TIMELINE_ITEMS search now returns `itemId` and `boardId`
- All added ids come from the search index (`board_id`/`workspace_id`/`item_id`); the nullable ones are optional and omitted when the index has no value for them
- Updated the tool description to list the fields each search type returns

## 5.58.1

### search — reduce validation failures (actionable errors, folder fallback, input coercion)

- `searchType` rejections now return an actionable message that lists the valid values and, when the value maps to a known intent, redirects to the right tool (e.g. `USERS` → `list_users_and_teams`, `BOARD_ITEMS` → `get_board_items_page`, `FORMS` → not searchable) so callers can self-correct on retry
- `searchType` normalization now also collapses separators/casing (e.g. `"board item"`, `"BOARD-ITEM"`) and adds `DOCUMENT`, `PULSE`/`PULSES` aliases
- FOLDERS search no longer errors when `workspaceIds` is omitted — it searches across all accessible workspaces
- `limit` accepts numeric strings (coerced then clamped); `workspaceIds`/`boardIds`/`creatorIds` accept a scalar or numeric strings and treat `null` as omitted
- Targets the top post-deploy validation-error buckets observed in production search logs
- Fixed: a `searchTerm` that normalizes to an empty string (e.g. punctuation/emoji-only) no longer returns unfiltered folders
- Fixed: FOLDERS search now reports when its 100-folder scan was truncated instead of silently dropping matches
- Fixed: `limit` now enforces a lower bound (clamped to at least 1) and `null` correctly defaults instead of failing validation
- Fixed: `limit`/`workspaceIds`/`boardIds`/`creatorIds` no longer accept `Infinity` (as a string or a raw numeric literal) — numeric coercion now goes through `z.coerce.number().finite()` instead of hand-rolled regex/`Number.isFinite` checks, so both forms are rejected consistently. Hex-like strings (e.g. `"0x1A"`) are still accepted and coerced to their numeric value, same as any other numeric string — no special-casing
- Fixed: `searchType` normalization only collapses separators, so garbage input (e.g. `"board!!!"`) is rejected instead of silently matching a valid value
- Empty `workspaceIds`/`boardIds`/`creatorIds` arrays are now treated as "no filter" consistently across all search types, matching FOLDERS
- `searchTerm` is trimmed and validated as non-empty for every search type, including BOARD

## 5.58.0

### search — add DASHBOARDS (overviews) search type

- Adds `DASHBOARDS` as a search type in the unified `search` tool (aliases: `dashboard`, `overview`, `overviews`), backed by the platform's `search { overviews }` endpoint
- Returns `id` and `title`; optionally scoped by `workspaceIds` and/or `creatorIds`
- `search.overviews` is only exposed in the `dev` API version, so the query lives in `search-tool.graphql.dev.ts` and pins `versionOverride: 'dev'` (same approach previously used for boards/docs). Move the query to `search-tool.graphql.ts` and drop the override once the field is promoted to a stable API version

## 5.56.1

### search — actionable error and whitespace handling for searchTerm

- `searchTerm` validation now returns an actionable message (`searchTerm must be a non-empty search string.`) instead of the generic Zod `String must contain at least 1 character(s)`, helping agents recover from empty-term calls
- `searchTerm` is now trimmed before validation, so whitespace-only values (e.g. `"   "`) are correctly rejected and surrounding whitespace is stripped from valid terms before querying

## 5.54.1

### publish_workflow — restrict to explicit user request

- Added "When to use" guidance to the tool description instructing the LLM to only call `publish_workflow` when the user explicitly asks to publish
- After workflow creation/update, the LLM will suggest publishing and wait for user confirmation before proceeding

## 5.54.0

### create_items — report items_count on sessionContext metadata

- `create_items` now sets `sessionContext.metadata.items_count` to the number of items in the request, so BigBrain mcp-request events can track how many items agents send per call
- Mirrors the observability pattern introduced for `all_monday_api`

## 5.49.0

### search — normalize searchType and limit inputs

- `searchType` now accepts lowercase and plural variants (e.g. `"boards"`, `"docs"`, `"workspace"`) and normalizes them to the canonical enum value via `z.preprocess()`
- `limit` values exceeding the maximum (20) are clamped instead of rejected, preventing unnecessary validation errors
- These two normalizations address ~12k weekly validation errors caused by LLMs passing non-canonical input values

## 5.46.0

### search — remove fallback, make searchTerm required, and promote boards/docs to stable API

- `searchTerm` is now required (`z.string().min(1)`) for all search types — agents that previously omitted it to browse must use `workspace_info` instead
- Removed the legacy `getBoards`/`getDocs` listing queries and the fallback path that activated when the dev search endpoint failed; all results now come directly from the search endpoint
- Removed the `page` parameter and virtual pagination logic; removed `LOAD_INTO_MEMORY_LIMIT` constant and `DataWithFilterInfo` type
- Boards and docs search GraphQL queries promoted from `versionOverride: 'dev'` to the stable default schema endpoint; `search-tool.graphql.dev.ts` deleted
- IDs in search results are now returned as raw values — the `ObjectPrefixes` type and all prefixing logic removed since cross-entity search no longer exists

## 5.42.0

### search — add TIMELINE_ITEMS search type

- Adds `TIMELINE_ITEMS` as a search type in the unified `search` tool, backed by the platform's `search { timeline_items }` endpoint
- Only available from API version `2026-10`; query pins `versionOverride: '2026-10'` with hand-written types (same approach as `UPDATES`)
- Requires a `searchTerm`; returns `id` (prefixed `timeline-item-`), `title`, `summary`, and `content`
- No listing fallback — errors propagate, and `page > 1` is rejected, matching `ITEMS`/`WORKSPACES`/`UPDATES`

## 5.41.1

### search — improve field descriptions to reduce incorrect tool usage

- Clarified required vs optional fields per search type
- Listed exact valid enum values for `searchType`
- Added format guidance for array parameters
- Removed misleading pagination hint from `page` description

## 5.37.0

### search — add UPDATES search type

- Added `UPDATES` as a search type in the unified `search` tool, backed by the server-side `search { updates }` endpoint
- `UPDATES` results return `id`, `title` (the update body), `itemId`, `boardId`, and `creatorId`, with optional `boardIds` and `creatorIds` filters to scope the search
- Requires a `searchTerm` and has no listing fallback (errors propagate, like `ITEMS`)
- This field is only available from API version `2026-10`, so the query pins `versionOverride: '2026-10'` with hand-written types (same approach as `list_automations`) until it is promoted to the codegen schema snapshot

## 5.24.0

### manage_automations — rename from manage_workflows

- Renamed `manage_workflows` tool to `manage_automations` for consistency with `list_automations` and `create_automation`
- Updated tool title and description accordingly; removed the now-unnecessary "Terminology: workflows = automations" note
- No functional changes — activate, deactivate, and delete behaviour is unchanged

### automations-tools — directory restructure

- Renamed `workflows-tools/` → `automations-tools/` and `list-workflows/` → `list-automations/` to align directory names with tool naming convention
- Removed stale note from `publish_workflow` description that incorrectly referenced `manage_automations` as a way to retrieve draft IDs

## 5.22.0

### plan_workflow — new tool

- Adds `plan_workflow` MCP tool that calls the `workflow-planner` platform-agent proxy (`/platform-ai-gateway/agents/workflow-planner`)
- Takes a single `prompt` (max 2000 chars) describing a process and returns a structured markdown plan: workflow breakdowns, block IDs, Mermaid diagrams, resource definitions, and assumption/gap notes
- Use before `create_workflow` to understand how to decompose a complex process into individual workflows and which resources to create first
- Adds `WORKFLOW_PLANNER_AGENT_URL` constant to `workflow-builder-tools/constants.ts`

## 5.21.0

### get_board_activity — add user_ids filter

- Added optional `userIds` parameter to filter activity logs to actions performed by specific users
- Updated GraphQL query (`GetBoardActivity`) to pass `user_ids` argument to `activity_logs`
- Updated `getDescription()` to reflect the new filtering capabilities

## 5.20.0

### Add agent management tools

Five new tools enabling agents to create and manage monday.com platform agents end-to-end:

- `manage_agent` — full lifecycle management: `create` (AI mode via prompt), `create_blank` (manual mode), `get`, `update`, `delete`, `activate`, `deactivate`, `run`
- `manage_agent_triggers` — manage per-agent triggers (when it runs): `list`, `add`, `remove`
- `manage_agent_skills` — full skill lifecycle: `create` a new skill in the catalog, `add` to agent, `remove` from agent
- `manage_agent_knowledge` — grant, update, or revoke an agent's access to boards and docs
- `agent_catalog` (READ) — browse the account-wide catalog of available trigger types and skills before wiring them to an agent

## 5.19.0

### publish_workflow — surface validation error details

- `rethrowWithContext` now includes GraphQL `extensions` data in the error message when present, so structured errors like `WORKFLOW_VALIDATION_FAILED` (with step-level issue details) are passed through to the LLM instead of being dropped

## 5.11.0

### Asset upload MCP tools

- Added `get_asset_upload_url` — requests a presigned S3 upload URL for a file. Returns `upload_id`, `upload_url`, and expiry. Includes inline `curl` example for the upload step and ETag capture guidance.
- Added `finalize_asset_upload` — finalizes the upload via `complete_upload` and attaches the asset to a file column on a board item using `change_column_value` (append semantics). Returns `asset_id`, `filename`, `content_type`, `file_size`, `url`, and `filelink`.
- Both tools use `versionOverride: 'dev'` as `create_upload` / `complete_upload` are currently dev-schema-only.

## 5.7.1

### form_questions_editor — fix ConditionOperator and remove existing_column_id

- Removed `existing_column_id` from the tool schema — this field caused 38% of all tool errors (ColumnNotFound / QuestionTypeIncompatibleWithColumnType) because agents passed arbitrary board column IDs not linked to the form
- Fixed misleading `show_if_rules` description that incorrectly stated AND was used between conditions — all operators must be OR per the GraphQL schema
- Removed `And` from the local `ConditionOperator` enum to align with the GraphQL schema constraint

## 5.7.0

### Add account context to get_user_context tool

- Extended `get_user_context` to include account-level data: plan tier, active member count, trial status, and active products
- Added account fields to the getUserContext GraphQL query (dev API version)
- Updated search tool routing hints to direct account-level queries to `get_user_context`
- Removed standalone `get_account_context` tool (functionality merged into `get_user_context`)

## 5.3.3

### Workforms tools — trim MCP tool descriptions by ~79% to reduce token cost

- Removed descriptions that restate the field name, type, or enum values
- Removed container object descriptions (`"Object containing X configuration"`)
- Rewrote remaining descriptions to be terse and actionable
- Added non-obvious constraints: type immutability on update, safe option update workflow (call `get_form` first), `page_block_id` null vs omit distinction, `existing_column_id` usage guidance
- `update_form` action description now explains each action requires different fields — check field descriptions
- Net result: ~4,591 → ~963 tokens per request across all 4 form tools

## 5.3.1

### Workforms tools — return full option data from GraphQL queries

- Added `value`, `visible`, and `active` fields to the `QuestionOptionsFragment` GraphQL fragment
- `get_form`, `create_form_question`, and `update_form_question` now return complete option data
- Previously only `label` was returned, preventing safe updates on questions with existing submissions

## 5.1.1

### Workforms tools — options schema and description updates

**`form_questions_editor` options schema:**

- `value` (optional) — internal option identifier. Required when updating options already assigned to board items.
- `visible` (optional) — whether the option is visible to respondents.

**`update-form-tool` schema:**

- `page_block_id` on question order entries — assign questions to page blocks during reorder.

**Description improvements:**

- `selectOptions`: added max limits (SingleSelect: 40, MultiSelect: 500) and PUT semantics clarification.
- `pageBlockId`: clarified that passing `null` removes the page block association.
- Added descriptions for `selectOptionsValue`, `selectOptionsVisible`, `blockType`, `insertAfterQuestionId`, `existingColumnId`, `labelLimitCount`, `labelLimitCountEnabled`, `defaultAnswer`.
