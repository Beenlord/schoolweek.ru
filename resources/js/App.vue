<script setup>
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { diaryMigrationError, migratingDiary, refreshSession, user } from '@/auth.js';
import {
    applyUpdate, editorCount, startingNewBuild, updateApplying, updateAvailable, updateError,
} from '@/pwa.js';

const router = useRouter();
const updateDeferred = ref(false);

watch(user, (account) => {
    const route = router.currentRoute.value;

    if (!account && route.meta.account) {
        router.replace({ name: 'login', query: { next: route.fullPath } });
    }
});
</script>

<template>
    <RouterView v-slot="{ Component, route }">
        <component
            :is="Component"
            v-if="!route.meta.account || user"
            :key="user?.id ?? 'guest'"
        />
    </RouterView>

    <div v-if="diaryMigrationError" class="fixed inset-x-4 top-4 z-[80] mx-auto max-w-lg rounded-xl bg-paper p-4 shadow-lg" role="alert">
        {{ diaryMigrationError }}
        <button type="button" class="font-semibold underline" @click="refreshSession">Повторить</button>
    </div>

    <div v-if="updateApplying || startingNewBuild || migratingDiary"
         class="fixed inset-0 z-[90] grid place-items-center bg-paper p-6 text-center"
         role="status">
        <div>
            <p class="font-hand text-5xl">Lemonade</p>
            <p class="mt-3 text-ink-muted">
                {{ migratingDiary ? 'Переносим записи дневника…' : 'Обновляем приложение…' }}
            </p>
        </div>
    </div>

    <template v-else-if="updateAvailable && !editorCount">
        <button v-if="updateDeferred" type="button"
                class="fixed right-4 bottom-24 z-50 rounded-full bg-accent px-4 py-2 text-sm font-semibold shadow"
                @click="updateDeferred = false">
            Обновление доступно
        </button>
        <div v-else class="fixed inset-0 z-[80] grid place-items-center bg-ink/30 p-4">
            <section aria-modal="true" aria-labelledby="pwa-update-title" role="dialog"
                     class="w-full max-w-sm rounded-2xl bg-paper p-6 shadow-xl">
                <h2 id="pwa-update-title" class="text-xl font-bold">Доступно обновление</h2>
                <p v-if="updateError" class="mt-3 text-sm text-error" role="alert">{{ updateError }}</p>
                <div class="mt-5 flex justify-end gap-3">
                    <button type="button" class="rounded-lg px-4 py-2" @click="updateDeferred = true">Позже</button>
                    <button type="button" class="rounded-lg bg-accent px-4 py-2 font-semibold" @click="applyUpdate">
                        Обновить
                    </button>
                </div>
            </section>
        </div>
    </template>
</template>
