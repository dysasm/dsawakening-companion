# DragonSword Awakening Companion

A desktop save editor for **DragonSword Awakening**. Open a save slot, change your heroes, gear, items, currencies and collections on screens laid out like the game's own menus, and write it back with a backup of the original.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img alt="The Overview screen: Mercenary Corps rank, play time, currencies, collection progress and quick actions for one save slot" src="docs/images/overview-light.png">
</picture>

## Features

- **Heroes**: level, EXP, breakthrough, transcendence and skills within the game's own caps, with the stats, skill damage and outfit portraits the game shows. Recruit any of the 19 heroes the game hands out.
- **Gear**: enchant level, stat rolls, gems, karma and familiars, each named and valued with the game's tables, with set bonuses and the hero wearing it.
- **Inventory**: the game's bag tabs, grades and item cards; edit counts, add items, or fill every material stack at once.
- **World map and quests**: the game's map of Orbis with every warp point, Statue of Organa, Eona's Legacy, dungeon and chest, what the save has done in each region, and buttons to activate, restore, find or open them, handing out what the game gives (a chest's loot rolled from its own table, 100 corps EXP per warp point); as in the game, nothing done is undone, unless you allow it in Settings; the full quest log with each quest's step, and completing a quest in progress the way the game does.
- **Currencies and collections**: gold and aether crystals, costumes, familiars, all 109 titles and all 1,025 cooking recipes.
- **Raw database**: every table and column of the save, one type-checked cell at a time, for anything the screens don't cover.
- **Safe writes**: nothing is written until you save, the original is backed up first, and a write is refused if the game changed the file or left it half-saved.
- **Offline**: no network, accounts, telemetry or updates.

<table>
  <tr>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
        <img alt="A hero's Information tab: portrait, level bar, breakthrough, and the game's stat block" src="docs/images/hero-light.png">
      </picture>
      <p align="center">Heroes</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/skills-dark.png">
        <img alt="A hero's Skills tab: the skill tree with effect badges, level steppers, and the selected skill's damage and cost" src="docs/images/skills-light.png">
      </picture>
      <p align="center">Skills</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/inventory-dark.png">
        <img alt="The Inventory: grade-coloured item tiles with counts and the selected item's card" src="docs/images/inventory-light.png">
      </picture>
      <p align="center">Inventory</p>
    </td>
  </tr>
  <tr>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/equipment-dark.png">
        <img alt="Equipment as tiles, with the selected piece's enchant level and its main and sub stats chosen from menus" src="docs/images/equipment-light.png">
      </picture>
      <p align="center">Equipment</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/karma-dark.png">
        <img alt="Karma spirits as tiles, with level, breakthrough and awakening for the selected one" src="docs/images/karma-light.png">
      </picture>
      <p align="center">Karma</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/gems-dark.png">
        <img alt="The Gems screen: each gem with its stat and item IDs and a lock switch" src="docs/images/gems-light.png">
      </picture>
      <p align="center">Gems</p>
    </td>
  </tr>
  <tr>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/costumes-dark.png">
        <img alt="The whole costume catalog, unowned ones greyed, with the selected costume's wearer" src="docs/images/costumes-light.png">
      </picture>
      <p align="center">Costumes</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/familiars-dark.png">
        <img alt="The whole familiar catalog, unowned ones greyed, with the selected familiar's rider" src="docs/images/familiars-light.png">
      </picture>
      <p align="center">Familiars</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/currencies-dark.png">
        <img alt="Gold and aether crystals" src="docs/images/currencies-light.png">
      </picture>
      <p align="center">Currencies</p>
    </td>
  </tr>
  <tr>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/titles-dark.png">
        <img alt="All 109 titles with their stat bonuses" src="docs/images/titles-light.png">
      </picture>
      <p align="center">Titles</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/cooking-dark.png">
        <img alt="The cookbook: all 1,025 recipes with their ingredients and the effects each dish grants" src="docs/images/cooking-light.png">
      </picture>
      <p align="center">Cooking</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/world-dark.png">
        <img alt="The World map of Orbis: warp points, statues, dungeons and chests, and each region's progress" src="docs/images/world-light.png">
      </picture>
      <p align="center">World map</p>
    </td>
  </tr>
  <tr>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/quests-dark.png">
        <img alt="The quest log, by category, with each quest's step and rewards" src="docs/images/quests-light.png">
      </picture>
      <p align="center">Quests</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/raw-dark.png">
        <img alt="The Raw database: every table of the save, edited one checked cell at a time" src="docs/images/raw-light.png">
      </picture>
      <p align="center">Raw database</p>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/settings-dark.png">
        <img alt="Settings: theme, catalog language, the save folder and backups, and how rewards and progress are handed out" src="docs/images/settings-light.png">
      </picture>
      <p align="center">Settings</p>
    </td>
  </tr>
</table>

The pictures show a made-up save; `pnpm readme:images` takes them again from the current app.

## Install

Download `dsawakening-companion-v<version>-windows-x64-setup.exe` from the [latest release](https://github.com/dysasm/dsawakening-companion/releases/latest) and run it. It installs for you alone or for everyone on the PC; the `.msi` from the same release installs for everyone, and the `.zip` holds the app on its own, to run without installing (Windows 10 and 11 already have the WebView2 runtime it needs). With [mise](https://mise.jdx.dev), `mise use github:dysasm/dsawakening-companion` installs the portable build. The installers are not code-signed, so SmartScreen asks once: **More info**, then **Run anyway**.

## How to use

1. Close the game. A running game keeps the save open and can overwrite your changes.
2. Start the editor, choose **Scan a folder** and pick your `SaveGames` folder, then open a slot. Saves live in `%LOCALAPPDATA%\DragonSword Awakening\DS\Saved\SaveGames\<account>\<account>_Slot<N>.db`.
3. Make your changes. They stay in the editor until you save.
4. Press **Save** (<kbd>Ctrl</kbd>+<kbd>S</kbd>). The first save backs up the original beside it as `<save>.<timestamp>.bak`.
5. Start the game and load the slot.

To undo everything, close the editor and copy the `.bak` back over the save.

## Documentation

- [User guide](docs/guide.md): every screen, value limits, backups and recovery, troubleshooting and limitations.
- [Save format](docs/save-format.md): the encryption, schema and write pipeline.
- [Game rules](docs/game-rules.md): the game's formulas and caps the editor follows, and how each was checked.
- [Game assets](docs/game-assets.md): how the icons and tables were extracted from the game.
- [Development](docs/development.md): building from source, checks, CI and releases.
