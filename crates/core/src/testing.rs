//! A synthetic save for UI and flow tests: the game's real schema
//! (`tests/data/save-schema.sql`, written by the `dump_schema` example) filled
//! with rows made up here, so no test depends on a personal save.
//!
//! The save is deterministic: instance ids, stat rolls and timestamps are fixed,
//! so screenshots of it compare across runs. It holds the edge cases the UI has
//! got wrong before: the longest stat names, a karma above its level cap, a
//! costume worn by a hero it was not made for, gear at every enchant step, a
//! piece pointing at a gem that does not exist, and enough tiles to scroll.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, params};

use crate::catalog::Catalog;
use crate::error::{Error, Result};
use crate::gamedata::{self, GameData};
use crate::growth::Growth;
use crate::save::SaveSession;
use crate::sqlcipher;

/// The save's schema, without rows.
pub const SCHEMA: &str = include_str!("../tests/data/save-schema.sql");

/// The synthetic account's user id.
pub const USER: i64 = 1000;
/// 2^56: ids above 2^53 that a JavaScript number cannot tell apart.
pub const BASE: i64 = 72_057_594_037_927_936;
/// Every timestamp in the save (2025-11-24, UTC).
pub const STAMP: i64 = 1_764_000_000;
const SALT: [u8; 16] = [0x5a; 16];
const PAGE: usize = 4096;
const RESERVE: usize = 80;

/// The file name the game gives slot 1 of account 1000.
pub const FILE_NAME: &str = "1000_Slot1.db";

/// Writes the synthetic save into `directory` (created if missing) and returns
/// its path.
pub fn write_test_save(directory: &Path) -> Result<PathBuf> {
    fs::create_dir_all(directory)?;
    let path = directory.join(FILE_NAME);
    let plain_path = directory.join("synthetic-plain.db");
    let _ = fs::remove_file(&plain_path);

    // SQLCipher keeps 80 bytes at the end of every page. SQLite honours the
    // reserve recorded in the header, so it is set on a one-table database
    // first and every page written after it keeps the room.
    {
        let conn = Connection::open(&plain_path)?;
        conn.execute_batch(
            "PRAGMA page_size=4096; PRAGMA journal_mode=DELETE; CREATE TABLE seed (x);",
        )?;
    }
    let mut bytes = fs::read(&plain_path)?;
    reserve_tail(&mut bytes);
    fs::write(&plain_path, &bytes)?;
    {
        let conn = Connection::open(&plain_path)?;
        conn.execute_batch("DROP TABLE seed;")?;
        conn.execute_batch(SCHEMA)?;
        seed_rows(&conn)?;
    }
    encrypt_into(&plain_path, &path)?;

    // The editor's own edits, so their rows look like the app's.
    let misworn: Option<(i64, i64)>;
    {
        let mut session = SaveSession::open(&path)?;
        let mut game = session.catalog_game(Catalog::shared());
        let recruits: Vec<i64> = Growth::shared()
            .heroes()
            .iter()
            .map(|hero| hero.id)
            .collect();
        for cid in recruits {
            // Heroes the save already has refuse; the rest join.
            let _ = game.add_character(cid);
        }
        game.unlock_all_titles()?;
        game.unlock_all_recipes()?;
        // Every fourth stackable the game has, with counts from 1 up, so the
        // inventory is a full grid of icons; then top them all up as Fill does.
        let stacks: Vec<(i64, i64)> = game
            .stackable_catalog()
            .iter()
            .step_by(4)
            .take(60)
            .enumerate()
            .map(|(index, item)| (item.cid, 1 + index as i64 * 7))
            .collect();
        game.add_stackables(&stacks)?;
        game.fill_stackables(25)?;
        let heroes: Vec<i64> = game
            .characters()?
            .iter()
            .filter(|hero| hero.joined)
            .map(|hero| hero.cid)
            .collect();
        for (index, &cid) in heroes.iter().enumerate() {
            match index % 3 {
                0 => {
                    game.max_character(cid)?;
                }
                1 => game.set_character(cid, "level", 1 + (index as i64 * 7) % 20)?,
                _ => {}
            }
        }
        equip_some_gear(&mut game, &heroes)?;
        // A karma and a familiar on the first heroes.
        let karma: Vec<i64> = game
            .karma()?
            .iter()
            .filter_map(|entry| entry.dbid.parse().ok())
            .collect();
        for (&hero, &dbid) in heroes.iter().zip(karma.iter()).take(4) {
            game.equip_karma(hero, dbid)?;
        }
        let mounts = game.mounts()?;
        if let (Some(&hero), Some(mount)) = (heroes.first(), mounts.first()) {
            game.equip_mount(hero, mount.dbid.parse().unwrap_or(0))?;
        }
        // The editor refuses an outfit on another hero, but real saves have
        // one; it is set directly after the write.
        let costumes = game.costumes()?;
        misworn = costumes
            .iter()
            .find(|costume| costume.hero.is_some())
            .and_then(|costume| {
                let other = heroes
                    .iter()
                    .copied()
                    .find(|&cid| Some(cid) != costume.hero)?;
                Some((costume.dbid.parse::<i64>().ok()?, other))
            });
        session.write()?;
    }

    // Pin what the edits stamped with the clock, then encrypt again.
    let plain = sqlcipher::decrypt(&fs::read(&path)?, sqlcipher::PASSPHRASE)?;
    fs::write(&plain_path, plain)?;
    {
        let conn = Connection::open(&plain_path)?;
        pin_timestamps(&conn)?;
        if let Some((dbid, hero)) = misworn {
            conn.execute(
                "UPDATE tb_costume SET EQUIP_CHARACTER_CID=? WHERE COSTUME_DBID=?",
                params![hero, dbid],
            )?;
        }
        conn.execute_batch("PRAGMA journal_mode=DELETE; VACUUM;")?;
    }
    encrypt_into(&plain_path, &path)?;
    fs::remove_file(&plain_path)?;
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        if entry.file_name().to_string_lossy().contains(".bak") {
            fs::remove_file(entry.path())?;
        }
    }
    Ok(path)
}

