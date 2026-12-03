//! Typed, game-oriented views over an open save, plus the mutations the UI
//! exposes. Every mutation marks the session dirty; nothing touches the
//! encrypted file until the user saves.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::catalog::{Catalog, EffectText, Item, SkillEffect, SkillSeed, TitleStat};
use crate::error::{Error, Result};
use crate::gamedata::{
    self, AwakenStep, CoreStats, EquipmentStats, GameData, HeroInput, HeroStats, IconRef, ItemCard,
    SetView, Text, TraitInfo, WornKarma, WornPiece,
};
use crate::growth::{self, Growth, REGION, SKILL_REGION};
use crate::save::SaveSession;

// Hero, karma and Mercenary Corps growth follows the game's own tables in
// `growth`. Each hero's and karma's breakthrough stage (`ASCEND`) caps its
// level, EXP and skills; the Mercenary Corps grade only unlocks stages.

const MAX_CHARACTER_HP: i64 = 22_229;
const MAX_ENCHANT: i64 = 15;
const MAX_EQUIP_EXP: i64 = 90_000;
/// Gold's balance in the reference save. Every other currency gets a safety
/// cap instead; Aether Crystals is premium currency and was zero everywhere.
const MAX_AMOUNT: i64 = 47_451_809;
const MAX_STACK: i64 = 61_525;
/// The highest cooked-dish count in the 100% save. A dish is not a material
/// stack, so it gets its own ceiling.
const MAX_DISH: i64 = 203;

// Safety caps, not claims about the game's limits. The reference save cannot
// bound the fields that are zero in every row, play time has no observed
// ceiling, and raw stat data has no known range.
const MAX_POINTS: i64 = 999_999_999;
const MAX_STAT: i64 = 2_147_483_647;
const MAX_CURRENCY_SAFETY: i64 = i32::MAX as i64;
const MAX_PLAY_TIME: i64 = i32::MAX as i64;
const MAX_TRANSCEND_TOTAL: i64 = 99;
const MAX_SOLDIER_GRADE: i64 = 99;

/// The only skill type values the game writes: regular slots 1–7 and 801.
const SKILL_TYPES: [i64; 8] = [1, 2, 3, 4, 5, 6, 7, 801];

const GOLD_CID: i64 = 1_000_001;

/// The most karma or equipment one request creates of a single item.
const MAX_CREATE: i64 = 99;

/// `tb_equip_mount`'s gear slots, named after `EquipmentData.PartsType`.
const GEAR_COLUMNS: [&str; 5] = ["ACC_HEAD", "ACC_CHEST", "ACC_LEG", "ACC_HAND", "ACC_FOOT"];

/// The `tb_equip_mount` column of a gear slot (HEAD … FOOT, in any case).
fn gear_column(part: &str) -> Option<&'static str> {
    GEAR_COLUMNS
        .into_iter()
        .find(|column| column["ACC_".len()..].eq_ignore_ascii_case(part))
}

/// A new save carries rows for the heroes who join during the story, with
/// this HP until they do. Snapshots of a new game show Castella and Aria at
/// 999999 until their quests, then at 461.
const UNJOINED_HP: i64 = 999_999;
/// The HP every hero row gets when the hero joins, in every snapshot.
const STARTING_HP: i64 = 461;
/// The upper 32 bits of an item instance ID the game mints: this prefix plus
/// a counter for items minted in the same second. The lower 32 bits are the
/// creation time in UTC seconds.
const ITEM_ID_PREFIX: i64 = 0x0105_8000;

fn currency_limit(cid: i64) -> i64 {
    if cid == GOLD_CID {
        MAX_AMOUNT
    } else {
        MAX_CURRENCY_SAFETY
    }
}

/// Item kinds where a large stack is ordinary inventory. Everything else —
/// quests, maps, achievement points and master souls — is progress data, and
/// Fill must not touch it.
fn fillable_kind(kind: &str) -> bool {
    matches!(
        kind,
        "COMMON" | "COOKING_INGREDIENT" | "GEM_SOCKET_MATERIAL" | "CHANGE_EQUIPMENT_SUB_STAT"
    ) || kind.ends_with("_EXP")
}

/// One open save, viewed through the catalog.
pub struct Game<'a> {
    session: &'a mut SaveSession,
    catalog: &'a Catalog,
    pub(crate) user_id: i64,
}

impl<'a> Game<'a> {
    pub fn new(session: &'a mut SaveSession, catalog: &'a Catalog) -> Self {
        let user_id = session.user_id();
        Self {
            session,
            catalog,
            user_id,
        }
    }

    pub(crate) fn conn(&self) -> &Connection {
        self.session.conn()
    }

    pub(crate) fn touch(&mut self) {
        self.session.touch();
    }

    /// Read the value a setter is about to replace. Limits are observations,
    /// not game rules, so a save that already exceeds one stays editable.
    fn current_i64(&self, sql: &str, params: impl rusqlite::Params) -> Result<Option<i64>> {
        Ok(self
            .conn()
            .query_row(sql, params, |row| row.get(0))
            .optional()?)
    }

    /// A hero's level, EXP and breakthrough stage, which together bound every
    /// growth edit on that hero.
    fn character_growth(&self, cid: i64) -> Result<(i64, i64, i64)> {
        self.conn()
            .query_row(
                "SELECT LEVEL, EXP, ASCEND FROM tb_character WHERE USER_DBID=? AND CHARACTER_CID=?",
                params![self.user_id, cid],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?
            .ok_or_else(|| Error::invalid("that character is not owned in this save"))
    }

    pub fn catalog(&self) -> &Catalog {
        self.catalog
    }

    // ---------------------------------------------------------------- overview

    pub fn overview(&self) -> Result<Overview> {
        let user = self.conn().query_row(
            "SELECT USER_DBID, REGION_CID, SECTION_UID, POS_X, POS_Y, POS_Z,
                    CUR_STAMINA, REWARD_MAX_STAMINA, TITLE_CID,
                    LAST_LOGIN_TIME, LAST_LOGOUT_TIME, CREATE_DATE
               FROM tb_user WHERE USER_DBID=?",
            params![self.user_id],
            |row| {
                Ok(OverviewUser {
                    account_id: row.get(0)?,
                    region_cid: row.get(1)?,
                    section_uid: row.get(2)?,
                    position: [
                        row.get::<_, f64>(3)?.round() as i64,
                        row.get::<_, f64>(4)?.round() as i64,
                        row.get::<_, f64>(5)?.round() as i64,
                    ],
                    stamina: row.get(6)?,
                    max_stamina: row.get(7)?,
                    title_cid: row.get(8)?,
                    last_login: row.get(9)?,
                    last_logout: row.get(10)?,
                    created_at: row.get(11)?,
                })
            },
        )?;

        let advent = self
            .conn()
            .query_row(
                "SELECT ADV_GRADE, ADV_LEVEL, ADV_EXP, NICK_NAME, PLAY_TIME
                   FROM tb_advent_status WHERE USER_DBID=?",
                params![self.user_id],
                |row| {
                    Ok(AdventStatus {
                        grade: row.get(0)?,
                        level: row.get(1)?,
                        exp: row.get(2)?,
                        name: row.get(3)?,
                        play_time: row.get(4)?,
                    })
                },
            )
            .optional()?
            .unwrap_or_default();

        let growth = Growth::shared();
        let rank = growth.grade(advent.grade);
        Ok(Overview {
            account_id: user.account_id,
            player_name: advent.name,
            adventure_grade: advent.grade,
            adventure_level: advent.level,
            adventure_exp: advent.exp,
            play_time: advent.play_time,
            region_cid: user.region_cid,
            section_uid: user.section_uid,
            stamina: user.stamina,
            max_stamina: user.max_stamina,
            title_cid: user.title_cid,
            created_at: user.created_at,
            last_login: user.last_login,
            last_logout: user.last_logout,
            position: user.position,
            counts: self.counts()?,
            currencies: self.currencies()?,
            max_ascend: self.max_ascend()?,
            adventure_rank_en: rank.map_or_else(String::new, |row| row.name_en.clone()),
            adventure_rank_fr: rank.map_or_else(String::new, |row| row.name_fr.clone()),
            promotions_completed: self.promotions_completed()?,
            story: self.story(advent.grade)?,
            promotions_total: growth.promotion_quests(REGION).len() as i64,
            adventure_limits: corps_limits(advent.level, advent.exp),
        })
    }

    fn counts(&self) -> Result<Counts> {
        let count = |sql: &str| -> Result<i64> {
            Ok(self
                .conn()
                .query_row(sql, params![self.user_id], |row| row.get(0))?)
        };
        let title_bits = self.bitmask_map("tb_title")?;
        let switch_bits = self.bitmask_map("tb_switch")?;
        let titles_unlocked = self
            .catalog
            .titles()
            .iter()
            .filter(|title| bit_is_set(&title_bits, title.id / 64, title.id % 64))
            .count() as i64;
        let recipes_known = self
            .catalog
            .recipes()
            .iter()
            .filter(|recipe| bit_is_set(&switch_bits, recipe.key / 64, recipe.key % 64))
            .count() as i64;
        let quests_completed = if self.table_exists("tb_quest_complete")? {
            count("SELECT count(*) FROM tb_quest_complete WHERE USER_DBID=?")?
        } else {
            count("SELECT count(*) FROM tb_completed_quest WHERE USER_DBID=?")?
        };
        Ok(Counts {
            characters: count("SELECT count(*) FROM tb_character WHERE USER_DBID=?")?,
            currencies: count("SELECT count(*) FROM tb_currency WHERE USER_DBID=?")?,
            stackables: count("SELECT count(*) FROM tb_stackable_item WHERE USER_DBID=?")?,
            equipment: count(
                "SELECT count(*) FROM tb_equipment WHERE USER_DBID=? AND DELETED_DATE=0",
            )?,
            gems: count("SELECT count(*) FROM tb_gem WHERE USER_DBID=? AND DELETED_DATE=0")?,
            karma: count("SELECT count(*) FROM tb_karma WHERE USER_DBID=? AND DELETED_DATE=0")?,
            costumes: count("SELECT count(*) FROM tb_costume WHERE USER_DBID=?")?,
            mounts: count("SELECT count(*) FROM tb_vehicle WHERE USER_DBID=?")?,
            titles_unlocked,
            titles_total: self.catalog.titles().len() as i64,
            recipes_known,
            recipes_total: self.catalog.recipes().len() as i64,
            quests_completed,
        })
    }

    pub fn set_player_name(&mut self, name: &str) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 32 {
            return Err(Error::invalid("player name must be 1–32 characters"));
        }
        self.conn().execute(
            "INSERT INTO tb_advent_status (USER_DBID, NICK_NAME) VALUES (?,?)
             ON CONFLICT(USER_DBID) DO UPDATE SET NICK_NAME=excluded.NICK_NAME",
            params![self.user_id, name],
        )?;
        self.touch();
        Ok(())
    }

    /// The highest breakthrough stage the save's Mercenary Corps grade unlocks,
    /// which is also every hero's and karma's ascension cap.
    pub fn max_ascend(&self) -> Result<i64> {
        Ok(Growth::shared().max_character_stage(self.adventure_grade()?, REGION))
    }

    /// Quest IDs from one quest table, or none when the save lacks it.
    pub(crate) fn quest_ids(&self, table: &str, extra: &str) -> Result<Vec<i64>> {
        let exists: i64 = self.conn().query_row(
            "SELECT count(*) FROM sqlite_master WHERE type='table' AND name=?",
            [table],
            |row| row.get(0),
        )?;
        if exists == 0 {
            return Ok(Vec::new());
        }
        let mut statement = self.conn().prepare(&format!(
            "SELECT QUEST_CID FROM {table} WHERE USER_DBID=? {extra}"
        ))?;
        let rows = statement.query_map(params![self.user_id], |row| row.get(0))?;
        Ok(rows.collect::<std::result::Result<Vec<i64>, _>>()?)
    }

    /// Where the save is in the main story, and what the next promotion
    /// exam waits for.
    fn story(&self, grade: i64) -> Result<Story> {
        let growth = Growth::shared();
        let complete: HashSet<i64> = self
            .quest_ids("tb_quest_complete", "")?
            .into_iter()
            .collect();
        let held: HashSet<i64> = self.quest_ids("tb_quest_hold", "")?.into_iter().collect();
        let quests = growth.main_quests();
        let done = |id: i64| complete.contains(&id);
        let completed = quests.iter().filter(|quest| done(quest.id)).count() as i64;
        // The quest in progress, or else the first one not done yet.
        let current = quests
            .iter()
            .find(|quest| held.contains(&quest.id))
            .or_else(|| quests.iter().find(|quest| !done(quest.id)))
            .cloned();
        let next_promotion = growth
            .grade(grade + 1)
            .filter(|next| next.grade <= growth.region(REGION).max_advent_grade)
            .and_then(|next| {
                let quest = growth.main_quest(next.requires_main_quest?)?.clone();
                Some(NextPromotion {
                    grade: next.grade,
                    rank_en: next.name_en.clone(),
                    rank_fr: next.name_fr.clone(),
                    story_done: done(quest.id),
                    requires: quest,
                })
            });
        Ok(Story {
            completed,
            total: quests.len() as i64,
            current,
            next_promotion,
        })
    }

    /// How many of the region's promotion quests the save records as done.
    fn promotions_completed(&self) -> Result<i64> {
        let quests = Growth::shared().promotion_quests(REGION);
        let exists: i64 = self.conn().query_row(
            "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='tb_quest_complete'",
            [],
            |row| row.get(0),
        )?;
        if exists == 0 || quests.is_empty() {
            return Ok(0);
        }
        let list = quests
            .iter()
            .map(i64::to_string)
            .collect::<Vec<_>>()
            .join(",");
        Ok(self.conn().query_row(
            &format!(
                "SELECT count(*) FROM tb_quest_complete WHERE USER_DBID=? AND QUEST_CID IN ({list})"
            ),
            params![self.user_id],
            |row| row.get(0),
        )?)
    }

    fn adventure_grade(&self) -> Result<i64> {
        Ok(self
            .conn()
            .query_row(
                "SELECT ADV_GRADE FROM tb_advent_status WHERE USER_DBID=?",
                params![self.user_id],
                |row| row.get(0),
            )
            .optional()?
            .unwrap_or(0))
    }

    pub fn set_adventure(&mut self, field: &str, value: i64) -> Result<()> {
        if self.write_adventure_field(field, value)? {
            self.touch();
        }
        Ok(())
    }

