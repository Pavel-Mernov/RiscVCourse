// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ChoiceAnswersEditor from '../choiceAnswersEditor'
import { codePayload, draftTests } from '../../types/types'
import CodeTaskEditor from '../codeTaskEditor'
import MultichoiceEditor from '../multichoiceEditor'
import TextAnswersEditor from '../textAnswersEditor'

afterEach(cleanup)

it('edits single-choice options and selects the correct answer', () => {
  const setChoiceAnswers = vi.fn()
  render(<ChoiceAnswersEditor choiceAnswers={{ answers: ['Один', 'Два'], correct_answer: 0 }}
    enableSetPointsAndAttempts setChoiceAnswers={setChoiceAnswers} />)
  fireEvent.change(screen.getAllByRole('textbox', { name: 'Введите ответ' })[1], { target: { value: 'Три' } })
  expect(setChoiceAnswers).toHaveBeenLastCalledWith({ answers: ['Один', 'Три'], correct_answer: 0 })
  fireEvent.click(screen.getAllByRole('radio', { name: 'Сделать правильным' })[1])
  expect(setChoiceAnswers).toHaveBeenLastCalledWith({ answers: ['Один', 'Два'], correct_answer: 1 })
  fireEvent.click(screen.getByRole('button', { name: 'Добавить ответ' }))
  expect(setChoiceAnswers).toHaveBeenLastCalledWith({ answers: ['Один', 'Два', ''], correct_answer: 0 })
})

it('marks multiple-choice options independently', () => {
  const setAnswers = vi.fn()
  const answers = [{ answer: 'Первый', is_correct: true }, { answer: 'Второй', is_correct: false }]
  render(<MultichoiceEditor multichoiceAnswers={{ answers: [answers[0], answers[1]] }} enableSetPointsAndAttempts setAnswers={setAnswers} />)
  fireEvent.click(screen.getAllByRole('checkbox')[1])
  expect(setAnswers).toHaveBeenLastCalledWith({ answers: [answers[0], { ...answers[1], is_correct: true }] })
  fireEvent.click(screen.getByRole('button', { name: 'Добавить ответ' }))
  expect(setAnswers).toHaveBeenLastCalledWith({ answers: [...answers, { answer: '', is_correct: false }] })
})

it('edits accepted text answers and adds another answer', () => {
  const setAnswers = vi.fn()
  render(<TextAnswersEditor answers={{ correct_answers: ['42'] }} enableSetPointsAndAttempts setAnswers={setAnswers} />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите ответ' }), { target: { value: '43' } })
  expect(setAnswers).toHaveBeenLastCalledWith({ correct_answers: ['43'] })
  fireEvent.click(screen.getByRole('button', { name: 'Добавить ответ' }))
  expect(setAnswers).toHaveBeenLastCalledWith({ correct_answers: ['42', ''] })
})

it('edits compiler limits and adds a test case', () => {
  const setData = vi.fn()
  const setTests = vi.fn()
  render(<CodeTaskEditor taskData={{}} tests={[]} setData={setData} setTests={setTests} enableSetPointsAndAttempts />)
  expect(screen.queryByRole('combobox', { name: 'Как получить ответы' })).toBeNull()
  fireEvent.change(screen.getByLabelText('Ограничение по времени исполнения, мс'), { target: { value: '3000' } })
  expect(setData).toHaveBeenLastCalledWith({ time_limit_ms: 3000 })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Допустимые языки' }))
  fireEvent.click(screen.getByRole('option', { name: 'Python 3' }))
  expect(setData).toHaveBeenLastCalledWith({ languages: ['python3'] })
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
  fireEvent.click(screen.getByText('Добавить тест'))
  expect(setTests).toHaveBeenLastCalledWith([''])
  fireEvent.change(screen.getByLabelText('Эталонное решение'), { target: { value: 'ecall' } })
  expect(setData).toHaveBeenLastCalledWith({ solutions: { riscv: 'ecall' } })
})


it('keeps preview edits separate from manual verification and can switch to a reference', () => {
  const setData = vi.fn()
  const setTests = vi.fn()
  const previewTests = [{ output: 'visible' }]
  const tests = [{ input: '2', output: '4' }, { output: '' }]
  render(<CodeTaskEditor allowManual taskData={{ previewTests }} tests={tests}
    setData={setData} setTests={setTests} enableSetPointsAndAttempts={false} />)
  expect(screen.queryByLabelText('Эталонное решение')).toBeNull()
  fireEvent.change(screen.getByLabelText('Вывод · пример №1'), { target: { value: 'preview' } })
  expect(setData).toHaveBeenCalledWith({ previewTests: [{ output: 'preview' }] })
  expect(setTests).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Вывод · тест №1'), { target: { value: 'answer' } })
  expect(setTests).toHaveBeenCalledWith([{ input: '2', output: 'answer' }, { output: '' }])
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Как получить ответы' }))
  fireEvent.click(screen.getByRole('option', { name: 'Вычислить по эталонному решению' }))
  expect(setTests).toHaveBeenLastCalledWith(['2', ''])
  expect(codePayload({ previewTests, solutions: { riscv: 'ecall' } }, tests)).toEqual({ previewTests, tests })
  expect(draftTests(tests)[0]).toEqual(tests[0])
})
