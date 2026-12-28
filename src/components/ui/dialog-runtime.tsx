import type { ComponentProps } from 'react'
import * as DialogUI from './dialog'
import { DialogPartsContext } from './dialog-context'

/**
 * Тяжёлый чанк Radix Dialog: статически импортирует ui/dialog и наполняет контекст
 * его частями. Грузится только при первом открытии диалога (lazy-dialog.tsx).
 */
export default function DialogRuntime({ children, ...props }: ComponentProps<typeof DialogUI.Dialog>) {
  return (
    <DialogPartsContext.Provider value={DialogUI}>
      <DialogUI.Dialog {...props}>{children}</DialogUI.Dialog>
    </DialogPartsContext.Provider>
  )
}
