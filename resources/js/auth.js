import { ref, shallowRef } from 'vue';
import { requestJson } from '@/api.js';
import { importLegacyDiary } from '@/offline/db.js';

const USER_KEY = 'lemonade.lastAccount';

function cachedUser() {
    try {
        const cached = JSON.parse(localStorage.getItem(USER_KEY));
        return Number.isInteger(cached?.id) ? cached : null;
    } catch {
        return null;
    }
}

export const user = shallowRef(cachedUser());
export const confirmedUserId = ref(null);
export const migratingDiary = ref(false);
export const diaryMigrationError = ref('');

let revision = 0;
let checking;
let checked = false;

function storeUser(account) {
    try {
        if (account) {
            const value = JSON.stringify({
                id: account.id,
                name: account.name,
                timezone: account.timezone,
            });

            if (localStorage.getItem(USER_KEY) !== value) {
                localStorage.setItem(USER_KEY, value);
            }
        } else {
            localStorage.removeItem(USER_KEY);
        }
    } catch {
        // Браузер может запретить постоянное хранилище.
    }
}

function clearSession() {
    revision++;
    checking = null;
    checked = true;
    user.value = null;
    confirmedUserId.value = null;
    diaryMigrationError.value = '';
    storeUser(null);
}

async function adoptSession(account, current) {
    if (current !== revision) {
        return;
    }

    if (user.value?.id !== account.id) {
        confirmedUserId.value = null;
    }

    user.value = account;
    storeUser(account);
    diaryMigrationError.value = '';

    try {
        await importLegacyDiary(account.id, () => { migratingDiary.value = true; });

        if (current === revision) {
            confirmedUserId.value = account.id;
        }
    } catch {
        if (current === revision) {
            confirmedUserId.value = null;
            diaryMigrationError.value = 'Не удалось перенести локальный дневник. Данные сохранены.';
        }
    } finally {
        migratingDiary.value = false;
    }
}

export function refreshSession() {
    if (!navigator.onLine) {
        return Promise.resolve();
    }

    if (!checking) {
        const current = revision;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        const pending = requestJson('/api/session', { signal: controller.signal })
            .then(({ user: account }) => adoptSession(account, current))
            .catch((error) => {
                if (current === revision && error.status === 401) {
                    clearSession();
                }
            })
            .finally(() => {
                clearTimeout(timeout);
                if (checking === pending) {
                    checking = null;
                    checked = true;
                }
            });

        checking = pending;
    }

    return checking;
}

export function sessionForNavigation() {
    return user.value || checked ? Promise.resolve() : refreshSession();
}

export async function acceptSession(account) {
    checked = true;
    checking = null;
    await adoptSession(account, ++revision);
}

export function updateSessionProfile(account) {
    if (user.value?.id === account.id) {
        user.value = account;
        storeUser(account);
    }
}

export async function signOut(accountId) {
    await requestJson('/api/logout', { method: 'POST', accountId });
    clearSession();
}

window.addEventListener('lemonade:session-ended', ({ detail }) => {
    if (user.value?.id === detail) {
        clearSession();
    }
});

window.addEventListener('storage', ({ key }) => {
    if (key !== USER_KEY) {
        return;
    }

    const cached = cachedUser();

    if (user.value?.id === cached?.id) {
        user.value = cached;
        return;
    }

    revision++;
    checking = null;
    user.value = cached;
    confirmedUserId.value = null;
    diaryMigrationError.value = '';
    refreshSession();
});
