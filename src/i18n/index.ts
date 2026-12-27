import type { Lang } from '@/lib/types'
import { cheats } from './cheats'
import { common } from './common'
import { course } from './course'
import { dictionary } from './dictionary'
import { games } from './games'
import { grammar } from './grammar'
import { lesson } from './lesson'
import { levels } from './levels'
import { practice } from './practice'
import { progress } from './progress'
import { pwa } from './pwa'
import { settings } from './settings'
import { shell } from './shell'
import { test } from './test'

/** Все строки интерфейса: ключ → { ru, en }. */
export const messages: Record<string, Record<Lang, string>> = {
  ...cheats,
  ...common,
  ...course,
  ...dictionary,
  ...games,
  ...grammar,
  ...lesson,
  ...levels,
  ...practice,
  ...progress,
  ...pwa,
  ...settings,
  ...shell,
  ...test,
}