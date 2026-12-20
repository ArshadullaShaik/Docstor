import { fromBufferPromise } from 'yauzl'
import { SaxesParser } from 'saxes'
import { buffer } from 'node:stream/consumers'

// Read only the Word body. Never extract paths or follow external relationships.
export async function docxText(bytes: Buffer) {
  const zip = await fromBufferPromise(bytes, { lazyEntries: true, validateEntrySizes: true })
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'word/document.xml') continue
      if (entry.uncompressedSize > 2 * 1024 * 1024) throw new Error('Word body too large')
      const xml = await buffer(await zip.openReadStreamPromise(entry))
      const parser = new SaxesParser({ xmlns: true })
      const parts: string[] = []
      let inText = false
      let depth = 0
      parser.on('doctype', () => { throw new Error('Unexpected DOCTYPE') })
      parser.on('opentag', tag => {
        if (++depth > 128) throw new Error('Excessive XML nesting')
        if (!tag.uri.endsWith('/wordprocessingml/2006/main') && !tag.uri.endsWith('/wordprocessingml/main')) return
        if (tag.local === 't') inText = true
        if (tag.local === 'tab') parts.push('\t')
        if (tag.local === 'br' || tag.local === 'cr') parts.push('\n')
      })
      parser.on('text', text => { if (inText) parts.push(text) })
      parser.on('closetag', tag => {
        depth--
        if (tag.local === 't') inText = false
        if (tag.local === 'p') parts.push('\n')
      })
      parser.write(new TextDecoder('utf-8', { fatal: true }).decode(xml)).close()
      return parts.join('').replace(/\n$/, '')
    }
    throw new Error('Missing Word body')
  } finally {
    zip.close()
  }
}
