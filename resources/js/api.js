function xsrfToken() {
    const cookie = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/);

    return cookie ? decodeURIComponent(cookie[1]) : '';
}

export class ApiError extends Error {
    constructor(status, data) {
        super(data?.message || 'Сервер не смог выполнить запрос.');
        this.status = status;
        this.code = data?.code;
        this.errors = data?.errors ?? {};
    }
}

let csrfRequest;

async function loadCsrfCookie() {
    csrfRequest ??= fetch('/api/sanctum/csrf-cookie', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
    }).then((response) => {
        if (!response.ok) {
            throw new ApiError(response.status);
        }
    }).finally(() => { csrfRequest = null; });

    await csrfRequest;
}

export async function requestJson(url, {
    method = 'GET', body, accountId, signal,
} = {}) {
    if (!navigator.onLine) {
        throw new Error('Для этого действия нужно подключение к интернету.');
    }

    const headers = { Accept: 'application/json' };
    const write = method !== 'GET';

    if (accountId != null) {
        headers['X-Account-Id'] = String(accountId);
    }

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    if (write && !xsrfToken()) {
        await loadCsrfCookie();
    }

    const send = () => {
        if (write) {
            headers['X-XSRF-TOKEN'] = xsrfToken();
        }

        return fetch(url, {
            method, headers, signal,
            credentials: 'same-origin',
            cache: 'no-store',
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    };

    let response = await send();

    if (write && response.status === 419) {
        await loadCsrfCookie();
        response = await send();
    }

    const data = response.headers.get('Content-Type')?.includes('application/json')
        ? await response.json()
        : null;

    if (!response.ok) {
        const error = new ApiError(response.status, data);

        if (accountId != null && (error.status === 401 || error.code === 'account_changed')) {
            window.dispatchEvent(new CustomEvent('lemonade:session-ended', { detail: accountId }));
        }

        throw error;
    }

    if (response.status !== 204 && data === null) {
        throw new Error('Сервер вернул неожиданный ответ.');
    }

    return data;
}
