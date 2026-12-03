# Game rules

This page records what the editor knows about DragonSword Awakening's growth rules, where each rule comes from, and what is still open. A rule belongs here only when the game's own data or a screen in the game supports it. A guide, a wiki or a modded save is a lead, not a source.

The editor's limits fall into three groups:
- **Rules**: the game's own tables, generated into `crates/core/data/growth.json`.
- **Observed**: the largest value seen in the modded 100% save. These bound fields whose real cap is unknown.
- **Safety caps**: 32-bit bounds for fields with no observed range.

[The user guide](guide.md#value-limits) lists every limit the editor applies.

## Where the rules come from

The game ships its rule tables as XML, one file per table, under `DS/Content/__GeneratedGameData__/Server/XML/GameData/` in its paks. They were extracted on 2026-10-26 from an install whose only version marker is a `v1.1.1.xxh128` checksum file, so the game version is unconfirmed, and again on 2026-10-30 with their folders kept: 810 files, of which the 506 the first extraction held (flat, one file per name) are byte-identical, so the data has not changed. `docs/exports/xml/README.txt` is the second extraction's record.

`scripts/gen-growth.mjs` reads the tables and writes only the numbers the editor needs to `growth.json`. The extracted XML is never committed. To regenerate after a game update:

```bash
node scripts/gen-growth.mjs <extract-dir> "<game version>"
cargo test -p dsa-core --lib growth
```

The generator stops on any table that breaks an assumption below, and the `growth` unit tests pin key rows, so a changed rule fails loudly instead of slipping in.

| Table                                                                              | Gives                                                                                          |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `PCCharacterLevelData`                                                             | Hero EXP per level (100 levels; EPIC and LEGENDARY heroes share one table)                     |
| `KarmaLevelData`, `KarmaData`                                                      | Karma EXP per level for each rarity (RARE, EPIC, LEGENDARY), and each karma's rarity           |
| `PCSkillGrowthData`                                                                | The breakthrough each skill level needs, per skill type, and the content version that added it |
| `AdventLevelData`                                                                  | Mercenary Corps EXP per level                                                                  |
| `AdventGradeData`, `StringData`                                                    | Each grade's promotion quest, the breakthroughs it unlocks, its title and its rank name        |
| `LocalizingControlData_*`, `LocalizingVersionData`                                 | Each region's live limits and content version                                                  |
| `PCCharacterTranscendData`, `KarmaTranscendData`                                   | Awakening steps (1–6)                                                                          |
| `StatListData`, `StatDefaultData`, `StatAscendData`, `PCCharacterLevelData` ratios | Hero stats: points per stat, base rates, breakthrough points, level ratios (see Hero stats)    |
| `EquipmentData`, `EquipmentLevelData`, `EquipmentSettingData`, `EquipmentSetData`  | Equipment stat values per enchant level, sub-stat unlocks and set bonuses                      |
| `KarmaData`, `KarmaLevelData`, `KarmaTranscendData`                                | Karma stats per level and trait effects                                                        |
| `PCSkillGrowthData`, `PCComboLevelData`                                            | Skill texts, damage per level, level-up costs                                                  |
| `CostumeData`, `GameItemCategoryData`, `TranscendData`                             | Costume portraits, inventory tabs and item cards, Awaken steps                                 |

## The rules

**EXP is a running total.** `CharacterExp` at level N is the EXP that ends level N, so a hero at level N holds between the entries for N − 1 and N. The game-written save fits exactly: level 2 heroes at 170 (150–399), level 3 at 595 (400–899), level 5 at 1,700 and 2,465 (1,600–2,599). Karma and the corps work the same way. The game refunds EXP past the level cap, so a hero at its cap sits at that level's start: 76,900 at level 20, 2,990,400 at level 70.

**The grade unlocks breakthroughs; each row's breakthrough sets its caps.** Each grade's `CharacterAscendExpand` and `KarmaAscendExpand` are grade − 1. A hero's or karma's stage is its own `ASCEND`, clamped to what the grade unlocks.

| Grade | Rank         | Promotion quest | Unlocks breakthrough | Title   |
| ----- | ------------ | --------------- | -------------------- | ------- |
| 1     | Apprentice   | —               | 0                    | —       |
| 2     | Novice       | 40001           | 1                    | 2104100 |
| 3     | Intermediate | 40011           | 2                    | 2104101 |
| 4     | Advanced     | 40021           | 3                    | 2104102 |
| 5     | Elite        | 40031           | 4                    | 2104103 |
| 6     | Veteran      | 40041           | 5                    | 2104104 |

The promotion quests are category `ADVENT_GRADE` in `QuestMainData`. A save records them in `tb_quest_complete` with category 7: the 100% save has all five, the played save none.

**Promotions follow the main story.** Each promotion exam waits for the previous exam and one main quest (`PreQuestID` in `QuestMainData`). The game numbers its 80 main quests in order, but the IDs skip between chapters: quest 21 is 10031. The fan [Mercenary Rank table](https://dragonswordawakening.net/records/mercenary-rank)'s quest numbers are these in-game numbers.

| Exam         | Quest | Unlocks after main quest                                            |
| ------------ | ----- | ------------------------------------------------------------------- |
| Novice       | 40001 | 20, The Hero's Quest (10020)                                        |
| Intermediate | 40011 | 40, The Coming Crisis (10050)                                       |
| Advanced     | 40021 | 50, Everyone's Preparations (10060)                                 |
| Elite        | 40031 | 60, The Life of a Mercenary (10070)                                 |
| Veteran      | 40041 | 80, If He Becomes a Hero (10090, the epilogue; content version M12) |

The Overview shows the main quest in progress and what the next promotion waits for. The played save has quests 1–12 done and 13, The Sixth Hero, in progress, so the Novice exam opens after quest 20.

**Level cap per breakthrough: 20 + 10 × stage.** No table holds it directly. The generator checks it against every region's live maximum (level 60 at breakthrough 4, level 70 at breakthrough 5), and it matches the official guides and NamuWiki for stages 0–4. Karma uses the same caps; its live maxima are the same as the heroes'.

**Skill caps per breakthrough**, from `PCSkillGrowthData`. Every hero follows the same rows:

| Breakthrough | Active (1–4), Korea | Active (1–4), global | Basic (5–7) | 8 and 801 |
| ------------ | ------------------- | -------------------- | ----------- | --------- |
| 0            | 3                   | 3                    | 3           | 1         |
| 1            | 5                   | 5                    | 5           | 1         |
| 2            | 7                   | 7                    | 7           | 1         |
| 3            | 9                   | 7                    | 7           | 1         |
| 4            | 10                  | 7                    | 7           | 1         |
| 5            | 10                  | —                    | 7           | 1         |

Active levels 8–10 belong to content version `M11_3`, which only Korea runs. That matches the 19 Feb 2026 Korean patch notes that raised active skills from 7 to 10. The Steam build does not have them: an active skill stops at level 7 at breakthrough 3 (seen in game, 2026-12-03), so the editor takes skill caps from the global column while its level and breakthrough caps stay Korean. Skill type 8 exists in the game data for every hero, but no save in the test set has a type-8 row, so the editor still accepts only 1–7 and 801.

**Region limits** on the live servers (`LIVE` column):

| Limit                       | Korea | Global (America, Europe, Asia) | DEV                     |
| --------------------------- | ----- | ------------------------------ | ----------------------- |
| Content version             | M11_3 | M11_2                          | —                       |
| Hero and karma level        | 70    | 60                             | 70 (Korea), 80 (global) |
| Hero and karma breakthrough | 5     | 4                              | 5 (Korea), 6 (global)   |
| Mercenary Corps grade       | 6     | 5                              | 6                       |
| Mercenary Corps level       | 50    | 50                             | 80                      |

The guides' "level 80 after five breakthroughs" matches the global DEV setting, not a live server. The 100% save's corps level 80 is a DEV value.

DragonSword began as an online free-to-play game in Korea, and the Steam release (23 July 2026) is an offline single-player, buy-to-play version of it. Its data still carries every region's settings, so the region tables above describe the old live servers rather than the offline game. The offline game caps heroes at level 70 (seen in game, 2026-10-26), which matches the Korean profile.

**Awakening** caps at 6 for heroes and karma (`PCCharacterTranscendData`, `KarmaTranscendData`).

## Hero stats

The hero screen's Attack, Defense, Max HP, Critical Rate, Critical Damage and Max Stamina are computed by the game from its tables, and the editor computes them the same way (`crates/core/src/gamedata.rs`, data from `scripts/gen-game-data.mjs` into `crates/core/data/game.json`).

**Points become stats through `StatListData.StatValue`.** Every stat has a point value: 14 points per Attack, 20 per Defense, 1.3 per Max HP, 22,500 per 100% Critical Rate, 14,000 per 100% Critical Damage, 9,100 per 100% Critical Hit Resistance, and so on. A source that gives points gives `points / StatValue` of the stat.

| Source              | Points                                                                                                                                                              | Table                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Hero level          | `Default_Value` (40,000) × `CharacterRatio_<grade>` at the level (0.05 at level 1, 0.1317 at 20), split by the hero's `HP/Attack/Defence_Value_Ratio` (0.3/0.5/0.2) | `PCCharacterData`, `PCCharacterLevelData`                             |
| Hero breakthrough   | `Default_Value` of the stage (900, 1,950 … 6,000), split by its own ratios (0.3/0.4/0.3)                                                                            | `StatAscendData` (`StatAscend_ID`)                                    |
| Base rates          | Critical Rate 5% and Critical Damage 50%, flat; a Dynamic hero ignores the row's flat HP/Attack/Defence                                                             | `StatDefaultData` (`StatDefault_ID`)                                  |
| Equipment main stat | the piece's `Main_Default_Value` × `EquipmentLevelData.StatRatio` (grade and enchant: 0.25 at +0) × the roll's `StatRatio`                                          | `EquipmentData`, `EquipmentLevelData`, `EquipmentMainStatData`        |
| Equipment sub stat  | the same with `SubN_Default_Value` and `EquipmentSubStatData`, once open: one sub stat per `MaxEnchant / MaxSubOption` levels (+3, +6, +9 …)                        | `EquipmentSettingData`; the item card's "+{0} needed" (string 109501) |
| Set bonus           | 2 and 3 pieces of one `SetID` worn by the hero                                                                                                                      | `EquipmentSetData`                                                    |
| Karma               | `Default_Value` (30,000) × `KarmaRatio` at its level, split by its ratios; its trait (`KarmaTranscendData` at its transcendence) only for a hero of the same trait  | `KarmaData`, `KarmaLevelData`, `KarmaTranscendData`                   |
| Max Stamina         | 240, the most stamina natural recovery fills, plus `tb_user.REWARD_MAX_STAMINA`                                                                                     | `GlobalControlData` 12203                                             |

Each source's Attack, Defense and Max HP is floored on its own (the hero's level and breakthrough together count as one source); the percentage stats (`Attack_Per`, `Defence_Per`, `MAXHP_Per`) add up, and the screen shows `floor((hero + flat sources) × (1 + percentages))`. Percentages print cut, not rounded, to two decimals: 0.063611 reads 6.36%.

Checked against the game:
- **Lute, level 1, nothing worn** (2026-10-26 23:59:49): Attack 71, Defense 20, Max HP 461, Critical Rate 5%, Critical Damage 50%, Max Stamina 240. 2,000 points give 71.4, 20 and 461.5.
- **Reina, level 20** (2026-10-27 03:21:21): Attack 281, Defense 80, Max HP 2,088, Critical Rate 6.36%, with the Ballad of Life set (rolls from the save's `tb_equipment` rows created before the screenshot: Critical Hit Resistance, Critical Hit Resistance, Critical Damage Reduction, Defense Up 3.68% and Critical Rate 1.36% at +0) and the karma Destruction Is the Mother of Creation at level 5 (Attack 93, Defense 26, Max HP 601 on its own card, 03:21:28). Max HP is (1,215 + 601) × 1.15 = 2,088.4; rounding either part instead of flooring gives 2,089, and applying the set bonus to the hero alone gives 1,999.
- **Every hero in the 2026-10-27 save**: `tb_character.HP`, the current health, equals the computed Max HP for all six heroes, each at full health with their current gear, sets and karma (Lute 677, Castella 1,032, Reina 1,979, Aria 496, Johnny 461, Theresia 1,675). `cargo test -p dsa-core --test real_save -- --ignored` checks that no hero's HP exceeds it.
- **Item cards** (11:39): Ballad of Life Helmet +0, Critical Hit Resistance 3.36% (1,225 × 0.25 / 9,100), sub stats "+3/+6/+9 needed"; "2Set : Max HP Up +9%, 3Set : Max HP Up +6%".
- **Karma** (03:21:28): Lv. 5 of 20, 0 / 1,000 EXP from `KarmaLevelData` (1,600 ends level 4); its trait, Breaker, does not match Reina's Gale, so the screen marks it "Not Applied"; its Attack, Defense and Max HP still count, its trait stats do not.

Not checked against a screen yet, and inferred from the tables: a breakthrough's points (no hero in the saves has broken through), sub stats once open (they scale with the same enchant ratio), and an awakening step's stats (no step in this build has any).

## Skills on the Skill screen

`PCSkillGrowthData` gives each slot's text and each level's cost; the editor shows both.
- `SkillDesc_1` is the description, `_2` the damage line ("Attack Power {0}% Damage", `{0}` = the slot's first combo step `AttackWeight` × 100 at that level in `PCComboLevelData`), `_3` the status effect it inflicts and `_4` the notes, among them the Activation Conditions of the signal skills. Six damage values match the screenshots: Sword Slash Lv. 1 367%, Wild Blow Lv. 1 392%, Upper Blow Lv. 1 944%, Wind Sword Lv. 3 420%, Tempest Lv. 2 909%, Judgment Spiral Lv. 1 355%.
- A level's row holds what raising the skill to it costs: `NeedItemID1–4` with counts, `Gold`, and the breakthrough it needs (`AscendValue`). Sword Slash Lv. 1 → 2 costs one Record of Battle and 2,500 gold; Wind Sword Lv. 3 → 4 three Records, one Spiny Fin and 10,000 gold, as the screenshots show.
- The slot labels are the screen's strings 800033–800036 (Active 1, Active 2, Signal A, Signal B) for `SlotOrder` 5–8, and 800050 (Master) for the master skill.
- The rich-text tags keep the game's colours: `<LightOrange>` #FFC169 and `<Yellow>` #FFF1B1, sampled from the screenshots.

## Costumes and portraits

A costume item's `Value1` is its `CostumeData` row. Wearing a `CLOTH` costume switches the hero's portrait to the row's `SwitchIconChrPath` (`Icon_Character_<hero>_Unique_01`, `_Epic_01` …), which is what the game's hero bar shows: Reina in White Flower of the Blue Waves gets her swimsuit portrait (2026-10-27 03:21). The editor shows the switched portrait wherever it draws the hero: the roster, the hero header, team pages and the "Equipped" badge on gear. `SwitchIconTeamSettingPath` (the team-setting icon) and `SwitchImgChrSignalPath` (the signal art) name the costume's other images. Item 9990023 points at a `CostumeData` row (999919) the game does not ship.

## Items in the bag

The game's inventory tabs are the item categories' `CategoryType` (`GameItemCategoryData`): Cooking `COOK`, Equipment `EQUIP`, Karma `KARMA`, Rune `GEM`, Materials `GROW_MATERIAL`, Ingredients `NORMAL_MATERIAL`, Important `VALUABLE` and Quest `QUEST`, named by the inventory's own strings. An item card's subtitle is the category's name ("Grilling" for a dish, "Head" for a helmet, "Breaker" for a karma, "Meat" for an ingredient), followed by "Owned: {0}", the item's `Desc` and `Desc_sub`, and a dish's `CoolTime`. Dishes, ingredients and equipment show grade stars, one per grade step (`Common/Icon_Grade_Star_01`). The trait names are the karma categories 1400–1408 (Amplitude, Crushing, Gale, Bloodburst, Blazeflame, Frostbite, Thunderbolt, Venom, Breaker), and each trait's emblem is `Common/Icon_CharacterAbility_<trait>`.

## Completing a quest

Completing a quest in the editor writes what the game writes. Five snapshots of a new game (2026-10-26), taken by the user as it played quests 1–5, show each change, and two replays confirm the editor matches: from snapshot 2, completing quests 2–4 in the editor gives the same quest, reward and hero tables as the game's snapshot 3, and from snapshot 3, completing quest 5 matches snapshot 4. Only play time, position, field drops and achievement counters differ.

| Write                                                                                                                                                                                                      | Source                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tb_quest_complete` row with the category code: main 1, epic 3, promotion 7, tutorial 12, character 14                                                                                                     | The 100% save's completed quests, matched against `QuestMainData`; the snapshots                                                                      |
| The quest leaves `tb_quest_hold`, and auto-accepted quests whose prerequisites are now complete start at their first step with `USE_TRACKING` 0                                                            | Snapshots; `PreQuestID`, `AcceptType`, `AcceptCondition`, `AdvLevel`, `QuestStepData`                                                                 |
| Gold, stackable items, dishes, mounts, titles and heroes from the quest's reward columns, handed out directly                                                                                              | Snapshots: quests 4 and 5                                                                                                                             |
| Corps EXP is added as a running total and the corps levels up, but each level's reward is claimed by the player on the Mercenary Corps screen, recorded in `tb_reward_step` (type 2, last level claimed)   | Snapshots 3–5                                                                                                                                         |
| Lasting quest actions: a hero joining (`TEAMSETTING_CHARACTER`), a tutorial completing (`TUTORIAL_DLG_COMPLITE`), a quest item removed (`DELETE_ITEM`)                                                     | `QuestActionData`; snapshots: quest 2 completes tutorial 90027, quest 5 brings Aria                                                                   |
| A promotion exam sets `ADV_GRADE`, unlocks the grade's title and mount (`AdventGradeData` items), and moves `CUR_ADV_DIFFICULTY` and `ORIGIN_ADV_DIFFICULTY` with the grade when they sat at the old grade | Grade and items from `AdventGradeData`. The difficulty is inferred: every save seen has difficulty equal to grade. No snapshot covers a promotion yet |

The game does not write `tb_completed_quest` when it completes a quest. Quest-record card rewards (`QuestRecordData`, `tb_quest_record_reward`) are left for the player to claim in game. Cutscenes, scenario dungeons and world events are skipped.

## Heroes

- **Story heroes are seeded.** A new save already holds rows for Lute, Castella and Aria (`tb_init_character`'s NORMAL account). Lute starts at HP 461; Castella and Aria sit at HP 999999 until their quest, when the game sets HP 461 and puts them in the first empty slot of team page 0. The editor shows a 999999 hero as "not joined yet".
- **A recruited hero gets a new row**: level 1, EXP 0, breakthrough 0, HP 461, `CREATED_DATE` the local time. Snapshot 5 shows it for Reina, bought in the shop.
- **HP is current health.** Lute's HP falls as he takes damage; every hero joins at 461.
- **The roster** comes from `GameItemData`: a hero item (`ItemType` CHARACTER) names its hero in `Value1`, and redeeming it is how a hero joins. The editor recruits only the 19 heroes the game hands out: the 11 shop heroes (Fate's Invitation, `BMGoodsData_*`), 6 quest-reward heroes and the 2 story heroes. Heroes `PCCharacterData` marks playable but nothing hands out (Ropie, Ysera, Ewald, Veronica, Awakening Lute, Karina, Viola) are not offered.
- **The shop also counts the purchase** in `tb_bm_shop_cnt`. The editor does not, so a recruited shop hero may still show in the shop.

## Item instance IDs

Equipment, gems, karma and dishes use 64-bit instance IDs: the upper 32 bits are `0x01058000` plus a counter for items created in the same second, and the lower 32 bits are the creation time in UTC seconds. `CREATED_DATE` holds the same moment in local time. Snapshot 10 confirms it for three equipment drops: IDs `0x01058000…`, `…01…` and `…02…` over the same UTC second, each with a main stat CID and three sub-stat CIDs, enchant 0, EXP 0 and `CREATED_DATE` in local time. Mounts and costumes use random 32-bit IDs. A dish is one live `tb_cook_item` row per dish, whose `STACK_CNT` grows.

## Equipment

`EquipmentData` gives each piece a main-stat group and up to five sub-stat groups. A new piece stores one row ID from each group: `MAIN_STAT_CID` from `EquipmentMainStatData`, `SUB_STAT_CID1`… from `EquipmentSubStatData`, each picked by the rows' `Weight`. All 13 pieces the game created in snapshots 10, 11 and 13 follow this, and none repeats a stat across its sub slots. The Apprentice Knight set (quest 7) has a fixed main stat and three equal choices per sub slot; the Song of Life set (dungeon drops) has ten main and 23 sub choices, and the same boots dropped twice with different rolls. Enchant, EXP, lock and gem start at 0, and the ID and `CREATED_DATE` follow the item instance ID rule. The editor creates equipment rewards the same way; `scripts/gen-growth.mjs` copies the groups into `growth.json`. Some older saves have `*_STAT_VALUE` columns, which the editor leaves at 0.

A hero wears gear through `tb_equip_mount`: one row per hero, with the piece's instance ID in `ACC_HEAD`, `ACC_CHEST`, `ACC_LEG`, `ACC_HAND` or `ACC_FOOT` (0 for an empty slot) beside `KARMA` and `VEHICLE`. A piece goes in the slot its `EquipmentData.PartsType` names and is worn by one hero at a time; the game moves it after asking "{0} is already wearing this equipment. Would you like to replace it?" (string 101113). 135 of the 240 pieces carry a `CharacterAbilityType`: each of the nine traits has one set, its five parts in rare, epic and legendary grades. That is the only field that ties a piece to a hero, and the game refuses some pieces on some heroes with "This equipment cannot be equipped on this hero." (101111), so the editor keeps a trait piece to heroes of its trait. No save checked so far holds trait gear to confirm this against. The hero screen's Equipment tab follows all three rules.

## Dungeons

Snapshot 10 clears the Goblin Bandit Cave (dungeon group 11031) at adventure difficulty 1. The game writes:
- `tb_active_dungeon` gets the group, 11031. Achievement group 100003 counts one; it is probably the activated dungeon gate.
- `tb_user_instance_region` gets type 11, map 10901, `RECORD_CNT` 1, `FIRST_REWARD_RECORD_UTC` the clear in UTC seconds, and `LAST_RECORD_UTC` the same moment in local time, despite its name.
- The rewards (`MapDungeonData.First_Reward_ID` 2200700): three equipment rows, corps EXP, gold and stackables.

`MapDungeonData` has one row per difficulty: maps 10901, 10902 and up for group 11031, chosen by the corps difficulty. A harder row opens once the previous one is cleared (`DungeonOpenType` DUNGEON_CLEAR). Each row names its boss in `BossMonsterID`. No quest step points at this dungeon.

What spawns depends on save state. `ActorSpawnConditionData` gates actors on a quest step being held (`QUEST_STEP_HOLD`, 317 conditions), a dungeon difficulty (78), a dynamic quest step (62), a cleared quest (`QUEST_CLEAR`, 12) and a few others. A save whose quests were completed by another tool, skipping steps the game would have held, can therefore lack an actor such as a boss. Comparing a boss's condition with the save's `tb_quest_hold` and `tb_quest_complete` is the way to check.

## World

The World map and Quests screens read the save's world progress against the game's tables (`scripts/gen-world.mjs` into `crates/core/data/world.json`, read by `crates/core/src/world.rs`). Checked on 2026-10-30 against the 2026-10-27 save: 10 of 75 waypoints activated, 42 of 1,664 chests opened, 8 of 29 dungeons found, the three quests in progress with their current step, and the player in Orbis.

| What                 | Game tables                                                                                                                                                                                                                                                                  | Save                                                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worlds               | `WorldCompleteControlData`: 100 Orbis, 200 Belos (unlocked at M14_3)                                                                                                                                                                                                         | `tb_user.REGION_CID` is the map the player stands in (`MapBaseData`, TOWN or FIELD in a world); `POS_X`, `POS_Y` are world coordinates               |
| Regions              | `WorldCompleteGroupData`: the 12 parts of Orbis the world map counts completion in, each a fog section; `WorldCompleteMissionData` lists what each counts                                                                                                                    | Counted from the rows below                                                                                                                          |
| Warp points and more | `WayPointData`: 45 warp points, 18 Statues of Organa, 12 Eona's Legacy, the Tower of Trials; placed by `WarpPositionData`                                                                                                                                                    | Activated: bit `SwitchID` of `tb_switch` (category = id / 64, bit = id % 64), the table the cookbook uses for recipes from 1001 up                   |
| Statues of Organa    | `FieldStatueData` (its `WayPointID`), `FieldStatuePartsData`: a `Complete` part and the pieces                                                                                                                                                                               | Each part is a bit of `tb_field_statue`; the `Complete` bit is the statue restored. The three restored statues also have their warp activated        |
| Dungeons             | `MapDungeonGroupData`, entrances in `WarpPositionData` (DUNGEON)                                                                                                                                                                                                             | A `tb_active_dungeon` row per dungeon found                                                                                                          |
| Chests               | `PropTreasureBoxData` (grade, lock, region as `FogSectionID`), placed per map in `ExportSectionTreasureBoxData/<map>`                                                                                                                                                        | Three bits per chest in `tb_treasure_box`, bit = the chest's ID: `RELEASED` (its lock is open), `OPENED`, `REGISTERED_MAP` (shown by a treasure map) |
| Mini-games           | `MiniGameData` with a `FogSectionID`                                                                                                                                                                                                                                         | A bit of `tb_minigame` per mini-game won                                                                                                             |
| Place names          | `MapPointIconData`: `CHAPTERNAME` rows (the regions' names) and `AREANAME` rows (a `MapSectionData` area), each at a world point                                                                                                                                             | None: the game hides the names of regions still under fog, which the editor does not draw                                                            |
| Place cards          | `WayPointData` `WorldMapSectionID` (the area line), `Description`, `Use_Description` (once activated), `MapInfoImgName`; `MapDungeonGroupData` `Desc`                                                                                                                        | None                                                                                                                                                 |
| Quest marks          | `QuestStepData` (and `QuestStepData_Export`): `StepPosition` an `ActorPositionData` actor, or the NPC of a `TALK_TO_NPC` step; `StepPositionGroupID` a `QuestStepPositionGroupData` row naming the door to point at instead for a target indoors; `MapButtonDesign` the mark | `tb_quest_hold`: `QUEST_CID` and `STEP_ID`, the step the world map marks                                                                             |
| Quests               | `QuestMainData`, `QuestStepData`, texts in `StringQuestData`                                                                                                                                                                                                                 | `tb_quest_complete` (done), `tb_quest_hold` (in progress: `STEP_ID`, `CNT`)                                                                          |

Of a chest's three bits, a locked chest the save has opened has `RELEASED` and `OPENED`; one whose monsters are beaten but which is still shut has only `RELEASED` (one such chest in the 2026-10-27 save).

Opening a chest in the editor is what opening it in the game does: it hands out the chest's loot and sets `RELEASED` and `OPENED`. A chest's loot is its `PropTreasureBoxData.ItemRewardID`, a `RewardData` row of `RANDOM_REWARD` (`scripts/gen-world.mjs` copies the 68 the placed chests use into `world.json`). Each of its up to ten draws happens with chance `RandomRate` (1 for every chest) and picks one `RewardRandomData` entry of its group by `ItemWeight`, with a count from `Min_ItemCount` to `Max_ItemCount`; a group with no entries draws nothing. A Legendary Chest (reward 1501900), for example, gives 1,000 corps EXP, 30,000 gold, one of two fragments, one of three upgrade books and three picks from 49 weighted extras (karma, materials, a treasure map). The editor rolls the loot the same way when it opens a chest. Corps EXP comes as item 1000201 (`PAY_ADV_EXP`) and is added to `tb_advent_status` like a quest's, levelling the corps up; a karma becomes a new `tb_karma` row with its bit in `tb_karma_collection_switch`; a costume becomes a `tb_costume` row unless the save has it already. On a copy of the 2026-10-27 save a Premium Chest gave 100 corps EXP, 3,000 gold, 10 Advanced Combat Text and 3 Piercing Crystal.

Activating a warp point in the game gives its `WayPointData.RewardID`, a `STATIC_REWARD` bundle: 100 corps EXP (reward 2300000, item 1000201) for each of the 45 warp points and the Tower of Trials. Statues of Organa and Eona's Legacy give nothing (restoring a statue costs the materials `FieldStatueData` lists, which the editor does not take). The editor hands out the same when it activates a warp point.

The editor activates warp points, Eona's Legacy and the Tower of Trials, restores Statues of Organa (all pieces, the statue and its warp), marks dungeons found and opens chests. As in the game, a place stays done: a place that is done already gives nothing again, and nothing is switched back off. Two settings change that. "Hand out rewards" (on by default) decides whether completing a quest, opening a chest or activating a warp point hands out what it gives; off, the places and quests change and nothing is added. "Allow undoing progress" (off by default) lets chests be marked not opened (their lock stays open) and the other places be switched off; doing a place again then hands out its reward again, which is why it is off by default. The Tauri commands read both settings, so the UI cannot get around them. It does not mark mini-games won (winning one in game also spawns its chest) or start quests: a quest in progress can be completed (Completing a quest, above); the rest start when the game reaches them. `UpdateTarget` (M11_2 … M999) does not tell what the Steam build has released: the save above has a warp point marked M999 activated and an M12 quest done, so the editor shows every place the tables put on a map.

## What the editor does

- **It applies the Korean limits**: breakthrough 5, hero level 70 and grade 6. They match the offline game's level cap of 70. Skill caps are the exception: they follow the global content version, so active skills stop at 7 as they do in the Steam build (`growth::SKILL_REGION`). A modded save above them stays editable at its current values, because every setter uses `max(limit, current)`. The profile is one constant, `growth::REGION`.
- **The grade is read-only.** It follows the promotion quests. Lowering it would contradict them, the difficulty columns and any hero ascended past the new limit. The raw browser needs advanced editing to change `ADV_GRADE`. The Overview shows the rank name and how many promotion quests the save records.
- **EXP follows the level.** Setting a hero's or the corps' level writes the EXP that starts it, and EXP edits stay inside the current level. Karma has no level column, so its EXP is capped at the start of its level cap, from its rarity's table. An unknown karma gets the RARE table, the tightest one.
- **A breakthrough cannot drop below what the row needs.** A hero at level 35 needs breakthrough 2, so the editor refuses a lower `ASCEND` until the level comes down. Karma uses the level its EXP reaches.

## Open questions

| #   | Question                                                                         | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Hero level cap at each breakthrough                                              | Answered: 20 + 10 × stage, up to 60 (global) or 70 (Korea).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Q2  | Is EXP a running total, and what is the table?                                   | Answered: running total, `PCCharacterLevelData`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Q3  | Skill caps per stage                                                             | Answered: `PCSkillGrowthData`, above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Q4  | Karma level and EXP caps                                                         | Answered: hero level caps, with `KarmaLevelData` EXP per rarity.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Q5  | Rank name per grade                                                              | Answered: `AdventGradeData` and `StringData`, above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Q6  | Does the game promote again after the grade is lowered?                          | Not worth testing. The grade is read-only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Q7  | Will the game load a save the editor wrote at all?                               | Open. The in-game test gates decide it; don't edit the real save before they pass.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Q8  | What do `HP`, `TRANSCEND_TOTAL`, `SOLDIER_GRADE` and `SOLDIER_GRADE_POINT` mean? | `HP` answered (2026-10-30): current health; at full health it equals the computed Max HP (Hero stats). The others are open: `dsgamedb_sqlite.sql` is the schema only, and `SoldierGradeData` has no grades.                                                                                                                                                                                                                                                                                                                                 |
| Q9  | Which region's limits does the offline game use?                                 | Answered: Korea's. The offline game caps heroes at level 70.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Q10 | Which combo rows give a skill's "Attack Power N%" and activation conditions?     | Damage answered: `PCCharacterData.ComboTableID` → `PCComboLevelData` row with `ComboID` = that table, `GroupIndex` = the skill's `TYPE_VALUE`, `Level` = the skill level, first `SubGroupIndex`; `AttackWeight` × 100 is the percentage (matched 6 of 6 values in the 2026-10-27 screenshots, e.g. Tempest Lv 2 = 909%). Conditions answered (2026-10-30): the game writes them out in `PCSkillGrowthData.SkillDesc_4` (Skills on the Skill screen); the condition IDs in `PCComboData.TargetCondition` are what the game checks in combat. |
| Q11 | Which of the root widget's colour maps does the skill screen read?               | Answered from the exe (2026-10-27): the slot's glow rings `FX_ring01`–`03` take `MesmerizedUIColor`; its disc `ColorBorder` takes `MesmerizedSkillTypeColor`, which the constructor leaves empty, so the disc keeps its neutral #32403F. See Game assets, Skill colours.                                                                                                                                                                                                                                                                    |

## Observations

Each entry gives the date, the game version where known, and what was seen.

### 2026-10-26: level and EXP in the game-written save (read-only SQL)

`1000_Slot3.db`, game version not recorded. Heroes by level and EXP:

| Level | EXP   | Heroes           | Level range from the table |
| ----- | ----- | ---------------- | -------------------------- |
| 1     | 0     | 7                | 0–149                      |
| 2     | 170   | 2                | 150–399                    |
| 3     | 595   | 2                | 400–899                    |
| 5     | 1,700 | 2                | 1,600–2,599                |
| 5     | 2,465 | 1 (Reina, 10004) | 1,600–2,599                |

The corps is at level 3 with 1,800 EXP, inside `AdventLevelData`'s 1,650–2,549.

### 2026-10-27: new-game snapshots 8–10

- 8, warp point unlocked: main quest 10006 completed (category 1) and 10007 started at step 2; tutorial quest 90039 held at step 1; `tb_switch` category 0 gains bit 512; gold and corps EXP from the quest.
- 9, corps level 3 and more quests: tutorial 90039 completed (category 12) and 10007 moved to step 5. Heroes gained levels in combat, with HP changing as current health. Respawn timers and opened treasure boxes appear.
- 10, Goblin Bandit Cave cleared: see Dungeons. Tutorial 90038 completed too.

### 2026-10-27: new-game snapshots 11–13

- 11, about 1h40 of play: main quests 7 and 8 completed. Quest 7's Apprentice Knight set arrived as five `tb_equipment` rows sharing one creation second, and Reina wore them (`tb_equip_mount`). Quest 8's familiar arrived as a `tb_vehicle` row.
- 12, Johnny joined: completing quest 10009 wrote his level-1 row (HP 461), the Snowstorm Sky Wolf and one Fate's Invitation, and started 10010 at step 1. Replaying 11 → 12 in the editor gives the same rows; only the creation times, play time, position, current HP and the achievement counter differ.
- 13, Dragon Worshipper Ruins cleared: `tb_active_dungeon` gains groups 10001 and 500001, `tb_user_instance_region` type 5 map 10001 records one clear, a dynamic quest is recorded (`tb_dynamic_quest_complete`, `tb_dynamic_quest_group`), and the Song of Life set dropped.
- Achievement group 500014 is the challenge "Collect 10,000,000 gold" (Steam `ACH_CHL_500014`). Its count has equalled the gold balance in every snapshot, but gold was never spent, so it may count gold earned rather than held. The editor leaves it to the game.

### In-game checks still to do

On a copy of the played save, without editing:
1. The rank name on the Mercenary Corps screen; the tables say Apprentice.
2. Reina's level-5 EXP bar; the table predicts 865 of 1,000 into the level (2,465 − 1,600), if the bar shows progress within the level.
3. The game version.
