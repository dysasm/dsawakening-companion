//! The world the World map and Quests screens show: the warp points, Statues
//! of Organa, Eona's Legacy, dungeons, chests and mini-games the game places
//! on its world maps, and its quest log, read against the save's progress.
//!
//! The places come from the game's tables through `scripts/gen-world.mjs`
//! (`data/world.json`), the map images and where they sit in the world from
//! `scripts/gen-world-map.mjs` (`data/world_maps.json`). docs/game-rules.md
//! ("World") lists the tables and the save columns behind each one.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use rand::Rng;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::catalog::Item;
use crate::domain::{Game, QuestRewards, RewardGrant};
use crate::error::{Error, Result};
use crate::gamedata::Text;
use crate::growth::Growth;

const WORLD_JSON: &str = include_str!("../data/world.json");
const WORLD_MAPS_JSON: &str = include_str!("../data/world_maps.json");

/// The place a world map image covers: a square of `size` world units whose
/// corner is (`x0`, `y0`). The image shows world point (X, Y) at
/// `((X - x0) / size, (Y - y0) / size)`, across and down.
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MapPlacement {
    pub x0: f64,
    pub y0: f64,
    pub size: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorldData {
    worlds: Vec<WorldDef>,
    /// The world each open-world map (`tb_user.REGION_CID`) is in.
    field_maps: HashMap<String, i64>,
    regions: Vec<RegionDef>,
    labels: Vec<LabelDef>,
    waypoints: Vec<WaypointDef>,
    statues: Vec<StatueDef>,
    dungeons: Vec<DungeonDef>,
    chest_names: HashMap<String, Text>,
    chests: Vec<ChestDef>,
    /// What a chest gives, by its `RewardData` ID.
    loot: HashMap<String, Vec<LootDraw>>,
    minigames: Vec<MinigameDef>,
    quests: HashMap<String, QuestDef>,
    #[serde(skip)]
    maps: HashMap<i64, MapPlacement>,
    #[serde(skip)]
    waypoint_by_id: HashMap<i64, usize>,
    #[serde(skip)]
    statue_by_id: HashMap<i64, usize>,
    #[serde(skip)]
    statue_by_waypoint: HashMap<i64, usize>,
    #[serde(skip)]
    dungeon_by_id: HashMap<i64, usize>,
    #[serde(skip)]
    chest_by_id: HashMap<i64, usize>,
}

#[derive(Debug, Deserialize)]
struct WorldDef {
    id: i64,
    name: Text,
}

#[derive(Debug, Deserialize)]
struct RegionDef {
    id: i64,
    world: i64,
    name: Text,
    missions: Vec<String>,
}

/// A name the world map writes on a world (`MapPointIconData`).
#[derive(Debug, Deserialize)]
struct LabelDef {
    world: i64,
    /// `region` (shown zoomed out) or `area` (shown zoomed in).
    kind: String,
    name: Text,
    x: f64,
    y: f64,
}

/// What the world map's card for a place shows besides its name.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceCardText {
    /// The map section it is in, such as "Hill of Journey".
    pub area: Option<Text>,
    pub description: Option<Text>,
    /// The description once it is activated, for a statue and Eona's Legacy.
    pub description_done: Option<Text>,
    /// The card's picture, `World_MapInfo_<picture>` in the game.
    pub picture: Option<String>,
}

#[derive(Debug, Deserialize)]
struct WaypointDef {
    id: i64,
    kind: String,
    world: i64,
    region: Option<i64>,
    name: Text,
    /// The `tb_switch` bit set once the waypoint is activated.
    switch: i64,
    /// What activating it gives: `[item CID, count]`.
    #[serde(default)]
    reward: Vec<[i64; 2]>,
    #[serde(flatten)]
    card: PlaceCardText,
    x: f64,
    y: f64,
}

#[derive(Debug, Deserialize)]
struct StatueDef {
    id: i64,
    waypoint: i64,
    /// The `tb_field_statue` bit of the statue whole.
    complete: i64,
    /// The `tb_field_statue` bits of its pieces.
    pieces: Vec<i64>,
}

#[derive(Debug, Deserialize)]
struct DungeonDef {
    id: i64,
    world: i64,
    region: Option<i64>,
    name: Text,
    #[serde(flatten)]
    card: PlaceCardText,
    x: f64,
    y: f64,
}

#[derive(Debug, Deserialize)]
struct ChestDef {
    /// Its `PropTreasureBoxData` ID and its bit in `tb_treasure_box`.
    id: i64,
    world: i64,
    region: Option<i64>,
    name: i64,
    grade: String,
    lock: Option<String>,
    /// Its `RewardData` ID, a key of `loot`.
    loot: Option<i64>,
    x: f64,
    y: f64,
}

/// One draw of a chest's loot: made with `chance`, it picks one entry by
/// weight. An entry is `[item CID, min count, max count, weight]`; a draw
/// with no entries gives nothing.
#[derive(Debug, Deserialize)]
struct LootDraw {
    chance: f64,
    entries: Vec<[i64; 4]>,
}

/// Rolls a chest's loot the way its `RewardData` row reads: each draw happens
/// with its chance and picks one entry by weight, with a count anywhere from
/// the entry's minimum to its maximum.
fn roll_loot(draws: &[LootDraw], rng: &mut impl Rng) -> Vec<(i64, i64)> {
    let mut items = Vec::new();
    for draw in draws {
        let total: i64 = draw.entries.iter().map(|entry| entry[3].max(0)).sum();
        if total == 0 || !rng.gen_bool(draw.chance.clamp(0.0, 1.0)) {
            continue;
        }
        let mut pick = rng.gen_range(0..total);
        for &[cid, min, max, weight] in &draw.entries {
            let weight = weight.max(0);
            if pick < weight {
                let count = if max > min {
                    rng.gen_range(min..=max)
                } else {
                    min
                };
                if count > 0 {
                    items.push((cid, count));
                }
                break;
            }
            pick -= weight;
        }
    }
    items
}

