export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function request<T>(base: string, path: string, token = '', body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`${base.replace(/\/$/, '')}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new ApiError(data?.error?.message || data?.error || data?.message || `请求失败（${response.status}）`, response.status);
    if (data === null) throw new Error('服务地址没有返回赛事数据，请检查地址');
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.name === 'AbortError') throw new Error('连接超时，请检查服务器地址和网络');
    throw error;
  } finally { clearTimeout(timeout); }
}
