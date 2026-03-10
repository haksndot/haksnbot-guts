/**
 * Guts — zero-thought survival instincts for a Minecraft bot.
 *
 * Consolidates all reflex-level actions: eating, armor equipping, combat,
 * and fleeing. Runs on a fast timer (2s) inside the connection daemon.
 * No LLM calls — pure heuristics.
 *
 * Decoupled from mineflayer via callbacks:
 *   getBot()    — returns the mineflayer bot instance (or null)
 *   isLocked()  — returns true if a physical tool is active
 *   onFlee(x, y, z) — called when health is low and hostiles are near
 */

import { EventEmitter } from 'node:events'

// ─── Constants ──────────────────────────────────────────────────────────────

// Armor slot priority: best first
export const ARMOR_SLOTS = ['head', 'torso', 'legs', 'feet']
export const ARMOR_TIERS = ['netherite', 'diamond', 'iron', 'chainmail', 'golden', 'leather']
export const ARMOR_SLOT_NAMES = {
  head: ['helmet'],
  torso: ['chestplate'],
  legs: ['leggings'],
  feet: ['boots'],
}

// Food items sorted by saturation (best first)
export const FOOD_ITEMS = [
  'golden_carrot', 'cooked_beef', 'cooked_porkchop', 'cooked_mutton',
  'cooked_salmon', 'cooked_chicken', 'cooked_rabbit', 'cooked_cod',
  'bread', 'baked_potato', 'beetroot_soup', 'mushroom_stew',
  'suspicious_stew', 'rabbit_stew', 'apple', 'melon_slice',
  'sweet_berries', 'glow_berries', 'carrot', 'potato',
  'beetroot', 'dried_kelp', 'cookie',
]

// Hostile mob types
export const HOSTILE_MOBS = new Set([
  'zombie', 'skeleton', 'creeper', 'spider', 'cave_spider',
  'enderman', 'witch', 'slime', 'phantom', 'drowned',
  'husk', 'stray', 'pillager', 'vindicator', 'ravager',
  'hoglin', 'piglin_brute', 'warden', 'breeze',
])

const TICK_INTERVAL = 2000  // 2 seconds

// ─── Guts class ─────────────────────────────────────────────────────────────

export class Guts extends EventEmitter {
  /**
   * @param {object} opts
   * @param {() => object|null} opts.getBot    — return the mineflayer bot or null
   * @param {() => boolean}     opts.isLocked  — true if a physical tool is active
   * @param {(x,y,z) => void}  opts.onFlee    — called when bot should flee to (x,y,z)
   */
  constructor({ getBot, isLocked, onFlee }) {
    super()
    this.getBot = getBot
    this.isLocked = isLocked
    this.onFlee = onFlee
    this.timer = null
    this.running = false
  }

  start() {
    if (this.running) return
    this.running = true
    console.error('[Guts] Started (2s interval)')
    this._scheduleTick()
  }

  stop() {
    this.running = false
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    console.error('[Guts] Stopped')
  }

  _scheduleTick() {
    if (!this.running) return
    this.timer = setTimeout(() => this._tick(), TICK_INTERVAL)
  }

  async _tick() {
    if (!this.running) return

    const bot = this.getBot()
    if (!bot?.entity) {
      this._scheduleTick()
      return
    }

    // Don't interfere when a tool is active
    if (this.isLocked()) {
      this._scheduleTick()
      return
    }

    try {
      // Priority: eat → armor → combat (one action per tick)

      // 1. Eat if any hunger at all and we have food
      if (await this._eat(bot)) {
        this._scheduleTick()
        return
      }

      // 2. Equip better armor
      if (await this._equipArmor(bot)) {
        this._scheduleTick()
        return
      }

      // 3. Combat: fight or flee from nearby hostiles
      if (this._combat(bot)) {
        this._scheduleTick()
        return
      }
    } catch (e) {
      console.error(`[Guts] Error: ${e.message}`)
    }

    this._scheduleTick()
  }

  /**
   * Eat food if hungry. Returns true if an action was taken.
   */
  async _eat(bot) {
    const food = bot.food
    if (food >= 20) return false

    const foodItem = bot.inventory.items().find(i => FOOD_ITEMS.includes(i.name))
    if (!foodItem) return false

    await bot.equip(foodItem, 'hand')
    await bot.consume()
    console.error(`[Guts] Ate ${foodItem.name}`)
    this.emit('eat', foodItem.name)
    return true
  }

  /**
   * Equip better armor from inventory. Returns true if an action was taken.
   */
  async _equipArmor(bot) {
    const armorSlots = bot.inventory.slots
    const slotMap = { 5: 'head', 6: 'torso', 7: 'legs', 8: 'feet' }
    const equipped = {}
    for (const [slot, name] of Object.entries(slotMap)) {
      const item = armorSlots[parseInt(slot)]
      equipped[name] = item ? item.name : null
    }

    for (const item of bot.inventory.items()) {
      for (const [slot, suffixes] of Object.entries(ARMOR_SLOT_NAMES)) {
        if (suffixes.some(s => item.name.endsWith(s)) && equipped[slot] !== item.name) {
          // Check if this is actually better armor
          const currentTier = equipped[slot]
            ? ARMOR_TIERS.findIndex(t => equipped[slot].includes(t))
            : ARMOR_TIERS.length
          const newTier = ARMOR_TIERS.findIndex(t => item.name.includes(t))
          if (newTier >= 0 && (currentTier < 0 || newTier < currentTier)) {
            await bot.equip(item, slot)
            console.error(`[Guts] Equipped ${item.name} to ${slot}`)
            this.emit('equip', item.name, slot)
            return true
          }
        }
      }
    }

    return false
  }

  /**
   * Combat: attack nearby hostiles or flee if health is low.
   * Returns true if an action was taken.
   */
  _combat(bot) {
    const pos = bot.entity.position

    // Find nearest hostile within 8 blocks
    let nearest = null
    let nearestDist = Infinity

    for (const id in bot.entities) {
      const e = bot.entities[id]
      if (!e || e === bot.entity) continue
      if (!e.name || !HOSTILE_MOBS.has(e.name)) continue
      if (e.type !== 'hostile' && !HOSTILE_MOBS.has(e.name)) continue

      const dist = e.position.distanceTo(pos)
      if (dist <= 8 && dist < nearestDist) {
        nearest = e
        nearestDist = dist
      }
    }

    if (!nearest) return false

    if (bot.health > 12) {
      // Attack
      bot.attack(nearest)
      console.error(`[Guts] Attacked ${nearest.name} (${Math.round(nearestDist)}m)`)
      this.emit('attack', nearest.name, Math.round(nearestDist))
      return true
    } else {
      // Flee: move 20 blocks opposite direction from hostile
      const dx = pos.x - nearest.position.x
      const dz = pos.z - nearest.position.z
      const len = Math.sqrt(dx * dx + dz * dz) || 1
      const fleeX = Math.round(pos.x + (dx / len) * 20)
      const fleeZ = Math.round(pos.z + (dz / len) * 20)
      console.error(`[Guts] Fleeing from ${nearest.name} (health ${Math.round(bot.health)})`)
      this.emit('flee', nearest.name, fleeX, pos.y, fleeZ)
      this.onFlee(fleeX, pos.y, fleeZ)
      return true
    }
  }
}