#[derive(Debug, Deserialize)]
struct MinigameDef {
    id: i64,
    region: i64,
}

#[derive(Debug, Deserialize)]
struct QuestDef {
    description: Option<Text>,
    steps: HashMap<String, Text>,
    /// Where the world map marks each step: world, X, Y and the NN of its
    /// `Icon_Mark_QuestMark_NN`.
    #[serde(default)]
    marks: HashMap<String, (i64, f64, f64, i64)>,
}

impl WorldData {
    fn shared() -> &'static WorldData {
        static DATA: OnceLock<WorldData> = OnceLock::new();
        DATA.get_or_init(|| {
            let mut data: WorldData =
                serde_json::from_str(WORLD_JSON).expect("bundled world.json is valid");
            let maps: HashMap<String, MapPlacement> =
                serde_json::from_str(WORLD_MAPS_JSON).expect("bundled world_maps.json is valid");
            data.maps = maps
                .into_iter()
                .map(|(id, place)| (id.parse().expect("world ids are numbers"), place))
                .collect();
            data.waypoint_by_id = data
                .waypoints
                .iter()
                .enumerate()
                .map(|(index, waypoint)| (waypoint.id, index))
                .collect();
            data.statue_by_id = data
                .statues
                .iter()
                .enumerate()
                .map(|(index, statue)| (statue.id, index))
                .collect();
            data.statue_by_waypoint = data
                .statues
                .iter()
                .enumerate()
                .map(|(index, statue)| (statue.waypoint, index))
                .collect();
            data.dungeon_by_id = data
                .dungeons
                .iter()
                .enumerate()
                .map(|(index, dungeon)| (dungeon.id, index))
                .collect();
            data.chest_by_id = data
                .chests
                .iter()
                .enumerate()
                .map(|(index, chest)| (chest.id, index))
                .collect();
            data
        })
    }

    fn waypoint(&self, id: i64) -> Option<&WaypointDef> {
        self.waypoint_by_id
            .get(&id)
            .and_then(|&index| self.waypoints.get(index))
    }

    fn statue(&self, id: i64) -> Option<&StatueDef> {
        self.statue_by_id
            .get(&id)
            .and_then(|&index| self.statues.get(index))
    }

    fn statue_of(&self, waypoint: i64) -> Option<&StatueDef> {
        self.statue_by_waypoint
            .get(&waypoint)
            .and_then(|&index| self.statues.get(index))
    }

    fn dungeon(&self, id: i64) -> Option<&DungeonDef> {
        self.dungeon_by_id
            .get(&id)
            .and_then(|&index| self.dungeons.get(index))
    }

    fn chest(&self, id: i64) -> Option<&ChestDef> {
        self.chest_by_id
            .get(&id)
            .and_then(|&index| self.chests.get(index))
    }
}

// --------------------------------------------------------------------- views

/// The world maps with every place on them and the save's progress.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldView {
    pub worlds: Vec<WorldInfo>,
    pub regions: Vec<RegionView>,
    pub labels: Vec<MapLabel>,
    pub waypoints: Vec<WaypointView>,
    pub dungeons: Vec<DungeonView>,
    pub chests: Vec<ChestView>,
    /// The marks of the quests in progress, at their current step.
    pub quests: Vec<QuestMark>,
    /// Where the player stands, when that is on a world map.
    pub player: Option<PlayerPlace>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldInfo {
    pub id: i64,
    pub name: Text,
    /// Where the map image sits; none when the editor has no image of it.
    pub map: Option<MapPlacement>,
}

/// A part of a world the game's world map counts completion in.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionView {
    pub id: i64,
    pub world: i64,
    pub name: Text,
    pub missions: Vec<MissionProgress>,
}

/// A name the game's world map writes on it: a region's name, which it
/// shows zoomed out, or an area's, which it shows zoomed in.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapLabel {
    pub world: i64,
    /// `region` or `area`.
    pub kind: String,
    pub name: Text,
    pub x: f64,
    pub y: f64,
}

/// Where the world map marks a quest in progress: its current step's target.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestMark {
    pub id: i64,
    pub category: String,
    pub name_en: String,
    pub name_fr: String,
    pub step: QuestStep,
    pub steps: i64,
    pub world: i64,
    pub x: f64,
    pub y: f64,
    /// The NN of the game's `Icon_Mark_QuestMark_NN`: 2 for the main story,
    /// 4 a bond quest, 6 a hero quest, 10 a promotion; odd ones are the `!`
    /// of a quest still to be taken from its giver.
    pub mark: i64,
    /// What completing it hands out, and why the editor cannot, if it cannot.
    pub rewards: QuestRewards,
}

