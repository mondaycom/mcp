# Board Templates by Use Case

Starting structures for common workflows. Adjust groups and columns to what the user describes.

### Project Tracker
- **Groups:** To Do, In Progress, In Review, Done
- **Columns:** Status, Owner (people), Due Date (date), Priority (status, custom labels Low/Medium/High/Critical), Notes (text)

### Bug Tracker
- **Groups:** New, Triaged, In Progress, Fixed, Verified
- **Columns:** Status, Assignee (people), Severity (status, custom labels Low/Medium/High/Critical), Due Date (date), Steps to Reproduce (long_text), Environment (dropdown)

### Sales/CRM Pipeline
- **Groups:** Lead, Qualified, Proposal, Negotiation, Closed Won, Closed Lost
- **Columns:** Stage (status, custom labels matching the group names: Lead/Qualified/Proposal/Negotiation/Closed Won/Closed Lost), Owner (people), Company (text), Deal Value (numbers), Close Date (date), Source (dropdown)

### Content Calendar
- **Groups:** Ideas, In Production, In Review, Published
- **Columns:** Status, Author (people), Publish Date (date), Content Type (dropdown), Channel (dropdown), Link (link)

### Event Planning
- **Groups:** Planning, Logistics, Marketing, Day-Of, Post-Event
- **Columns:** Status, Owner (people), Timeline (timeline), Budget (numbers), Priority (status), Notes (text)

### Sprint Board
- **Groups:** Backlog, Sprint [current], In Progress, Done
- **Columns:** Status, Assignee (people), Story Points (numbers), Sprint (dropdown), Due Date (date), Type (status)

### Request/Intake
- **Groups:** New Requests, Under Review, Approved, In Progress, Completed
- **Columns:** Status, Requester (people), Assigned To (people), Priority (status), Due Date (date), Request Type (dropdown), Description (long_text)

## Common group patterns

- **By workflow stage** (most common): To Do, In Progress, In Review, Done
- **By priority:** Critical, High Priority, Medium, Low Priority
- **By time period:** This Week, Next Week, Backlog
- **By team/department:** Engineering, Design, Product, QA
- **By category:** Bugs, Features, Improvements, Technical Debt

## Reference label sets

Pass each as the `labels` array of `columnSettings` (`{"labels": [...]}`) on `create_column` for the non-workflow status columns in the templates above:

- **Priority:** `[{"label":"Low","color":"sky","index":0},{"label":"Medium","color":"working_orange","index":1},{"label":"High","color":"dark_orange","index":2},{"label":"Critical","color":"stuck_red","index":3}]`
- **Severity:** same as Priority.
- **Pipeline stage (CRM):** label set should match the named groups (Lead, Qualified, Proposal, Negotiation, Closed Won, Closed Lost) so item-status and group can stay in sync.
- **Risk:** `[{"label":"Low","color":"saladish","index":0},{"label":"Medium","color":"egg_yolk","index":1},{"label":"High","color":"dark_orange","index":2}]`
