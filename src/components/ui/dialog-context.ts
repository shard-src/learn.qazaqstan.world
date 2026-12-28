import { createContext } from 'react'
import type * as DialogUI from './dialog'

/** Полный набор частей диалога из ui/dialog.tsx (только типы: рантайм приходит из ленивого чанка). */
export type DialogParts = typeof DialogUI

/** Заполняется тяжёлым чанком при монтировании диалога; лёгкие обёртки читают его. */
export const DialogPartsContext = createContext<DialogParts | null>(null)
