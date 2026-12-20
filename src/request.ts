export async function request(path: string, options?: RequestInit) {
  const response = await fetch('/api/v1/' + path, options)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

