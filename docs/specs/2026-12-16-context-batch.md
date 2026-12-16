# Plain Pi and batch editing

Goal: use /context in normal Pi without building or starting a launcher. Make several changes per command.

1. In plain Pi, offer only native active tool selection. Show current status, search, toggle several
   tools and apply once to this session. Cancel must not change the tool list. Do not require a
   helper, edit native settings, or present activation as an execution restriction.
2. Keep existing managed projects compatible. Stage multiple resource and default edits per file.
   Show the draft and destination. Save once or cancel without writing. Do not refresh discovery
   on each selection. Reject a stale or invalid batch as a unit.
3. Do not change trust, startup filtering, history or the version 1 file format.
