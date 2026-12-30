# Board Options

Detail for Steps 1, 3 and the optional views step of monday-board-setup: previewing the proposal, the `create_board` parameters beyond the name and prompt, multi-level boards, and conditional coloring in table views.

## Previewing the proposal (Step 1)

If `show-table-preview` is in your tool list, show the proposed board with it before creating anything. It renders a mock-up as an interactive table and creates nothing. Pass one `board` object:

- `name`: the board name.
- `columns`: each with `id`, `title`, and `type` (`text`, `numbers`, `date`, `status`, `dropdown`, `timeline`, `checkbox`, or `people`), plus `labels` for status and dropdown columns. Leave out the Name column. At most 20 columns.
- `items`: each with a `name` and `values` keyed by column id. A status takes one label, a dropdown an array of labels, a date `"YYYY-MM-DD"`, a timeline `{"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"}`, a checkbox a boolean, and people an array of names. At most 50 items; 3-5 example items are enough.

Groups don't show in the preview, so list them in one line under it. Then ask one question: build it, or change something? Column types the preview lacks (link, email, long_text, and so on) can be shown as `text`; say which ones will get their real type.

Use a text proposal only if `show-table-preview` is not in your tool list or fails: the board name, the groups in order, and the columns with their types, then the same question. Do not re-confirm after small changes.

## `create_board` parameters (Step 3)

- `boardKind`: `"public"` (everyone in the account can see it), `"private"` (only people added to it), or `"share"` (a shareable board that can also include guests from outside the account). Default to `"public"` unless the user asks otherwise; use `"share"` when they want to work with clients or other external people.
- `boardDescription`: one or two sentences on what the board tracks. Set it whenever the user gave a purpose; it shows under the board name.
- `boardOwnerIds`: user ids (strings) of extra owners, from `list_users_and_teams`. The creator is an owner already. Pass it only when the user names co-owners.
- `useMlsTemplate`: see below.

## Multi-level boards

When the user describes a hierarchy - "epics > stories > tasks", "projects with phases and tasks", nested subitems, sub-subitems, more than one level under an item - propose a multi-level board: `create_board` with `useMlsTemplate: true`. Items nest up to 5 levels deep on the same board, and every level shares the board's columns.

**Before creating one, tell the user that multi-level boards are limited to 5,000 items**, and create it only after they agree. For a simple two-level list (tasks with a few subitems), a classic board is enough; don't offer multi-level for that.

After creation, `get_board_info` returns `hierarchy_type: "multi_level"`. Create child items with `create_item` / `create_items` and `parentItemId`, on the same board and with the board's own column ids.

**Rollups.** On a multi-level board a parent can show a calculation over its children. Turn it on per column with `update_column` and `rollupFunction`: numbers `MIN` / `MAX` / `SUM` / `NONE`, date `MIN` / `MAX`, timeline `MIN_MAX`, status `COUNT_KEYS`. Pass `rollupFunction: null` to turn it off. It needs the column's `revision` from `get_board_info`, like any `update_column` call. For example, `SUM` on an Estimate column totals each epic's stories.

## Conditional coloring in table views

When `create_view_table` and `update_view_table` are in your tool list and their `settings` have a `conditional_coloring` field (not every server's do), they take a list of rules that highlight a row or a cell. Each rule has:

- `column_id`: the column to test.
- `operator`: `ANY_OF` / `NOT_ANY_OF` for status and dropdown; `EQUALS` / `NOT_EQUALS`; `GREATER_THAN`, `LOWER_THAN`, `BETWEEN` and the `_OR_EQUAL(S)` forms for numbers and dates; `CONTAINS_TEXT`, `STARTS_WITH` and similar for text; `IS_EMPTY` / `IS_NOT_EMPTY` for any column.
- `value`: an array of human-readable values - label text such as `["Stuck"]`, not ids; `["85000"]` for a number; two values for `BETWEEN`. Not needed for `IS_EMPTY` / `IS_NOT_EMPTY`.
- `color`: a color name such as `stuck-red`, `done-green`, `orange`, `egg_yolk`.
- `entire_row`: `true` to color the whole row, `false` for just the cell.

Several values with the same column, operator and color go in one rule's `value` array. **The list replaces every existing rule on the view**, so when adding a rule with `update_view_table`, send the current rules too; an empty array clears them.

Example: highlight stuck items in red and critical ones in orange.
```json
"settings": {"conditional_coloring": [
  {"column_id": "status", "operator": "ANY_OF", "value": ["Stuck"], "color": "stuck-red", "entire_row": true},
  {"column_id": "priority", "operator": "ANY_OF", "value": ["Critical"], "color": "orange", "entire_row": false}
]}
```
