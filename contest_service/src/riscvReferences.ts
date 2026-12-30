// Keep the reference programs out of the public course template bundle.
const readOne = `.text
main:
  li a7, 5
  ecall`
const readTwo = `${readOne}
  mv t0, a0
  ecall`
const print = `  li a7, 1
  ecall
  li a7, 10
  ecall`

const readArray = `.data
values: .space 400
${readOne}
  la t0, values
  slli t1, a0, 2
  add t1, t1, t0
read_loop:
  beq t0, t1, loaded
  ecall
  sw a0, 0(t0)
  addi t0, t0, 4
  j read_loop
loaded:
  la t0, values`

const absValue = `abs_value:
  bgez a0, done
  neg a0, a0
done:
  ret`

const programs = new Map([
  ['factorial', `${readOne}
  mv t0, a0
  li a0, 1
loop:
  blez t0, display
  mul a0, a0, t0
  addi t0, t0, -1
  j loop
display:
${print}`],
  ['fibonacci', `${readOne}
  mv t0, a0
  li a0, 0
  li t1, 1
loop:
  blez t0, display
  add t2, a0, t1
  mv a0, t1
  mv t1, t2
  addi t0, t0, -1
  j loop
display:
${print}`],
  ['gcd', `${readTwo}
loop:
  beqz a0, display
  rem t1, t0, a0
  mv t0, a0
  mv a0, t1
  j loop
display:
  mv a0, t0
  bgez a0, output
  neg a0, a0
output:
${print}`],
  ['registers-2', `${readTwo}
  add a0, t0, a0
${print}`],
  // In legacy tasks two signed RV32 inputs can have a 33-bit sum.
  ['wide-sum', `${readTwo}
  add t1, t0, a0
  xor t2, t0, a0
  bltz t2, display
  xor t2, t0, t1
  bgez t2, display

  # Overflow: add decimal quotients and carry from the two remainders.
  li t2, 10
  div t3, t0, t2
  div t4, a0, t2
  add t3, t3, t4
  rem t4, t0, t2
  rem t5, a0, t2
  add t4, t4, t5
  div t5, t4, t2
  add a0, t3, t5
  li a7, 1
  ecall
  rem t1, t4, t2
  bgez t1, display
  neg t1, t1
display:
  mv a0, t1
${print}`],
  ['branches-4', `${readTwo}
  bge a0, t0, display
  mv a0, t0
display:
${print}`],
  ['memory-2', `${readArray}
  li a0, 0
sum_loop:
  beq t0, t1, display
  lw t2, 0(t0)
  add a0, a0, t2
  addi t0, t0, 4
  j sum_loop
display:
${print}`],
  ['memory-4', `${readArray}
  lw a0, 0(t0)
max_loop:
  addi t0, t0, 4
  beq t0, t1, display
  lw t2, 0(t0)
  bge a0, t2, max_loop
  mv a0, t2
  j max_loop
display:
${print}`],
  ['stack-2', `${readOne}
  jal ra, abs_value
${print}
${absValue}`],
  ['stack-4', `${readTwo}
  mv a1, t0
  jal ra, sum_abs
${print}
sum_abs:
  addi sp, sp, -16
  sw ra, 12(sp)
  sw a1, 8(sp)
  jal ra, abs_value
  sw a0, 4(sp)
  lw a0, 8(sp)
  jal ra, abs_value
  lw t0, 4(sp)
  add a0, a0, t0
  lw ra, 12(sp)
  addi sp, sp, 16
  ret
${absValue}`],
])

export function templateSolution(key: string) {
  return programs.get(key)
}
