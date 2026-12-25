import { compileForBrowser } from '@junoscript/juno-dom/compiler'
import { junoScript } from './junoscript-vite.mjs'

export const compileJuno = () => junoScript(compileForBrowser)
