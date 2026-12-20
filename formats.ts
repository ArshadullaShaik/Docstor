export const formats = ['.txt', '.md', '.markdown', '.csv', '.docx']

export function fileExtension(name: string) {
  return formats.find(ext => name.toLowerCase().endsWith(ext))
}
