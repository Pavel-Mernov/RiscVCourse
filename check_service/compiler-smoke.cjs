const { createRequire } = require('node:module')
const host = createRequire(process.cwd() + '/host.js')('./host.js')

const programs = {
  riscv: `.text
.globl main
main:
    li a7, 5
    ecall
    mv t0, a0
    li a7, 5
    ecall
    add a0, a0, t0
    li a7, 1
    ecall
    li a7, 10
    ecall`,
  asm: `sub rsp, 32
    xor eax, eax
    xor edi, edi
    mov rsi, rsp
    mov edx, 16
    syscall
    movzx ebx, byte [rsp]
    sub ebx, '0'
    movzx eax, byte [rsp+2]
    cmp al, '-'
    jne positive
    movzx eax, byte [rsp+3]
    sub eax, '0'
    neg eax
    jmp sum
positive:
    sub eax, '0'
sum:
    add eax, ebx
    mov rsi, rsp
    xor edx, edx
    test eax, eax
    jns digit
    mov byte [rsi], '-'
    inc edx
    neg eax
digit:
    add al, '0'
    mov [rsi+rdx], al
    inc edx
    mov eax, 1
    mov edi, 1
    syscall
    xor edi, edi
    mov eax, 60
    syscall`,
  python3: 'print(int(input()) + int(input()))',
  c: '#include <stdio.h>\nint main(void) { long long a,b; if(scanf("%lld%lld",&a,&b)!=2) return 1; printf("%lld\\n",a+b); }',
  'c++': '#include <iostream>\nint main() { long long a,b; if(!(std::cin>>a>>b)) return 1; std::cout<<a+b<<"\\n"; }',
  'c#': 'using System; class Program { static void Main() { Console.WriteLine(long.Parse(Console.ReadLine()) + long.Parse(Console.ReadLine())); } }',
  java: 'import java.util.Scanner; public class Main { public static void main(String[] args) { Scanner s = new Scanner(System.in); System.out.println(s.nextLong()+s.nextLong()); } }',
  kotlin: 'fun main() { println(readln().trim().toLong() + readln().trim().toLong()) }',
  php: '<?php echo ((int)trim(fgets(STDIN)) + (int)trim(fgets(STDIN))) . PHP_EOL;',
  js: "const [a,b] = require('node:fs').readFileSync(0,'utf8').trim().split(/\\s+/).map(BigInt); console.log((a+b).toString());",
  ts: "import { readFileSync } from 'node:fs'; const [a,b] = readFileSync(0,'utf8').trim().split(/\\s+/).map(BigInt); console.log((a+b).toString());",
  jn: `import { console } from 'juno:node'
import { BigInt } from 'juno:types'
const lines = console.readLines()
const a: BigInt = BigInt(lines[0].trim())
const b: BigInt = BigInt(lines[1].trim())
console.log((a + b).toString())`,
  go: 'package main\nimport "fmt"\nfunc main(){var a,b int64; fmt.Scan(&a,&b); fmt.Println(a+b)}',
  rust: 'use std::io::{self, Read}; fn main() { let mut s=String::new(); io::stdin().read_to_string(&mut s).unwrap(); let mut n=s.split_whitespace().map(|v|v.parse::<i64>().unwrap()); println!("{}",n.next().unwrap()+n.next().unwrap()); }',
}

const tests = [
  { input: '1\n0\n', expected_output: '1' },
  { input: '2\n-3\n', expected_output: '-1' },
]

function describe(error) {
  return [error.message, error.cause?.message, error.cause?.cause?.message].filter(Boolean).join(' | ')
}

async function check(language, code) {
  const url = host.compilerUrl(language)
  if (host.hasRunner(language)) {
    const verdict = await host.checkWithRunner(language, code, tests, 3000)
    return { verdict }
  }
  if (host.isCompileOnly(language)) {
    const result = await host.compileArtifact(url, language, code, 25000)
    return { verdict: result.success ? 'COMPILE_ONLY' : 'COMPILE_ERROR', diagnostics: result.diagnostics }
  }
  for (const test of tests) {
    const result = await host.compileCode(url, { code, language, input: test.input, timeout: 3000 })
    if (result.error) return { verdict: 'RE', error: result.error }
    if (result.output.trim() !== test.expected_output) {
      return { verdict: 'WA', expected: test.expected_output, output: result.output }
    }
  }
  return { verdict: 'OK' }
}

async function main() {
  const selected = process.argv.slice(2)
  for (const language of selected.length ? selected : Object.keys(programs)) {
    if (!Object.hasOwn(programs, language)) {
      console.log(JSON.stringify({ language, verdict: 'UNKNOWN_LANGUAGE' }))
      process.exitCode = 1
      continue
    }
    let result
    try {
      result = await check(language, programs[language])
    } catch (error) {
      result = { verdict: 'SERVICE_ERROR', error: describe(error) }
    }
    console.log(JSON.stringify({ language, ...result }))
    if (result.verdict !== 'OK') process.exitCode = 1
  }
}
void main().then(() => {
  // gRPC clients keep their HTTP/2 sessions open for reuse in check-service.
  process.stdout.write('', () => process.exit(process.exitCode ?? 0))
})
