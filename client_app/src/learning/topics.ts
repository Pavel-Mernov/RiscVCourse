export const learningTopics = [
  ['registers', 'Регистры и ввод-вывод'],
  ['branches', 'Ветвления и циклы'],
  ['memory', 'Память и массивы'],
  ['stack', 'Стек и подпрограммы'],
] as const

export function topicTitle(topic: string) {
  return learningTopics.find(([key]) => key === topic)?.[1] ?? 'Другие упражнения'
}
