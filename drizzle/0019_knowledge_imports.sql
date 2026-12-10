CREATE TABLE knowledge_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  total_entries INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  overwritten_count INTEGER NOT NULL DEFAULT 0,
  operator TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
