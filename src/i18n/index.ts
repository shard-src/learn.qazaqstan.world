import { messages } from './registry'
import { base } from './base'
import { common } from './common'
import { course } from './course'
import { pwa } from './pwa'
import { shell } from './shell'

/** Все строки интерфейса: ключ → { ru, en }. Маршрутные словари регистрируются в момент загрузки своей страницы. */
export { messages }

// Базовые словари: оболочка, главная, PWA и ключи маршрутов, которые нужны модулям главного чанка.
Object.assign(messages, common, course, pwa, shell, base)