fn encrypt_into(plain_path: &Path, path: &Path) -> Result<()> {
    let plain = fs::read(plain_path)?;
    let encrypted = sqlcipher::encrypt(&plain, sqlcipher::PASSPHRASE, &SALT)?;
    fs::write(path, encrypted)?;
    Ok(())
}

/// Rows the editor has no function for, written directly.
fn seed_rows(conn: &Connection) -> Result<()> {
    let catalog = Catalog::shared();
    let growth = Growth::shared();
    let data = GameData::shared();

    conn.execute(
        // Standing in region 100, as a real save early in the story does.
        "INSERT INTO tb_user (USER_DBID, SKIP_CACHE, USER_DB_VERSION, TITLE_CID, REGION_CID, SECTION_UID, POS_X, POS_Y, POS_Z)
         VALUES (?, NULL, 0, 0, 100, 2092110000100, 123870, 141443, 4955)",
        [USER],
    )?;
    conn.execute(
        "INSERT INTO tb_advent_status (USER_DBID, ADV_GRADE, ADV_LEVEL, ADV_EXP, NICK_NAME, PLAY_TIME)
         VALUES (?, 3, 45, 0, 'Synthetic Tester', 3600000)",
        [USER],
    )?;
    conn.execute(
        "INSERT INTO tb_init_character (ACCOUNT_TYPE, CHARACTER_CID, LEVEL) VALUES ('NORMAL', 10001, 1)",
        [],
    )?;
    conn.execute(
        "INSERT INTO tb_character
            (USER_DBID, CHARACTER_CID, LEVEL, EXP, ASCEND, HP, TRANSCEND,
             TRANSCEND_TOTAL, SOLDIER_GRADE, SOLDIER_GRADE_POINT, CREATED_DATE)
         VALUES (?, 10001, 1, 0, 1, 461, 0, 0, 0, 0, ?)",
        params![USER, STAMP],
    )?;
    conn.execute(
        "INSERT INTO tb_currency (USER_DBID, ITEM_CID, AMOUNT) VALUES (?1, 1000001, 123456789), (?1, 1000002, 0)",
        [USER],
    )?;

    // Gear: per grade, pieces at +0, a middle step and the grade's maximum.
    let mut by_grade: std::collections::BTreeMap<String, Vec<i64>> = Default::default();
    for cid in growth.equipment_cids() {
        let grade = catalog.lookup(cid).grade;
        by_grade.entry(grade).or_default().push(cid);
    }
    let mut next = 0i64;
    for cids in by_grade.values() {
        for (index, &cid) in cids.iter().take(9).enumerate() {
            let Some(stats) = growth.equipment(cid) else {
                continue;
            };
            let (max, exp) = gamedata::enchant_table(data, cid).unwrap_or((0, &[]));
            let enchant = match index % 3 {
                0 => max,
                1 => max / 2,
                _ => 0,
            };
            // The first piece of each grade takes the longest stat names.
            let longest = index == 0;
            let main = pick(growth.stat_choices(stats.main), next, longest, &[]);
            let mut subs = [0i64; 5];
            let mut taken: Vec<String> = Vec::new();
            for (slot, group) in stats.subs.iter().enumerate().take(5) {
                let choices = growth.stat_choices(*group);
                let choice = pick(choices, next + slot as i64, longest, &taken);
                subs[slot] = choice.map_or(0, |choice| choice.0);
                if let Some(choice) = choice {
                    taken.push(choice.2.clone());
                }
            }
            conn.execute(
                "INSERT INTO tb_equipment
                    (ITEM_DBID, USER_DBID, ITEM_CID, ENCHANT_LEVEL, EXP, IS_LOCK, GEM_DBID, MAIN_STAT_CID,
                     SUB_STAT_CID1, SUB_STAT_CID2, SUB_STAT_CID3, SUB_STAT_CID4, SUB_STAT_CID5,
                     CREATED_DATE, DELETED_DATE)
                 VALUES (?,?,?,?,?,?,0,?,?,?,?,?,?,?,0)",
                params![
                    BASE + 1 + next,
                    USER,
                    cid,
                    enchant,
                    gamedata::enchant_start_exp(exp, enchant),
                    i64::from(next % 11 == 5),
                    main.map_or(0, |choice| choice.0),
                    subs[0],
                    subs[1],
                    subs[2],
                    subs[3],
                    subs[4],
                    STAMP
                ],
            )?;
            next += 1;
        }
    }
    // A consistency warning: a piece socketed with a gem that does not exist.
    conn.execute(
        "UPDATE tb_equipment SET GEM_DBID=? WHERE ITEM_DBID=?",
        params![BASE + 999_999, BASE + 2],
    )?;

    // Gems.
    for offset in 0..3 {
        conn.execute(
            "INSERT INTO tb_gem (USER_DBID, ITEM_DBID, ITEM_CID, STAT_INFO_CID, IS_LOCK, DELETED_DATE)
             VALUES (?, ?, 1310405, 50401, 0, 0)",
            params![USER, BASE + 50_000 + offset],
        )?;
    }

    // Karma: one of each, at varied EXP; the first is far above its level cap.
    for (index, cid) in growth.karma_cids().into_iter().take(24).enumerate() {
        let exp = match index {
            0 => 50_000_000,
            _ if index % 4 == 1 => 0,
            _ => (index as i64) * 1_500,
        };
        conn.execute(
            "INSERT INTO tb_karma
                (ITEM_DBID, USER_DBID, ITEM_CID, IS_LOCK, EXP, ASCEND, TRANSCEND, CREATED_DATE, DELETED_DATE)
             VALUES (?,?,?,0,?,0,0,?,0)",
            params![BASE + 10_000 + index as i64, USER, cid, exp, STAMP],
        )?;
        conn.execute(
            "INSERT INTO tb_karma_collection_switch (USER_DBID, CATEGORY, BIT_FIELD) VALUES (?,?,?)
             ON CONFLICT(USER_DBID, CATEGORY) DO UPDATE SET BIT_FIELD=BIT_FIELD | excluded.BIT_FIELD",
            params![USER, cid / 64, 1i64 << (cid % 64)],
        )?;
    }

    // Costumes and familiars: about half of the catalog owned.
    for (index, entry) in catalog
        .entries_in("costume")
        .into_iter()
        .enumerate()
        .filter(|(index, _)| index % 2 == 0)
    {
        conn.execute(
            "INSERT INTO tb_costume
                (COSTUME_DBID, USER_DBID, COSTUME_CID, EQUIP_CHARACTER_CID, CREATED_DATE, PARTS_ON, IS_NEW)
             VALUES (?,?,?,0,?,1,?)",
            params![100_000 + index as i64, USER, entry.cid, STAMP, i64::from(index == 0)],
        )?;
    }
    for (index, entry) in catalog
        .entries_in("mount")
        .into_iter()
        .enumerate()
        .filter(|(index, _)| index % 3 == 0)
    {
        conn.execute(
            "INSERT INTO tb_vehicle (VEHICLE_DBID, USER_DBID, VEHICLE_CID, CREATED_DATE) VALUES (?,?,?,?)",
            params![200_000 + index as i64, USER, entry.cid, STAMP],
        )?;
    }

    // A dish, and finished quests.
    conn.execute(
        "INSERT INTO tb_cook_item (USER_DBID, ITEM_DBID, ITEM_CID, STACK_CNT, CREATED_DATE)
         VALUES (?, ?, 73605708196654092, 3, ?)",
        params![USER, BASE + 60_000, STAMP],
    )?;
    conn.execute(
        "INSERT INTO tb_quest_complete (USER_DBID, QUEST_CID, CATEGORY)
         VALUES (?1, 10001, 1), (?1, 10004, 1), (?1, 10007, 1), (?1, 10009, 1)",
        [USER],
    )?;
    Ok(())
}

