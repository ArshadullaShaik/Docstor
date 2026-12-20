import test from 'node:test'
import assert from 'node:assert/strict'
import { buffer } from 'node:stream/consumers'
import { fromBufferPromise } from 'yauzl'
import { docxText } from './docx.ts'
import { wordFile } from '../src/exportWord.ts'

test('Word export preserves text, headings, emphasis and list markup', async () => {
  const file = await wordFile('Plan', { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Café & tea' }] },
    { type: 'orderedList', content: [{ type: 'listItem', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'First', marks: [{ type: 'bold' }, { type: 'underline' }] }] }
    ] }] }
  ] })
  const bytes = Buffer.from(await file.arrayBuffer())
  assert.equal(await docxText(bytes), 'Café & tea\nFirst')
  const zip = await fromBufferPromise(bytes, { lazyEntries: true })
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'word/document.xml') continue
      const xml = (await buffer(await zip.openReadStreamPromise(entry))).toString()
      assert.match(xml, /Heading2/)
      assert.match(xml, /<w:numPr>/)
      assert.match(xml, /<w:b\/>/)
      assert.match(xml, /<w:u /)
    }
  } finally {
    zip.close()
  }
})
