# haksnbot-guts

Zero-thought survival instincts for a Minecraft bot. Handles eating, armor equipping, combat, and fleeing on a fast 2-second timer — no LLM calls, pure heuristics.

> **Part of the Haksnbot suite:** This project was originally developed as part of [Haksnbot](https://github.com/haksndot), an autonomous Minecraft bot. The suite includes five repos that work together: [haksnbot-tools](https://github.com/haksndot/haksnbot-tools) (Minecraft bot control), [haksnbot-guts](https://github.com/haksndot/haksnbot-guts) (this repo - survival instincts), [haksnbot-mind](https://github.com/haksndot/haksnbot-mind) (the autonomous agent), [haksnbot-body](https://github.com/haksndot/haksnbot-body) (movement decisions), and [haksnbot-admin](https://github.com/haksndot/haksnbot-admin) (server administration). Each can be used independently, but they're designed to work together.

## What it does

Every 2 seconds, Guts runs one action (in priority order):

1. **Eat** — if hunger < 20 and food in inventory, eat the best food item
2. **Armor** — if better armor is in inventory, equip it
3. **Combat** — if hostile mob within 8 blocks:
   - Health > 12: attack it directly
   - Health <= 12: flee 20 blocks in the opposite direction

## Installation

```bash
npm install haksnbot-guts
# or as a local dependency:
npm install file:../guts
```

## Usage

```js
import { Guts } from 'haksnbot-guts'

const guts = new Guts({
  getBot: () => myMineflayerBot,      // return bot instance or null
  isLocked: () => somePhysicalLock,    // true if a tool is busy
  onFlee: (x, y, z) => {              // pathfind away from danger
    bot.pathfinder.setGoal(new GoalBlock(x, y, z))
  },
})

// Listen to events
guts.on('eat', (food) => console.log(`Ate ${food}`))
guts.on('equip', (item, slot) => console.log(`Equipped ${item} to ${slot}`))
guts.on('attack', (mob, distance) => console.log(`Attacked ${mob}`))
guts.on('flee', (mob, x, y, z) => console.log(`Fleeing from ${mob}`))

guts.start()  // begins 2s tick loop
// guts.stop()  // to stop
```

## Exported Constants

```js
import {
  FOOD_ITEMS,       // string[] — food items sorted by saturation (best first)
  ARMOR_SLOTS,      // string[] — ['head', 'torso', 'legs', 'feet']
  ARMOR_TIERS,      // string[] — ['netherite', 'diamond', ...] (best first)
  ARMOR_SLOT_NAMES, // { head: ['helmet'], torso: ['chestplate'], ... }
  HOSTILE_MOBS,     // Set<string> — hostile mob entity names
} from 'haksnbot-guts'
```

## Zero dependencies

Guts has no npm dependencies. The consumer provides the mineflayer bot via `getBot()`.

## Architecture

In the Haksnbot system, Guts runs inside the Connection Daemon (haksnbot-tools). The four-layer stack:

- **tools** (daemon) — mineflayer + MCP server, always required
- **guts** — zero-thought survival (eat, armor, fight, flee), runs inside daemon
- **body** — purposeful movement + gaze (Haiku), standalone MCP client
- **mind** — cognition + chat + crafting (Sonnet/Opus), standalone MCP client

## License

MIT
