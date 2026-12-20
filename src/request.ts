export async function request(path: string, options?: RequestInit) {
  const headers = new Headers(options?.headers)
  const token = sessionStorage.getItem('token')
  if (token) headers.set('Authorization', 'Bearer ' + token)
  const response = await fetch('/api/v1/' + path, { ...options, headers })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status })
  return data
}