/// A stat row: the longest stat name not yet taken, or one chosen by `seed`.
fn pick<'a>(
    choices: &'a [crate::growth::StatChoice],
    seed: i64,
    longest: bool,
    taken: &[String],
) -> Option<&'a crate::growth::StatChoice> {
    let open: Vec<&crate::growth::StatChoice> = choices
        .iter()
        .filter(|choice| !taken.contains(&choice.2))
        .collect();
    let open = if open.is_empty() {
        choices.iter().collect()
    } else {
        open
    };
    if longest {
        return open
            .into_iter()
            .max_by_key(|choice| (choice.2.len(), choice.0));
    }
    if open.is_empty() {
        return None;
    }
    open.get(seed.rem_euclid(open.len() as i64) as usize)
        .copied()
}

/// Puts gear on heroes whose trait and slot fit, a few pieces per hero.
fn equip_some_gear(game: &mut crate::domain::Game<'_>, heroes: &[i64]) -> Result<()> {
    let data = GameData::shared();
    let pieces = game.equipment()?;
    let mut worn = 0;
    for piece in pieces.iter().step_by(2) {
        let Some(part) = data
            .equipment
            .get(&piece.cid.to_string())
            .map(|entry| entry.part.clone())
        else {
            continue;
        };
        let dbid: i64 = piece
            .dbid
            .parse()
            .map_err(|_| Error::invalid("bad equipment id"))?;
        for &hero in heroes.iter().take(6) {
            if game.equip_gear(hero, &part, dbid).is_ok() {
                worn += 1;
                break;
            }
        }
        if worn >= 20 {
            break;
        }
    }
    Ok(())
}

