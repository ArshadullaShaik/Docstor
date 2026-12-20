import StarterKit from '@tiptap/starter-kit'

export const extensions = [StarterKit.configure({
  heading: { levels: [1, 2, 3] },
  link: false, code: false, codeBlock: false, blockquote: false, horizontalRule: false
})]
