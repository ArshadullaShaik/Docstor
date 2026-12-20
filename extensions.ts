import StarterKit from '@tiptap/starter-kit'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Color, TextStyle } from '@tiptap/extension-text-style'

export const extensions = [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, horizontalRule: false, codeBlock: false, link: { openOnClick: false } }),
  TaskList, TaskItem, TableKit, TextStyle, Color
]