/// Sets every non-zero `…_DATE` column to [`STAMP`], and text date-times to the same moment.
fn pin_timestamps(conn: &Connection) -> Result<()> {
    let tables: Vec<String> = {
        let mut statement = conn.prepare("SELECT name FROM sqlite_master WHERE type='table'")?;
        statement
            .query_map([], |row| row.get(0))?
            .collect::<std::result::Result<_, _>>()?
    };
    for table in tables {
        let columns: Vec<String> = {
            let mut statement = conn.prepare(&format!("PRAGMA table_info({table})"))?;
            statement
                .query_map([], |row| row.get(1))?
                .collect::<std::result::Result<_, _>>()?
        };
        for column in columns
            .iter()
            .filter(|column| column.ends_with("_DATE") && !column.starts_with("DELETED"))
        {
            conn.execute(
                &format!("UPDATE {table} SET {column}=? WHERE {column}<>0"),
                [STAMP],
            )?;
        }
        // Date-times written as text, apart from the game's 1999 "never".
        for column in &columns {
            conn.execute(
                &format!(
                    "UPDATE {table} SET {column}=?1 WHERE typeof({column})='text'
                       AND {column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9]:[0-9][0-9]'
                       AND {column} NOT LIKE '1999-%'"
                ),
                ["2025-11-24 16:00:00"],
            )?;
        }
    }
    Ok(())
}

