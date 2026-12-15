import { reactive } from 'vue';
import { ApiError, requestJson } from '@/api.js';

export function useApiForm(defaults) {
    const form = reactive({ ...defaults, errors: {}, processing: false, error: '' });

    async function submit(url, { method = 'POST', accountId } = {}) {
        if (form.processing) {
            return null;
        }

        form.processing = true;
        form.errors = {};
        form.error = '';

        try {
            const body = Object.fromEntries(Object.keys(defaults).map((key) => [key, form[key]]));
            return await requestJson(url, { method, body, accountId });
        } catch (error) {
            if (error instanceof ApiError && Object.keys(error.errors).length) {
                form.errors = Object.fromEntries(
                    Object.entries(error.errors).map(([key, messages]) => [key, messages[0]])
                );
            } else {
                form.error = error instanceof TypeError ? 'Не удалось связаться с сервером.' : error.message;
            }

            return null;
        } finally {
            form.processing = false;
        }
    }

    return { form, submit };
}
