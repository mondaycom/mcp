---
name: monday-onboard-to-monday
description: |
  First-run onboarding for people who just connected monday.com and have not
  set anything up yet. Builds a ready-to-use board tailored to the user's work
  in a few minutes, using what you already know about them to skip generic
  questions. Use only when the user asks to "onboard me to monday", "get me
  started with monday.com", "set up monday for me", "help me get started",
  or sends the post-connect starter prompt. Do not use for requests about an
  existing board, item, doc, or workflow - use the matching skill instead.
license: MIT
metadata:
  author: monday.com
  version: "0.2.3"
---
# Onboard to monday.com

Get a brand-new monday.com user from "just connected" to a working board they recognize as their own, in one short conversation. The goal is a first win in minutes: a board built around the user's real work, with real items, one automation, an optional dashboard, and a clear next action.

If the user asked for something else, help with that first and offer onboarding once.

The board itself is built by `create_board` with a `creationPrompt` when the tool has that parameter - monday designs the groups and columns from a free-text description. This skill decides *what* to ask for, then checks the result and fills any gaps. Use the **monday-task-management** skill for column value formats and write-failure handling.

## Principles

- **Propose first, ask second.** Do not open with a questionnaire. Draft a setup from what you already know, then ask one confirmation question.
- **Be transparent about what you inferred.** Say what you are basing the proposal on so the user can correct it.
- **Work context only.** Use the user's role, team, company, current projects, and tools. Never put personal or sensitive details (health, family, finances, private conversations) into the creation prompt, board names, items, or descriptions.
- **Fast.** Aim for one confirmation, one build, one first action. Use smart defaults and state them; do not ask about things that have a reasonable default.
- **One question per message** (the only exception is the Step 2 intake, which may ask up to three short questions together), **and create nothing until the user confirms.**

## Workflow

### Step 1: Confirm this is a new user

