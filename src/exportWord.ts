import { Document, HeadingLevel, LevelFormat, Packer, Paragraph, TextRun } from 'docx'
import type { JSONContent } from '@tiptap/core'

export function wordFile(title: string, content: JSONContent) {
  const paragraphs: Paragraph[] = []
  const headings = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3]
  const numbering: { reference: string, levels: { level: number, format: typeof LevelFormat.DECIMAL, text: string, start: number }[] }[] = []

  function block(node: JSONContent, depth = 0, list?: string) {
    const children = node.content ?? []
    if (node.type === 'tableRow') {
      const cellText = (item: JSONContent): string => item.text ?? item.content?.map(cellText).join('') ?? ''
      paragraphs.push(new Paragraph(children.map(cellText).join('  |  ')))
      return
    }
    if (node.type === 'table' || node.type === 'blockquote' || node.type === 'taskList') {
      children.forEach(child => block(child))
      return
    }
    if (node.type === 'taskItem') {
      children.forEach((child, index) => block(index ? child : { ...child, content: [
        { type: 'text', text: node.attrs?.checked ? '☑ ' : '☐ ' }, ...(child.content ?? [])
      ] }))
      return
    }
    if (node.type === 'orderedList' || node.type === 'bulletList') {
      const reference = node.type === 'bulletList' ? 'bullet' : 'list-' + numbering.length
      if (reference !== 'bullet') {
        const level = Math.min(depth, 8)
        numbering.push({ reference, levels: [{ level, format: LevelFormat.DECIMAL, text: '%' + (level + 1) + '.', start: node.attrs?.start ?? 1 }] })
      }
      for (const item of children) {
        item.content?.forEach((child, i) => block(child, depth + 1, i === 0 ? reference : undefined))
      }
      return
    }
    const level = Math.min(depth - 1, 8)
    paragraphs.push(new Paragraph({
      heading: node.type === 'heading' ? headings[node.attrs?.level - 1] : undefined,
      bullet: list === 'bullet' ? { level } : undefined,
      numbering: list && list !== 'bullet' ? { reference: list, level } : undefined,
      indent: depth ? { left: depth * 720, hanging: list ? 360 : 0 } : undefined,
      children: children.map(child => {
        if (child.type === 'hardBreak') return new TextRun({ break: 1 })
        const marks = new Set(child.marks?.map(mark => mark.type))
        return new TextRun({
          text: child.text ?? '', bold: marks.has('bold') || undefined,
          italics: marks.has('italic'), strike: marks.has('strike'),
          underline: marks.has('underline') ? {} : undefined
        })
      })
    }))
  }

  for (const node of content.content ?? []) block(node)
  return Packer.toBlob(new Document({ title, numbering: { config: numbering }, sections: [{ children: paragraphs }] }))
}