    /// Update several Mercenary Corps fields in one transaction and one undo step.
    pub fn set_adventure_batch(&mut self, entries: &[(String, i64)]) -> Result<()> {
        if entries.is_empty() {
            return Ok(());
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut changed = false;
        for (field, value) in entries {
            changed |= self.write_adventure_field(field, *value)?;
        }
        transaction.commit()?;
        if changed {
            self.touch();
        }
        Ok(())
    }

    fn write_adventure_field(&self, field: &str, value: i64) -> Result<bool> {
        let (column, configured_max) = match field {
            // The grade follows the promotion quests recorded in
            // tb_quest_complete. Lowering it would contradict them, the
            // difficulty columns and any hero ascended past the new limit,
            // and nothing shows the game would promote again.
            "grade" => {
                return Err(Error::invalid(
                    "the Mercenary Corps grade follows quest progress and is read-only",
                ));
            }
            "level" | "exp" => return self.write_corps_growth(field, value),
            "playTime" => ("PLAY_TIME", MAX_PLAY_TIME),
            _ => return Err(Error::invalid(format!("unknown adventure field {field:?}"))),
        };
        let current = self
            .current_i64(
                &format!("SELECT {column} FROM tb_advent_status WHERE USER_DBID=?"),
                params![self.user_id],
            )?
            .ok_or_else(|| Error::invalid("this save has no tb_advent_status row"))?;
        let max = configured_max.max(current);
        if !(0..=max).contains(&value) {
            return Err(Error::invalid(format!(
                "{field} must be between 0 and {max}"
            )));
        }
        if value == current {
            return Ok(false);
        }
        let changed = self.conn().execute(
            &format!("UPDATE tb_advent_status SET {column}=? WHERE USER_DBID=?"),
            params![value, self.user_id],
        )?;
        if changed != 1 {
            return Err(Error::invalid("this save has no tb_advent_status row"));
        }
        Ok(true)
    }

    pub(crate) fn corps_status(&self) -> Result<(i64, i64)> {
        Ok(self
            .conn()
            .query_row(
                "SELECT ADV_LEVEL, ADV_EXP FROM tb_advent_status WHERE USER_DBID=?",
                params![self.user_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .unwrap_or((1, 0)))
    }

    /// Corps level and EXP move together, like a hero's: setting the level
    /// writes the EXP that starts it, and EXP stays inside the level.
    fn write_corps_growth(&self, field: &str, value: i64) -> Result<bool> {
        let (level, exp) = self.corps_status()?;
        let limits = corps_limits(level, exp);
        if field == "level" {
            let max = limits.level.max(level);
            if !(1..=max).contains(&value) {
                return Err(Error::invalid(format!("level must be between 1 and {max}")));
            }
            if value == level {
                return Ok(false);
            }
            let start = growth::start_exp(Growth::shared().advent_exp(), value).unwrap_or(exp);
            let changed = self.conn().execute(
                "UPDATE tb_advent_status SET ADV_LEVEL=?, ADV_EXP=? WHERE USER_DBID=?",
                params![value, start, self.user_id],
            )?;
            if changed != 1 {
                return Err(Error::invalid("this save has no tb_advent_status row"));
            }
            return Ok(true);
        }
        if !(limits.exp_min..=limits.exp).contains(&value) {
            return Err(Error::invalid(format!(
                "EXP at corps level {level} must be between {} and {}",
                limits.exp_min, limits.exp
            )));
        }
        if value == exp {
            return Ok(false);
        }
        let changed = self.conn().execute(
            "UPDATE tb_advent_status SET ADV_EXP=? WHERE USER_DBID=?",
            params![value, self.user_id],
        )?;
        if changed != 1 {
            return Err(Error::invalid("this save has no tb_advent_status row"));
        }
        Ok(true)
    }

    // ------------------------------------------------------------------ quests

    /// The rewards of every quest the save records as complete. A save edited
    /// forward by another tool marks earlier quests complete without handing
    /// out what they give, so the user can grant the ones they missed.
    pub fn quest_rewards(&self) -> Result<Vec<QuestRewards>> {
        let growth = Growth::shared();
        let mut done = self.quest_ids("tb_quest_complete", "")?;
        done.sort_unstable();
        Ok(done
            .into_iter()
            .filter_map(|id| {
                let quest = growth.quest(id)?;
                (quest.gold > 0 || quest.adv_exp > 0 || !quest.items.is_empty())
                    .then(|| self.quest_view(id, quest, None))
            })
            .collect())
    }

    /// The quests the save has in progress, with what completing each one
    /// would hand out and anything that stops the editor completing it.
    pub fn quests_in_progress(&self) -> Result<Vec<QuestRewards>> {
        let growth = Growth::shared();
        let mut held = self.quest_ids("tb_quest_hold", "")?;
        held.sort_unstable();
        let mut out = Vec::new();
        for id in held {
            let Some(quest) = growth.quest(id) else {
                continue;
            };
            let blocked = self.completion_blocker(quest)?;
            out.push(self.quest_view(id, quest, blocked));
        }
        Ok(out)
    }

    pub(crate) fn quest_view(
        &self,
        id: i64,
        quest: &growth::Quest,
        blocked: Option<String>,
    ) -> QuestRewards {
        QuestRewards {
            quest_id: id,
            category: quest.category.clone(),
            name_en: quest.name_en.clone(),
            name_fr: quest.name_fr.clone(),
            gold: quest.gold,
            adv_exp: quest.adv_exp,
            items: quest
                .items
                .iter()
                .map(|(cid, count)| {
                    let item = self.catalog.lookup(*cid);
                    RewardItem {
                        route: reward_route(&item),
                        item,
                        count: *count,
                    }
                })
                .collect(),
            blocked,
        }
    }

    /// Why the editor cannot complete a quest, if it cannot.
    pub(crate) fn completion_blocker(&self, quest: &growth::Quest) -> Result<Option<String>> {
        if quest.save_category.is_none() {
            return Ok(Some(format!(
                "the editor does not know how saves record {} quests",
                quest.category.to_lowercase()
            )));
        }
        for (action, value) in &quest.actions {
            if action == "TEAMSETTING_CHARACTER" && Growth::shared().hero(*value).is_none() {
                return Ok(Some(format!(
                    "hero {value} joins the team in this quest, and the game data does not list them; play it in game"
                )));
            }
        }
        Ok(None)
    }

    /// Adds the gold, stackable items, mounts and titles of the chosen
    /// completed quests. Equipment, dishes, heroes and corps EXP need writes
    /// the editor does not make, so they are reported back instead.
    pub fn grant_quest_rewards(&mut self, quest_ids: &[i64]) -> Result<RewardGrant> {
        let available = self.quest_rewards()?;
        let mut chosen: Vec<i64> = Vec::new();
        for id in quest_ids {
            if !available.iter().any(|reward| reward.quest_id == *id) {
                return Err(Error::invalid(format!(
                    "quest {id} is not complete in this save or gives no reward"
                )));
            }
            if !chosen.contains(id) {
                chosen.push(*id);
            }
        }
        let growth = Growth::shared();
        let mut grant = RewardGrant::default();
        let transaction = self.conn().unchecked_transaction()?;
        for id in chosen {
            let quest = growth.quest(id).expect("listed quests exist");
            self.add_reward(quest.gold, &quest.items, &mut grant)?;
            grant.adv_exp_not_granted += quest.adv_exp;
        }
        transaction.commit()?;
        if !grant.granted.is_empty() {
            self.touch();
        }
        Ok(grant)
    }

    /// Completes a quest in progress the way the game does: records it as
    /// complete, applies its lasting side effects, hands out its rewards
    /// (corps EXP and level-up rewards included), promotes the corps for a
    /// promotion exam, and starts the quests that were waiting for it.
    pub fn complete_quest(&mut self, id: i64) -> Result<QuestCompletion> {
        self.complete_quest_with(id, true)
    }

    /// Completes a quest in progress, handing out its rewards (gold, items,
    /// corps EXP and a promotion's items) only when `grant` is set. Its
    /// lasting side effects, a promotion's grade and the quests waiting for
    /// it apply either way.
    pub fn complete_quest_with(&mut self, id: i64, grant: bool) -> Result<QuestCompletion> {
        let growth = Growth::shared();
        let quest = growth
            .quest(id)
            .ok_or_else(|| Error::invalid(format!("quest {id} is not in the game data")))?;
        if !self.quest_ids("tb_quest_hold", "")?.contains(&id) {
            return Err(Error::invalid(
                "only a quest in progress can be completed; play up to it first",
            ));
        }
        if let Some(reason) = self.completion_blocker(quest)? {
            return Err(Error::invalid(reason));
        }
        let category = quest.save_category.expect("checked by completion_blocker");
        let mut completion = QuestCompletion::default();

        let transaction = self.conn().unchecked_transaction()?;
        self.record_complete(id, category)?;
        for (action, value) in &quest.actions {
            match action.as_str() {
                "TUTORIAL_DLG_COMPLITE" => {
                    let tutorial = growth
                        .quest(*value)
                        .and_then(|tutorial| tutorial.save_category)
                        .unwrap_or(12);
                    if !self.quest_ids("tb_quest_complete", "")?.contains(value) {
                        self.record_complete(*value, tutorial)?;
                    }
                }
                "TEAMSETTING_CHARACTER" => {
                    if self.join_hero(*value)? {
                        completion
                            .joined
                            .push(self.catalog.lookup_hint(*value, "character"));
                    }
                    self.place_in_first_team(*value)?;
                }
                "DELETE_ITEM" => {
                    self.conn().execute(
                        "DELETE FROM tb_stackable_item WHERE USER_DBID=? AND ITEM_CID=?",
                        params![self.user_id, value],
                    )?;
                }
                _ => {}
            }
        }
        if grant {
            self.add_reward(quest.gold, &quest.items, &mut completion.grant)?;
            completion.levels_gained = self.add_corps_exp(quest.adv_exp)?;
        }
        if quest.category == "ADVENT_GRADE" {
            completion.new_grade = self.promote(id, grant, &mut completion.grant)?;
        }
        completion.started = self.start_waiting_quests(id)?;
        transaction.commit()?;
        self.touch();
        Ok(completion)
    }

    /// Writes the complete record and drops the quest from the ones in
    /// progress. The game leaves `tb_completed_quest` alone when it completes
    /// a quest, so the editor does too.
    fn record_complete(&self, id: i64, category: i64) -> Result<()> {
        self.conn().execute(
            "INSERT OR IGNORE INTO tb_quest_complete (USER_DBID, QUEST_CID, CATEGORY) VALUES (?,?,?)",
            params![self.user_id, id, category],
        )?;
        if self.table_exists("tb_quest_hold")? {
            self.conn().execute(
                "DELETE FROM tb_quest_hold WHERE USER_DBID=? AND QUEST_CID=?",
                params![self.user_id, id],
            )?;
        }
        Ok(())
    }

    /// Adds corps EXP and levels the corps up through every threshold it
    /// crosses. Level rewards are not handed out: the player claims them on
    /// the Mercenary Corps screen, and `tb_reward_step` records the last level
    /// claimed. Returns the levels gained.
    fn add_corps_exp(&self, exp: i64) -> Result<i64> {
        if exp <= 0 {
            return Ok(0);
        }
        let growth = Growth::shared();
        let (start_level, current) = self.corps_status()?;
        let total = current.saturating_add(exp);
        let cap = growth.region(REGION).max_advent_level;
        let mut level = start_level;
        while level < cap
            && growth::start_exp(growth.advent_exp(), level + 1).is_some_and(|next| total >= next)
        {
            level += 1;
        }
        // At the cap the game refunds EXP past the level's start, without
        // lowering a modded save that already held more.
        let stored = if level >= cap {
            growth::start_exp(growth.advent_exp(), level)
                .map_or(total, |start| total.min(start.max(current)))
        } else {
            total
        };
        self.conn().execute(
            "UPDATE tb_advent_status SET ADV_LEVEL=?, ADV_EXP=? WHERE USER_DBID=?",
            params![level, stored, self.user_id],
        )?;
        Ok(level - start_level)
    }

    /// Raises the grade for a completed promotion exam and hands out its title
    /// and items. The adventure difficulty follows the grade when it was at
    /// the old grade, as it is in every save seen so far.
    fn promote(
        &self,
        quest_id: i64,
        hand_out: bool,
        grant: &mut RewardGrant,
    ) -> Result<Option<i64>> {
        let growth = Growth::shared();
        let Some(grade) = (1..=growth.region(REGION).max_advent_grade)
            .filter_map(|grade| growth.grade(grade))
            .find(|row| row.promotion_quest == Some(quest_id))
        else {
            return Ok(None);
        };
        let current = self.adventure_grade()?;
        if grade.grade <= current {
            return Ok(None);
        }
        self.conn().execute(
            "UPDATE tb_advent_status SET ADV_GRADE=? WHERE USER_DBID=?",
            params![grade.grade, self.user_id],
        )?;
        for column in ["CUR_ADV_DIFFICULTY", "ORIGIN_ADV_DIFFICULTY"] {
            if self.column_exists("tb_advent_status", column)? {
                self.conn().execute(
                    &format!(
                        "UPDATE tb_advent_status SET {column}=? WHERE USER_DBID=? AND {column}=?"
                    ),
                    params![grade.grade, self.user_id, current],
                )?;
            }
        }
        if hand_out {
            self.add_reward(0, &grade.items, grant)?;
        }
        Ok(Some(grade.grade))
    }

    /// Starts every quest the game would start by itself now that `done` is
    /// complete: auto-accepted quests whose prerequisites are all complete and
    /// whose corps level is reached.
    fn start_waiting_quests(&self, done: i64) -> Result<Vec<QuestRef>> {
        if !self.table_exists("tb_quest_hold")? {
            return Ok(Vec::new());
        }
        let growth = Growth::shared();
        let complete: HashSet<i64> = self
            .quest_ids("tb_quest_complete", "")?
            .into_iter()
            .collect();
        let held: HashSet<i64> = self.quest_ids("tb_quest_hold", "")?.into_iter().collect();
        let (level, _) = self.corps_status()?;
        let mut started = Vec::new();
        let mut waiting: Vec<(i64, &growth::Quest)> = growth
            .quests()
            .filter(|(id, quest)| {
                quest.auto_accept
                    && quest.save_category.is_some()
                    && quest.requires.contains(&done)
                    && quest
                        .requires
                        .iter()
                        .all(|required| complete.contains(required))
                    && quest.adv_level.is_none_or(|needed| level >= needed)
                    && !complete.contains(id)
                    && !held.contains(id)
            })
            .collect();
        waiting.sort_unstable_by_key(|(id, _)| *id);
        for (id, quest) in waiting {
            let Some(step) = quest.first_step else {
                continue;
            };
            self.conn().execute(
                "INSERT INTO tb_quest_hold (USER_DBID, QUEST_CID, USE_TRACKING, STEP_ID, CNT, FAILED_CNT)
                 VALUES (?,?,0,?,0,0)",
                params![self.user_id, id, step],
            )?;
            started.push(QuestRef {
                quest_id: id,
                name_en: quest.name_en.clone(),
                name_fr: quest.name_fr.clone(),
            });
        }
        Ok(started)
    }

    /// Hands out gold and reward items. Currency, stackable items, mounts,
    /// titles, heroes, dishes and equipment are written; anything else is
    /// listed in `grant.not_granted`.
    pub(crate) fn add_reward(
        &self,
        gold: i64,
        items: &[(i64, i64)],
        grant: &mut RewardGrant,
    ) -> Result<()> {
        if gold > 0 {
            self.add_currency(GOLD_CID, gold, grant)?;
        }
        for (cid, count) in items {
            let item = self.catalog.lookup(*cid);
            match reward_route(&item) {
                RewardRoute::Currency => self.add_currency(*cid, *count, grant)?,
                RewardRoute::Stack => {
                    if *count <= 0 {
                        continue;
                    }
                    let current: i64 = self
                        .current_i64(
                            "SELECT STACK_CNT FROM tb_stackable_item WHERE USER_DBID=? AND ITEM_CID=?",
                            params![self.user_id, cid],
                        )?
                        .unwrap_or(0);
                    let max = MAX_STACK.max(current);
                    let total = current.saturating_add(*count).min(max);
                    let added = total - current;
                    if added > 0 {
                        self.conn().execute(
                            "INSERT INTO tb_stackable_item (USER_DBID, ITEM_CID, STACK_CNT) VALUES (?,?,?)
                             ON CONFLICT(USER_DBID, ITEM_CID) DO UPDATE SET STACK_CNT=excluded.STACK_CNT",
                            params![self.user_id, cid, total],
                        )?;
                        note(&mut grant.granted, item, added);
                    }
                }
                RewardRoute::Mount => {
                    let owned: i64 = self.conn().query_row(
                        "SELECT count(*) FROM tb_vehicle WHERE USER_DBID=? AND VEHICLE_CID=?",
                        params![self.user_id, cid],
                        |row| row.get(0),
                    )?;
                    if owned == 0 {
                        let next = self.mint_id("tb_vehicle", "VEHICLE_DBID")?;
                        self.conn().execute(
                            "INSERT INTO tb_vehicle (VEHICLE_DBID, USER_DBID, VEHICLE_CID, CREATED_DATE)
                             VALUES (?,?,?,CAST(strftime('%s','now','localtime') AS INTEGER))",
                            params![next, self.user_id, cid],
                        )?;
                        note(&mut grant.granted, item, 1);
                    }
                }
                RewardRoute::Title => {
                    let category = cid / 64;
                    let bit = 1i64 << (cid % 64);
                    self.conn().execute(
                        "INSERT INTO tb_title (USER_DBID, CATEGORY, BIT_FIELD, FAV_BIT_FIELD)
                         VALUES (?,?,?,0)
                         ON CONFLICT(USER_DBID, CATEGORY) DO UPDATE SET BIT_FIELD=BIT_FIELD | excluded.BIT_FIELD",
                        params![self.user_id, category, bit],
                    )?;
                    note(&mut grant.granted, item, 1);
                }
                RewardRoute::Hero => {
                    let hero = Growth::shared()
                        .hero_for_item(*cid)
                        .expect("routed by hero_for_item");
                    if self.join_hero(hero)? {
                        note(&mut grant.granted, item, 1);
                    } else {
                        // What the game does with a duplicate hero item is not
                        // known yet, so the editor gives nothing for it.
                        note(&mut grant.not_granted, item, *count);
                    }
                }
                RewardRoute::Dish => {
                    let added = self.add_dish(*cid, *count)?;
                    if added > 0 {
                        note(&mut grant.granted, item, added);
                    }
                }
                RewardRoute::Equipment => {
                    for _ in 0..*count {
                        self.add_equipment(*cid)?;
                    }
                    note(&mut grant.granted, item, *count);
                }
                RewardRoute::CorpsExp => {
                    self.add_corps_exp(*count)?;
                    note(&mut grant.granted, item, *count);
                }
                RewardRoute::Karma => {
                    for _ in 0..*count {
                        self.add_karma(*cid)?;
                    }
                    note(&mut grant.granted, item, *count);
                }
                RewardRoute::Costume => {
                    if self.add_costume(*cid)? {
                        note(&mut grant.granted, item, 1);
                    } else {
                        // The game keeps one row per costume.
                        note(&mut grant.not_granted, item, *count);
                    }
                }
                RewardRoute::None => note(&mut grant.not_granted, item, *count),
            }
        }
        Ok(())
    }

    /// Creates a karma the way the game does: a game-style instance ID, EXP,
    /// breakthrough and transcendence at zero, and the karma's bit in the
    /// karma collection (`tb_karma_collection_switch`, the CID as the bit),
    /// which the game sets on a karma's first appearance.
    fn add_karma(&self, cid: i64) -> Result<i64> {
        let dbid = self.mint_item_id("tb_karma")?;
        self.conn().execute(
            "INSERT INTO tb_karma
                (ITEM_DBID, USER_DBID, ITEM_CID, IS_LOCK, EXP, ASCEND, TRANSCEND, CREATED_DATE, DELETED_DATE)
             VALUES (?,?,?,0,0,0,0,CAST(strftime('%s','now','localtime') AS INTEGER),0)",
            params![dbid, self.user_id, cid],
        )?;
        if self.table_exists("tb_karma_collection_switch")? {
            self.conn().execute(
                "INSERT INTO tb_karma_collection_switch (USER_DBID, CATEGORY, BIT_FIELD) VALUES (?,?,?)
                 ON CONFLICT(USER_DBID, CATEGORY) DO UPDATE SET BIT_FIELD=BIT_FIELD | excluded.BIT_FIELD",
                params![self.user_id, cid / 64, 1i64 << (cid % 64)],
            )?;
        }
        Ok(dbid)
    }

    /// Creates a piece of equipment the way the game does: a game-style
    /// instance ID, enchant and EXP at zero, and one row ID rolled by weight
    /// from each of the item's stat groups. Sub stats do not repeat a stat,
    /// as in every piece the game has been seen to create.
    fn add_equipment(&self, cid: i64) -> Result<i64> {
        let stats = Growth::shared()
            .equipment(cid)
            .ok_or_else(|| Error::invalid(format!("{cid} is not equipment the game creates")))?;
        let mut rng = rand::thread_rng();
        let main = roll_stat(&mut rng, Growth::shared().stat_choices(stats.main), &[]).ok_or_else(
            || Error::invalid(format!("equipment {cid} has an empty main-stat group")),
        )?;
        let mut subs = [0i64; 5];
        let mut taken: Vec<&str> = Vec::new();
        for (slot, group) in stats.subs.iter().enumerate().take(5) {
            let choices = Growth::shared().stat_choices(*group);
            let choice = roll_stat(&mut rng, choices, &taken)
                .or_else(|| roll_stat(&mut rng, choices, &[]))
                .ok_or_else(|| {
                    Error::invalid(format!("equipment {cid} has an empty sub-stat group"))
                })?;
            subs[slot] = choice.0;
            taken.push(&choice.2);
        }
        let dbid = self.mint_item_id("tb_equipment")?;
        self.conn().execute(
            "INSERT INTO tb_equipment
                (ITEM_DBID, USER_DBID, ITEM_CID, ENCHANT_LEVEL, EXP, IS_LOCK, GEM_DBID, MAIN_STAT_CID,
                 SUB_STAT_CID1, SUB_STAT_CID2, SUB_STAT_CID3, SUB_STAT_CID4, SUB_STAT_CID5,
                 CREATED_DATE, DELETED_DATE)
             VALUES (?,?,?,0,0,0,0,?,?,?,?,?,?,CAST(strftime('%s','now','localtime') AS INTEGER),0)",
            params![
                dbid,
                self.user_id,
                cid,
                main.0,
                subs[0],
                subs[1],
                subs[2],
                subs[3],
                subs[4]
            ],
        )?;
        Ok(dbid)
    }

    /// Adds to a dish's stack, or starts one with a game-style instance ID.
    /// The game keeps one live row per dish. Returns the amount actually added.
    fn add_dish(&self, cid: i64, count: i64) -> Result<i64> {
        if count <= 0 {
            return Ok(0);
        }
        let existing: Option<(i64, i64)> = self
            .conn()
            .query_row(
                "SELECT ITEM_DBID, STACK_CNT FROM tb_cook_item
                  WHERE USER_DBID=? AND ITEM_CID=? AND COALESCE(DELETED_DATE, 0)=0
                  ORDER BY ITEM_DBID LIMIT 1",
                params![self.user_id, cid],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        if let Some((dbid, current)) = existing {
            let max = MAX_DISH.max(current);
            let total = current.saturating_add(count).min(max);
            let added = total - current;
            if added > 0 {
                self.conn().execute(
                    "UPDATE tb_cook_item SET STACK_CNT=? WHERE USER_DBID=? AND ITEM_DBID=?",
                    params![total, self.user_id, dbid],
                )?;
            }
            return Ok(added);
        }
        let added = count.min(MAX_DISH);
        let dbid = self.mint_item_id("tb_cook_item")?;
        self.conn().execute(
            "INSERT INTO tb_cook_item
                (USER_DBID, ITEM_DBID, ITEM_CID, SPECIAL_BUFF_CID1, SPECIAL_BUFF_CID2, STACK_CNT,
                 CREATED_DATE, DELETED_DATE)
             VALUES (?,?,?,0,0,?,CAST(strftime('%s','now','localtime') AS INTEGER),0)",
            params![self.user_id, dbid, cid, added],
        )?;
        Ok(added)
    }

    /// Mints an item instance ID the way the game does: the prefix and a
    /// same-second counter above the creation time in UTC seconds.
    fn mint_item_id(&self, table: &str) -> Result<i64> {
        let now: i64 =
            self.conn()
                .query_row("SELECT CAST(strftime('%s','now') AS INTEGER)", [], |row| {
                    row.get(0)
                })?;
        let low = now & 0xFFFF_FFFF;
        let min_id = (ITEM_ID_PREFIX << 32) | low;
        let max_id = ((ITEM_ID_PREFIX + 0x1000) << 32) | low;
        let highest: Option<i64> = self.conn().query_row(
            &format!(
                "SELECT MAX(ITEM_DBID) FROM {table}
                      WHERE ITEM_DBID >= ? AND ITEM_DBID < ? AND (ITEM_DBID & 4294967295) = ?"
            ),
            params![min_id, max_id, low],
            |row| row.get(0),
        )?;
        let counter = match highest {
            None => 0,
            Some(id) => (id >> 32) - ITEM_ID_PREFIX + 1,
        };
        if counter >= 0x1000 {
            return Err(Error::invalid("could not allocate a free item id"));
        }
        Ok(((ITEM_ID_PREFIX + counter) << 32) | low)
    }

    fn add_currency(&self, cid: i64, add: i64, grant: &mut RewardGrant) -> Result<()> {
        if add <= 0 {
            return Ok(());
        }
        let current = self
            .current_i64(
                "SELECT AMOUNT FROM tb_currency WHERE USER_DBID=? AND ITEM_CID=?",
                params![self.user_id, cid],
            )?
            .unwrap_or(0);
        let max = currency_limit(cid).max(current);
        let total = current.saturating_add(add).min(max);
        let added = total - current;
        if added > 0 {
            self.conn().execute(
                "INSERT INTO tb_currency (USER_DBID, ITEM_CID, AMOUNT) VALUES (?,?,?)
                 ON CONFLICT(USER_DBID, ITEM_CID) DO UPDATE SET AMOUNT=excluded.AMOUNT",
                params![self.user_id, cid, total],
            )?;
            note(
                &mut grant.granted,
                self.catalog.lookup_hint(cid, "currency"),
                added,
            );
        }
        Ok(())
    }

    pub(crate) fn table_exists(&self, table: &str) -> Result<bool> {
        let count: i64 = self.conn().query_row(
            "SELECT count(*) FROM sqlite_master WHERE type='table' AND name=?",
            [table],
            |row| row.get(0),
        )?;
        Ok(count > 0)
    }

    fn column_exists(&self, table: &str, column: &str) -> Result<bool> {
        let count: i64 = self.conn().query_row(
            "SELECT count(*) FROM pragma_table_info(?) WHERE name=?",
            [table, column],
            |row| row.get(0),
        )?;
        Ok(count > 0)
    }

    // --------------------------------------------------------------- currency

    pub fn currencies(&self) -> Result<Vec<Currency>> {
        let mut statement = self.conn().prepare(
            "SELECT ITEM_CID, AMOUNT FROM tb_currency WHERE USER_DBID=? ORDER BY ITEM_CID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (cid, amount) = row?;
            out.push(Currency {
                item: self.catalog.lookup_hint(cid, "currency"),
                amount,
            });
        }
        Ok(out)
    }

    pub fn set_currency(&mut self, cid: i64, amount: i64) -> Result<()> {
        if self.write_currency(cid, amount)? {
            self.touch();
        }
        Ok(())
    }

    /// Set several currency balances in one transaction and one undo step.
    pub fn set_currencies_batch(&mut self, entries: &[(i64, i64)]) -> Result<()> {
        if entries.is_empty() {
            return Ok(());
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut changed = false;
        for &(cid, amount) in entries {
            changed |= self.write_currency(cid, amount)?;
        }
        transaction.commit()?;
        if changed {
            self.touch();
        }
        Ok(())
    }

    fn write_currency(&self, cid: i64, amount: i64) -> Result<bool> {
        let current = self
            .current_i64(
                "SELECT AMOUNT FROM tb_currency WHERE USER_DBID=? AND ITEM_CID=?",
                params![self.user_id, cid],
            )?
            .ok_or_else(|| Error::invalid(format!("currency {cid} is not present in this save")))?;
        let max = currency_limit(cid).max(current);
        if !(0..=max).contains(&amount) {
            return Err(Error::invalid(format!(
                "currency must be between 0 and {max}"
            )));
        }
        if amount == current {
            return Ok(false);
        }
        self.conn().execute(
            "UPDATE tb_currency SET AMOUNT=? WHERE USER_DBID=? AND ITEM_CID=?",
            params![amount, self.user_id, cid],
        )?;
        Ok(true)
    }

    // -------------------------------------------------------------- inventory

    pub fn inventory(&self) -> Result<Vec<Stack>> {
        let mut out = Vec::new();
        {
            let mut statement = self.conn().prepare(
                "SELECT ITEM_CID, STACK_CNT FROM tb_stackable_item WHERE USER_DBID=? ORDER BY ITEM_CID",
            )?;
            let rows = statement.query_map(params![self.user_id], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
            })?;
            for row in rows {
                let (cid, count) = row?;
                out.push(Stack {
                    item: self.catalog.lookup_hint(cid, "material"),
                    kind: "stackable".into(),
                    id: cid.to_string(),
                    count,
                    card: ItemCard::default(),
                });
            }
        }
        {
            let mut statement = self.conn().prepare(
                "SELECT ITEM_DBID, ITEM_CID, STACK_CNT FROM tb_cook_item
                  WHERE USER_DBID=? AND COALESCE(DELETED_DATE, 0)=0 ORDER BY ITEM_CID",
            )?;
            let rows = statement.query_map(params![self.user_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                ))
            })?;
            for row in rows {
                let (dbid, cid, count) = row?;
                out.push(Stack {
                    item: self.catalog.lookup_hint(cid, "food"),
                    kind: "cook".into(),
                    id: dbid.to_string(),
                    count,
                    card: ItemCard::default(),
                });
            }
        }
        for stack in &mut out {
            stack.card = gamedata::item_card(stack.item.cid, &stack.item.grade);
        }
        out.sort_by(|left, right| {
            left.item
                .category
                .cmp(&right.item.category)
                .then_with(|| left.item.group.cmp(&right.item.group))
                .then_with(|| left.item.name_en.cmp(&right.item.name_en))
        });
        Ok(out)
    }

    pub fn set_stack(&mut self, kind: &str, id: i64, count: i64) -> Result<()> {
        if self.write_stack(kind, id, count)? {
            self.touch();
        }
        Ok(())
    }

    /// Set several existing stacks, given as `(kind, id, count)`, in one
    /// transaction: if any of them is refused, none of them changes.
    pub fn set_stacks(&mut self, entries: &[(String, i64, i64)]) -> Result<()> {
        if entries.is_empty() {
            return Ok(());
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut changed = false;
        for (kind, id, count) in entries {
            changed |= self.write_stack(kind, *id, *count)?;
        }
        transaction.commit()?;
        if changed {
            self.touch();
        }
        Ok(())
    }

    fn write_stack(&self, kind: &str, id: i64, count: i64) -> Result<bool> {
        let current = match kind {
            "stackable" => self.current_i64(
                "SELECT STACK_CNT FROM tb_stackable_item WHERE USER_DBID=? AND ITEM_CID=?",
                params![self.user_id, id],
            )?,
            "cook" => self.current_i64(
                "SELECT STACK_CNT FROM tb_cook_item
                  WHERE USER_DBID=? AND ITEM_DBID=? AND COALESCE(DELETED_DATE, 0)=0",
                params![self.user_id, id],
            )?,
            _ => return Err(Error::invalid(format!("unknown stack kind {kind:?}"))),
        }
        .ok_or_else(|| Error::invalid("that stack is not present in this save"))?;
        let limit = if kind == "cook" { MAX_DISH } else { MAX_STACK };
        let max = limit.max(current);
        if !(0..=max).contains(&count) {
            return Err(Error::invalid(format!(
                "stack count must be between 0 and {max}"
            )));
        }
        if count == current {
            return Ok(false);
        }
        let changed = match kind {
            "stackable" => self.conn().execute(
                "UPDATE tb_stackable_item SET STACK_CNT=? WHERE USER_DBID=? AND ITEM_CID=?",
                params![count, self.user_id, id],
            )?,
            "cook" => self.conn().execute(
                "UPDATE tb_cook_item SET STACK_CNT=?
                  WHERE USER_DBID=? AND ITEM_DBID=? AND COALESCE(DELETED_DATE, 0)=0",
                params![count, self.user_id, id],
            )?,
            _ => unreachable!("kind was validated above"),
        };
        if changed != 1 {
            return Err(Error::invalid("that stack is not present in this save"));
        }
        Ok(true)
    }

    pub fn add_stackable(&mut self, cid: i64, count: i64) -> Result<()> {
        self.add_stackables(&[(cid, count)])
    }

    /// Set the count of each `(cid, count)` pair, creating the rows that are
    /// missing. Every pair is checked before anything is written, and the
    /// writes share one transaction, so a batch lands whole or not at all.
    pub fn add_stackables(&mut self, entries: &[(i64, i64)]) -> Result<()> {
        if entries.is_empty() {
            return Ok(());
        }
        for &(cid, count) in entries {
            let item = self.catalog.lookup(cid);
            if !item.is_stackable() {
                return Err(Error::invalid(format!(
                    "item {cid} is not stored in the stackable inventory"
                )));
            }
            let current = self
                .current_i64(
                    "SELECT STACK_CNT FROM tb_stackable_item WHERE USER_DBID=? AND ITEM_CID=?",
                    params![self.user_id, cid],
                )?
                .unwrap_or(0);
            let max = MAX_STACK.max(current);
            if !(0..=max).contains(&count) {
                return Err(Error::invalid(format!(
                    "stack count for item {cid} must be between 0 and {max}"
                )));
            }
        }
        let transaction = self.conn().unchecked_transaction()?;
        {
            let mut statement = transaction.prepare(
                "INSERT INTO tb_stackable_item (USER_DBID, ITEM_CID, STACK_CNT) VALUES (?,?,?)
                 ON CONFLICT(USER_DBID, ITEM_CID) DO UPDATE SET STACK_CNT=excluded.STACK_CNT",
            )?;
            for &(cid, count) in entries {
                statement.execute(params![self.user_id, cid, count])?;
            }
        }
        transaction.commit()?;
        self.touch();
        Ok(())
    }

    /// Raise only the kinds whose counts are normal inventory quantities.
    /// Quest, map, achievement and master-soul rows keep whatever the game
    /// wrote; no row is ever lowered, and the return value counts changed rows.
    pub fn fill_stackables(&mut self, count: i64) -> Result<i64> {
        if !(0..=MAX_STACK).contains(&count) {
            return Err(Error::invalid(format!(
                "stack count must be between 0 and {MAX_STACK}"
            )));
        }
        let cids: Vec<i64> = {
            let mut statement = self
                .conn()
                .prepare("SELECT ITEM_CID FROM tb_stackable_item WHERE USER_DBID=?")?;
            let rows = statement.query_map(params![self.user_id], |row| row.get(0))?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };
        let fillable: Vec<i64> = cids
            .into_iter()
            .filter(|cid| fillable_kind(&self.catalog.lookup(*cid).kind))
            .collect();
        if fillable.is_empty() {
            return Ok(0);
        }

        let transaction = self.conn().unchecked_transaction()?;
        let mut updated = 0i64;
        {
            let mut statement = transaction.prepare(
                "UPDATE tb_stackable_item SET STACK_CNT=MAX(STACK_CNT, ?)
                  WHERE USER_DBID=? AND ITEM_CID=? AND STACK_CNT < ?",
            )?;
            for cid in fillable {
                updated += statement.execute(params![count, self.user_id, cid, count])? as i64;
            }
        }
        transaction.commit()?;
        if updated > 0 {
            self.touch();
        }
        Ok(updated)
    }

    pub fn catalog_entries(&self) -> Vec<Item> {
        self.catalog.entries()
    }

    pub fn stackable_catalog(&self) -> Vec<Item> {
        self.catalog
            .entries()
            .into_iter()
            .filter(Item::is_stackable)
            .collect()
    }

    /// Every karma the editor can create.
    pub fn karma_catalog(&self) -> Vec<Item> {
        Growth::shared()
            .karma_cids()
            .into_iter()
            .map(|cid| self.catalog.lookup_hint(cid, "material"))
            .collect()
    }

    /// Every equipment item the editor can create, as the game would.
    pub fn equipment_catalog(&self) -> Vec<Item> {
        Growth::shared()
            .equipment_cids()
            .into_iter()
            .map(|cid| self.catalog.lookup_hint(cid, "gear"))
            .collect()
    }

    /// Creates `count` new karma of each CID, as a chest would: level 1 and
    /// no breakthrough. Returns how many rows it made.
    pub fn create_karma(&mut self, entries: &[(i64, i64)]) -> Result<i64> {
        let growth = Growth::shared();
        for &(cid, count) in entries {
            if !growth.has_karma(cid) {
                return Err(Error::invalid(format!("{cid} is not a karma the game has")));
            }
            if !(1..=MAX_CREATE).contains(&count) {
                return Err(Error::invalid(format!(
                    "create between 1 and {MAX_CREATE} at a time"
                )));
            }
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut made = 0;
        for &(cid, count) in entries {
            for _ in 0..count {
                self.add_karma(cid)?;
                made += 1;
            }
        }
        transaction.commit()?;
        if made > 0 {
            self.touch();
        }
        Ok(made)
    }

    /// Creates `count` new pieces of each equipment CID, as a drop would:
    /// +0 with stats rolled by the game's weights. Returns how many it made.
    pub fn create_equipment(&mut self, entries: &[(i64, i64)]) -> Result<i64> {
        for &(cid, count) in entries {
            if Growth::shared().equipment(cid).is_none() {
                return Err(Error::invalid(format!(
                    "{cid} is not equipment the game creates"
                )));
            }
            if !(1..=MAX_CREATE).contains(&count) {
                return Err(Error::invalid(format!(
                    "create between 1 and {MAX_CREATE} at a time"
                )));
            }
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut made = 0;
        for &(cid, count) in entries {
            for _ in 0..count {
                self.add_equipment(cid)?;
                made += 1;
            }
        }
        transaction.commit()?;
        if made > 0 {
            self.touch();
        }
        Ok(made)
    }

    pub fn categories(&self) -> Vec<crate::catalog::Category> {
        self.catalog.categories().to_vec()
    }

    // ------------------------------------------------------------- characters

    pub fn characters(&self) -> Result<Vec<Character>> {
        let grade = self.adventure_grade()?;
        let mut statement = self.conn().prepare(
            "SELECT CHARACTER_CID, LEVEL, EXP, ASCEND, HP, TRANSCEND, TRANSCEND_TOTAL,
                    SOLDIER_GRADE, SOLDIER_GRADE_POINT, CREATED_DATE
               FROM tb_character WHERE USER_DBID=? ORDER BY CHARACTER_CID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok(Character {
                cid: row.get(0)?,
                item: Item::fallback(0, "character"),
                level: row.get(1)?,
                exp: row.get(2)?,
                ascend: row.get(3)?,
                hp: row.get(4)?,
                transcend: row.get(5)?,
                transcend_total: row.get(6)?,
                soldier_grade: row.get(7)?,
                soldier_grade_point: row.get(8)?,
                created_at: row.get(9)?,
                joined: row.get::<_, i64>(4)? != UNJOINED_HP,
                limits: hero_limits(row.get(1)?, row.get(2)?, row.get(3)?, grade),
                trait_info: None,
                stats: None,
                quote: None,
                bio: None,
                awaken: Vec::new(),
                costume_cid: None,
            })
        })?;
        let rows = rows.collect::<std::result::Result<Vec<_>, _>>()?;
        let cloth = self.worn_cloth()?;
        let mut worn_by_hero = self.worn_all()?;
        let reward_max_stamina = self.reward_max_stamina()?;
        let data = GameData::shared();
        let mut out = Vec::with_capacity(rows.len());
        for mut character in rows {
            character.item = self.hero_item(character.cid, &cloth);
            character.costume_cid = cloth.get(&character.cid).copied();
            if let Some(hero) = data.hero(character.cid) {
                character.trait_info = data.trait_info(hero.trait_key.as_deref());
                character.quote = text_of(&hero.quote_en, &hero.quote_fr);
                character.bio = text_of(&hero.bio_en, &hero.bio_fr);
                character.awaken = hero.awaken.clone();
            }
            let (pieces, karma) = worn_by_hero.remove(&character.cid).unwrap_or_default();
            character.stats = gamedata::hero_stats(
                data,
                &HeroInput {
                    cid: character.cid,
                    level: character.level,
                    ascend: character.ascend,
                    transcend: character.transcend,
                    pieces,
                    karma,
                    reward_max_stamina,
                },
            );
            out.push(character);
        }
        Ok(out)
    }

    pub fn set_character(&mut self, cid: i64, field: &str, value: i64) -> Result<()> {
        let (level, exp, ascend) = self.character_growth(cid)?;
        let limits = hero_limits(level, exp, ascend, self.adventure_grade()?);
        let (column, max) = match field {
            "level" => ("LEVEL", limits.level),
            "exp" => ("EXP", limits.exp),
            "ascend" => ("ASCEND", limits.ascend),
            "transcend" => ("TRANSCEND", limits.transcend),
            "transcendTotal" => ("TRANSCEND_TOTAL", MAX_TRANSCEND_TOTAL),
            "hp" => ("HP", MAX_CHARACTER_HP),
            "soldierGrade" => ("SOLDIER_GRADE", MAX_SOLDIER_GRADE),
            "soldierGradePoint" => ("SOLDIER_GRADE_POINT", MAX_POINTS),
            _ => return Err(Error::invalid(format!("unknown character field {field:?}"))),
        };
        let current = self
            .current_i64(
                &format!("SELECT {column} FROM tb_character WHERE USER_DBID=? AND CHARACTER_CID=?"),
                params![self.user_id, cid],
            )?
            .ok_or_else(|| Error::invalid("that character is not owned in this save"))?;
        let max = max.max(current);
        let min = match field {
            "level" => 1,
            "exp" => limits.exp_min,
            _ => 0,
        };
        if !(min..=max).contains(&value) {
            let message = if field == "exp" {
                format!("EXP at level {level} must be between {min} and {max}")
            } else {
                format!("{field} must be between {min} and {max}")
            };
            return Err(Error::invalid(message));
        }
        if field == "ascend" && value > current {
            // The game breaks through one stage at a time, at the level cap.
            breakthrough_ready(level, current, value)?;
        }
        if field == "ascend" && value < current {
            let growth = Growth::shared();
            let needed = growth.stage_for_level(level);
            if value < needed {
                return Err(Error::invalid(format!(
                    "level {level} needs breakthrough {needed}; lower the level first"
                )));
            }
            let mut stmt = self.conn().prepare(
                "SELECT TYPE_VALUE, COALESCE(SLOT_LEVEL, 0) FROM tb_skill_growth
                  WHERE USER_DBID=? AND CHARACTER_CID=?",
            )?;
            let skill_rows = stmt.query_map(params![self.user_id, cid], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
            })?;
            for row in skill_rows {
                let (type_value, slot_level) = row?;
                if let Some(cap) = growth.skill_cap(type_value, value, SKILL_REGION)
                    && slot_level > cap
                {
                    return Err(Error::invalid(format!(
                        "skill level {slot_level} exceeds breakthrough {value}'s cap of {cap}; lower the skill first"
                    )));
                }
            }
        }
        if field == "level" {
            // A level change writes the EXP that starts the new level, so the
            // pair stays one the game could have written.
            if value != level {
                let start = growth::start_exp(Growth::shared().hero_exp(), value).unwrap_or(exp);
                self.conn().execute(
                    "UPDATE tb_character SET LEVEL=?, EXP=? WHERE USER_DBID=? AND CHARACTER_CID=?",
                    params![value, start, self.user_id, cid],
                )?;
                self.touch();
            }
            return Ok(());
        }
        if value == current {
            return Ok(());
        }
        self.conn().execute(
            &format!("UPDATE tb_character SET {column}=? WHERE USER_DBID=? AND CHARACTER_CID=?"),
            params![value, self.user_id, cid],
        )?;
        self.touch();
        Ok(())
    }

    /// Recruits a hero the way redeeming the hero's item does in game: a new
    /// level-1 row, or a seeded story hero's row brought to its starting HP.
    /// Only heroes the game hands out somewhere can be recruited.
    pub fn add_character(&mut self, cid: i64) -> Result<bool> {
        if Growth::shared().hero(cid).is_none() {
            return Err(Error::invalid(format!(
                "{cid} is not a hero the game hands out; the editor only recruits shop, quest and story heroes"
            )));
        }
        let joined = self.join_hero(cid)?;
        if !joined {
            return Err(Error::invalid("that hero is already on the roster"));
        }
        self.touch();
        Ok(true)
    }

    /// The heroes the game hands out, each with whether this save has them.
    pub fn recruitable_heroes(&self) -> Result<Vec<HeroEntry>> {
        let mut owned: HashMap<i64, i64> = HashMap::new();
        {
            let mut stmt = self
                .conn()
                .prepare("SELECT CHARACTER_CID, HP FROM tb_character WHERE USER_DBID=?")?;
            let rows = stmt.query_map(params![self.user_id], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
            })?;
            for row in rows {
                let (cid, hp) = row?;
                owned.insert(cid, hp);
            }
        }
        let growth = Growth::shared();
        let mut heroes: Vec<HeroEntry> = growth
            .heroes()
            .iter()
            .map(|hero| HeroEntry {
                cid: hero.id,
                item: self.catalog.lookup_hint(hero.item, "character"),
                sources: hero
                    .sources
                    .iter()
                    .map(|source| hero_source(source))
                    .collect(),
                owned: owned.get(&hero.id).is_some_and(|hp| *hp != UNJOINED_HP),
            })
            .collect();
        // One fixed order, recruited or not, so recruiting never reshuffles the
        // list: the story's heroes in the order their quests come, then the
        // shop's by name (hero names are the same in English and French).
        heroes.sort_by_cached_key(|hero| {
            let position = story_position(growth, hero);
            let name = if position.0 == 2 {
                hero.item.name_en.to_lowercase()
            } else {
                String::new()
            };
            (position, name, hero.cid)
        });
        Ok(heroes)
    }

    /// Brings a hero onto the roster. Returns false when the hero was already
    /// on it.
    fn join_hero(&self, cid: i64) -> Result<bool> {
        let hp = self.current_i64(
            "SELECT HP FROM tb_character WHERE USER_DBID=? AND CHARACTER_CID=?",
            params![self.user_id, cid],
        )?;
        match hp {
            Some(UNJOINED_HP) => {
                self.conn().execute(
                    "UPDATE tb_character SET HP=? WHERE USER_DBID=? AND CHARACTER_CID=?",
                    params![STARTING_HP, self.user_id, cid],
                )?;
                Ok(true)
            }
            Some(_) => Ok(false),
            None => {
                self.conn().execute(
                    "INSERT INTO tb_character
                        (USER_DBID, CHARACTER_CID, LEVEL, EXP, ASCEND, HP, TRANSCEND,
                         TRANSCEND_TOTAL, SOLDIER_GRADE, SOLDIER_GRADE_POINT, CREATED_DATE)
                     VALUES (?,?,1,0,0,?,0,0,0,0,CAST(strftime('%s','now','localtime') AS INTEGER))",
                    params![self.user_id, cid, STARTING_HP],
                )?;
                Ok(true)
            }
        }
    }

    /// Puts a hero who just joined in the first empty slot of team page 0,
    /// as the game does for a story hero.
    fn place_in_first_team(&self, cid: i64) -> Result<()> {
        let Some((first, second, third)) = self
            .conn()
            .query_row(
                "SELECT SLOT1_CHARACTER_CID, SLOT2_CHARACTER_CID, SLOT3_CHARACTER_CID
                   FROM tb_team WHERE USER_DBID=? AND PAGE_ID=0",
                params![self.user_id],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                    ))
                },
            )
            .optional()?
        else {
            return Ok(());
        };
        let slots = [first, second, third];
        if slots.contains(&cid) {
            return Ok(());
        }
        if let Some(index) = slots.iter().position(|slot| *slot == 0) {
            self.conn().execute(
                &format!(
                    "UPDATE tb_team SET SLOT{}_CHARACTER_CID=? WHERE USER_DBID=? AND PAGE_ID=0",
                    index + 1
                ),
                params![cid, self.user_id],
            )?;
        }
        Ok(())
    }

    pub fn unlock_all_characters(&mut self) -> Result<i64> {
        Err(Error::invalid(
            "the editor does not insert character rows; recruit through the game's shop",
        ))
    }

    pub fn remove_character(&mut self, cid: i64) -> Result<()> {
        let transaction = self.conn().unchecked_transaction()?;
        let selected = selected_team(&transaction, self.user_id)?;
        let teams = team_rows(&transaction, self.user_id)?;
        if let Some((page_id, _)) = selected
            && teams
                .iter()
                .any(|(id, slots)| *id == page_id && slots.contains(&cid))
        {
            return Err(Error::invalid(
                "that character is in the active team; select another team page before removing them",
            ));
        }
        if let Some((page_id, _)) = teams.iter().find(|(_, slots)| {
            slots.contains(&cid) && slots.iter().filter(|member| **member != 0).count() == 1
        }) {
            return Err(Error::invalid(format!(
                "that character is the only member on team page {page_id}; assign another hero to that page first"
            )));
        }
        let deleted = transaction.execute(
            "DELETE FROM tb_character WHERE USER_DBID=? AND CHARACTER_CID=?",
            params![self.user_id, cid],
        )?;
        if deleted != 1 {
            return Err(Error::invalid("that character is not owned in this save"));
        }
        transaction.execute(
            "DELETE FROM tb_skill_growth WHERE USER_DBID=? AND CHARACTER_CID=?",
            params![self.user_id, cid],
        )?;
        for (page_id, slots) in &teams {
            if !slots.contains(&cid) {
                continue;
            }
            let mut compact = [0i64; 3];
            let mut next = 0;
            for slot in slots {
                if *slot != 0 && *slot != cid {
                    compact[next] = *slot;
                    next += 1;
                }
            }
            transaction.execute(
                "UPDATE tb_team SET SLOT1_CHARACTER_CID=?, SLOT2_CHARACTER_CID=?,
                    SLOT3_CHARACTER_CID=? WHERE USER_DBID=? AND PAGE_ID=?",
                params![compact[0], compact[1], compact[2], self.user_id, page_id],
            )?;
        }
        transaction.execute(
            "DELETE FROM tb_equip_mount WHERE USER_DBID=? AND CHARACTER_CID=?",
            params![self.user_id, cid],
        )?;
        transaction.execute(
            "UPDATE tb_costume SET EQUIP_CHARACTER_CID=0 WHERE USER_DBID=? AND EQUIP_CHARACTER_CID=?",
            params![self.user_id, cid],
        )?;
        transaction.commit()?;
        self.touch();
        Ok(())
    }

    /// The hero's skill tree in the game's slot order, with the save's level
    /// for each slot, followed by any save row the game data does not name.
    pub fn skills(&self, cid: i64) -> Result<Vec<Skill>> {
        let mut statement = self.conn().prepare(
            "SELECT TYPE_VALUE, SLOT_LEVEL FROM tb_skill_growth
              WHERE USER_DBID=? AND CHARACTER_CID=? ORDER BY TYPE_VALUE",
        )?;
        let rows = statement.query_map(params![self.user_id, cid], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<i64>>(1)?.unwrap_or(0),
            ))
        })?;
        let mut levels = rows.collect::<std::result::Result<Vec<_>, _>>()?;
        let mut skills = Vec::new();
        let catalog = self.catalog;
        let data = GameData::shared();
        let gold_owned = self
            .current_i64(
                "SELECT AMOUNT FROM tb_currency WHERE USER_DBID=? AND ITEM_CID=?",
                params![self.user_id, GOLD_CID],
            )?
            .unwrap_or(0);
        let owned_stacks = self.stackable_counts()?;
        for seed in catalog.hero_skills(cid) {
            let saved = levels.iter().position(|(kind, _)| *kind == seed.type_value);
            let level = saved.map(|index| levels.remove(index).1);
            let editable = SKILL_TYPES.contains(&seed.type_value);
            let effect = seed
                .effect
                .as_deref()
                .and_then(|key| catalog.skill_effect(key));
            // The game keeps no row for Dodge, its one single-level slot
            // outside the editable types, which is always at level 1.
            let shown = level.unwrap_or(if editable { 0 } else { 1 });
            skills.push(Skill {
                type_value: seed.type_value,
                level: shown,
                label: gamedata::skill_label(data, seed.order, seed.master),
                lines: gamedata::skill_lines(data, cid, seed.type_value, shown.max(1))
                    .into_iter()
                    .map(|(kind, text)| SkillLine { kind, text })
                    .collect(),
                next: if editable {
                    self.skill_cost(cid, seed.type_value, shown + 1, gold_owned, &owned_stacks)
                } else {
                    None
                },
                saved: level.is_some(),
                editable,
                info: Some(seed.clone()),
                effect: effect.cloned(),
                color: effect
                    .map_or(catalog.attack_color(), |effect| &effect.color)
                    .to_string(),
            });
        }
        skills.extend(levels.into_iter().map(|(type_value, level)| Skill {
            type_value,
            level,
            label: None,
            lines: Vec::new(),
            next: None,
            saved: true,
            editable: SKILL_TYPES.contains(&type_value),
            info: None,
            effect: None,
            color: catalog.attack_color().to_string(),
        }));
        Ok(skills)
    }

    pub fn set_skill(&mut self, cid: i64, type_value: i64, level: i64) -> Result<()> {
        if !SKILL_TYPES.contains(&type_value) {
            return Err(Error::invalid("skill type must be 1–7 or 801"));
        }
        let (hero_level, exp, ascend) = self.character_growth(cid)?;
        let stage = hero_limits(hero_level, exp, ascend, self.adventure_grade()?).stage;
        let current = self
            .current_i64(
                "SELECT COALESCE(SLOT_LEVEL, 0) FROM tb_skill_growth
                  WHERE USER_DBID=? AND CHARACTER_CID=? AND TYPE_VALUE=?",
                params![self.user_id, cid, type_value],
            )?
            .unwrap_or(0);
        let max = Growth::shared()
            .skill_cap(type_value, stage, SKILL_REGION)
            .unwrap_or(0)
            .max(current);
        if !(0..=max).contains(&level) {
            return Err(Error::invalid(format!(
                "skill level must be between 0 and {max}"
            )));
        }
        self.conn().execute(
            "INSERT INTO tb_skill_growth (USER_DBID, CHARACTER_CID, TYPE_VALUE, SLOT_LEVEL) VALUES (?,?,?,?)
             ON CONFLICT(USER_DBID, CHARACTER_CID, TYPE_VALUE) DO UPDATE SET SLOT_LEVEL=excluded.SLOT_LEVEL",
            params![self.user_id, cid, type_value, level],
        )?;
        self.touch();
        Ok(())
    }

    /// Raises a hero to what its breakthrough allows: the level cap (at the
    /// EXP that starts it) and every skill slot the game saves to its cap,
    /// adding the rows of skills not learned yet. Nothing is lowered, and the
    /// breakthrough itself stays as it is.
    pub fn max_character(&mut self, cid: i64) -> Result<MaxedHero> {
        let (level, exp, ascend) = self.character_growth(cid)?;
        let limits = hero_limits(level, exp, ascend, self.adventure_grade()?);
        let growth = Growth::shared();
        let raises: Vec<(i64, i64)> = self
            .skills(cid)?
            .into_iter()
            .filter(|skill| skill.editable)
            .filter_map(|skill| {
                let cap = growth.skill_cap(skill.type_value, limits.stage, SKILL_REGION)?;
                (cap > 0 && (!skill.saved || skill.level < cap)).then_some((skill.type_value, cap))
            })
            .collect();
        let new_level = level.max(limits.level);
        if new_level == level && raises.is_empty() {
            return Ok(MaxedHero {
                level,
                skills_raised: 0,
            });
        }
        let transaction = self.conn().unchecked_transaction()?;
        if new_level != level {
            let start = growth::start_exp(growth.hero_exp(), new_level).unwrap_or(exp);
            transaction.execute(
                "UPDATE tb_character SET LEVEL=?, EXP=? WHERE USER_DBID=? AND CHARACTER_CID=?",
                params![new_level, start, self.user_id, cid],
            )?;
        }
        for (type_value, cap) in &raises {
            transaction.execute(
                "INSERT INTO tb_skill_growth (USER_DBID, CHARACTER_CID, TYPE_VALUE, SLOT_LEVEL) VALUES (?,?,?,?)
                 ON CONFLICT(USER_DBID, CHARACTER_CID, TYPE_VALUE) DO UPDATE SET SLOT_LEVEL=excluded.SLOT_LEVEL",
                params![self.user_id, cid, type_value, cap],
            )?;
        }
        transaction.commit()?;
        self.touch();
        Ok(MaxedHero {
            level: new_level,
            skills_raised: raises.len() as i64,
        })
    }

    pub fn remove_skill(&mut self, cid: i64, type_value: i64) -> Result<()> {
        let changed = self.conn().execute(
            "DELETE FROM tb_skill_growth WHERE USER_DBID=? AND CHARACTER_CID=? AND TYPE_VALUE=?",
            params![self.user_id, cid, type_value],
        )?;
        if changed > 0 {
            self.touch();
        }
        Ok(())
    }

    pub fn teams(&self) -> Result<Vec<TeamPage>> {
        let mut levels: HashMap<i64, i64> = HashMap::new();
        {
            let mut stmt = self
                .conn()
                .prepare("SELECT CHARACTER_CID, LEVEL FROM tb_character WHERE USER_DBID=?")?;
            let rows = stmt.query_map(params![self.user_id], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
            })?;
            for row in rows {
                let (cid, level) = row?;
                levels.insert(cid, level);
            }
        }
        let selected_page = selected_team(self.conn(), self.user_id)?.map(|(page, _)| page);
        let cloth = self.worn_cloth()?;
        let mut statement = self.conn().prepare(
            "SELECT PAGE_ID, SLOT1_CHARACTER_CID, SLOT2_CHARACTER_CID, SLOT3_CHARACTER_CID
               FROM tb_team WHERE USER_DBID=? ORDER BY PAGE_ID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (page_id, first, second, third) = row?;
            let slots = [first, second, third]
                .into_iter()
                .map(|cid| {
                    if cid == 0 {
                        TeamSlot {
                            item: None,
                            cid: 0,
                            level: 0,
                        }
                    } else {
                        TeamSlot {
                            item: Some(self.hero_item(cid, &cloth)),
                            cid,
                            level: levels.get(&cid).copied().unwrap_or(0),
                        }
                    }
                })
                .collect();
            out.push(TeamPage {
                page_id,
                slots,
                selected: selected_page == Some(page_id),
            });
        }
        Ok(out)
    }

    /// Assign a character to one of the three slots on a saved team page.
    /// Passing CID 0 clears the slot, subject to the same rules the checker
    /// enforces: no duplicates, no gaps, no empty page and no empty active slot.
    pub fn set_team_slot(&mut self, page_id: i64, slot: i64, cid: i64) -> Result<()> {
        let column = match slot {
            1 => "SLOT1_CHARACTER_CID",
            2 => "SLOT2_CHARACTER_CID",
            3 => "SLOT3_CHARACTER_CID",
            _ => return Err(Error::invalid("team slot must be 1, 2 or 3")),
        };
        let transaction = self.conn().unchecked_transaction()?;
        let teams = team_rows(&transaction, self.user_id)?;
        let slots = teams
            .iter()
            .find(|(id, _)| *id == page_id)
            .map(|(_, slots)| *slots)
            .ok_or_else(|| Error::invalid("that team page does not exist"))?;
        let index = (slot - 1) as usize;
        let current = slots[index];
        if cid == current {
            return Ok(());
        }

        if cid == 0 {
            if slots.iter().filter(|member| **member != 0).count() <= 1 {
                return Err(Error::invalid(
                    "a team page must keep at least one character",
                ));
            }
            if slots[(index + 1)..].iter().any(|member| *member != 0) {
                return Err(Error::invalid(
                    "empty slots must stay at the end; clear the last filled slot first",
                ));
            }
            if let Some((selected_page, selected_slot)) = selected_team(&transaction, self.user_id)?
                && selected_page == page_id
                && selected_slot == slot - 1
            {
                return Err(Error::invalid(
                    "the active team's selected slot cannot be empty",
                ));
            }
        } else {
            let owned: i64 = transaction.query_row(
                "SELECT count(*) FROM tb_character WHERE USER_DBID=? AND CHARACTER_CID=?",
                params![self.user_id, cid],
                |row| row.get(0),
            )?;
            if owned == 0 {
                return Err(Error::invalid("that character is not owned in this save"));
            }
            if slots
                .iter()
                .enumerate()
                .any(|(position, member)| position != index && *member == cid)
            {
                return Err(Error::invalid(
                    "that character is already in another slot on this team page",
                ));
            }
            if slots[..index].contains(&0) {
                return Err(Error::invalid(
                    "fill team slots from the first empty slot; do not leave a gap",
                ));
            }
        }

        let changed = transaction.execute(
            &format!("UPDATE tb_team SET {column}=? WHERE USER_DBID=? AND PAGE_ID=?"),
            params![cid, self.user_id, page_id],
        )?;
        if changed != 1 {
            return Err(Error::invalid("that team page does not exist"));
        }
        transaction.commit()?;
        self.touch();
        Ok(())
    }

    pub fn loadout(&self, cid: i64) -> Result<Loadout> {
        let row = self
            .conn()
            .query_row(
                "SELECT ACC_HEAD, ACC_CHEST, ACC_LEG, ACC_HAND, ACC_FOOT, KARMA, VEHICLE
                   FROM tb_equip_mount WHERE USER_DBID=? AND CHARACTER_CID=?",
                params![self.user_id, cid],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)?,
                        row.get::<_, i64>(5)?,
                        row.get::<_, i64>(6)?,
                    ))
                },
            )
            .optional()?;
        let Some((head, chest, leg, hand, foot, karma, vehicle)) = row else {
            return Ok(Loadout {
                character_cid: cid,
                head: None,
                chest: None,
                leg: None,
                hand: None,
                foot: None,
                karma: None,
                vehicle: None,
            });
        };
        let equipment = |dbid: i64| -> Result<Option<LoadoutEntry>> {
            if dbid == 0 {
                return Ok(None);
            }
            self.loadout_equipment(dbid)
        };
        let karma = if karma == 0 {
            None
        } else {
            self.loadout_karma(karma)?
        };
        let vehicle = if vehicle == 0 {
            None
        } else {
            self.loadout_vehicle(vehicle)?
        };
        Ok(Loadout {
            character_cid: cid,
            head: equipment(head)?,
            chest: equipment(chest)?,
            leg: equipment(leg)?,
            hand: equipment(hand)?,
            foot: equipment(foot)?,
            karma,
            vehicle,
        })
    }

    // -------------------------------------------------------------- equipment

    pub fn equipment(&self) -> Result<Vec<Equipment>> {
        let columns = table_columns(self.conn(), "tb_equipment")?;
        let has_values = columns.contains("MAIN_STAT_VALUE") && columns.contains("SUB_STAT_VALUE1");
        let values = if has_values {
            "MAIN_STAT_VALUE, SUB_STAT_VALUE1, SUB_STAT_VALUE2, SUB_STAT_VALUE3, SUB_STAT_VALUE4, SUB_STAT_VALUE5"
        } else {
            "0, 0, 0, 0, 0, 0"
        };
        let sql = format!(
            "SELECT ITEM_DBID, ITEM_CID, ENCHANT_LEVEL, EXP, IS_LOCK, GEM_DBID,
                    MAIN_STAT_CID, SUB_STAT_CID1, SUB_STAT_CID2, SUB_STAT_CID3, SUB_STAT_CID4, SUB_STAT_CID5,
                    {values}
               FROM tb_equipment WHERE USER_DBID=? AND DELETED_DATE=0
               ORDER BY ITEM_CID, ITEM_DBID"
        );
        let mut statement = self.conn().prepare(&sql)?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok(Equipment {
                dbid: row.get::<_, i64>(0)?.to_string(),
                item: Item::fallback(0, "gear"),
                cid: row.get(1)?,
                enchant_level: row.get(2)?,
                exp: row.get(3)?,
                is_lock: row.get::<_, i64>(4)? != 0,
                gem_dbid: row.get::<_, i64>(5)?.to_string(),
                main_stat_cid: row.get(6)?,
                sub_stat_cids: vec![
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                    row.get(10)?,
                    row.get(11)?,
                ],
                main_stat_value: row.get(12)?,
                sub_stat_values: vec![
                    row.get(13)?,
                    row.get(14)?,
                    row.get(15)?,
                    row.get(16)?,
                    row.get(17)?,
                ],
                has_stat_values: has_values,
                stats: None,
                set: None,
                equipped_by: None,
                equipped_item: None,
            })
        })?;
        let rows = rows.collect::<std::result::Result<Vec<_>, _>>()?;
        let wearers = self.equipment_wearers()?;
        let cloth = self.worn_cloth()?;
        let data = GameData::shared();
        let mut out = Vec::new();
        for mut equipment in rows {
            equipment.item = self.catalog.lookup_hint(equipment.cid, "gear");
            equipment.stats = gamedata::equipment_stats(
                data,
                equipment.cid,
                equipment.enchant_level,
                equipment.main_stat_cid,
                &equipment.sub_stat_cids,
            );
            let dbid = equipment.dbid.parse::<i64>().unwrap_or(0);
            equipment.equipped_by = wearers.get(&dbid).copied();
            equipment.equipped_item = equipment
                .equipped_by
                .map(|hero| self.hero_item(hero, &cloth));
            out.push(equipment);
        }
        // A set's bonuses count the pieces its wearer has on; a spare piece
        // shows them all off.
        let mut pieces: HashMap<(i64, i64), i64> = HashMap::new();
        for equipment in &out {
            if let (Some(hero), Some(set)) = (
                equipment.equipped_by,
                equipment.stats.as_ref().and_then(|stats| stats.set_id),
            ) {
                *pieces.entry((hero, set)).or_default() += 1;
            }
        }
        for equipment in &mut out {
            if let Some(set) = equipment.stats.as_ref().and_then(|stats| stats.set_id) {
                let worn = equipment
                    .equipped_by
                    .map_or(0, |hero| pieces.get(&(hero, set)).copied().unwrap_or(0));
                equipment.set = gamedata::set_view(data, set, worn);
            }
        }
        Ok(out)
    }

    fn loadout_equipment(&self, dbid: i64) -> Result<Option<LoadoutEntry>> {
        let row: Option<(i64, i64)> = self
            .conn()
            .query_row(
                "SELECT ITEM_CID, ENCHANT_LEVEL FROM tb_equipment
                  WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                params![self.user_id, dbid],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        Ok(row.map(|(cid, enchant_level)| LoadoutEntry {
            dbid: dbid.to_string(),
            item: self.catalog.lookup_hint(cid, "gear"),
            enchant_level,
        }))
    }

    /// Puts a piece of gear in a hero's slot, or empties the slot when `dbid`
    /// is 0. The piece leaves whoever wore it, as the game's "already wearing
    /// this equipment … replace it?" does. It must fit the slot
    /// (`EquipmentData.PartsType`), and a piece with a `CharacterAbilityType`
    /// fits only a hero of that trait; the game refuses others with "This
    /// equipment cannot be equipped on this hero."
    pub fn equip_gear(&mut self, character_cid: i64, part: &str, dbid: i64) -> Result<()> {
        self.require_character(character_cid)?;
        let column = gear_column(part)
            .ok_or_else(|| Error::invalid(format!("{part} is not a gear slot")))?;
        if dbid != 0 {
            let cid: i64 = self
                .conn()
                .query_row(
                    "SELECT ITEM_CID FROM tb_equipment
                      WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                    params![self.user_id, dbid],
                    |row| row.get(0),
                )
                .optional()?
                .ok_or_else(|| Error::invalid("that equipment is not owned in this save"))?;
            let data = GameData::shared();
            let piece = data.equipment.get(&cid.to_string()).ok_or_else(|| {
                Error::invalid(format!("the game data names no slot for equipment {cid}"))
            })?;
            if !piece.part.eq_ignore_ascii_case(part) {
                return Err(Error::invalid(format!(
                    "that piece goes in the {} slot, not {}",
                    piece.part.to_lowercase(),
                    part.to_lowercase()
                )));
            }
            if let Some(needed) = piece.trait_key.as_deref() {
                let hero = data
                    .hero(character_cid)
                    .and_then(|hero| hero.trait_key.as_deref());
                if hero != Some(needed) {
                    let name = data
                        .trait_info(Some(needed))
                        .map_or_else(|| needed.to_string(), |info| info.name_en);
                    return Err(Error::invalid(format!(
                        "this equipment cannot be equipped on this hero: only {name} heroes can wear it"
                    )));
                }
            }
        }
        let transaction = self.conn().unchecked_transaction()?;
        if dbid != 0 {
            for worn in GEAR_COLUMNS {
                transaction.execute(
                    &format!("UPDATE tb_equip_mount SET {worn}=0 WHERE USER_DBID=? AND {worn}=?"),
                    params![self.user_id, dbid],
                )?;
            }
        }
        let values = GEAR_COLUMNS
            .map(|other| if other == column { "?3" } else { "0" })
            .join(",");
        transaction.execute(
            &format!(
                "INSERT INTO tb_equip_mount
                    (USER_DBID, CHARACTER_CID, ACC_HEAD, ACC_CHEST, ACC_LEG, ACC_HAND, ACC_FOOT,
                     TALISMAN_1, TALISMAN_2, KARMA, VEHICLE)
                 VALUES (?1,?2,{values},0,0,0,0)
                 ON CONFLICT(USER_DBID, CHARACTER_CID) DO UPDATE SET {column}=excluded.{column}"
            ),
            params![self.user_id, character_cid, dbid],
        )?;
        transaction.commit()?;
        self.touch();
        Ok(())
    }

    pub fn set_equipment(&mut self, dbid: i64, field: &str, value: i64) -> Result<()> {
        let column = match field {
            "enchantLevel" => "ENCHANT_LEVEL",
            "exp" => "EXP",
            "isLock" => "IS_LOCK",
            "mainStatCid" => "MAIN_STAT_CID",
            "subStatCid1" => "SUB_STAT_CID1",
            "subStatCid2" => "SUB_STAT_CID2",
            "subStatCid3" => "SUB_STAT_CID3",
            "subStatCid4" => "SUB_STAT_CID4",
            "subStatCid5" => "SUB_STAT_CID5",
            "mainStatValue" => "MAIN_STAT_VALUE",
            "subStatValue1" => "SUB_STAT_VALUE1",
            "subStatValue2" => "SUB_STAT_VALUE2",
            "subStatValue3" => "SUB_STAT_VALUE3",
            "subStatValue4" => "SUB_STAT_VALUE4",
            "subStatValue5" => "SUB_STAT_VALUE5",
            _ => return Err(Error::invalid(format!("unknown equipment field {field:?}"))),
        };
        if column.contains("STAT_VALUE") {
            let columns = table_columns(self.conn(), "tb_equipment")?;
            if !columns.contains(column) {
                return Err(Error::invalid("this save has no stat value columns"));
            }
        }
        let (cid, current): (i64, i64) = self
            .conn()
            .query_row(
                &format!(
                    "SELECT ITEM_CID, {column} FROM tb_equipment
                      WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0"
                ),
                params![self.user_id, dbid],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| Error::invalid("that equipment piece is not present in this save"))?;
        let enchant = gamedata::enchant_table(GameData::shared(), cid);
        let max = if column == "IS_LOCK" {
            1
        } else if column == "ENCHANT_LEVEL" {
            enchant.map_or(MAX_ENCHANT, |(max, _)| max)
        } else if column == "EXP" {
            MAX_EQUIP_EXP
        } else {
            MAX_STAT
        };
        let max = max.max(current);
        if !(0..=max).contains(&value) {
            return Err(Error::invalid(format!(
                "{field} must be between 0 and {max}"
            )));
        }
        if value == current {
            return Ok(());
        }
        if column == "ENCHANT_LEVEL" {
            // An enchant change writes the EXP that starts the new level, so
            // the pair stays one the game could have written.
            let exp = enchant.map_or(0, |(_, exp)| gamedata::enchant_start_exp(exp, value));
            self.conn().execute(
                "UPDATE tb_equipment SET ENCHANT_LEVEL=?, EXP=?
                  WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                params![value, exp, self.user_id, dbid],
            )?;
            self.touch();
            return Ok(());
        }
        self.conn().execute(
            &format!(
                "UPDATE tb_equipment SET {column}=?
                  WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0"
            ),
            params![value, self.user_id, dbid],
        )?;
        self.touch();
        Ok(())
    }

    /// Raises each piece to its grade's highest enchant at the EXP that starts
    /// it. Nothing is lowered; returns how many changed.
    pub fn max_equipment(&mut self, dbids: &[i64]) -> Result<i64> {
        let transaction = self.conn().unchecked_transaction()?;
        let mut changed = 0;
        for &dbid in dbids {
            let (cid, current): (i64, i64) = transaction
                .query_row(
                    "SELECT ITEM_CID, ENCHANT_LEVEL FROM tb_equipment
                      WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                    params![self.user_id, dbid],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?
                .ok_or_else(|| {
                    Error::invalid("that equipment piece is not present in this save")
                })?;
            let Some((max, exp)) = gamedata::enchant_table(GameData::shared(), cid) else {
                continue;
            };
            if current < max {
                transaction.execute(
                    "UPDATE tb_equipment SET ENCHANT_LEVEL=?, EXP=?
                      WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                    params![
                        max,
                        gamedata::enchant_start_exp(exp, max),
                        self.user_id,
                        dbid
                    ],
                )?;
                changed += 1;
            }
        }
        transaction.commit()?;
        if changed > 0 {
            self.touch();
        }
        Ok(changed)
    }

    /// Link a gem instance to a piece of equipment. `0` clears the link.
    ///
    /// The gem id is a 64-bit instance id, so it has its own command instead of
    /// going through [`Game::set_equipment`]'s generic numeric fields.
    pub fn set_equipment_gem(&mut self, dbid: i64, gem_dbid: i64) -> Result<()> {
        if gem_dbid < 0 {
            return Err(Error::invalid("gem id must be zero or a positive id"));
        }
        if gem_dbid != 0 {
            let gem: Option<Option<i64>> = self
                .conn()
                .query_row(
                    "SELECT DELETED_DATE FROM tb_gem WHERE USER_DBID=? AND ITEM_DBID=?",
                    params![self.user_id, gem_dbid],
                    |row| row.get(0),
                )
                .optional()?;
            match gem {
                None => return Err(Error::invalid("that gem is not in this save")),
                Some(Some(0)) => {}
                Some(_) => return Err(Error::invalid("that gem has been deleted")),
            }
            let linked: i64 = self.conn().query_row(
                "SELECT count(*) FROM tb_equipment
                  WHERE USER_DBID=? AND GEM_DBID=? AND ITEM_DBID<>? AND DELETED_DATE=0",
                params![self.user_id, gem_dbid, dbid],
                |row| row.get(0),
            )?;
            if linked > 0 {
                return Err(Error::invalid(
                    "that gem is already linked to another piece of equipment",
                ));
            }
        }
        let changed = self.conn().execute(
            "UPDATE tb_equipment SET GEM_DBID=?
              WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
            params![gem_dbid, self.user_id, dbid],
        )?;
        if changed != 1 {
            return Err(Error::invalid(
                "that equipment piece is not present in this save",
            ));
        }
        self.touch();
        Ok(())
    }

    pub fn gems(&self) -> Result<Vec<Gem>> {
        let mut statement = self.conn().prepare(
            "SELECT ITEM_DBID, ITEM_CID, STAT_INFO_CID, IS_LOCK FROM tb_gem
              WHERE USER_DBID=? AND DELETED_DATE=0 ORDER BY ITEM_CID, ITEM_DBID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok(Gem {
                dbid: row.get::<_, i64>(0)?.to_string(),
                item: Item::fallback(0, "material"),
                cid: row.get(1)?,
                stat_info_cid: row.get(2)?,
                is_lock: row.get::<_, i64>(3)? != 0,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            let mut gem = row?;
            gem.item = self.catalog.lookup_hint(gem.cid, "material");
            out.push(gem);
        }
        Ok(out)
    }

    pub fn set_gem(&mut self, dbid: i64, field: &str, value: i64) -> Result<()> {
        let column = match field {
            "itemCid" => "ITEM_CID",
            "statInfoCid" => "STAT_INFO_CID",
            "isLock" => "IS_LOCK",
            _ => return Err(Error::invalid(format!("unknown gem field {field:?}"))),
        };
        let max = if column == "IS_LOCK" { 1 } else { MAX_STAT };
        if !(0..=max).contains(&value) {
            return Err(Error::invalid(format!(
                "{field} must be between 0 and {max}"
            )));
        }
        if column == "ITEM_CID" && self.catalog.lookup(value).kind != "GEM" {
            return Err(Error::invalid("that CID is not a gem"));
        }
        let changed = self.conn().execute(
            &format!(
                "UPDATE tb_gem SET {column}=?
                  WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0"
            ),
            params![value, self.user_id, dbid],
        )?;
        if changed != 1 {
            return Err(Error::invalid("that gem is not present in this save"));
        }
        self.touch();
        Ok(())
    }

    // ------------------------------------------------------------------ karma

    pub fn karma(&self) -> Result<Vec<Karma>> {
        let grade = self.adventure_grade()?;
        let wearers = self.single_slot_wearers("KARMA")?;
        let mut statement = self.conn().prepare(
            "SELECT ITEM_DBID, ITEM_CID, IS_LOCK, EXP, ASCEND, TRANSCEND
               FROM tb_karma
              WHERE USER_DBID=? AND DELETED_DATE=0
              ORDER BY ITEM_CID, ITEM_DBID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            let dbid: i64 = row.get(0)?;
            Ok(Karma {
                dbid: dbid.to_string(),
                item: Item::fallback(0, "material"),
                cid: row.get(1)?,
                is_lock: row.get::<_, i64>(2)? != 0,
                exp: row.get(3)?,
                ascend: row.get(4)?,
                transcend: row.get(5)?,
                equipped_by: wearers.get(&dbid).copied(),
                level: 0,
                limits: karma_limits(row.get(1)?, row.get(3)?, row.get(4)?, grade),
                stats: None,
                trait_info: None,
                trait_effect: None,
                trait_applied: None,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            let mut karma = row?;
            karma.item = self.catalog.lookup_hint(karma.cid, "material");
            karma.level = growth::level_for_exp(Growth::shared().karma_exp(karma.cid), karma.exp);
            let data = GameData::shared();
            karma.stats = gamedata::karma_stats(data, karma.cid, karma.level, karma.ascend);
            if let Some(info) = data.karma.get(&karma.cid.to_string()) {
                karma.trait_info = data.trait_info(info.trait_key.as_deref());
                karma.trait_effect =
                    gamedata::karma_trait(data, karma.cid, karma.transcend).map(|effect| Text {
                        en: effect.desc_en.clone(),
                        fr: effect.desc_fr.clone(),
                    });
                karma.trait_applied = karma.equipped_by.map(|hero| {
                    info.trait_key.is_some()
                        && data.hero(hero).and_then(|hero| hero.trait_key.as_deref())
                            == info.trait_key.as_deref()
                });
            }
            out.push(karma);
        }
        Ok(out)
    }

    fn loadout_karma(&self, dbid: i64) -> Result<Option<LoadoutEntry>> {
        let row: Option<(i64, i64)> = self
            .conn()
            .query_row(
                "SELECT ITEM_CID, ASCEND FROM tb_karma
                  WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                params![self.user_id, dbid],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        Ok(row.map(|(cid, ascend)| LoadoutEntry {
            dbid: dbid.to_string(),
            item: self.catalog.lookup_hint(cid, "material"),
            enchant_level: ascend,
        }))
    }

    pub fn set_karma(&mut self, dbid: i64, field: &str, value: i64) -> Result<()> {
        let (cid, exp, ascend, transcend, is_lock): (i64, i64, i64, i64, i64) = self
            .conn()
            .query_row(
                "SELECT ITEM_CID, EXP, ASCEND, TRANSCEND, IS_LOCK FROM tb_karma
                  WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                params![self.user_id, dbid],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .optional()?
            .ok_or_else(|| Error::invalid("that karma is not present in this save"))?;
        let limits = karma_limits(cid, exp, ascend, self.adventure_grade()?);
        if field == "level" {
            // Karma keeps only EXP; a level is written as the EXP that starts it.
            let table = Growth::shared().karma_exp(cid);
            let level = growth::level_for_exp(table, exp);
            let max = limits.level.max(level);
            if !(1..=max).contains(&value) {
                return Err(Error::invalid(format!("level must be between 1 and {max}")));
            }
            if value != level {
                let start = growth::start_exp(table, value).unwrap_or(0);
                self.conn().execute(
                    "UPDATE tb_karma SET EXP=?
                      WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                    params![start, self.user_id, dbid],
                )?;
                self.touch();
            }
            return Ok(());
        }
        let (column, max, current) = match field {
            "exp" => ("EXP", limits.exp, exp),
            "ascend" => ("ASCEND", limits.ascend, ascend),
            "transcend" => ("TRANSCEND", limits.transcend, transcend),
            "isLock" => ("IS_LOCK", 1, is_lock),
            _ => return Err(Error::invalid(format!("unknown karma field {field:?}"))),
        };
        let max = max.max(current);
        if !(0..=max).contains(&value) {
            return Err(Error::invalid(format!(
                "{field} must be between 0 and {max}"
            )));
        }
        if value == current {
            return Ok(());
        }
        // Karma has no level column; its level comes from its EXP.
        if field == "ascend" && value > current {
            let growth = Growth::shared();
            breakthrough_ready(
                growth::level_for_exp(growth.karma_exp(cid), exp),
                current,
                value,
            )?;
        }
        if field == "ascend" && value < current {
            let growth = Growth::shared();
            let level = growth::level_for_exp(growth.karma_exp(cid), exp);
            let needed = growth.stage_for_level(level);
            if value < needed {
                return Err(Error::invalid(format!(
                    "karma level {level} needs breakthrough {needed}; lower the EXP first"
                )));
            }
        }
        self.conn().execute(
            &format!(
                "UPDATE tb_karma SET {column}=?
                  WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0"
            ),
            params![value, self.user_id, dbid],
        )?;
        self.touch();
        Ok(())
    }

    /// Raises each karma to the level cap of its breakthrough (the EXP that
    /// starts it). Nothing is lowered; returns how many changed.
    pub fn max_karma(&mut self, dbids: &[i64]) -> Result<i64> {
        let grade = self.adventure_grade()?;
        let transaction = self.conn().unchecked_transaction()?;
        let mut changed = 0;
        for &dbid in dbids {
            let (cid, exp, ascend): (i64, i64, i64) = transaction
                .query_row(
                    "SELECT ITEM_CID, EXP, ASCEND FROM tb_karma
                      WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                    params![self.user_id, dbid],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()?
                .ok_or_else(|| Error::invalid("that karma is not present in this save"))?;
            let limits = karma_limits(cid, exp, ascend, grade);
            if exp < limits.exp {
                transaction.execute(
                    "UPDATE tb_karma SET EXP=?
                      WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                    params![limits.exp, self.user_id, dbid],
                )?;
                changed += 1;
            }
        }
        transaction.commit()?;
        if changed > 0 {
            self.touch();
        }
        Ok(changed)
    }

    pub fn equip_karma(&mut self, character_cid: i64, dbid: i64) -> Result<()> {
        self.require_character(character_cid)?;
        if dbid != 0 {
            let owned: i64 = self.conn().query_row(
                "SELECT count(*) FROM tb_karma WHERE USER_DBID=? AND ITEM_DBID=? AND DELETED_DATE=0",
                params![self.user_id, dbid],
                |row| row.get(0),
            )?;
            if owned == 0 {
                return Err(Error::invalid("that karma is not owned in this save"));
            }
        }
        let transaction = self.conn().unchecked_transaction()?;
        if dbid != 0 {
            transaction.execute(
                "UPDATE tb_equip_mount SET KARMA=0
                  WHERE USER_DBID=? AND KARMA=? AND CHARACTER_CID<>?",
                params![self.user_id, dbid, character_cid],
            )?;
        }
        transaction.execute(
            "INSERT INTO tb_equip_mount
                (USER_DBID, CHARACTER_CID, ACC_HEAD, ACC_CHEST, ACC_LEG, ACC_HAND, ACC_FOOT,
                 TALISMAN_1, TALISMAN_2, KARMA, VEHICLE)
             VALUES (?,?,0,0,0,0,0,0,0,?,0)
             ON CONFLICT(USER_DBID, CHARACTER_CID) DO UPDATE SET KARMA=excluded.KARMA",
            params![self.user_id, character_cid, dbid],
        )?;
        transaction.commit()?;
        self.touch();
        Ok(())
    }

    // --------------------------------------------------------------- costumes

    pub fn costumes(&self) -> Result<Vec<Costume>> {
        let mut statement = self.conn().prepare(
            "SELECT COSTUME_DBID, COSTUME_CID, EQUIP_CHARACTER_CID, PARTS_ON, IS_NEW
               FROM tb_costume WHERE USER_DBID=? ORDER BY COSTUME_CID, COSTUME_DBID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok(Costume {
                dbid: row.get::<_, i64>(0)?.to_string(),
                item: Item::fallback(0, "costume"),
                cid: row.get(1)?,
                equip_character_cid: row.get(2)?,
                parts_on: row.get(3)?,
                is_new: row.get::<_, i64>(4)? != 0,
                hero: None,
                hero_item: None,
                slot: None,
                portrait: None,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            let mut costume = row?;
            costume.item = self.catalog.lookup_hint(costume.cid, "costume");
            if let Some(info) = GameData::shared().costume(costume.cid) {
                costume.hero = Some(info.hero);
                costume.hero_item = Some(self.catalog.lookup_hint(info.hero, "character"));
                costume.slot = Some(info.slot.clone());
                costume.portrait = (info.x != 0 || info.y != 0).then_some(IconRef {
                    x: info.x,
                    y: info.y,
                });
            }
            out.push(costume);
        }
        Ok(out)
    }

    pub fn costume_catalog(&self) -> Result<Vec<CatalogEntry>> {
        let owned: std::collections::HashSet<i64> = self
            .costumes()?
            .into_iter()
            .map(|costume| costume.cid)
            .collect();
        Ok(self
            .catalog
            .entries_in("costume")
            .into_iter()
            .map(|item| CatalogEntry {
                owned: owned.contains(&item.cid),
                item,
            })
            .collect())
    }

    pub fn unlock_costume(&mut self, cid: i64) -> Result<bool> {
        Ok(self.unlock_costumes(&[cid])? == 1)
    }

    /// Unlocks every costume listed that the save does not own yet, in one
    /// transaction. Returns how many it added.
    pub fn unlock_costumes(&mut self, cids: &[i64]) -> Result<i64> {
        for &cid in cids {
            if self.catalog.lookup(cid).category != "costume" {
                return Err(Error::invalid(format!("CID {cid} is not a costume")));
            }
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut added = 0;
        for &cid in cids {
            if self.add_costume(cid)? {
                added += 1;
            }
        }
        transaction.commit()?;
        if added > 0 {
            self.touch();
        }
        Ok(added)
    }

    /// Adds a costume row unless the save already owns the costume.
    fn add_costume(&self, cid: i64) -> Result<bool> {
        let exists: i64 = self.conn().query_row(
            "SELECT count(*) FROM tb_costume WHERE USER_DBID=? AND COSTUME_CID=?",
            params![self.user_id, cid],
            |row| row.get(0),
        )?;
        if exists > 0 {
            return Ok(false);
        }
        let next = self.mint_id("tb_costume", "COSTUME_DBID")?;
        self.conn().execute(
            "INSERT INTO tb_costume
                (COSTUME_DBID, USER_DBID, COSTUME_CID, EQUIP_CHARACTER_CID,
                 CREATED_DATE, PARTS_ON, IS_NEW)
             VALUES (?,?,?,0,CAST(strftime('%s','now','localtime') AS INTEGER),1,1)",
            params![next, self.user_id, cid],
        )?;
        Ok(true)
    }

    pub fn equip_costume(&mut self, dbid: i64, character_cid: i64) -> Result<()> {
        if character_cid != 0 {
            self.require_character(character_cid)?;
        }
        let (cid, current_wearer): (i64, i64) = self
            .conn()
            .query_row(
                "SELECT COSTUME_CID, EQUIP_CHARACTER_CID FROM tb_costume
                  WHERE USER_DBID=? AND COSTUME_DBID=?",
                params![self.user_id, dbid],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| Error::invalid("that costume is not owned in this save"))?;
        let data = GameData::shared();
        let info = data.costume(cid);
        if character_cid != 0
            && let Some(info) = info
            && info.hero != character_cid
        {
            return Err(Error::invalid("that costume belongs to another hero"));
        }
        if current_wearer == character_cid {
            return Ok(());
        }
        let transaction = self.conn().unchecked_transaction()?;
        if character_cid != 0
            && let Some(info) = info
        {
            // Unequip any other costume of the same slot already worn by this hero.
            let mut stmt = transaction.prepare(
                "SELECT COSTUME_DBID, COSTUME_CID FROM tb_costume
                  WHERE USER_DBID=? AND EQUIP_CHARACTER_CID=? AND COSTUME_DBID<>?",
            )?;
            let worn: Vec<(i64, i64)> = stmt
                .query_map(params![self.user_id, character_cid, dbid], |row| {
                    Ok((row.get(0)?, row.get(1)?))
                })?
                .collect::<std::result::Result<_, _>>()?;
            drop(stmt);
            for (other_dbid, other_cid) in worn {
                if data
                    .costume(other_cid)
                    .is_some_and(|other| other.slot == info.slot)
                {
                    transaction.execute(
                        "UPDATE tb_costume SET EQUIP_CHARACTER_CID=0
                          WHERE USER_DBID=? AND COSTUME_DBID=?",
                        params![self.user_id, other_dbid],
                    )?;
                }
            }
        }
        transaction.execute(
            "UPDATE tb_costume SET EQUIP_CHARACTER_CID=? WHERE USER_DBID=? AND COSTUME_DBID=?",
            params![character_cid, self.user_id, dbid],
        )?;
        transaction.commit()?;
        self.touch();
        Ok(())
    }

    // ---------------------------------------------------------------- mounts

    pub fn mounts(&self) -> Result<Vec<Vehicle>> {
        let wearers = self.single_slot_wearers("VEHICLE")?;
        let mut statement = self.conn().prepare(
            "SELECT VEHICLE_DBID, VEHICLE_CID FROM tb_vehicle
              WHERE USER_DBID=? ORDER BY VEHICLE_CID, VEHICLE_DBID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            let dbid: i64 = row.get(0)?;
            Ok(Vehicle {
                dbid: dbid.to_string(),
                item: Item::fallback(0, "mount"),
                cid: row.get(1)?,
                equipped_by: wearers.get(&dbid).copied(),
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            let mut vehicle = row?;
            vehicle.item = self.catalog.lookup_hint(vehicle.cid, "mount");
            out.push(vehicle);
        }
        Ok(out)
    }

    fn loadout_vehicle(&self, dbid: i64) -> Result<Option<LoadoutEntry>> {
        let cid: Option<i64> = self
            .conn()
            .query_row(
                "SELECT VEHICLE_CID FROM tb_vehicle WHERE USER_DBID=? AND VEHICLE_DBID=?",
                params![self.user_id, dbid],
                |row| row.get(0),
            )
            .optional()?;
        Ok(cid.map(|cid| LoadoutEntry {
            dbid: dbid.to_string(),
            item: self.catalog.lookup_hint(cid, "mount"),
            enchant_level: 0,
        }))
    }

    pub fn mount_catalog(&self) -> Result<Vec<CatalogEntry>> {
        let owned: std::collections::HashSet<i64> = self
            .mounts()?
            .into_iter()
            .map(|vehicle| vehicle.cid)
            .collect();
        Ok(self
            .catalog
            .entries_in("mount")
            .into_iter()
            .map(|item| CatalogEntry {
                owned: owned.contains(&item.cid),
                item,
            })
            .collect())
    }

    pub fn unlock_mount(&mut self, cid: i64) -> Result<bool> {
        Ok(self.unlock_mounts(&[cid])? == 1)
    }

    /// Unlocks every familiar listed that the save does not own yet, in one
    /// transaction. Returns how many it added.
    pub fn unlock_mounts(&mut self, cids: &[i64]) -> Result<i64> {
        for &cid in cids {
            if self.catalog.lookup(cid).category != "mount" {
                return Err(Error::invalid(format!("CID {cid} is not a mount")));
            }
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut added = 0;
        for &cid in cids {
            if self.add_mount(cid)? {
                added += 1;
            }
        }
        transaction.commit()?;
        if added > 0 {
            self.touch();
        }
        Ok(added)
    }

    /// Adds a familiar row unless the save already owns the familiar.
    fn add_mount(&self, cid: i64) -> Result<bool> {
        let exists: i64 = self.conn().query_row(
            "SELECT count(*) FROM tb_vehicle WHERE USER_DBID=? AND VEHICLE_CID=?",
            params![self.user_id, cid],
            |row| row.get(0),
        )?;
        if exists > 0 {
            return Ok(false);
        }
        let next = self.mint_id("tb_vehicle", "VEHICLE_DBID")?;
        self.conn().execute(
            "INSERT INTO tb_vehicle (VEHICLE_DBID, USER_DBID, VEHICLE_CID, CREATED_DATE)
             VALUES (?,?,?,CAST(strftime('%s','now','localtime') AS INTEGER))",
            params![next, self.user_id, cid],
        )?;
        Ok(true)
    }

    pub fn equip_mount(&mut self, character_cid: i64, dbid: i64) -> Result<()> {
        self.require_character(character_cid)?;
        if dbid != 0 {
            let owned: i64 = self.conn().query_row(
                "SELECT count(*) FROM tb_vehicle WHERE USER_DBID=? AND VEHICLE_DBID=?",
                params![self.user_id, dbid],
                |row| row.get(0),
            )?;
            if owned == 0 {
                return Err(Error::invalid("that mount is not owned in this save"));
            }
        }
        let transaction = self.conn().unchecked_transaction()?;
        if dbid != 0 {
            transaction.execute(
                "UPDATE tb_equip_mount SET VEHICLE=0
                  WHERE USER_DBID=? AND VEHICLE=? AND CHARACTER_CID<>?",
                params![self.user_id, dbid, character_cid],
            )?;
        }
        transaction.execute(
            "INSERT INTO tb_equip_mount
                (USER_DBID, CHARACTER_CID, ACC_HEAD, ACC_CHEST, ACC_LEG, ACC_HAND, ACC_FOOT,
                 TALISMAN_1, TALISMAN_2, KARMA, VEHICLE)
             VALUES (?,?,0,0,0,0,0,0,0,0,?)
             ON CONFLICT(USER_DBID, CHARACTER_CID) DO UPDATE SET VEHICLE=excluded.VEHICLE",
            params![self.user_id, character_cid, dbid],
        )?;
        transaction.commit()?;
        self.touch();
        Ok(())
    }

    // ---------------------------------------------------------------- titles

    pub fn titles(&self) -> Result<Vec<TitleEntry>> {
        let mut bits = HashMap::new();
        let mut favorites = HashMap::new();
        {
            let mut statement = self.conn().prepare(
                "SELECT CATEGORY, BIT_FIELD, FAV_BIT_FIELD FROM tb_title WHERE USER_DBID=?",
            )?;
            let rows = statement.query_map(params![self.user_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, Option<i64>>(1)?.unwrap_or(0),
                    row.get::<_, Option<i64>>(2)?.unwrap_or(0),
                ))
            })?;
            for row in rows {
                let (category, field, fav) = row?;
                bits.insert(category, field as u64);
                favorites.insert(category, fav as u64);
            }
        }
        Ok(self
            .catalog
            .titles()
            .iter()
            .map(|title| {
                let category = title.id / 64;
                let bit = title.id % 64;
                TitleEntry {
                    id: title.id,
                    category,
                    bit,
                    name_fr: title.name_fr.clone(),
                    name_en: title.name_en.clone(),
                    color: title.color.clone(),
                    stats: title.stats.clone(),
                    unlocked: bit_is_set(&bits, category, bit),
                    favorite: bit_is_set(&favorites, category, bit),
                }
            })
            .collect())
    }

    fn favorite_title_bits(&self) -> Result<HashMap<i64, u64>> {
        let mut statement = self
            .conn()
            .prepare("SELECT CATEGORY, FAV_BIT_FIELD FROM tb_title WHERE USER_DBID=?")?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<i64>>(1)?.unwrap_or(0),
            ))
        })?;
        let mut out = HashMap::new();
        for row in rows {
            let (category, field) = row?;
            out.insert(category, field as u64);
        }
        Ok(out)
    }

    pub fn set_title_unlocked(&mut self, id: i64, unlocked: bool) -> Result<()> {
        if id < 0 || !self.catalog.has_title(id) {
            return Err(Error::invalid(format!("unknown title id {id}")));
        }
        let category = id / 64;
        let bit = id % 64;
        let current = self.read_bitmask("tb_title", category)?;
        let field = set_bit(current, bit, unlocked);
        if unlocked {
            if field == current {
                return Ok(());
            }
            self.upsert_title_field(category, field)?;
        } else {
            // A locked title cannot stay favorited or selected: the game would
            // show a title the account no longer owns. Keep every other
            // favorite in the category untouched.
            let favorites = self
                .favorite_title_bits()?
                .get(&category)
                .copied()
                .unwrap_or(0);
            let next_favorites = set_bit(favorites, bit, false);
            let transaction = self.conn().unchecked_transaction()?;
            self.upsert_title_fields(category, field, next_favorites)?;
            let cleared = transaction.execute(
                "UPDATE tb_user SET TITLE_CID=0 WHERE USER_DBID=? AND TITLE_CID=?",
                params![self.user_id, id],
            )?;
            transaction.commit()?;
            if field == current && next_favorites == favorites && cleared == 0 {
                return Ok(());
            }
        }
        self.touch();
        Ok(())
    }

    pub fn unlock_all_titles(&mut self) -> Result<i64> {
        let mut masks: HashMap<i64, u64> = HashMap::new();
        for title in self.catalog.titles() {
            *masks.entry(title.id / 64).or_default() |= 1u64 << (title.id % 64);
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut changed = false;
        for (category, mask) in &masks {
            let current = self.read_bitmask("tb_title", *category)?;
            let next = current | mask;
            if next != current {
                self.upsert_title_field(*category, next)?;
                changed = true;
            }
        }
        transaction.commit()?;
        if changed {
            self.touch();
        }
        Ok(masks.len() as i64)
    }

    fn upsert_title_field(&self, category: i64, field: u64) -> Result<()> {
        self.conn().execute(
            "INSERT INTO tb_title (USER_DBID, CATEGORY, BIT_FIELD, FAV_BIT_FIELD) VALUES (?,?,?,0)
             ON CONFLICT(USER_DBID, CATEGORY) DO UPDATE SET BIT_FIELD=excluded.BIT_FIELD",
            params![self.user_id, category, field as i64],
        )?;
        Ok(())
    }

    fn upsert_title_fields(&self, category: i64, field: u64, favorites: u64) -> Result<()> {
        self.conn().execute(
            "INSERT INTO tb_title (USER_DBID, CATEGORY, BIT_FIELD, FAV_BIT_FIELD) VALUES (?,?,?,?)
             ON CONFLICT(USER_DBID, CATEGORY) DO UPDATE SET
                 BIT_FIELD=excluded.BIT_FIELD,
                 FAV_BIT_FIELD=excluded.FAV_BIT_FIELD",
            params![self.user_id, category, field as i64, favorites as i64],
        )?;
        Ok(())
    }

    // --------------------------------------------------------------- recipes

    pub fn recipes(&self) -> Result<Vec<Recipe>> {
        let bits = self.bitmask_map("tb_switch")?;
        let owned_by_cid = self.stackable_counts()?;
        let mut owned_by_group: HashMap<i64, i64> = HashMap::new();
        for (cid, count) in &owned_by_cid {
            if let Ok(group) = self.catalog.lookup(*cid).group.parse::<i64>() {
                *owned_by_group.entry(group).or_default() += count;
            }
        }
        let mut out = Vec::with_capacity(self.catalog.recipes().len());
        for seed in self.catalog.recipes() {
            let category = seed.key / 64;
            let bit = seed.key % 64;
            let mut ingredients: Vec<RecipeIngredient> = Vec::new();
            let mut index: HashMap<(&str, i64), usize> = HashMap::new();
            for ingredient in &seed.ingredients {
                let key = (ingredient.kind.as_str(), ingredient.id);
                if let Some(&position) = index.get(&key) {
                    ingredients[position].qty += 1;
                    continue;
                }
                let resolved = match ingredient.kind.as_str() {
                    "item" => {
                        let item = self.catalog.lookup(ingredient.id);
                        RecipeIngredient {
                            kind: "item".into(),
                            id: ingredient.id,
                            name_fr: item.name_fr.clone(),
                            name_en: item.name_en.clone(),
                            qty: 1,
                            owned: owned_by_cid.get(&ingredient.id).copied().unwrap_or(0),
                            icon_cid: Some(item.cid),
                            icon_path: item.icon_path.clone(),
                        }
                    }
                    _ => {
                        let label = self.catalog.category(&ingredient.id.to_string());
                        let icon_cid = self.catalog.ingredient_icon(ingredient.id);
                        RecipeIngredient {
                            kind: "type".into(),
                            id: ingredient.id,
                            name_fr: label
                                .map(|label| label.label_fr.clone())
                                .unwrap_or_else(|| format!("Category {}", ingredient.id)),
                            name_en: label
                                .map(|label| label.label_en.clone())
                                .unwrap_or_else(|| format!("Category {}", ingredient.id)),
                            qty: 1,
                            owned: owned_by_group.get(&ingredient.id).copied().unwrap_or(0),
                            icon_cid,
                            icon_path: icon_cid
                                .map(|cid| self.catalog.lookup(cid).icon_path)
                                .unwrap_or_default(),
                        }
                    }
                };
                index.insert(key, ingredients.len());
                ingredients.push(resolved);
            }
            let dish = seed
                .dishes
                .first()
                .map(|cid| self.catalog.lookup_hint(*cid, "food"))
                .unwrap_or_else(|| Item::fallback(0, "food"));
            out.push(Recipe {
                key: seed.key,
                category,
                bit,
                tool: seed.tool.clone(),
                known: bit_is_set(&bits, category, bit),
                ingredients,
                dish,
                dishes: seed.dishes.clone(),
                effect_name: seed.effect_name.clone(),
                effects: seed.effects.clone(),
            });
        }
        Ok(out)
    }

    fn stackable_counts(&self) -> Result<HashMap<i64, i64>> {
        let mut statement = self
            .conn()
            .prepare("SELECT ITEM_CID, STACK_CNT FROM tb_stackable_item WHERE USER_DBID=?")?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
        })?;
        let mut out = HashMap::new();
        for row in rows {
            let (cid, count) = row?;
            out.insert(cid, count);
        }
        Ok(out)
    }

    pub fn set_recipe_known(&mut self, key: i64, known: bool) -> Result<()> {
        if self.catalog.recipe(key).is_none() {
            return Err(Error::invalid(format!("unknown recipe key {key}")));
        }
        let category = key / 64;
        let bit = key % 64;
        let current = self.read_bitmask("tb_switch", category)?;
        let field = set_bit(current, bit, known);
        if field == current {
            return Ok(());
        }
        self.conn().execute(
            "INSERT INTO tb_switch (USER_DBID, CATEGORY, BIT_FIELD) VALUES (?,?,?)
             ON CONFLICT(USER_DBID, CATEGORY) DO UPDATE SET BIT_FIELD=excluded.BIT_FIELD",
            params![self.user_id, category, field as i64],
        )?;
        self.touch();
        Ok(())
    }

    pub fn unlock_all_recipes(&mut self) -> Result<i64> {
        let mut masks: HashMap<i64, u64> = HashMap::new();
        for recipe in self.catalog.recipes() {
            *masks.entry(recipe.key / 64).or_default() |= 1u64 << (recipe.key % 64);
        }
        let transaction = self.conn().unchecked_transaction()?;
        let mut changed = false;
        {
            let mut upsert = transaction.prepare(
                "INSERT INTO tb_switch (USER_DBID, CATEGORY, BIT_FIELD) VALUES (?,?,?)
                 ON CONFLICT(USER_DBID, CATEGORY) DO UPDATE SET BIT_FIELD=excluded.BIT_FIELD",
            )?;
            for (category, mask) in &masks {
                let current = self.read_bitmask("tb_switch", *category)?;
                let next = current | mask;
                if next != current {
                    upsert.execute(params![self.user_id, category, next as i64])?;
                    changed = true;
                }
            }
        }
        transaction.commit()?;
        if changed {
            self.touch();
        }
        Ok(masks.len() as i64)
    }

    // ------------------------------------------------------------------ bits

    fn bitmask_map(&self, table: &str) -> Result<HashMap<i64, u64>> {
        let mut statement = self.conn().prepare(&format!(
            "SELECT CATEGORY, BIT_FIELD FROM {table} WHERE USER_DBID=?"
        ))?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<i64>>(1)?.unwrap_or(0),
            ))
        })?;
        let mut out = HashMap::new();
        for row in rows {
            let (category, field) = row?;
            out.insert(category, field as u64);
        }
        Ok(out)
    }

    fn read_bitmask(&self, table: &str, category: i64) -> Result<u64> {
        let field: Option<i64> = self
            .conn()
            .query_row(
                &format!("SELECT BIT_FIELD FROM {table} WHERE USER_DBID=? AND CATEGORY=?"),
                params![self.user_id, category],
                |row| row.get(0),
            )
            .optional()?
            .flatten();
        Ok(field.unwrap_or(0) as u64)
    }

    /// Costume and mount instance ids look random in real saves and fit a
    /// uint32; mint one that is free in the target table.
    fn mint_id(&self, table: &str, column: &str) -> Result<i64> {
        for _ in 0..1000 {
            let candidate = i64::from(rand::random::<u32>().max(1));
            let taken: i64 = self.conn().query_row(
                &format!("SELECT count(*) FROM {table} WHERE {column}=?"),
                params![candidate],
                |row| row.get(0),
            )?;
            if taken == 0 {
                return Ok(candidate);
            }
        }
        Err(Error::invalid("could not allocate a free instance id"))
    }

    fn require_character(&self, cid: i64) -> Result<()> {
        if cid <= 0 {
            return Err(Error::invalid("choose a character first"));
        }
        let owned: i64 = self.conn().query_row(
            "SELECT count(*) FROM tb_character WHERE USER_DBID=? AND CHARACTER_CID=?",
            params![self.user_id, cid],
            |row| row.get(0),
        )?;
        if owned == 0 {
            return Err(Error::invalid("that character is not owned in this save"));
        }
        Ok(())
    }
}

// -------------------------------------------------------------------- types

/// The rewards of one quest.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestRewards {
    pub quest_id: i64,
    pub category: String,
    pub name_en: String,
    pub name_fr: String,
    pub gold: i64,
    /// Mercenary Corps EXP. Never granted: it would move the corps level
    /// without the level's own rewards.
    pub adv_exp: i64,
    pub items: Vec<RewardItem>,
    /// Why the editor cannot complete this quest, for a quest in progress.
    pub blocked: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardItem {
    pub item: Item,
    pub count: i64,
    pub route: RewardRoute,
}

/// How the editor can hand a reward item out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RewardRoute {
    Currency,
    /// A `tb_stackable_item` count.
    Stack,
    /// A `tb_vehicle` row, through the same path as unlocking a mount.
    Mount,
    /// A title bit in `tb_title`; a title's item CID is its title ID.
    Title,
    /// A hero item: the hero joins the roster.
    Hero,
    /// A cooked dish: a `tb_cook_item` stack.
    Dish,
    /// Equipment the game data can roll: one new `tb_equipment` row per piece.
    Equipment,
    /// Mercenary Corps EXP (`PAY_ADV_EXP`): added to `tb_advent_status`, which
    /// levels the corps up the way completing a quest does.
    CorpsExp,
    /// A karma: one new `tb_karma` row per karma.
    Karma,
    /// A costume: a `tb_costume` row, through the same path as unlocking one.
    Costume,
    /// Hero items the game data does not map to a hero, and anything else.
    None,
}

/// A growth.json hero source (`shop`, `quest:<id>`, `joins:<id>`) with the
/// quest's own name, which carries the number the game shows.
/// Where a hero first comes in the story: the earliest main quest that brings
/// them, by its number in the story. A side quest sorts after every main
/// quest, and a shop-only hero after every quest.
fn story_position(growth: &Growth, hero: &HeroEntry) -> (i64, i64) {
    hero.sources
        .iter()
        .filter_map(|source| match source {
            HeroSource::Quest(quest) => Some(match growth.main_quest(quest.quest_id) {
                Some(main) => (0, main.number),
                None => (1, quest.quest_id),
            }),
            HeroSource::Shop => None,
        })
        .min()
        .unwrap_or((2, 0))
}

fn hero_source(source: &str) -> HeroSource {
    let quest_id = source
        .split_once(':')
        .and_then(|(_, id)| id.parse::<i64>().ok());
    match quest_id {
        None => HeroSource::Shop,
        Some(quest_id) => {
            let quest = Growth::shared().quest(quest_id);
            HeroSource::Quest(QuestRef {
                quest_id,
                name_en: quest.map_or_else(|| quest_id.to_string(), |quest| quest.name_en.clone()),
                name_fr: quest.map_or_else(|| quest_id.to_string(), |quest| quest.name_fr.clone()),
            })
        }
    }
}

/// Picks one row by weight, skipping rows whose stat is already `taken`.
fn roll_stat<'a>(
    rng: &mut impl rand::Rng,
    choices: &'a [crate::growth::StatChoice],
    taken: &[&str],
) -> Option<&'a crate::growth::StatChoice> {
    let open: Vec<&crate::growth::StatChoice> = choices
        .iter()
        .filter(|choice| !taken.contains(&choice.2.as_str()))
        .collect();
    let total: i64 = open.iter().map(|choice| choice.1).sum();
    if total <= 0 {
        return None;
    }
    let mut pick = rng.gen_range(0..total);
    open.into_iter().find(|choice| {
        pick -= choice.1;
        pick < 0
    })
}