/// Moves each page's cells 80 bytes towards the front and records the reserve
/// in the header, the layout SQLCipher expects of a plaintext database.
fn reserve_tail(database: &mut [u8]) {
    assert!(database.len().is_multiple_of(PAGE));
    for (index, page) in database.as_chunks_mut::<PAGE>().0.iter_mut().enumerate() {
        let header = if index == 0 { 100 } else { 0 };
        let header_size = match page[header] {
            2 | 5 => 12,
            10 | 13 => 8,
            other => panic!("unexpected b-tree page type {other} on page {}", index + 1),
        };
        let cells = u16::from_be_bytes([page[header + 3], page[header + 4]]) as usize;
        let content = u16::from_be_bytes([page[header + 5], page[header + 6]]) as usize;
        let content = if content == 0 { PAGE } else { content };
        for cell in 0..cells {
            let at = header + header_size + cell * 2;
            let offset = u16::from_be_bytes([page[at], page[at + 1]]) as usize;
            page[at..at + 2].copy_from_slice(&((offset - RESERVE) as u16).to_be_bytes());
        }
        page.copy_within(content..PAGE, content - RESERVE);
        page[PAGE - RESERVE..].fill(0);
        page[header + 5..header + 7].copy_from_slice(&((content - RESERVE) as u16).to_be_bytes());
        if index == 0 {
            page[20] = RESERVE as u8;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_synthetic_save_opens_and_fills_every_collection() {
        let directory = std::env::temp_dir().join(format!("dsa-synthetic-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        let path = write_test_save(&directory).expect("write the synthetic save");
        let mut session = SaveSession::open(&path).expect("open it");
        let game = session.catalog_game(Catalog::shared());
        assert!(
            game.characters()
                .expect("heroes")
                .iter()
                .filter(|hero| hero.joined)
                .count()
                > 5
        );
        assert!(game.equipment().expect("gear").len() >= 20);
        assert!(
            game.equipment()
                .expect("gear")
                .iter()
                .any(|piece| piece.equipped_by.is_some())
        );
        assert!(!game.karma().expect("karma").is_empty());
        assert!(!game.costumes().expect("costumes").is_empty());
        assert!(!game.mounts().expect("familiars").is_empty());
        // Pages are encrypted with random IVs and keep stale bytes in their
        // free space, so the rows are compared.
        let first = rows(&path, &directory.join("first.db"));
        let again = write_test_save(&directory).expect("write it again");
        let second = rows(&again, &directory.join("again.db"));
        let changed: Vec<_> = first
            .iter()
            .zip(&second)
            .filter(|(left, right)| left != right)
            .take(3)
            .collect();
        assert!(
            first.len() == second.len() && changed.is_empty(),
            "the save is not deterministic: {} and {} rows, {changed:?}",
            first.len(),
            second.len()
        );
        let _ = fs::remove_dir_all(&directory);
    }

    /// Every row of every table, as text, sorted.
    fn rows(path: &Path, plain_path: &Path) -> Vec<String> {
        let plain = sqlcipher::decrypt(&fs::read(path).expect("read"), sqlcipher::PASSPHRASE)
            .expect("decrypt");
        fs::write(plain_path, plain).expect("write plaintext");
        let conn = Connection::open(plain_path).expect("open plaintext");
        let tables: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
            .expect("tables")
            .query_map([], |row| row.get(0))
            .expect("tables")
            .collect::<std::result::Result<_, _>>()
            .expect("tables");
        let mut out = Vec::new();
        for table in tables {
            let mut statement = conn
                .prepare(&format!("SELECT * FROM {table}"))
                .expect("select");
            let width = statement.column_count();
            let mut found: Vec<String> = statement
                .query_map([], |row| {
                    let cells: Vec<String> = (0..width)
                        .map(|index| {
                            format!("{:?}", row.get_ref(index).map(|value| value.data_type()))
                        })
                        .zip((0..width).map(|index| {
                            row.get::<_, rusqlite::types::Value>(index)
                                .map(|value| format!("{value:?}"))
                                .unwrap_or_default()
                        }))
                        .map(|(kind, value)| format!("{kind}:{value}"))
                        .collect();
                    Ok(format!("{table}|{}", cells.join("|")))
                })
                .expect("rows")
                .collect::<std::result::Result<_, _>>()
                .expect("rows");
            found.sort();
            out.extend(found);
        }
        out
    }
}
