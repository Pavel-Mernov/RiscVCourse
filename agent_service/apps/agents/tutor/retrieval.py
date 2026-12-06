"""Small local index of curated teaching notes for exercise hints."""

import re
from dataclasses import dataclass

ISA = "https://docs.riscv.org/reference/isa/unpriv/rv32.html"
ABI = "https://riscv-non-isa.github.io/riscv-elf-psabi-doc/"
RARS = "https://github.com/TheThirdOne/rars/wiki/Environment-Calls"


@dataclass(frozen=True)
class Note:
    key: str
    title: str
    text: str
    terms: str
    url: str = ""


GENERAL = (
    Note("trace", "Трассировка на открытом примере",
         "Выберите маленький открытый пример и сравните ожидаемое состояние со своим после каждого шага. "
         "Ищите первое расхождение, а не только неверный итог.",
         "трасс пример ошиб провер отлад wa re невер trace"),
    Note("edge-cases", "Граничные случаи",
         "Проверьте минимальный размер входа, повторяющиеся значения, ноль и отрицательные числа, когда они допустимы. "
         "Отделяйте ошибку формата вывода от ошибки вычисления.",
         "крайн границ пуст минимум формат невер wa overflow"),
)

RISCV = (
    Note("riscv-registers", "Регистры RISC-V",
         "x0 всегда содержит ноль. Регистры t0–t6 временные, a0–a7 используют для аргументов. "
         "При отладке отмечайте, какая инструкция последней изменила нужный регистр.",
         "risc регистр x0 t0 t1 mv add li аргумент", ISA),
    Note("riscv-calls", "Вызовы, возврат и регистр ra",
         "jal записывает адрес продолжения в регистр назначения, обычно ra. ret переходит по адресу из ra. "
         "Вложенный jal перезаписывает ra. Проверьте, где вызывающая функция сохраняет свой адрес возврата.",
         "jal jalr ra ret возврат вложен вызов функц подпрограмм call return", ABI),
    Note("riscv-stack", "Кадр стека и сохранение регистров",
         "Стек растёт в сторону меньших адресов. В стандартном ABI сохраняйте выравнивание sp на 16 байт. "
         "В RV32 слово занимает 4 байта. Проверьте, что запись и загрузка используют одно смещение "
         "и что функция восстанавливает sp и сохраняемые регистры.",
         "стек sp кадр выравн сохран alloc frame stack callee", ABI),
    Note("riscv-memory", "Память, адреса и массивы",
         "lw загружает слово по адресу, sw сохраняет слово. Адрес вычисляется как база плюс смещение в байтах. "
         "Шаг между 32-битными элементами массива равен 4 байтам. Проверьте границу, прежде чем читать элемент.",
         "lw sw память массив адрес смещ байт load store array align", ISA),
    Note("riscv-branches", "Условные переходы и циклы",
         "beq и bne сравнивают равенство. blt и bge сравнивают знаковые значения, bltu и bgeu — беззнаковые. "
         "Для цикла сравните порядок проверки границы, выполнения тела и обновления счётчика.",
         "beq bne blt bge bltu bgeu цикл знак ветв услов сравн переход branch loop tl", ISA),
    Note("rars-io", "Ввод и вывод в RARS",
         "В RARS номер вызова передают в a7, данные обычно через a0. Сервис 5 читает целое и помещает его в a0, "
         "сервис 1 печатает целое из a0, сервис 10 завершает программу. Номера относятся к среде RARS.",
         "rars ecall a7 a0 ввод вывод печат syscall read print", RARS),
)


def _tokens(text):
    return set(re.findall(r"[\w-]+", text.casefold()))


def _matches(tags, words):
    return sum(tag in words or (len(tag) >= 4 and any(word.startswith(tag) for word in words)) for tag in tags)


def retrieve(question, statement, code, language, verdict):
    words = _tokens(question)
    context = _tokens(f"{statement[:1600]} {code[:4000]} {verdict}")
    riscv = language in {"riscv", "risc-v"} or (not language and bool({"risc-v", "riscv", "rars"} & context))
    notes = GENERAL + RISCV if riscv else GENERAL

    def relevance(note):
        tags = note.terms.split()
        return 5 * _matches(tags, words) + _matches(tags, context)

    ranked = sorted(notes, key=lambda note: (-relevance(note), note.key))
    return [note for note in ranked if relevance(note) > 0][:3]
