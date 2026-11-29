# Insert edge rotation — acceptance requirements

- Configure actual usable edge count per insert SKU; do not assume six edges for every geometry.
- Track each physical insert and edge separately, with exact cumulative piece count and usage history by job, machine, operator and duration. No averaging across edges.
- Green: unused. Yellow: currently in use. Red: finished/unusable. Retain historical quantities after rotation. For partially used returned edges, preserve quantity and distinguish availability with a text label; confirm final status mapping before deployment.
- Display edge number and actual pieces directly on each visual marker, with accessible text labels as well as color.
- Rotation must preserve old edge history and select an eligible edge; never silently reset quantities or consume a new insert on rotation.
- Integrate with existing V37 issue/return/index workflow and Firebase permissions only after inspecting current data model.
- Test new issue, rotation, partial return, broken edge, all edges exhausted, duplicate submission, concurrent updates, and mobile rendering. Verify existing inventory and admin/operator workflows before merging into main.
- This document records requirements only; no production implementation or test result is claimed.