fn reward_route(item: &Item) -> RewardRoute {
    if item.kind == "PAY_ADV_EXP" {
        RewardRoute::CorpsExp
    } else if item.category == "currency" {
        RewardRoute::Currency
    } else if item.category == "mount" {
        RewardRoute::Mount
    } else if item.kind == "ACCOUNT_TITLE" {
        RewardRoute::Title
    } else if Growth::shared().hero_for_item(item.cid).is_some() {
        RewardRoute::Hero
    } else if item.category == "food" {
        RewardRoute::Dish
    } else if Growth::shared().equipment(item.cid).is_some() {
        RewardRoute::Equipment
    } else if item.kind == "KARMA" {
        RewardRoute::Karma
    } else if item.category == "costume" {
        RewardRoute::Costume
    } else if item.is_stackable() {
        RewardRoute::Stack
    } else {
        RewardRoute::None
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardCount {
    pub item: Item,
    pub count: i64,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardGrant {
    pub granted: Vec<RewardCount>,
    pub not_granted: Vec<RewardCount>,
    pub adv_exp_not_granted: i64,
}

/// Adds `count` of an item to a reward list, merging repeats.
fn note(list: &mut Vec<RewardCount>, item: Item, count: i64) {
    match list.iter_mut().find(|seen| seen.item.cid == item.cid) {
        Some(seen) => seen.count += count,
        None => list.push(RewardCount { item, count }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestRef {
    pub quest_id: i64,
    pub name_en: String,
    pub name_fr: String,
}

/// A hero the game hands out, for the recruit list.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroEntry {
    pub cid: i64,
    /// The hero's item, for its name and icon.
    pub item: Item,
    pub sources: Vec<HeroSource>,
    pub owned: bool,
}

/// Where the game hands a hero out: the shop, or a quest (as a reward item
/// or by joining the team during it; both arrive by completing the quest).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum HeroSource {
    Shop,
    Quest(QuestRef),
}

/// What completing a quest did.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestCompletion {
    pub grant: RewardGrant,
    /// Heroes the quest brought onto the roster.
    pub joined: Vec<Item>,
    pub levels_gained: i64,
    pub new_grade: Option<i64>,
    /// The quests the completion started.
    pub started: Vec<QuestRef>,
}

/// Growth ceilings for one hero, karma or the Mercenary Corps. Existing values
/// above a ceiling stay editable because every setter uses `max(limit,
/// current)`; the EXP range already includes the current value.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrowthLimits {
    /// The row's `ASCEND`, clamped to the stages its grade unlocks.
    pub stage: i64,
    /// The breakthrough stages the grade unlocks, the ascension cap.
    pub ascend: i64,
    /// The last breakthrough the region's live servers allow.
    pub max_stage: i64,
    /// The level cap at this stage.
    pub level: i64,
    /// The lowest EXP the row's current level allows.
    pub exp_min: i64,
    /// The highest EXP the row's current level allows. A row at its level cap
    /// sits at the level's start, because the game refunds EXP past the cap.
    pub exp: i64,
    pub transcend: i64,
    /// Active skills, slots 1–4.
    pub skill_low: i64,
    /// Basic skills, slots 5–7.
    pub skill_mid: i64,
    /// The special 801 slot.
    pub skill_special: i64,
}

/// What [`Game::max_character`] did.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MaxedHero {
    pub level: i64,
    pub skills_raised: i64,
}

/// Whether a hero or karma at `level` may break through from stage `current`
/// to `value`: the game allows one stage at a time, once the level reaches the
/// current stage's cap (20, then 30, 40 and so on).
fn breakthrough_ready(level: i64, current: i64, value: i64) -> Result<()> {
    if value > current + 1 {
        return Err(Error::invalid(format!(
            "break through one stage at a time: {} comes before {value}",
            current + 1
        )));
    }
    let cap = Growth::shared().level_cap(current);
    if level < cap {
        return Err(Error::invalid(format!(
            "breakthrough {value} needs level {cap}; raise the level first"
        )));
    }
    Ok(())
}

fn hero_limits(level: i64, exp: i64, ascend: i64, grade: i64) -> GrowthLimits {
    let growth = Growth::shared();
    let unlocked = growth.max_character_stage(grade, REGION);
    let stage = ascend.clamp(0, unlocked);
    let cap = growth.level_cap(stage);
    let (low, high) = growth::exp_range(growth.hero_exp(), level, cap).unwrap_or((exp, exp));
    let skill = |type_value| {
        growth
            .skill_cap(type_value, stage, SKILL_REGION)
            .unwrap_or(0)
    };
    GrowthLimits {
        stage,
        ascend: unlocked,
        max_stage: growth.region(REGION).max_character_ascend,
        level: cap,
        exp_min: low.min(exp),
        exp: high.max(exp),
        transcend: growth.max_character_transcend(),
        skill_low: skill(1),
        skill_mid: skill(5),
        skill_special: skill(801),
    }
}

/// Karma has no level column: its EXP is a running total in the table for
/// its rarity, so the EXP cap is the EXP that starts the stage's level cap.
fn karma_limits(cid: i64, exp: i64, ascend: i64, grade: i64) -> GrowthLimits {
    let growth = Growth::shared();
    let unlocked = growth.max_karma_stage(grade, REGION);
    let stage = ascend.clamp(0, unlocked);
    let cap = growth.level_cap(stage);
    let table = growth.karma_exp(cid);
    let high = growth::start_exp(table, cap)
        .or_else(|| table.last().copied())
        .unwrap_or(exp);
    GrowthLimits {
        stage,
        ascend: unlocked,
        max_stage: growth.region(REGION).max_karma_ascend,
        level: cap,
        exp_min: 0,
        exp: high,
        transcend: growth.max_karma_transcend(),
        skill_low: 0,
        skill_mid: 0,
        skill_special: 0,
    }
}

/// The Mercenary Corps has no breakthrough; its level caps at the region's
/// live maximum.
fn corps_limits(level: i64, exp: i64) -> GrowthLimits {
    let growth = Growth::shared();
    let cap = growth.region(REGION).max_advent_level;
    let (low, high) = growth::exp_range(growth.advent_exp(), level, cap).unwrap_or((exp, exp));
    GrowthLimits {
        stage: 0,
        ascend: 0,
        max_stage: 0,
        level: cap,
        exp_min: low.min(exp),
        exp: high.max(exp),
        transcend: 0,
        skill_low: 0,
        skill_mid: 0,
        skill_special: 0,
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub account_id: i64,
    pub player_name: String,
    pub adventure_grade: i64,
    pub adventure_level: i64,
    pub adventure_exp: i64,
    pub play_time: i64,
    pub region_cid: i64,
    pub section_uid: i64,
    pub stamina: i64,
    pub max_stamina: i64,
    pub title_cid: i64,
    pub created_at: String,
    pub last_login: String,
    pub last_logout: String,
    pub position: [i64; 3],
    pub counts: Counts,
    pub currencies: Vec<Currency>,
    /// Breakthrough stages the grade unlocks, the ascension cap for every row.
    pub max_ascend: i64,
    /// The grade's rank name in the game's English and French strings.
    pub adventure_rank_en: String,
    pub adventure_rank_fr: String,
    /// Promotion quests the save records as complete, out of the region's
    /// total. Each one should match a grade above 1.
    pub promotions_completed: i64,
    pub promotions_total: i64,
    pub adventure_limits: GrowthLimits,
    pub story: Story,
}

/// Main-story progress, from the quest tables the save records.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Story {
    pub completed: i64,
    pub total: i64,
    /// The quest in progress, or the first one not done.
    pub current: Option<growth::MainQuest>,
    pub next_promotion: Option<NextPromotion>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NextPromotion {
    pub grade: i64,
    pub rank_en: String,
    pub rank_fr: String,
    /// The main quest the exam waits for.
    pub requires: growth::MainQuest,
    pub story_done: bool,
}

struct OverviewUser {
    account_id: i64,
    region_cid: i64,
    section_uid: i64,
    position: [i64; 3],
    stamina: i64,
    max_stamina: i64,
    title_cid: i64,
    last_login: String,
    last_logout: String,
    created_at: String,
}

#[derive(Default)]
struct AdventStatus {
    grade: i64,
    level: i64,
    exp: i64,
    name: String,
    play_time: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    pub characters: i64,
    pub currencies: i64,
    pub stackables: i64,
    pub equipment: i64,
    pub gems: i64,
    pub karma: i64,
    pub costumes: i64,
    pub mounts: i64,
    pub titles_unlocked: i64,
    pub titles_total: i64,
    pub recipes_known: i64,
    pub recipes_total: i64,
    pub quests_completed: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Currency {
    pub item: Item,
    pub amount: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stack {
    pub item: Item,
    pub kind: String,
    pub id: String,
    pub count: i64,
    /// The inventory tab, category, texts and stars the game's bag shows.
    pub card: ItemCard,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Character {
    pub item: Item,
    pub cid: i64,
    pub level: i64,
    pub exp: i64,
    pub ascend: i64,
    pub hp: i64,
    pub transcend: i64,
    pub transcend_total: i64,
    pub soldier_grade: i64,
    pub soldier_grade_point: i64,
    pub created_at: i64,
    /// False for a story hero whose row the game seeded but who has not
    /// joined the team yet.
    pub joined: bool,
    pub limits: GrowthLimits,
    /// The hero's trait (`CharacterAbilityType`), named and with its emblem.
    pub trait_info: Option<TraitInfo>,
    /// The hero screen's stats, from the game's own formulas and what the
    /// hero wears.
    pub stats: Option<HeroStats>,
    /// The Information screen's quote and story.
    pub quote: Option<Text>,
    pub bio: Option<Text>,
    /// The six Awaken steps.
    pub awaken: Vec<AwakenStep>,
    /// The CLOTH costume the hero wears; `item` then carries its portrait.
    pub costume_cid: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub type_value: i64,
    pub level: i64,
    /// Whether the save has a `tb_skill_growth` row for this slot.
    pub saved: bool,
    /// Whether the editor may write this slot's level.
    pub editable: bool,
    /// The game's name, description and icon for the slot, when known.
    pub info: Option<SkillSeed>,
    /// The effect the skill applies, as the game names and badges it.
    pub effect: Option<SkillEffect>,
    /// The disc colour (`#rrggbb`): the effect's, or the game's ATTACK colour.
    pub color: String,
    /// The slot's label on the Skill screen: Active 1, Signal A, Master …
    pub label: Option<Text>,
    /// The Skill screen's lines at this level (at level 1 for a slot the save
    /// lacks): SkillDesc 1 the description, 2 the damage, 3 the status effect
    /// inflicted, 4 the notes such as Activation Conditions.
    pub lines: Vec<SkillLine>,
    /// What raising the skill one level costs, as the Skill screen lists it.
    pub next: Option<SkillCost>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillLine {
    /// The SkillDesc column, 1 to 4.
    pub kind: String,
    pub text: Text,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillCost {
    pub level: i64,
    pub gold: i64,
    pub gold_owned: i64,
    /// The breakthrough the level needs.
    pub ascend: Option<i64>,
    pub items: Vec<CostItem>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CostItem {
    pub item: Item,
    pub count: i64,
    pub owned: i64,
}

/// A game text, or none when the game has none.
fn text_of(en: &str, fr: &str) -> Option<Text> {
    (!en.is_empty()).then(|| Text {
        en: en.to_string(),
        fr: fr.to_string(),
    })
}

impl Game<'_> {
    /// The CLOTH costume each hero wears; wearing one switches the hero's
    /// portrait to the costume's (`CostumeData.SwitchIconChrPath`).
    fn worn_cloth(&self) -> Result<HashMap<i64, i64>> {
        if !table_columns(self.conn(), "tb_costume")?.contains("COSTUME_CID") {
            return Ok(HashMap::new());
        }
        let mut statement = self.conn().prepare(
            "SELECT EQUIP_CHARACTER_CID, COSTUME_CID FROM tb_costume
              WHERE USER_DBID=? AND EQUIP_CHARACTER_CID<>0 ORDER BY COSTUME_DBID",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
        })?;
        let data = GameData::shared();
        let mut out = HashMap::new();
        for row in rows {
            let (hero, cid) = row?;
            if data
                .costume(cid)
                .is_some_and(|costume| costume.slot == "CLOTH")
            {
                out.insert(hero, cid);
            }
        }
        Ok(out)
    }

    /// The hero's catalog entry, with the portrait of the costume it wears.
    fn hero_item(&self, cid: i64, cloth: &HashMap<i64, i64>) -> Item {
        let mut item = self.catalog.lookup_hint(cid, "character");
        let costume = cloth
            .get(&cid)
            .and_then(|costume| GameData::shared().costume(*costume));
        if let Some(costume) = costume
            && (costume.x != 0 || costume.y != 0)
        {
            item.icon_x = costume.x;
            item.icon_y = costume.y;
            item.icon = true;
        }
        item
    }

    fn reward_max_stamina(&self) -> Result<i64> {
        if !table_columns(self.conn(), "tb_user")?.contains("REWARD_MAX_STAMINA") {
            return Ok(0);
        }
        Ok(self
            .conn()
            .query_row(
                "SELECT REWARD_MAX_STAMINA FROM tb_user WHERE USER_DBID=?",
                params![self.user_id],
                |row| row.get::<_, Option<i64>>(0),
            )
            .optional()?
            .flatten()
            .unwrap_or(0))
    }

    /// Which hero wears each equipment instance.
    fn equipment_wearers(&self) -> Result<HashMap<i64, i64>> {
        if !table_columns(self.conn(), "tb_equip_mount")?.contains("ACC_HEAD") {
            return Ok(HashMap::new());
        }
        let mut statement = self.conn().prepare(
            "SELECT CHARACTER_CID, ACC_HEAD, ACC_CHEST, ACC_LEG, ACC_HAND, ACC_FOOT
               FROM tb_equip_mount WHERE USER_DBID=?",
        )?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                [
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, i64>(4)?,
                    row.get::<_, i64>(5)?,
                ],
            ))
        })?;
        let mut out = HashMap::new();
        for row in rows {
            let (hero, pieces) = row?;
            for dbid in pieces.into_iter().filter(|dbid| *dbid != 0) {
                out.insert(dbid, hero);
            }
        }
        Ok(out)
    }

    /// Which hero wears each karma or vehicle instance.
    fn single_slot_wearers(&self, column: &str) -> Result<HashMap<i64, i64>> {
        if !table_columns(self.conn(), "tb_equip_mount")?.contains(column) {
            return Ok(HashMap::new());
        }
        let mut statement = self.conn().prepare(&format!(
            "SELECT CHARACTER_CID, {column} FROM tb_equip_mount WHERE USER_DBID=? AND {column}<>0"
        ))?;
        let rows = statement.query_map(params![self.user_id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
        })?;
        let mut out = HashMap::new();
        for row in rows {
            let (hero, dbid) = row?;
            out.entry(dbid).or_insert(hero);
        }
        Ok(out)
    }

    /// Bulk-load every hero's worn equipment and karma in three queries total,
    /// avoiding N+1 PRAGMA and SELECT loops in `characters()`.
    fn worn_all(&self) -> Result<WornMap> {
        // A save without the slot or roll columns (older schemas, the test
        // fixture) wears nothing as far as the stats go.
        if !table_columns(self.conn(), "tb_equip_mount")?.contains("ACC_HEAD")
            || !table_columns(self.conn(), "tb_equipment")?.contains("MAIN_STAT_CID")
        {
            return Ok(HashMap::new());
        }
        let mut mounts: Vec<(i64, [i64; 5], i64)> = Vec::new();
        {
            let mut stmt = self.conn().prepare(
                "SELECT CHARACTER_CID, ACC_HEAD, ACC_CHEST, ACC_LEG, ACC_HAND, ACC_FOOT, KARMA
                   FROM tb_equip_mount WHERE USER_DBID=?",
            )?;
            let rows = stmt.query_map(params![self.user_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    [
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)?,
                        row.get::<_, i64>(5)?,
                    ],
                    row.get::<_, i64>(6)?,
                ))
            })?;
            for row in rows {
                mounts.push(row?);
            }
        }
        if mounts.is_empty() {
            return Ok(HashMap::new());
        }

        let mut gear_map: HashMap<i64, WornPiece> = HashMap::new();
        {
            let mut stmt = self.conn().prepare(
                "SELECT ITEM_DBID, ITEM_CID, ENCHANT_LEVEL, MAIN_STAT_CID,
                        SUB_STAT_CID1, SUB_STAT_CID2, SUB_STAT_CID3, SUB_STAT_CID4, SUB_STAT_CID5
                   FROM tb_equipment WHERE USER_DBID=? AND DELETED_DATE=0",
            )?;
            let rows = stmt.query_map(params![self.user_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    WornPiece {
                        cid: row.get(1)?,
                        enchant: row.get(2)?,
                        main_cid: row.get(3)?,
                        sub_cids: [
                            row.get(4)?,
                            row.get(5)?,
                            row.get(6)?,
                            row.get(7)?,
                            row.get(8)?,
                        ],
                    },
                ))
            })?;
            for row in rows {
                let (dbid, piece) = row?;
                gear_map.insert(dbid, piece);
            }
        }

        let mut karma_map: HashMap<i64, WornKarma> = HashMap::new();
        if self.table_exists("tb_karma")? {
            let growth = Growth::shared();
            let mut stmt = self.conn().prepare(
                "SELECT ITEM_DBID, ITEM_CID, EXP, ASCEND, TRANSCEND FROM tb_karma
                  WHERE USER_DBID=? AND DELETED_DATE=0",
            )?;
            let rows = stmt.query_map(params![self.user_id], |row| {
                let dbid: i64 = row.get(0)?;
                let cid: i64 = row.get(1)?;
                Ok((
                    dbid,
                    WornKarma {
                        cid,
                        level: growth::level_for_exp(growth.karma_exp(cid), row.get(2)?),
                        ascend: row.get(3)?,
                        transcend: row.get(4)?,
                    },
                ))
            })?;
            for row in rows {
                let (dbid, karma) = row?;
                karma_map.insert(dbid, karma);
            }
        }

        let mut out = HashMap::with_capacity(mounts.len());
        for (hero, slots, karma_dbid) in mounts {
            let pieces = slots
                .into_iter()
                .filter(|&dbid| dbid != 0)
                .filter_map(|dbid| gear_map.get(&dbid).copied())
                .collect();
            let karma = (karma_dbid != 0)
                .then(|| karma_map.get(&karma_dbid).copied())
                .flatten();
            out.insert(hero, (pieces, karma));
        }
        Ok(out)
    }

    /// What raising a hero's skill to `level` costs, from `PCSkillGrowthData`,
    /// with how much of each the save holds.
    fn skill_cost(
        &self,
        cid: i64,
        type_value: i64,
        level: i64,
        gold_owned: i64,
        owned_stacks: &HashMap<i64, i64>,
    ) -> Option<SkillCost> {
        // A level the game's content version does not have at any
        // breakthrough (active 8–10 in the Steam build) costs nothing to show.
        let top = Growth::shared().skill_cap(type_value, i64::MAX, SKILL_REGION);
        if top.is_some_and(|top| level > top) {
            return None;
        }
        let row = GameData::shared()
            .skill_tree(cid, type_value)
            .and_then(|tree| tree.levels.get((level - 1).max(0) as usize))
            .filter(|row| row.level == level)?;
        // A level with nothing to pay (level 1 of most slots) has no Required
        // Materials in the game either.
        if row.gold.unwrap_or(0) == 0 && row.items.is_empty() && row.ascend.is_none() {
            return None;
        }
        let items = row
            .items
            .iter()
            .map(|(item, count)| CostItem {
                item: self.catalog.lookup_hint(*item, "material"),
                count: *count,
                owned: owned_stacks.get(item).copied().unwrap_or(0),
            })
            .collect();
        Some(SkillCost {
            level,
            gold: row.gold.unwrap_or(0),
            gold_owned,
            ascend: row.ascend,
            items,
        })
    }
}

