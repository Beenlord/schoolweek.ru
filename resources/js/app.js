import '@fontsource-variable/caveat';
import '@fontsource-variable/nunito';
import '@fontsource-variable/nunito/wght-italic.css';
import '@css/app.css';
import { createApp, watch } from 'vue';
import App from '@/App.vue';
import { confirmedUserId, refreshSession } from '@/auth.js';
import { syncNow } from '@/offline/sync.js';
import { finishStartup, startPwa } from '@/pwa.js';
import { router } from '@/router.js';

startPwa();

createApp(App).use(router).mount('#app');
router.isReady().then(finishStartup, finishStartup);

refreshSession();

function syncInBackground() {
    if (confirmedUserId.value !== null && router.currentRoute.value.name !== 'now') {
        syncNow(confirmedUserId.value);
    }
}

watch(confirmedUserId, syncInBackground);
window.addEventListener('online', async () => {
    await refreshSession();
    syncInBackground();
});
window.addEventListener('focus', refreshSession);
