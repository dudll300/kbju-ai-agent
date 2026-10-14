export type HealthResponse = {
  status: 'ok';
  service: 'nutriai-api';
};

export async function checkHealth(
  apiBaseUrl: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<HealthResponse> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 8000);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;

  try {
    const response = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/health`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Сервер ответил ошибкой (HTTP ${response.status}).`);
    }

    const data: unknown = await response.json().catch(() => {
      throw new Error('Сервер вернул некорректный JSON.');
    });
    if (
      typeof data !== 'object' || data === null ||
      !('status' in data) || data.status !== 'ok' ||
      !('service' in data) || data.service !== 'nutriai-api'
    ) {
      throw new Error('Сервер вернул неожиданный ответ.');
    }
    return { status: data.status, service: data.service };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) {
      throw new Error('Время ожидания ответа истекло. Попробуйте ещё раз.');
    }
    if (error instanceof TypeError) {
      throw new Error('Не удалось подключиться к серверу. Проверьте, что API запущен и доступен.');
    }
    throw error;
  }
}