type WornMap = HashMap<i64, (Vec<WornPiece>, Option<WornKarma>)>;

fn team_rows(conn: &Connection, user_id: i64) -> Result<Vec<(i64, [i64; 3])>> {
    let mut statement = conn.prepare(
        "SELECT PAGE_ID, SLOT1_CHARACTER_CID, SLOT2_CHARACTER_CID, SLOT3_CHARACTER_CID
           FROM tb_team WHERE USER_DBID=? ORDER BY PAGE_ID",
    )?;
    let rows = statement.query_map(params![user_id], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            [
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
            ],
        ))
    })?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

fn selected_team(conn: &Connection, user_id: i64) -> Result<Option<(i64, i64)>> {
    Ok(conn
        .query_row(
            "SELECT SELECTED_TEAM_PAGE_ID, SELECTED_PAGE_SLOT_INDEX
               FROM tb_user WHERE USER_DBID=?",
            params![user_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamSlot {
    pub item: Option<Item>,
    pub cid: i64,
    pub level: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamPage {
    pub page_id: i64,
    pub slots: Vec<TeamSlot>,
    /// True for the page the game currently treats as active.
    pub selected: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadoutEntry {
    pub dbid: String,
    pub item: Item,
    pub enchant_level: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loadout {
    pub character_cid: i64,
    pub head: Option<LoadoutEntry>,
    pub chest: Option<LoadoutEntry>,
    pub leg: Option<LoadoutEntry>,
    pub hand: Option<LoadoutEntry>,
    pub foot: Option<LoadoutEntry>,
    pub karma: Option<LoadoutEntry>,
    pub vehicle: Option<LoadoutEntry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Equipment {
    pub dbid: String,
    pub item: Item,
    pub cid: i64,
    pub enchant_level: i64,
    pub exp: i64,
    pub is_lock: bool,
    pub gem_dbid: String,
    pub main_stat_cid: i64,
    pub sub_stat_cids: Vec<i64>,
    pub main_stat_value: i64,
    pub sub_stat_values: Vec<i64>,
    pub has_stat_values: bool,
    /// The rolls named and valued at the enchant level, from the game's tables.
    pub stats: Option<EquipmentStats>,
    /// The piece's set, with the bonuses its wearer's pieces turn on.
    pub set: Option<SetView>,
    pub equipped_by: Option<i64>,
    /// The wearer's portrait, for the card's "Equipped" badge.
    pub equipped_item: Option<Item>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gem {
    pub dbid: String,
    pub item: Item,
    pub cid: i64,
    pub stat_info_cid: i64,
    pub is_lock: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Karma {
    pub dbid: String,
    pub item: Item,
    pub cid: i64,
    pub is_lock: bool,
    pub exp: i64,
    pub ascend: i64,
    pub transcend: i64,
    pub equipped_by: Option<i64>,
    /// The level the karma's EXP reaches in its rarity's table.
    pub level: i64,
    pub limits: GrowthLimits,
    /// Attack, Defence and Max HP at its level and breakthrough.
    pub stats: Option<CoreStats>,
    pub trait_info: Option<TraitInfo>,
    /// The trait effect at its transcendence.
    pub trait_effect: Option<Text>,
    /// For a worn karma, whether its trait matches its wearer's.
    pub trait_applied: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Costume {
    pub dbid: String,
    pub item: Item,
    pub cid: i64,
    pub equip_character_cid: i64,
    pub parts_on: i64,
    pub is_new: bool,
    /// The hero the costume belongs to.
    pub hero: Option<i64>,
    pub hero_item: Option<Item>,
    /// `CLOTH` or `WEAPON`.
    pub slot: Option<String>,
    /// The hero portrait wearing it switches to.
    pub portrait: Option<IconRef>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vehicle {
    pub dbid: String,
    pub item: Item,
    pub cid: i64,
    pub equipped_by: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntry {
    pub item: Item,
    pub owned: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleEntry {
    pub id: i64,
    pub category: i64,
    pub bit: i64,
    pub name_fr: String,
    pub name_en: String,
    pub color: String,
    pub stats: Vec<TitleStat>,
    pub unlocked: bool,
    pub favorite: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipeIngredient {
    pub kind: String,
    pub id: i64,
    pub name_fr: String,
    pub name_en: String,
    pub qty: i64,
    pub owned: i64,
    pub icon_cid: Option<i64>,
    pub icon_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recipe {
    pub key: i64,
    pub category: i64,
    pub bit: i64,
    pub tool: String,
    pub known: bool,
    pub ingredients: Vec<RecipeIngredient>,
    pub dish: Item,
    pub dishes: Vec<i64>,
    pub effect_name: Option<EffectText>,
    pub effects: Vec<EffectText>,
}

// ------------------------------------------------------------------ helpers

fn bit_is_set(map: &HashMap<i64, u64>, category: i64, bit: i64) -> bool {
    map.get(&category)
        .is_some_and(|field| field >> bit & 1 == 1)
}

fn set_bit(field: u64, bit: i64, value: bool) -> u64 {
    if value {
        field | (1u64 << bit)
    } else {
        field & !(1u64 << bit)
    }
}

fn table_columns(conn: &Connection, table: &str) -> Result<std::collections::HashSet<String>> {
    let mut statement = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let rows = statement.query_map([], |row| row.get::<_, String>(1))?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}
