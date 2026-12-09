import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { candidateLogPaths, detectLogPath, gameOfLogPath, loadConfig } from '../src/main/config'

describe('detectLogPath', () => {
  it('covers Steam libraries on other drives', () => {
    expect(candidateLogPaths()).toContain('E:\\SteamLibrary\\steamapps\\common\\Path of Exile\\logs\\Client.txt')
  })

  it('covers both games, and one of them when asked', () => {
    const second = 'E:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt'
    expect(candidateLogPaths()).toContain(second)
    expect(candidateLogPaths()).toContain('C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt')
    expect(candidateLogPaths(['poe1'])).not.toContain(second)
  })

  it('prefers the most recently written file when several exist', () => {
    const mtimes: Record<string, number> = { old: 100, live: 300, older: 50 }
    expect(detectLogPath(['old', 'missing', 'live', 'older'], (path) => mtimes[path] ?? null)).toBe('live')
  })

  it('returns null when nothing exists', () => {
    expect(detectLogPath(['a', 'b'], () => null)).toBeNull()
  })
})

describe('gameOfLogPath', () => {
  it.each([
    ['D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt', 'poe2'],
    ['/home/deck/.steam/steam/steamapps/common/Path of Exile 2/logs/Client.txt', 'poe2'],
    ['C:\\Games\\path of exile2\\logs\\Client.txt', 'poe2'],
    ['D:\\SteamLibrary\\steamapps\\common\\Path of Exile\\logs\\Client.txt', 'poe1'],
    // A folder that merely starts the same way is not the second game.
    ['D:\\Path of Exile 2024\\logs\\Client.txt', 'poe1'],
    ['', 'poe1']
  ])('%s → %s', (path, game) => {
    expect(gameOfLogPath(path)).toBe(game)
  })
})

describe('loadConfig', () => {
  const store = (config: object): string => {
    const file = join(mkdtempSync(join(tmpdir(), 'poe-config-')), 'config.json')
    writeFileSync(file, JSON.stringify(config))
    return file
  }
  const second = 'D:\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt'

  it('reads the game off the log path in a config saved before there were two', () => {
    expect(loadConfig(store({ logPath: second }))).toMatchObject({ game: 'poe2', gameAuto: true })
    expect(loadConfig(store({ logPath: 'C:\\Path of Exile\\logs\\Client.txt' }))).toMatchObject({ game: 'poe1' })
  })

  it('keeps the game the player picked whatever the path says', () => {
    expect(loadConfig(store({ logPath: second, game: 'poe1', gameAuto: false }))).toMatchObject({
      game: 'poe1',
      gameAuto: false
    })
  })

  it('falls back to the path when the stored game is not one it knows', () => {
    expect(loadConfig(store({ logPath: second, game: 'poe3', gameAuto: false }))).toMatchObject({
      game: 'poe2',
      gameAuto: true
    })
  })
})
