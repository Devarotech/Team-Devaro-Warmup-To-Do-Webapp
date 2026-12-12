CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,digest TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE sessions(token TEXT PRIMARY KEY,owner TEXT REFERENCES users(id),expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE lists(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX own_lists ON lists(owner);
--> statement-breakpoint
CREATE TABLE tasks(id TEXT PRIMARY KEY,list TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,label TEXT NOT NULL,done INTEGER DEFAULT 0);
--> statement-breakpoint
CREATE INDEX list_tasks ON tasks(list);
