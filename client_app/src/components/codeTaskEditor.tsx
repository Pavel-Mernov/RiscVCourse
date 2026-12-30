import { useState } from "react"
import CloseIcon from "@mui/icons-material/Close"
import { Box, TextField, IconButton, Button, Stack, FormControl, InputLabel, ListItemText, MenuItem, Select } from "@mui/material";
import CheckBoxIcon from "@mui/icons-material/CheckBox";
import CheckBoxOutlineBlankIcon from "@mui/icons-material/CheckBoxOutlineBlank";
import type { Test, CodeTests, CodeData } from "../types/types";
import { codeLanguages } from "./codeLanguages";



interface Props {
  taskData: CodeData;
  enableSetPointsAndAttempts : boolean;
  setData: (data: CodeData) => void;
  tests: CodeTests;
  setTests : (tests: CodeTests) => void;
}

function PairFields({ pair, label, update, remove }: {
  pair: Test
  label: string
  update: (value: Test) => void
  remove: () => void
}) {
  return (
    <Stack direction="row" spacing={1} alignItems="center">
      <TextField multiline fullWidth minRows={2} label={`Ввод · ${label}`} value={pair.input ?? ''}
        onChange={event => update({ ...pair, input: event.target.value })} />
      <TextField multiline fullWidth minRows={2} label={`Вывод · ${label}`} value={pair.output}
        onChange={event => update({ ...pair, output: event.target.value })} />
      <IconButton aria-label={`Удалить ${label}`} onClick={remove}><CloseIcon /></IconButton>
    </Stack>
  )
}

const CodeTaskEditor: React.FC<Props> = ({ taskData, setData, enableSetPointsAndAttempts, tests, setTests }) => {
  const examples = taskData.previewTests ?? []
  const setExamples = (previewTests: Test[]) => setData({ ...taskData, previewTests })
  const languages = taskData.languages ?? []
  const solutions = taskData.solutions ?? {}
  const [selection, setSelection] = useState<string>()
  const language = (selection && (!languages.length || languages.includes(selection) || solutions[selection]) ? selection : undefined) ?? Object.keys(solutions)[0] ?? languages[0] ?? 'riscv'
  const updateSolution = (code: string) => {
    const next = { ...solutions }
    if (code) next[language] = code
    else delete next[language]
    setData({ ...taskData, solutions: next })
  }

  const handlePositiveInt = (field: keyof CodeData, value: string) => {
    const num = value.replace(/[^0-9]/g, "");

    setData({ ...taskData, [field]: num ? Number(num) : undefined });
  };

  return (
    <Box display="flex" flexDirection="column" gap={2}>

      <FormControl>
        <InputLabel id="task-languages-label" shrink>Допустимые языки</InputLabel>
        <Select<string[]>
          labelId="task-languages-label"
          label="Допустимые языки"
          multiple
          displayEmpty
          value={languages}
          onChange={({ target: { value } }) =>
            setData({ ...taskData, languages: typeof value === 'string' ? value.split(',').filter(Boolean) : value })}
          renderValue={selected => selected.length
            ? selected.map(id => codeLanguages.find(language => language.id === id)?.label ?? id).join(', ')
            : 'Любой язык'}
        >
          {codeLanguages.map(({ id, label }) => (
            <MenuItem key={id} value={id}>
              {languages.includes(id)
                ? <CheckBoxIcon color="primary" sx={{ mr: 1.5 }} />
                : <CheckBoxOutlineBlankIcon color="action" sx={{ mr: 1.5 }} />}
              <ListItemText primary={label} />
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      <TextField
        label="Ограничение по времени исполнения, мс"
        value={taskData.time_limit_ms ?? ""}
        onChange={(e) => handlePositiveInt('time_limit_ms', e.target.value)}
        inputProps={{ inputMode: "numeric" }}
      />

      <TextField
        label="Ограничение по памяти, кБ"
        value={taskData.memory_limit_kb ?? ""}
        onChange={(e) => handlePositiveInt('memory_limit_kb', e.target.value)}
        inputProps={{ inputMode: "numeric" }}
      />

      <TextField
        label="Формат входных данных"
        value={taskData.input_data_format ?? ""}
        multiline
        minRows={5}
        maxRows={8}
        onChange={(e) => setData({...taskData, input_data_format : e.target.value })}
        
      />

      <TextField
        label="Формат выходных данных"
        value={taskData.output_data_format ?? ""}
        multiline
        minRows={3}
        maxRows={5}
        onChange={(e) => setData({...taskData, output_data_format : e.target.value })}
        
      />

      <Box component="h3" sx={{ m: 0, fontSize: '1rem' }}>Примеры для студентов</Box>
      {examples.map((pair, index) => (
        <PairFields key={index} label={`пример №${index + 1}`} pair={pair}
          update={value => setExamples(examples.map((item, i) => i === index ? value : item))}
          remove={() => setExamples(examples.filter((_, i) => i !== index))} />
      ))}
      <Button variant="outlined" sx={{ alignSelf: 'start' }}
        onClick={() => setExamples([...examples, { input: '', output: '' }])}>Добавить пример</Button>

      <Box component="h3" sx={{ m: 0, fontSize: '1rem' }}>Скрытые тесты для проверки</Box>
      <TextField select label="Язык эталонного решения" value={language}
        onChange={event => setSelection(event.target.value)}>
        {codeLanguages.filter(({ id }) => !languages.length || languages.includes(id) || solutions[id])
          .map(({ id, label }) => (
          <MenuItem key={id} value={id}>{label}{solutions[id] ? ' ✓' : ''}</MenuItem>
        ))}
      </TextField>
      <TextField
        label="Эталонное решение"
        multiline minRows={6} maxRows={20}
        value={solutions[language] ?? ''}
        onChange={event => updateSolution(event.target.value)}
        inputProps={{ spellCheck: false, style: { fontFamily: 'monospace' } }}
        helperText="При сохранении мы запустим эталон на всех тестах и сохраним ответы. Достаточно одного решения. Если их несколько, ответы должны совпадать."
      />
      {tests.map((input, index) => (
        <Stack direction="row" spacing={1} alignItems="center" key={index}>
          <TextField
            fullWidth multiline minRows={2}
            label={`Входные данные теста №${index + 1}`}
            value={input}
            onChange={event => setTests(tests.map((value, i) => i === index ? event.target.value : value))}
          />
          <IconButton aria-label={`Удалить тест №${index + 1}`}
            onClick={() => setTests(tests.filter((_, i) => i !== index))}>
            <CloseIcon />
          </IconButton>
        </Stack>
      ))}

      <Button variant="contained" sx={{ alignSelf: 'start' }}
        onClick={() => setTests([...tests, ''])}>
        Добавить тест
      </Button>

    { enableSetPointsAndAttempts &&
      <TextField
        label="Количество баллов"
        value={taskData.points ?? ""}
        onChange={(e) => handlePositiveInt("points", e.target.value)}
        inputProps={{ inputMode: "numeric" }}
      />
    }

    { enableSetPointsAndAttempts &&
      <TextField
        label="Количество попыток"
        value={taskData.attempts ?? ""}
        onChange={(e) => handlePositiveInt("attempts", e.target.value)}
        inputProps={{ inputMode: "numeric" }}
      />
    }
    </Box>
  );
};

export default CodeTaskEditor;
