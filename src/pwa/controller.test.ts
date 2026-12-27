import { describe, expect, it, vi } from 'vitest'
import { checkUpdateOnVisible } from './controller'

describe('checkUpdateOnVisible: проверка обновления service worker при возврате на вкладку', () => {
  it('вызывает registration.update() только когда вкладка видима и регистрация есть', async () => {
    const update: Pick<ServiceWorkerRegistration, 'update'>['update'] = vi.fn(
      async () => ({}) as ServiceWorkerRegistration,
    )
    const reg = { update }
    expect(checkUpdateOnVisible('hidden', reg)).toBeNull()
    expect(update).not.toHaveBeenCalled()
    expect(checkUpdateOnVisible('visible', null)).toBeNull()
    const pending = checkUpdateOnVisible('visible', reg)
    expect(pending).toBeInstanceOf(Promise)
    await pending
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('ошибка update() не всплывает наружу', async () => {
    const rejecting: Pick<ServiceWorkerRegistration, 'update'> = {
      update: async () => {
        throw new Error('offline')
      },
    }
    await expect(checkUpdateOnVisible('visible', rejecting)).resolves.toBeUndefined()
    const throwing: Pick<ServiceWorkerRegistration, 'update'> = {
      update: () => {
        throw new Error('denied')
      },
    }
    expect(checkUpdateOnVisible('visible', throwing)).toBeNull()
  })
})