Call `get_user_context` (returns the user's name and title, the account's plan tier and trial status, their favorites, and up to 10 recently used boards - not a full list of workspaces or boards). To pick the workspace for the new board, call `list_workspaces` (the user's own workspaces come first). If you need the complete list of boards in a workspace, call `workspace_info` with `workspace_id`.

- Tell the user, in one line, who they are connected as and which workspace you will build in.
- **New user** (trial or recently created account, few or no boards of their own): continue with Step 2. A new account usually has one or two boards that signup created as samples. They don't count as the user's own boards; base the proposal on the user's work, not on them.
- **Existing user** (the account already has boards they use): they may be past onboarding. Name a few of their recent or favorite boards and ask one question: set up a new board for their work, or help with one of these (status update, add items)? If they want a new board, continue with Step 2; otherwise help with that instead.
- **Unexpected account** (the user says it is not the right one, or expected boards are missing): stop and ask them to disconnect and reconnect the monday.com connector, choosing the right account.

Note the plan tier and trial status for Steps 6 and 7.

### Step 2: Build a picture of the user's work

Use what you already know about the user from this conversation and from earlier conversations or memory, if available: their role, team, company or industry, and what they are working on now (projects, launches, clients, hiring, events).

- **If you know enough** to guess what they would track, go straight to Step 3.
- **If you know little or nothing,** ask at most three short questions, in one message:
  1. What kind of work do you want to manage here? (e.g. projects, clients/deals, content, requests, hiring, an event)
  2. What is one real thing you are working on right now?
  3. Is this just for you, or for a team?

### Step 3: Propose a tailored setup

Decide on:

- **Board name** from their real work (e.g. "Q4 Product Launch", "Acme Client Pipeline"), not "My Board".
- **What the board tracks and how work flows** (stages, the key fields per item - owner, due date, priority, value, etc.).
- **3-5 starter items from their actual work** - real milestones, clients, or tasks you know about or that they just mentioned - never "Task 1". Spread due dates over the next two weeks.
- **One starter automation** (see "Starter automations" below).

**Show it as a preview** if `show-table-preview` is in your tool list. It renders the proposed board as an interactive table with mock data and creates nothing. Pass one board object:

- `name`: the board name.
- `columns`: each with `id`, `title`, and `type` (`text`, `numbers`, `date`, `status`, `dropdown`, `timeline`, `checkbox`, or `people`), plus `labels` for status and dropdown columns. Leave out the Name column. At most 20 columns and 50 items.
- `items`: each with a `name` and `values` keyed by column id. A status takes one label, a dropdown an array of labels, a date `"YYYY-MM-DD"`, and people an array of names.

Under the preview, say in one line what you based it on and which automation you would add, then ask one question: build it, or change something?

Use a text proposal only if `show-table-preview` is not in your tool list or fails. Present it compactly and ask one question, for example:

> Based on what I know - you lead marketing at Acme and you are planning the Q4 launch - I would set up a **Q4 Launch Tracker** that tracks each launch task through To Do / In Progress / In Review / Done, with an owner, due date and priority, starting with: Finalize messaging, Launch landing page, Partner email, Launch day checklist - plus an automation that moves a task to the Done group when its status changes to Done. Should I build it, or change anything first?

A yes covers the automation too. If they change something, adjust and build. Do not re-confirm after small changes.

### Step 4: Create the board

1. **Check for a name collision.** Call `search` with `searchType: "BOARD"` and `searchTerm: "<board name>"`. If a board with that name exists, ask whether to use it or create the new one with a different name.
2. **Call `create_board`** with `boardName`, `boardKind: "public"` (or `"private"` if the user asked), `workspaceId` (the workspace from Step 1, as a string), and a `creationPrompt` that describes the board in plain language: what it tracks, the workflow stages, the fields each item needs, and the starter items. Leave the automation out - it is not created from the prompt; Step 6 adds it. Write the prompt from the agreed proposal, for example:

   > A launch tracker for a marketing team planning a Q4 product launch. Work moves through To Do, In Progress, In Review, Done. Each task needs an owner, a due date, and a priority (Low, Medium, High, Critical). Starter tasks: Finalize messaging, Launch landing page, Partner email, Launch day checklist.

   If `create_board` has no `creationPrompt` parameter (some MCP servers don't), call it without one. The board comes back empty: add the groups with `create_group`, the columns with `create_column` and the starter items in one `create_items` call, all from the agreed proposal (the monday-board-setup skill, Steps 4-6, has the details). Then go to "Show the board right away" in Step 5.

3. **If `create_board` fails or times out, do not call it again straight away** - the board may have been created. Call `search` with `searchType: "BOARD"` and `searchTerm: "<board name>"` first, and only retry if it does not exist. Re-sending creates duplicate boards.

### Step 5: Check the result, fill gaps, and show the board

If you used `creationPrompt`, it gets most of the board right but not all. Call `get_board_info` (with `filters: {"columns": {"only": true}}`, which returns the columns and groups without the views), `get_board_items_page` (`includeColumns: true`), and `list_automations`, and compare with what you proposed:

- **Group order** - if a later or terminal group (e.g. "Done") is on top, new items land there. Move the first workflow stage to the top with `all_api_write` or `all_monday_api` (whichever is in your tool list): `update_group(board_id, group_id, group_attribute: relative_position_before, new_value: "<current top group id>") { id }` (if a GraphQL mutation is rejected, check the live schema with `get_graphql_schema` / `get_type_details` if available).
- **Columns** - if a key field is missing or has the wrong type (e.g. a website as `text` instead of `link`), add it with `create_column`. Do not rebuild the board.
- **Items** - if starter items are missing, create them in one `create_items` call; if values you asked for are blank, fill them in one `update_items` call. Follow the monday-task-management column formats. Assign items to the current user only if they agreed.
- **Unrequested automations** - `create_board` can add automations nobody asked for (e.g. monday AI "categorize" rules that use AI credits). Name them in one line in the Step 6 report and say they can be turned off on request. If the user asks, deactivate them with `manage_automations` (`action: "deactivate"`, with the id from `list_automations`); if one cannot be changed there, point the user to the board's Automations panel.

If a write tool fails after a successful read, follow the monday-task-management rule: retry once, then stop and ask the user to reconnect the connector. Do not keep rebuilding.

**Show the board right away.** As soon as the columns and starter items are in place, show it. If `show-table` is in your tool list, call it with the new board's `boardId` (as a string) so the user sees their board as an interactive table in the chat; do not pass `filters`. Otherwise, or if `show-table` fails, share the board URL from the `create_board` response with a concise Markdown list of the starter items (item name, group, status, due date). Add one short line, e.g. "Here's your board - adding a starter automation next." Do not wait for the automation step: continue to Step 6 in the same message.

### Step 6: Add the starter automation

The Step 3 confirmation covers it. If the user turned the automation down in Step 3, skip this step. If their reply did not cover it, ask first.

1. Call `create_automation` with the `boardId` and a structured description (Trigger / Conditions / Actions) in the user's terms, using the real column and group names from Step 5. If it returns `needs_clarification`, ask for the missing details and call it again.
2. **Read it back.** Call `list_automations` for the board and check that the trigger and conditions match the request - in particular that a "status changes to X" trigger does not also require the previous status to be X, and that conditions are not inverted. If it is wrong, deactivate it with `manage_automations` (`action: "deactivate"`) and recreate it.
3. If `manage_automations` returns `USER_UNAUTHORIZED` for an automation you just created, do not retry - tell the user to turn it off from the board's Automations panel.
4. If `create_automation` is rejected because of the plan or trial, skip it, mention automations are available on paid plans, and continue. Do not let this block the board.

Report the automation in one line, with any unrequested automations from Step 5. If `create_dashboard` is in your tool list, end the message by asking whether they want a dashboard for the board; otherwise go to Step 8. If this message already asks the user something (a `needs_clarification` follow-up, or whether to add the automation), ask the dashboard question in the next message instead.

### Step 7: Add a dashboard (only if the user says yes)

1. **Suggest 2-4 widgets** that fit the board: a status breakdown (`CHART`, pie), progress (`BATTERY`, which needs the exact label that means done), a second breakdown such as priority (`CHART`, column), and a total for a numbers column (`NUMBER`).
2. **Preview them** with `show-chart` and `show-battery`, if they are in your tool list, using the board's current label counts and colors (`show-chart` takes `"pie"` or `"bar"`; `column` is a `create_widget` setting). Otherwise describe the widgets in one short list. Ask one question: build it, or change something?
3. **Build after a yes:** call `create_dashboard` (`name`, `workspace_id`, `board_ids`), then `create_widget` for each widget with `parent_container_id` (the `dashboard_id`), `parent_container_type: "DASHBOARD"`, `widget_kind` and `widget_name`. `all_widgets_schema` has each widget type's settings.
4. Retry a failed widget once, then skip it and say which one. If the plan blocks dashboards, say so and continue.
5. Share the dashboard link, `https://<account>.monday.com/overviews/<dashboard_id>`, using the account subdomain from the `board_url` that `create_board` returned.

If they say no, go to Step 8.

### Step 8: Hand over with a first win

1. **Summarize in a few lines:** what was built, the automation (if created), the dashboard (if created), and the board URL from the `create_board` response. Do not call `show-table` again here or repeat the items if Step 5 already showed them.
2. **Give one concrete thing to try right now,** phrased as something they can just say, using one of their own items:
   - "Try it: say **mark Finalize messaging as done**."

   When they do, make the change (`monday-task-management` skill), then call `show-table` again if you have it so they see the board update; otherwise re-read with `get_board_items_page` and confirm the new state in a short Markdown summary.

Then offer, briefly, the habits that bring people back:

- "Any time, ask me **what's overdue** or **give me a status update** on this board."

### Step 9: Invite the team (only if it is for a team)

If Step 2 showed (asked or known) that they work with a team, ask this in the message after the user's first change (or in your next reply if they skip it), not in the handover message: "Who else is on your team? Send me their emails and I'll invite them to monday."

- Call `invite_users` with exactly the emails the user sent; never guess or complete one. Leave `user_role` out so the account's default role applies, unless the user asks for a role.
- If some invitations failed, say which.
- If `invite_users` is not in your tool list, or they would rather not send emails, say they can share the board link above with their teammates instead.

Stop there. Do not chain further setup unless the user asks.

## Starter automations

Pick the one that fits the board, using its real column, label, and group names:

| Board type | Starter automation |
|---|---|
| Projects / tasks / sprints | When Status changes to Done, move the item to the Done group |
| Clients / deals / CRM | When Stage changes to Closed Won, move the item to the Closed Won group |
| Content | When the publish date arrives, notify the author |
| Requests / intake | When a new item is created, notify the assignee |
| Bugs / issues | When Severity changes to Critical, notify the assignee |
| Events / anything else | When Status changes to Stuck, notify the owner |

## Tools Used

- `get_user_context` - user, plan and trial status, favorites, and recently used boards
- `list_workspaces` - pick the workspace to build the board in
- `workspace_info` - list all boards in a workspace by `workspace_id` when checking full board coverage
- `search` - board name collision check (`searchType: "BOARD"`, `searchTerm`), and checking whether a failed `create_board` actually created the board
- `create_board` - build the board, from a `creationPrompt` when the tool has it
- `get_board_info` - read back the generated columns, groups, and labels
- `get_board_items_page` - check starter items and confirm updates after the user's first change
- `all_api_write` or `all_monday_api` - reorder groups (`update_group`) when the first stage is not on top
- `update_items` - fill starter-item values the generated board left blank
- `create_column` - add a key column the generated board is missing
- `create_items` - add the starter items if the generated board does not have them
- `create_automation` - create the starter automation
- `list_automations` - verify the automation's trigger and conditions
- `manage_automations` - deactivate an automation that was created wrong, or one the user does not want
- `show-table` - display the new board (Step 5) and the user's first change, when the client has it
- `show-table-preview` - preview the proposed board without creating anything (Step 3), when the client has it
- `show-chart`, `show-battery` - preview dashboard widgets (Step 7), when the client has them
- `create_dashboard`, `create_widget`, `all_widgets_schema` - build the optional dashboard
- `invite_users` - invite the teammates the user names (Step 9)

`references/tool-guide.md` is the compact version that the `onboard_to_monday` tool returns. If it differs from this file, follow this file.
