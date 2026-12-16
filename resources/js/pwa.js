import { ref } from 'vue';
import { registerSW } from 'virtual:pwa-register';

const EDITOR_LOCK = 'lemonade:editor';
const BUILD_KEY = 'lemonade.startedBuild';

export const editorCount = ref(0);
export const updateAvailable = ref(false);
export const updateApplying = ref(false);
export const updateError = ref('');
export const startingNewBuild = ref(false);

let registration;
let updateWorker;

export function startPwa() {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
        return;
    }

    try {
        const previous = localStorage.getItem(BUILD_KEY);
        startingNewBuild.value = previous !== null && previous !== __LEMONADE_BUILD__;
    } catch {
        // Запуск из кеша работает без метки последней загрузки.
    }

    updateWorker = registerSW({
        immediate: true,
        onNeedRefresh() {
            updateAvailable.value = true;
        },
        onRegisteredSW(_, workerRegistration) {
            registration = workerRegistration;
        },
    });

    function checkForUpdate() {
        if (navigator.onLine && document.visibilityState === 'visible') {
            registration?.update().catch(() => {});
        }
    }

    window.addEventListener('online', checkForUpdate);
    document.addEventListener('visibilitychange', checkForUpdate);
}

export function finishStartup() {
    startingNewBuild.value = false;

    if (import.meta.env.PROD) {
        try {
            localStorage.setItem(BUILD_KEY, __LEMONADE_BUILD__);
        } catch {
            // Переход на новую версию не зависит от localStorage.
        }
    }
}

function holdEditor(release = () => {}) {
    editorCount.value++;
    let open = true;

    return () => {
        if (open) {
            open = false;
            editorCount.value--;
            release();
        }
    };
}

export async function protectEditor() {
    if (updateApplying.value) {
        return null;
    }

    if (!navigator.locks) {
        return holdEditor();
    }

    return new Promise((resolve) => {
        navigator.locks.request(EDITOR_LOCK, { mode: 'shared', ifAvailable: true }, (lock) => {
            if (!lock || updateApplying.value) {
                resolve(null);
                return;
            }

            return new Promise((release) => resolve(holdEditor(release)));
        }).catch(() => resolve(holdEditor()));
    });
}

export async function applyUpdate() {
    if (!updateWorker || !updateAvailable.value || editorCount.value || updateApplying.value) {
        return;
    }

    updateError.value = '';

    async function activate() {
        if (editorCount.value) {
            return;
        }

        updateApplying.value = true;

        try {
            await updateWorker();
            // Держим блокировку, пока смена service worker не перезагрузит
            // документ, чтобы другая вкладка не начала редактирование.
            await new Promise((resolve) => setTimeout(resolve, 15000));
            updateError.value = 'Не удалось завершить обновление. Попробуйте ещё раз.';
        } catch {
            updateError.value = 'Не удалось запустить обновление.';
        } finally {
            updateApplying.value = false;
        }
    }

    if (navigator.locks) {
        try {
            await navigator.locks.request(EDITOR_LOCK, { ifAvailable: true }, async (lock) => {
                if (lock) {
                    await activate();
                } else {
                    updateError.value = 'Закройте редактор в другом окне и повторите.';
                }
            });
        } catch {
            updateError.value = 'Не удалось проверить открытые редакторы.';
        }
    } else {
        await activate();
    }
}
