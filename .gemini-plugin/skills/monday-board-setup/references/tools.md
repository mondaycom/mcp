# Tools Used

The monday MCP tools monday-board-setup calls, and what each is for. The steps in `SKILL.md` say when and how to call them.

- `search` - preflight check for board name collisions before `create_board`, and checking whether a failed `create_board` created the board anyway
- `get_column_type_info` - understand available column types and their schemas (including the `columnSettings` shape for status columns)
- `create_board` - create the board, with `creationPrompt` when the tool has it so monday builds the structure in one call
- `create_group` - add groups to the board
- `create_column` - add columns with `columnTitle`, `columnType`, and custom `columnSettings` for Priority / Severity / Stage / Risk / etc.
- `update_column` - change labels on an existing status column (`columnType`, `revision`, full label list with existing ids), or set `rollupFunction` on a multi-level board
- `get_board_info` - read group titles and ids, and a column's `revision`, `type`, and current labels before `update_column`
- `create_items` - seed initial items in one call (optional)
- `show-table-preview` (when in the tool list) - preview the proposed board before creating it
- `create_view_table` - saved table views with filters and `conditional_coloring` (optional)
- `get_board_items_page` - check starter-item values after `creationPrompt`, and whether `topics` has items
- `update_items` - fill starter-item values the generated board left blank
- `create_automation` - add each requested automation after the board exists
- `list_automations` - verify new automations and spot unrequested ones `create_board` added
- `manage_automations` - deactivate an unrequested or wrong automation
- `all_api_write` or `all_monday_api` - delete `topics` if it is still "Group Title" and empty, rename or reorder groups (`update_group`), and rename the Name column (`change_column_title`)
