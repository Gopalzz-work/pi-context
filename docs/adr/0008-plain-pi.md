# Use plain Pi only

The project now targets the Pi extension interface alone. This supersedes the launcher design in ADRs 0001–0007.
Pi owns resource loading, trust, connections and history. The extension can filter resources after startup but cannot enforce startup restrictions.
Use Pi's compaction function with the selected model instead of switching the chat model or rewriting the transcript.
