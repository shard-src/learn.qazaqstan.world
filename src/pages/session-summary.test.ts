import { describe, expect, it } from 'vitest'
import { summaryActions, summaryNextStep } from './session-summary'

const COURSE = {
  lessonsPerCategory: 4,
  categories: [{ id: 'greetings' }, { id: 'family' }, { id: 'home' }],
}

describe('итог занятия: выбор следующего шага', () => {
  it('обычный урок ведёт на следующий урок той же темы', () => {
    expect(summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 1 }, COURSE)).toEqual({
      action: 'nextLesson',
      to: '/lesson/greetings/2',
      labelKey: 'lesson.summary.nextLesson',
    })
    expect(summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 3 }, COURSE).to).toBe('/lesson/greetings/4')
  })

  it('последний урок темы ведёт на первый урок следующей темы', () => {
    expect(summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 4 }, COURSE)).toEqual({
      action: 'nextTopic',
      to: '/lesson/family/1',
      labelKey: 'lesson.summary.nextTopic',
    })
    expect(summaryNextStep({ kind: 'lesson', catId: 'family', number: 4 }, COURSE).to).toBe('/lesson/home/1')
  })

  it('последний урок последней темы возвращает в курс', () => {
    expect(summaryNextStep({ kind: 'lesson', catId: 'home', number: 4 }, COURSE)).toEqual({
      action: 'exit',
      to: '/',
      labelKey: 'lesson.summary.toCourse',
    })
  })

  it('неизвестная тема не ломает выбор: остаётся возврат в курс', () => {
    const step = summaryNextStep({ kind: 'lesson', catId: 'missing', number: 4 }, COURSE)
    expect(step.action).toBe('exit')
    expect(step.to).toBe('/')
  })

  it('урок с большим числом ошибок всё равно предлагает следующий урок, а не повтор', () => {
    // Повтор ошибок — вторичное действие; выбор главного шага от числа ошибок не зависит.
    const step = summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 2 }, COURSE)
    expect(step.action).toBe('nextLesson')
    expect(step.to).toBe('/lesson/greetings/3')
  })

  it('итог тренировки предлагает пройти ещё раз, пока есть новые задания', () => {
    for (const catId of ['all', 'greetings']) {
      expect(summaryNextStep({ kind: 'practice', catId, number: 0 }, COURSE)).toEqual({
        action: 'again',
        to: '',
        labelKey: 'lesson.summary.again',
      })
    }
  })

  it('когда новых заданий для повтора нет, тренировка возвращает в тренажёр', () => {
    expect(summaryNextStep({ kind: 'practice', catId: 'all', number: 0 }, COURSE, { noNewTasks: true })).toEqual({
      action: 'exit',
      to: '/practice',
      labelKey: 'lesson.summary.toPractice',
    })
  })

  it('все ветки дают ровно один шаг с непустой подписью', () => {
    const steps = [
      summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 1 }, COURSE),
      summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 4 }, COURSE),
      summaryNextStep({ kind: 'lesson', catId: 'home', number: 4 }, COURSE),
      summaryNextStep({ kind: 'practice', catId: 'all', number: 0 }, COURSE),
      summaryNextStep({ kind: 'practice', catId: 'all', number: 0 }, COURSE, { noNewTasks: true }),
    ]
    for (const step of steps) {
      expect(step.labelKey.length).toBeGreaterThan(0)
      if (step.action === 'again') expect(step.to).toBe('')
      else expect(step.to.startsWith('/')).toBe(true)
    }
  })
})

describe('итог занятия: главное и вторичные действия не дублируются', () => {
  it('у обычного урока главный шаг — следующий урок, а повтор и возврат остаются вторичными', () => {
    const actions = summaryActions({ kind: 'lesson', catId: 'greetings', number: 1 }, COURSE)
    expect(actions.primary.action).toBe('nextLesson')
    expect(actions.again).toBe(true)
    expect(actions.exit).toBe(true)
    expect(actions.noNewTasks).toBe(false)
  })

  it('у последнего урока курса возврат становится главным и не повторяется вторичной кнопкой', () => {
    const actions = summaryActions({ kind: 'lesson', catId: 'home', number: 4 }, COURSE)
    expect(actions.primary).toMatchObject({ action: 'exit', labelKey: 'lesson.summary.toCourse' })
    expect(actions.exit).toBe(false)
    expect(actions.again).toBe(true)
  })

  it('у тренировки повтор — главный шаг, поэтому вторичной кнопки «Пройти ещё раз» нет', () => {
    const actions = summaryActions({ kind: 'practice', catId: 'all', number: 0 }, COURSE)
    expect(actions.primary.action).toBe('again')
    expect(actions.again).toBe(false)
    expect(actions.exit).toBe(true)
    expect(actions.noNewTasks).toBe(false)
  })

  it('у тренировки без новых заданий сообщение заменяет повтор, а возврат — главный шаг', () => {
    const actions = summaryActions({ kind: 'practice', catId: 'all', number: 0 }, COURSE, { noNewTasks: true })
    expect(actions.primary).toMatchObject({ action: 'exit', labelKey: 'lesson.summary.toPractice' })
    expect(actions.again).toBe(false)
    expect(actions.exit).toBe(false)
    expect(actions.noNewTasks).toBe(true)
  })

  it('когда у урока нет новых заданий для повтора, повтора нет ни главным, ни вторичным', () => {
    const actions = summaryActions({ kind: 'lesson', catId: 'greetings', number: 1 }, COURSE, { noNewTasks: true })
    expect(actions.primary.action).toBe('nextLesson')
    expect(actions.again).toBe(false)
    expect(actions.exit).toBe(true)
    expect(actions.noNewTasks).toBe(true)
  })
})
