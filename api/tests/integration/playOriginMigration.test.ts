import { readFileSync } from "node:fs";
import path from "node:path";
import { createConnection } from "mysql2/promise";

it("backfills v1 history without assigning an origin to existing v2 records", async () => {
  const connection = await createConnection(process.env.DB_CONNECTION_STRING!);
  const database = "play_origin_migration_test";
  try {
    await connection.query(`CREATE DATABASE ${database}`);
    await connection.query(`USE ${database}`);
    await connection.query("CREATE TABLE track_play_events (id INT PRIMARY KEY, event_id CHAR(36) NULL)");
    await connection.query("CREATE TABLE playlist_play_sessions (id INT PRIMARY KEY, session_id CHAR(36) NULL)");
    await connection.query("INSERT INTO track_play_events VALUES (1, NULL), (2, 'v2-event')");
    await connection.query("INSERT INTO playlist_play_sessions VALUES (1, NULL), (2, 'v2-session')");
    const migration = readFileSync(
      path.resolve(__dirname, "../../../db/migration/migrations/2.18.0__add_play_origin.sql"),
      "utf8",
    );
    for (const statement of migration
      .split(";")
      .map((value) => value.trim())
      .filter(Boolean)) {
      await connection.query(statement);
    }
    for (const table of ["track_play_events", "playlist_play_sessions"]) {
      const [rows] = await connection.query(`SELECT id, origin FROM ${table} ORDER BY id`);
      expect(rows).toEqual([
        { id: 1, origin: "discord_bot" },
        { id: 2, origin: "unknown" },
      ]);
    }
  } finally {
    await connection.query(`DROP DATABASE IF EXISTS ${database}`);
    await connection.end();
  }
});