/// One completion count of a region, in the order the game lists them.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissionProgress {
    /// TREASUREBOX_OPEN, MINIGAME, DUNGEON_FIND, WAYPOINT_OPEN,
    /// FIELDSTATUE_COMPLETE or WINDMILL_OPEN.
    pub kind: String,
    pub done: i64,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WaypointView {
    pub id: i64,
    /// `waypoint`, `statue` (Statue of Organa), `legacy` (Eona's Legacy) or
    /// `tower` (the Tower of Trials).
    pub kind: String,
    pub world: i64,
    pub region: Option<i64>,
    pub name: Text,
    pub x: f64,
    pub y: f64,
    pub active: bool,
    pub statue: Option<StatueProgress>,
    /// What activating it gives in the game: 100 corps EXP for a warp point.
    pub reward: Vec<RewardView>,
    #[serde(flatten)]
    pub card: PlaceCardText,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardView {
    pub item: Item,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatueProgress {
    pub id: i64,
    pub restored: bool,
    pub pieces: i64,
    pub found: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DungeonView {
    pub id: i64,
    pub world: i64,
    pub region: Option<i64>,
    pub name: Text,
    pub x: f64,
    pub y: f64,
    pub found: bool,
    #[serde(flatten)]
    pub card: PlaceCardText,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChestView {
    pub id: i64,
    pub world: i64,
    pub region: Option<i64>,
    pub name: Text,
    pub grade: String,
    /// What keeps it shut: `lock` (beat the monsters around it), `hide` (win
    /// its mini-game), `excavation` (dig it up), `lock_with_key` or
    /// `hide_with_map`; none for a chest that just opens.
    pub lock: Option<String>,
    /// Whether it gives anything; `chest_loot` lists what.
    pub loot: bool,
    pub x: f64,
    pub y: f64,
    pub released: bool,
    pub opened: bool,
}

/// One draw of a chest's loot as the World map lists it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LootDrawView {
    /// The chance the draw happens, 1 for every chest the game places.
    pub chance: f64,
    /// How many times the chest makes this same draw.
    pub times: i64,
    pub options: Vec<LootOption>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LootOption {
    pub item: Item,
    pub min: i64,
    pub max: i64,
    /// The chance this is what the draw picks.
    pub chance: f64,
}

/// What marking places done did.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldProgress {
    pub done: i64,
    /// Places asked for that were done already, which give nothing again.
    pub already_done: i64,
    pub grant: RewardGrant,
    pub levels_gained: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerPlace {
    pub world: i64,
    pub x: f64,
    pub y: f64,
}

/// One quest of the game's quest log and where the save stands on it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestEntry {
    pub id: i64,
    pub category: String,
    pub name_en: String,
    pub name_fr: String,
    pub description: Option<Text>,
    /// `done`, `active` or `open` (not started).
    pub state: String,
    /// The step the save is on, for a quest in progress.
    pub step: Option<QuestStep>,
    /// How many steps the quest has.
    pub steps: i64,
    /// Why the editor cannot complete it, for a quest in progress.
    pub blocked: Option<String>,
    /// What completing it hands out.
    pub rewards: QuestRewards,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestStep {
    pub id: i64,
    /// How far into the step the save is (kills, items handed in).
    pub count: i64,
    pub text: Option<Text>,
}

// ------------------------------------------------------------------ the save

/// The kinds of place the World map edits, each kept in the save its own way.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaceKind {
    /// A warp point, Eona's Legacy or the Tower of Trials: activated is its
    /// `tb_switch` bit.
    Waypoint,
    /// A Statue of Organa restored: its pieces and the statue whole in
    /// `tb_field_statue`, and its warp activated.
    Statue,
    /// A dungeon found: a row of `tb_active_dungeon`.
    Dungeon,
    /// A chest opened: its `tb_treasure_box` OPENED bit, and RELEASED, as
    /// opening needs the lock open first.
    Chest,
}

impl Game<'_> {
    /// The ids set in one bit-field column of a `CATEGORY`-keyed table (bit
    /// `id % 64` of category `id / 64`); none when the save lacks the table.
    fn world_bits(&self, table: &str, column: &str) -> Result<HashSet<i64>> {
        if !self.table_exists(table)? {
            return Ok(HashSet::new());
        }
        let mut statement = self.conn().prepare(&format!(
            "SELECT CATEGORY, {column} FROM {table} WHERE USER_DBID=?"
        ))?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, Option<i64>>(1)?))
        })?;
        let mut out = HashSet::new();
        for row in rows {
            let (category, field) = row?;
            let field = field.unwrap_or(0) as u64;
            for bit in 0..64 {
                if field >> bit & 1 == 1 {
                    out.insert(category * 64 + bit);
                }
            }
        }
        Ok(out)
    }

    /// Sets or clears the bits of `ids` in one bit-field column, keeping the
    /// row's other columns. Returns whether any bit actually changed.
    fn write_world_bits(
        &self,
        table: &str,
        column: &str,
        ids: &[i64],
        value: bool,
    ) -> Result<bool> {
        if ids.is_empty() {
            return Ok(false);
        }
        if !self.table_exists(table)? {
            return Err(Error::invalid(format!("this save has no {table} table")));
        }
        let mut masks: HashMap<i64, u64> = HashMap::new();
        for id in ids {
            *masks.entry(id / 64).or_default() |= 1u64 << (id % 64);
        }
        let mut select = self.conn().prepare(&format!(
            "SELECT {column} FROM {table} WHERE USER_DBID=? AND CATEGORY=?"
        ))?;
        let mut upsert = self.conn().prepare(&format!(
            "INSERT INTO {table} (USER_DBID, CATEGORY, {column}) VALUES (?,?,?)
             ON CONFLICT(USER_DBID, CATEGORY) DO UPDATE SET {column}=excluded.{column}"
        ))?;
        let mut changed = false;
        for (category, mask) in masks {
            let current: Option<i64> = select
                .query_row(params![self.user_id, category], |row| row.get(0))
                .optional()?
                .flatten();
            let current_bits = current.unwrap_or(0) as u64;
            let field = if value {
                current_bits | mask
            } else {
                current_bits & !mask
            };
            if current.is_some() && field == current_bits {
                continue;
            }
            if !value && current.is_none() {
                continue;
            }
            upsert.execute(params![self.user_id, category, field as i64])?;
            changed = true;
        }
        Ok(changed)
    }

    fn treasure_box_bits(&self) -> Result<(HashSet<i64>, HashSet<i64>)> {
        if !self.table_exists("tb_treasure_box")? {
            return Ok((HashSet::new(), HashSet::new()));
        }
        let mut statement = self.conn().prepare(
            "SELECT CATEGORY, OPENED_BIT_FIELD, RELEASED_BIT_FIELD
               FROM tb_treasure_box WHERE USER_DBID=?",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<i64>>(1)?,
                row.get::<_, Option<i64>>(2)?,
            ))
        })?;
        let mut opened = HashSet::new();
        let mut released = HashSet::new();
        for row in rows {
            let (category, open_field, rel_field) = row?;
            let open_bits = open_field.unwrap_or(0) as u64;
            let rel_bits = rel_field.unwrap_or(0) as u64;
            let base = category * 64;
            if open_bits != 0 {
                for bit in 0..64 {
                    if (open_bits >> bit) & 1 == 1 {
                        opened.insert(base + bit);
                    }
                }
            }
            if rel_bits != 0 {
                for bit in 0..64 {
                    if (rel_bits >> bit) & 1 == 1 {
                        released.insert(base + bit);
                    }
                }
            }
        }
        Ok((opened, released))
    }

    fn found_dungeons(&self) -> Result<HashSet<i64>> {
        if !self.table_exists("tb_active_dungeon")? {
            return Ok(HashSet::new());
        }
        let mut statement = self
            .conn()
            .prepare("SELECT DUNGEON_GROUP_CID FROM tb_active_dungeon WHERE USER_DBID=?")?;
        let rows = statement.query_map(params![self.user_id], |row| row.get::<_, i64>(0))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Where the player stands, when that is on a world map.
    fn player_place(&self) -> Result<Option<PlayerPlace>> {
        let data = WorldData::shared();
        let place: Option<(i64, f64, f64)> = self
            .conn()
            .query_row(
                "SELECT REGION_CID, POS_X, POS_Y FROM tb_user WHERE USER_DBID=?",
                params![self.user_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        Ok(place.and_then(|(map, x, y)| {
            let world = *data.field_maps.get(&map.to_string())?;
            Some(PlayerPlace { world, x, y })
        }))
    }

    pub fn world(&self) -> Result<WorldView> {
        let data = WorldData::shared();
        let switches = self.world_bits("tb_switch", "BIT_FIELD")?;
        let statue_bits = self.world_bits("tb_field_statue", "BIT_FIELD")?;
        let (opened, released) = self.treasure_box_bits()?;
        let minigames = self.world_bits("tb_minigame", "BIT_FIELD")?;
        let found = self.found_dungeons()?;

        let waypoints: Vec<WaypointView> = data
            .waypoints
            .iter()
            .map(|waypoint| WaypointView {
                id: waypoint.id,
                kind: waypoint.kind.clone(),
                world: waypoint.world,
                region: waypoint.region,
                name: waypoint.name.clone(),
                x: waypoint.x,
                y: waypoint.y,
                active: switches.contains(&waypoint.switch),
                reward: waypoint
                    .reward
                    .iter()
                    .map(|&[cid, count]| RewardView {
                        item: self.catalog().lookup(cid),
                        count,
                    })
                    .collect(),
                card: waypoint.card.clone(),
                statue: data.statue_of(waypoint.id).map(|statue| StatueProgress {
                    id: statue.id,
                    restored: statue_bits.contains(&statue.complete),
                    pieces: statue.pieces.len() as i64,
                    found: statue
                        .pieces
                        .iter()
                        .filter(|piece| statue_bits.contains(piece))
                        .count() as i64,
                }),
            })
            .collect();
        let dungeons: Vec<DungeonView> = data
            .dungeons
            .iter()
            .map(|dungeon| DungeonView {
                id: dungeon.id,
                world: dungeon.world,
                region: dungeon.region,
                name: dungeon.name.clone(),
                x: dungeon.x,
                y: dungeon.y,
                found: found.contains(&dungeon.id),
                card: dungeon.card.clone(),
            })
            .collect();
        let chests: Vec<ChestView> = data
            .chests
            .iter()
            .map(|chest| ChestView {
                id: chest.id,
                world: chest.world,
                region: chest.region,
                name: data
                    .chest_names
                    .get(&chest.name.to_string())
                    .cloned()
                    .unwrap_or_default(),
                grade: chest.grade.clone(),
                lock: chest.lock.clone(),
                loot: chest.loot.is_some(),
                x: chest.x,
                y: chest.y,
                released: released.contains(&chest.id),
                opened: opened.contains(&chest.id),
            })
            .collect();

        let mut chest_counts: HashMap<i64, (i64, i64)> = HashMap::new();
        for chest in &chests {
            if let Some(region) = chest.region {
                let entry = chest_counts.entry(region).or_default();
                entry.1 += 1;
                if chest.opened {
                    entry.0 += 1;
                }
            }
        }
        let mut minigame_counts: HashMap<i64, (i64, i64)> = HashMap::new();
        for game in &data.minigames {
            let entry = minigame_counts.entry(game.region).or_default();
            entry.1 += 1;
            if minigames.contains(&game.id) {
                entry.0 += 1;
            }
        }
        let mut dungeon_counts: HashMap<i64, (i64, i64)> = HashMap::new();
        for dungeon in &dungeons {
            if let Some(region) = dungeon.region {
                let entry = dungeon_counts.entry(region).or_default();
                entry.1 += 1;
                if dungeon.found {
                    entry.0 += 1;
                }
            }
        }
        let mut waypoint_counts: HashMap<i64, (i64, i64)> = HashMap::new();
        let mut legacy_counts: HashMap<i64, (i64, i64)> = HashMap::new();
        let mut statue_counts: HashMap<i64, (i64, i64)> = HashMap::new();
        for waypoint in &waypoints {
            if let Some(region) = waypoint.region {
                if waypoint.kind == "waypoint" {
                    let entry = waypoint_counts.entry(region).or_default();
                    entry.1 += 1;
                    if waypoint.active {
                        entry.0 += 1;
                    }
                } else if waypoint.kind == "legacy" {
                    let entry = legacy_counts.entry(region).or_default();
                    entry.1 += 1;
                    if waypoint.active {
                        entry.0 += 1;
                    }
                }
                if let Some(statue) = &waypoint.statue {
                    let entry = statue_counts.entry(region).or_default();
                    entry.1 += 1;
                    if statue.restored {
                        entry.0 += 1;
                    }
                }
            }
        }

        let regions = data
            .regions
            .iter()
            .map(|region| {
                let missions = region
                    .missions
                    .iter()
                    .filter_map(|kind| {
                        let (done, total) = match kind.as_str() {
                            "TREASUREBOX_OPEN" => {
                                chest_counts.get(&region.id).copied().unwrap_or_default()
                            }
                            "MINIGAME" => {
                                minigame_counts.get(&region.id).copied().unwrap_or_default()
                            }
                            "DUNGEON_FIND" => {
                                dungeon_counts.get(&region.id).copied().unwrap_or_default()
                            }
                            "WAYPOINT_OPEN" => {
                                waypoint_counts.get(&region.id).copied().unwrap_or_default()
                            }
                            "WINDMILL_OPEN" => {
                                legacy_counts.get(&region.id).copied().unwrap_or_default()
                            }
                            "FIELDSTATUE_COMPLETE" => {
                                statue_counts.get(&region.id).copied().unwrap_or_default()
                            }
                            _ => return None,
                        };
                        Some(MissionProgress {
                            kind: kind.clone(),
                            done,
                            total,
                        })
                    })
                    .collect();
                RegionView {
                    id: region.id,
                    world: region.world,
                    name: region.name.clone(),
                    missions,
                }
            })
            .collect();

        Ok(WorldView {
            worlds: data
                .worlds
                .iter()
                .map(|world| WorldInfo {
                    id: world.id,
                    name: world.name.clone(),
                    map: data.maps.get(&world.id).copied(),
                })
                .collect(),
            regions,
            labels: data
                .labels
                .iter()
                .map(|label| MapLabel {
                    world: label.world,
                    kind: label.kind.clone(),
                    name: label.name.clone(),
                    x: label.x,
                    y: label.y,
                })
                .collect(),
            waypoints,
            dungeons,
            chests,
            quests: self.quest_marks()?,
            player: self.player_place()?,
        })
    }

    /// The quests in progress and their current step: id, step, count.
    fn held_quests(&self) -> Result<Vec<(i64, i64, i64)>> {
        if !self.table_exists("tb_quest_hold")? {
            return Ok(Vec::new());
        }
        let mut statement = self.conn().prepare(
            "SELECT QUEST_CID, STEP_ID, CNT FROM tb_quest_hold WHERE USER_DBID=? ORDER BY QUEST_CID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Where the game's world map marks each quest in progress: at its
    /// current step's target, when that is on a world map the editor has.
    fn quest_marks(&self) -> Result<Vec<QuestMark>> {
        let growth = Growth::shared();
        let data = WorldData::shared();
        let mut out = Vec::new();
        for (id, step, count) in self.held_quests()? {
            let (Some(quest), Some(def)) = (growth.quest(id), data.quests.get(&id.to_string()))
            else {
                continue;
            };
            let Some(&(world, x, y, mark)) = def.marks.get(&step.to_string()) else {
                continue;
            };
            let on_map = data.maps.get(&world).is_some_and(|map| {
                (map.x0..=map.x0 + map.size).contains(&x)
                    && (map.y0..=map.y0 + map.size).contains(&y)
            });
            if !on_map {
                continue;
            }
            out.push(QuestMark {
                id,
                category: quest.category.clone(),
                name_en: quest.name_en.clone(),
                name_fr: quest.name_fr.clone(),
                step: QuestStep {
                    id: step,
                    count,
                    text: def.steps.get(&step.to_string()).cloned(),
                },
                steps: def.steps.len() as i64,
                world,
                x,
                y,
                mark,
                rewards: self.quest_view(id, quest, self.completion_blocker(quest)?),
            });
        }
        Ok(out)
    }

    /// What a chest can give, draw by draw, with the same draws merged.
    pub fn chest_loot(&self, id: i64) -> Result<Vec<LootDrawView>> {
        let data = WorldData::shared();
        let chest = data
            .chest(id)
            .ok_or_else(|| Error::invalid(format!("unknown chest {id}")))?;
        let Some(draws) = chest.loot.and_then(|loot| data.loot.get(&loot.to_string())) else {
            return Ok(Vec::new());
        };
        let mut out: Vec<(&LootDraw, i64)> = Vec::new();
        for draw in draws.iter().filter(|draw| !draw.entries.is_empty()) {
            match out.last_mut() {
                Some((last, times))
                    if last.entries == draw.entries && last.chance == draw.chance =>
                {
                    *times += 1
                }
                _ => out.push((draw, 1)),
            }
        }
        Ok(out
            .into_iter()
            .map(|(draw, times)| {
                let total: i64 = draw.entries.iter().map(|entry| entry[3].max(0)).sum();
                LootDrawView {
                    chance: draw.chance,
                    times,
                    options: draw
                        .entries
                        .iter()
                        .map(|&[cid, min, max, weight]| LootOption {
                            item: self.catalog().lookup(cid),
                            min,
                            max,
                            chance: if total > 0 {
                                weight.max(0) as f64 / total as f64
                            } else {
                                0.0
                            },
                        })
                        .collect(),
                }
            })
            .collect())
    }

    /// Marks places done the way the game does, and hands out what they give
    /// when `grant` is set: a warp point (or the Tower of Trials) its
    /// reward, 100 corps EXP; a chest its loot, rolled from its table, with
    /// gear and karma created and corps EXP levelling the corps up. A Statue
    /// of Organa gets every piece back and its warp activated, and a chest is
    /// released as well as opened. A place that is done already is counted
    /// and left alone, so nothing is handed out twice.
    pub fn complete_world_places(
        &mut self,
        kind: PlaceKind,
        ids: &[i64],
        grant: bool,
    ) -> Result<WorldProgress> {
        let data = WorldData::shared();
        let mut progress = WorldProgress::default();
        let mut items: Vec<(i64, i64)> = Vec::new();
        let mut item_index: HashMap<i64, usize> = HashMap::new();
        let mut gain = |cid: i64, count: i64| {
            if let Some(&index) = item_index.get(&cid) {
                items[index].1 = items[index].1.saturating_add(count);
            } else {
                item_index.insert(cid, items.len());
                items.push((cid, count));
            }
        };
        let (level_before, _) = self.corps_status()?;
        let transaction = self.conn().unchecked_transaction()?;
        match kind {
            PlaceKind::Waypoint => {
                let active = self.world_bits("tb_switch", "BIT_FIELD")?;
                let mut switches: Vec<i64> = Vec::new();
                let mut seen_switches: HashSet<i64> = HashSet::new();
                for id in ids {
                    let waypoint = data
                        .waypoint(*id)
                        .ok_or_else(|| Error::invalid(format!("unknown waypoint {id}")))?;
                    if waypoint.kind == "statue" {
                        return Err(Error::invalid(format!(
                            "waypoint {id} belongs to a Statue of Organa; restore it as a statue"
                        )));
                    }
                    if active.contains(&waypoint.switch) || !seen_switches.insert(waypoint.switch) {
                        progress.already_done += 1;
                        continue;
                    }
                    switches.push(waypoint.switch);
                    if grant {
                        for &[cid, count] in &waypoint.reward {
                            gain(cid, count);
                        }
                    }
                }
                self.write_world_bits("tb_switch", "BIT_FIELD", &switches, true)?;
                progress.done = switches.len() as i64;
            }
            PlaceKind::Statue => {
                let restored = self.world_bits("tb_field_statue", "BIT_FIELD")?;
                let mut bits: Vec<i64> = Vec::new();
                let mut seen_complete: HashSet<i64> = HashSet::new();
                let mut switches: Vec<i64> = Vec::new();
                for id in ids {
                    let statue = data
                        .statue(*id)
                        .ok_or_else(|| Error::invalid(format!("unknown statue {id}")))?;
                    if restored.contains(&statue.complete) || !seen_complete.insert(statue.complete)
                    {
                        progress.already_done += 1;
                        continue;
                    }
                    bits.push(statue.complete);
                    bits.extend(&statue.pieces);
                    if let Some(waypoint) = data.waypoint(statue.waypoint) {
                        switches.push(waypoint.switch);
                    }
                    progress.done += 1;
                }
                self.write_world_bits("tb_field_statue", "BIT_FIELD", &bits, true)?;
                self.write_world_bits("tb_switch", "BIT_FIELD", &switches, true)?;
            }
            PlaceKind::Dungeon => {
                if !self.table_exists("tb_active_dungeon")? {
                    return Err(Error::invalid("this save has no tb_active_dungeon table"));
                }
                let mut found = self.found_dungeons()?;
                for id in ids {
                    if data.dungeon(*id).is_none() {
                        return Err(Error::invalid(format!("unknown dungeon {id}")));
                    }
                    let added = found.insert(*id)
                        && self.conn().execute(
                            "INSERT OR IGNORE INTO tb_active_dungeon (USER_DBID, DUNGEON_GROUP_CID) VALUES (?,?)",
                            params![self.user_id, id],
                        )? == 1;
                    if added {
                        progress.done += 1;
                    } else {
                        progress.already_done += 1;
                    }
                }
            }
            PlaceKind::Chest => {
                let opened = self.world_bits("tb_treasure_box", "OPENED_BIT_FIELD")?;
                let mut rng = rand::thread_rng();
                let mut chosen: Vec<i64> = Vec::new();
                let mut chosen_set: HashSet<i64> = HashSet::new();
                for id in ids {
                    let chest = data
                        .chest(*id)
                        .ok_or_else(|| Error::invalid(format!("unknown chest {id}")))?;
                    if opened.contains(id) || !chosen_set.insert(*id) {
                        progress.already_done += 1;
                        continue;
                    }
                    if let (true, Some(loot)) = (grant, chest.loot) {
                        let draws = data.loot.get(&loot.to_string()).ok_or_else(|| {
                            Error::invalid(format!("chest {id} names missing loot {loot}"))
                        })?;
                        for (cid, count) in roll_loot(draws, &mut rng) {
                            gain(cid, count);
                        }
                    }
                    chosen.push(*id);
                }
                self.write_world_bits("tb_treasure_box", "RELEASED_BIT_FIELD", &chosen, true)?;
                self.write_world_bits("tb_treasure_box", "OPENED_BIT_FIELD", &chosen, true)?;
                progress.done = chosen.len() as i64;
            }
        }
        if !items.is_empty() {
            self.add_reward(0, &items, &mut progress.grant)?;
        }
        transaction.commit()?;
        let (level_after, _) = self.corps_status()?;
        progress.levels_gained = level_after - level_before;
        if progress.done > 0 {
            self.touch();
        }
        Ok(progress)
    }

    /// Undoes places, which the game itself never does: switches warp
    /// points off, breaks statues (their pieces, the statue whole and its
    /// warp), forgets dungeons and marks chests not opened. A chest keeps its
    /// lock open, so the game lets the player open it again. Doing a place
    /// again hands out its reward again, which is why the app allows this
    /// only when its settings say so. Returns how many places were asked for.
    pub fn undo_world_places(&mut self, kind: PlaceKind, ids: &[i64]) -> Result<i64> {
        let data = WorldData::shared();
        let transaction = self.conn().unchecked_transaction()?;
        let changed = match kind {
            PlaceKind::Waypoint => {
                let switches = ids
                    .iter()
                    .map(|id| {
                        let waypoint = data
                            .waypoint(*id)
                            .ok_or_else(|| Error::invalid(format!("unknown waypoint {id}")))?;
                        if waypoint.kind == "statue" {
                            return Err(Error::invalid(format!(
                                "waypoint {id} belongs to a Statue of Organa; undo it as a statue"
                            )));
                        }
                        Ok(waypoint.switch)
                    })
                    .collect::<Result<Vec<_>>>()?;
                self.write_world_bits("tb_switch", "BIT_FIELD", &switches, false)?
            }
            PlaceKind::Statue => {
                let mut bits = Vec::new();
                let mut switches = Vec::new();
                for id in ids {
                    let statue = data
                        .statue(*id)
                        .ok_or_else(|| Error::invalid(format!("unknown statue {id}")))?;
                    bits.push(statue.complete);
                    bits.extend(&statue.pieces);
                    if let Some(waypoint) = data.waypoint(statue.waypoint) {
                        switches.push(waypoint.switch);
                    }
                }
                let a = self.write_world_bits("tb_field_statue", "BIT_FIELD", &bits, false)?;
                let b = self.write_world_bits("tb_switch", "BIT_FIELD", &switches, false)?;
                a || b
            }
            PlaceKind::Dungeon => {
                if !self.table_exists("tb_active_dungeon")? {
                    return Err(Error::invalid("this save has no tb_active_dungeon table"));
                }
                let mut removed = false;
                for id in ids {
                    if data.dungeon(*id).is_none() {
                        return Err(Error::invalid(format!("unknown dungeon {id}")));
                    }
                    removed |= self.conn().execute(
                        "DELETE FROM tb_active_dungeon WHERE USER_DBID=? AND DUNGEON_GROUP_CID=?",
                        params![self.user_id, id],
                    )? > 0;
                }
                removed
            }
            PlaceKind::Chest => {
                if let Some(id) = ids.iter().find(|id| data.chest(**id).is_none()) {
                    return Err(Error::invalid(format!("unknown chest {id}")));
                }
                self.write_world_bits("tb_treasure_box", "OPENED_BIT_FIELD", ids, false)?
            }
        };
        transaction.commit()?;
        if changed {
            self.touch();
        }
        Ok(ids.len() as i64)
    }

    /// Every quest of the game's quest log, by category and ID, and where
    /// the save stands on each.
    pub fn quest_log(&self) -> Result<Vec<QuestEntry>> {
        let growth = Growth::shared();
        let data = WorldData::shared();
        let complete: HashSet<i64> = self
            .quest_ids("tb_quest_complete", "")?
            .into_iter()
            .collect();
        let held: HashMap<i64, (i64, i64)> = self
            .held_quests()?
            .into_iter()
            .map(|(id, step, count)| (id, (step, count)))
            .collect();
        let mut out = Vec::new();
        for (id, quest) in growth.quests() {
            // Unreleased quests have no name in the game's strings.
            if quest.name_en.is_empty() {
                continue;
            }
            let def = data.quests.get(&id.to_string());
            let (state, step, blocked) = if complete.contains(&id) {
                ("done", None, None)
            } else if let Some((step, count)) = held.get(&id) {
                let text = def
                    .and_then(|def| def.steps.get(&step.to_string()))
                    .cloned();
                (
                    "active",
                    Some(QuestStep {
                        id: *step,
                        count: *count,
                        text,
                    }),
                    self.completion_blocker(quest)?,
                )
            } else {
                ("open", None, None)
            };
            out.push(QuestEntry {
                id,
                category: quest.category.clone(),
                name_en: quest.name_en.clone(),
                name_fr: quest.name_fr.clone(),
                description: def.and_then(|def| def.description.clone()),
                state: state.to_string(),
                step,
                steps: def.map_or(0, |def| def.steps.len() as i64),
                rewards: self.quest_view(id, quest, blocked.clone()),
                blocked,
            });
        }
        out.sort_unstable_by_key(|entry| entry.id);
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_place_is_in_a_world_and_region_of_the_data() {
        let data = WorldData::shared();
        let worlds: HashSet<i64> = data.worlds.iter().map(|world| world.id).collect();
        let regions: HashSet<i64> = data.regions.iter().map(|region| region.id).collect();
        assert_eq!(worlds, HashSet::from([100, 200]));
        assert_eq!(data.regions.len(), 12);
        for waypoint in &data.waypoints {
            assert!(worlds.contains(&waypoint.world), "waypoint {}", waypoint.id);
            assert!(
                waypoint
                    .region
                    .is_none_or(|region| regions.contains(&region))
            );
        }
        for chest in &data.chests {
            assert!(worlds.contains(&chest.world), "chest {}", chest.id);
            assert!(
                data.chest_names.contains_key(&chest.name.to_string()),
                "chest {}",
                chest.id
            );
        }
        for statue in &data.statues {
            assert!(
                data.waypoints.iter().any(|w| w.id == statue.waypoint),
                "statue {}",
                statue.id
            );
        }
        let ids: HashSet<i64> = data.chests.iter().map(|chest| chest.id).collect();
        assert_eq!(ids.len(), data.chests.len(), "a chest is placed once");
    }

    #[test]
    fn orbis_has_a_map_that_covers_its_places() {
        let data = WorldData::shared();
        let map = data.maps.get(&100).expect("Orbis has a map");
        assert_eq!(
            *map,
            MapPlacement {
                x0: -140_990.0,
                y0: -198_850.0,
                size: 570_000.0
            }
        );
        // Every place of Orbis but seven chests is on the image; those lie
        // in the sea up to a tenth of the map west of it, and the World map
        // screen draws them past the image.
        let place = |x: f64, y: f64| ((x - map.x0) / map.size, (y - map.y0) / map.size);
        let inside = |(across, down): (f64, f64)| {
            (0.0..=1.0).contains(&across) && (0.0..=1.0).contains(&down)
        };
        let near = |(across, down): (f64, f64)| {
            (-0.12..=1.0).contains(&across) && (0.0..=1.0).contains(&down)
        };
        let orbis = |world: i64| world == 100;
        let points: Vec<(f64, f64)> = data
            .waypoints
            .iter()
            .filter(|w| orbis(w.world))
            .map(|w| place(w.x, w.y))
            .chain(
                data.dungeons
                    .iter()
                    .filter(|d| orbis(d.world))
                    .map(|d| place(d.x, d.y)),
            )
            .chain(
                data.chests
                    .iter()
                    .filter(|c| orbis(c.world))
                    .map(|c| place(c.x, c.y)),
            )
            .collect();
        assert!(points.iter().all(|point| near(*point)));
        assert_eq!(points.iter().filter(|point| !inside(**point)).count(), 7);
        let belos = data.maps.get(&200).expect("Belos has a map");
        assert_eq!(
            *belos,
            MapPlacement {
                x0: -593_730.0,
                y0: -524_310.0,
                size: 1_100_000.0
            }
        );
    }

    #[test]
    fn orbis_has_the_world_maps_names_and_belos_none() {
        let data = WorldData::shared();
        let count = |world: i64, kind: &str| {
            data.labels
                .iter()
                .filter(|label| label.world == world && label.kind == kind)
                .count()
        };
        assert_eq!(count(100, "region"), data.regions.len());
        assert_eq!(count(100, "area"), 38);
        assert_eq!(count(200, "region") + count(200, "area"), 0);
        let hill = data
            .labels
            .iter()
            .find(|label| label.name.en == "Hill of Journey")
            .expect("Hill of Journey");
        assert_eq!(hill.kind, "area");
    }

    /// The three quests in progress in the 2026-11-07 save, where the game's
    /// world map drew their marks (docs/exports/map-labels-quests): the main
    /// quest at the cathedral's door, as its target is indoors, and the two
    /// bond quests at Guard Bart and at a dungeon's entrance.
    #[test]
    fn quest_steps_mark_where_the_game_draws_them() {
        let data = WorldData::shared();
        let mark = |quest: &str, step: &str| data.quests[quest].marks[step];
        assert_eq!(mark("10018", "5"), (100, 49_623.0, 102_451.0, 2));
        assert_eq!(mark("20001", "1"), (100, 43_418.0, 127_411.0, 4));
        assert_eq!(mark("20402", "2"), (100, -11_547.0, 144_959.0, 4));
        // A bond quest taken from its giver shows a `!` until it is taken.
        assert_eq!(mark("20001", "0").3, 3);
    }

    #[test]
    fn waypoints_use_the_cookbook_switch_table_without_overlapping_recipes() {
        let data = WorldData::shared();
        // Recipes use switches 1001 and up (scripts/gen-catalog.mjs).
        for waypoint in &data.waypoints {
            assert!(
                waypoint.switch > 0 && waypoint.switch < 1001,
                "waypoint {}",
                waypoint.id
            );
        }
    }

    #[test]
    fn every_warp_point_gives_100_corps_exp() {
        let data = WorldData::shared();
        for waypoint in &data.waypoints {
            match waypoint.kind.as_str() {
                "waypoint" | "tower" => assert_eq!(
                    waypoint.reward,
                    vec![[1_000_201, 100]],
                    "waypoint {}",
                    waypoint.id
                ),
                _ => assert!(waypoint.reward.is_empty(), "waypoint {}", waypoint.id),
            }
        }
    }

    #[test]
    fn every_chest_has_loot_the_catalog_knows() {
        let data = WorldData::shared();
        let catalog = crate::catalog::Catalog::shared();
        for chest in &data.chests {
            let loot = chest.loot.expect("every placed chest has loot");
            let draws = data.loot.get(&loot.to_string()).expect("its table");
            assert!(!draws.is_empty(), "chest {}", chest.id);
            for draw in draws {
                for &[cid, min, max, weight] in &draw.entries {
                    assert!(
                        min > 0 && max >= min && weight >= 0,
                        "chest {} item {cid}",
                        chest.id
                    );
                    assert!(
                        !catalog.lookup(cid).name_en.is_empty(),
                        "chest {} item {cid}",
                        chest.id
                    );
                }
            }
        }
    }

    #[test]
    fn a_legendary_chest_rolls_its_fixed_draws_and_one_pick_per_draw() {
        use rand::SeedableRng;

        let data = WorldData::shared();
        // Chest 11001, a Legendary Chest: 1,000 corps EXP, 30,000 gold, one
        // of two fragments, one of three books, and three weighted extras.
        let draws = data.loot.get("1501900").expect("loot 1501900");
        for seed in 0..50 {
            let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
            let items = roll_loot(draws, &mut rng);
            assert_eq!(items.len(), 7, "seed {seed}: {items:?}");
            assert_eq!(items[0], (1_000_201, 1_000));
            assert_eq!(items[1], (1_000_001, 30_000));
            assert!([1_450_403, 1_000_501].contains(&items[2].0) && items[2].1 == 25);
            assert!([1_410_005, 1_410_105, 1_410_205].contains(&items[3].0) && items[3].1 == 5);
        }
    }
}
