//! Write a save's schema, without any rows, for the synthetic test save.
//!
//! `cargo run -p dsa-core --example dump_schema -- <save.db> crates/core/tests/data/save-schema.sql`
//!
//! Rerun it when a game update changes the save's tables. Only `CREATE`
//! statements are written; no row of the save leaves it.

use dsa_core::sqlcipher;
use rusqlite::Connection;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [save, out] = args.as_slice() else {
        return Err("usage: dump_schema <save.db> <out.sql>".into());
    };
    let plain = sqlcipher::decrypt(&std::fs::read(save)?, sqlcipher::PASSPHRASE)?;
    let directory = tempfile_dir()?;
    let path = directory.join("plain.db");
    std::fs::write(&path, plain)?;
    let conn = Connection::open(&path)?;
    let mut statement = conn.prepare(
        "SELECT sql FROM sqlite_master
          WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
          ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name",
    )?;
    let mut text = String::from(
        "-- The game's save schema, without rows. Written by the dump_schema example.\n",
    );
    for sql in statement.query_map([], |row| row.get::<_, String>(0))? {
        text.push_str(&sql?);
        text.push_str(";\n");
    }
    drop(statement);
    drop(conn);
    std::fs::remove_dir_all(&directory)?;
    std::fs::write(out, text)?;
    Ok(())
}

fn tempfile_dir() -> std::io::Result<std::path::PathBuf> {
    let directory = std::env::temp_dir().join(format!("dsa-dump-schema-{}", std::process::id()));
    std::fs::create_dir_all(&directory)?;
    Ok(directory)
}
