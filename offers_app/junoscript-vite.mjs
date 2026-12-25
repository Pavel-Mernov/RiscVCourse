export function junoScript(compileForBrowser) {
  return {
    name: 'riscvcourse-junoscript',
    enforce: 'pre',
    transform(source, id) {
      const filename = id.split('?')[0]
      if (!filename.endsWith('.jn')) return null
      return compileForBrowser(source, { filename })
    },
  }
}
