<script setup>
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { requestJson } from '@/api.js';
import { signOut, updateSessionProfile, user } from '@/auth.js';
import { useApiForm } from '@/composables/useApiForm.js';
import AppLayout from '@/Layouts/AppLayout.vue';

const router = useRouter();
const accountId = user.value.id;
const secretQuestions = ref([]);
const loaded = ref(false);
const loading = ref(false);
const loadError = ref('');
const loggingOut = ref(false);
const logoutError = ref('');
const saved = ref(false);
const { form, submit: submitForm } = useApiForm({
    name: '',
    email: '',
    timezone: '',
    secret_question: '',
    secret_answer: '',
    current_password: '',
    password: '',
    password_confirmation: '',
});

function fillProfile(data) {
    for (const field of ['name', 'email', 'timezone', 'secret_question']) {
        form[field] = data.user[field] ?? '';
    }

    secretQuestions.value = data.secretQuestions;
    updateSessionProfile(data.user);
}

async function loadProfile() {
    loadError.value = '';
    loading.value = true;

    try {
        fillProfile(await requestJson('/api/profile', { accountId }));
        loaded.value = true;
    } catch {
        loadError.value = 'Не удалось загрузить профиль. Проверьте подключение.';
    } finally {
        loading.value = false;
    }
}

onMounted(loadProfile);

async function submit() {
    saved.value = false;
    const data = await submitForm('/api/profile', { method: 'PATCH', accountId });

    if (data) {
        fillProfile(data);
        for (const field of ['current_password', 'password', 'password_confirmation', 'secret_answer']) {
            form[field] = '';
        }
        saved.value = true;
    }
}

async function logout() {
    logoutError.value = '';
    loggingOut.value = true;

    try {
        await signOut(accountId);
        await router.replace({ name: 'home' });
    } catch {
        logoutError.value = 'Не удалось выйти. Проверьте подключение.';
    } finally {
        loggingOut.value = false;
    }
}
</script>

<template>
    <AppLayout>
        <div class="Me MePage mx-auto max-w-lg">
            <div class="mb-5 flex items-center justify-between">
                <h1 class="text-xl font-bold text-ink sm:text-2xl">Профиль</h1>
                <button
                    type="button"
                    :disabled="loggingOut || form.processing"
                    class="rounded-full border border-paper-line px-3 py-1.5 text-sm font-semibold text-ink transition-colors hover:border-accent-dark"
                    @click="logout"
                >
                    Выйти
                </button>
            </div>

            <p v-if="logoutError" class="mb-4 text-sm text-error" role="alert">{{ logoutError }}</p>
            <p v-if="loading" class="text-ink-muted" role="status">Загружаем профиль…</p>
            <div v-if="loadError" class="text-sm text-error" role="alert">
                {{ loadError }}
                <button type="button" class="underline" @click="loadProfile">Повторить</button>
            </div>

            <form v-if="loaded" class="ruled-paper flex flex-col gap-4 rounded-xl bg-paper p-6 shadow-sm ring-1 ring-paper-line/70" @submit.prevent="submit">
                <p v-if="form.error" class="text-sm text-error" role="alert">{{ form.error }}</p>
                <p v-if="saved" class="text-sm text-ink-muted" role="status">Профиль сохранён.</p>
                <div>
                    <label class="mb-1 block text-sm font-semibold text-ink">Имя</label>
                    <input
                        v-model="form.name"
                        type="text"
                        class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                    >
                    <p v-if="form.errors.name" class="mt-1 text-sm text-error">{{ form.errors.name }}</p>
                </div>

                <div>
                    <label class="mb-1 block text-sm font-semibold text-ink">Email</label>
                    <input
                        v-model="form.email"
                        type="email"
                        class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                    >
                    <p v-if="form.errors.email" class="mt-1 text-sm text-error">{{ form.errors.email }}</p>
                </div>

                <div>
                    <label class="mb-1 block text-sm font-semibold text-ink">Часовой пояс</label>
                    <input
                        v-model="form.timezone"
                        type="text"
                        class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                    >
                    <p v-if="form.errors.timezone" class="mt-1 text-sm text-error">{{ form.errors.timezone }}</p>
                </div>

                <div>
                    <label class="mb-1 block text-sm font-semibold text-ink">Секретный вопрос</label>
                    <select
                        v-model="form.secret_question"
                        class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                    >
                        <option v-for="q in secretQuestions" :key="q" :value="q">{{ q }}</option>
                    </select>
                    <p v-if="form.errors.secret_question" class="mt-1 text-sm text-error">{{ form.errors.secret_question }}</p>
                </div>

                <div>
                    <label class="mb-1 block text-sm font-semibold text-ink">Новый ответ на секретный вопрос (необязательно)</label>
                    <input
                        v-model="form.secret_answer"
                        type="text"
                        class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                    >
                    <p v-if="form.errors.secret_answer" class="mt-1 text-sm text-error">{{ form.errors.secret_answer }}</p>
                </div>

                <fieldset class="rounded-lg border border-paper-line p-4">
                    <legend class="px-1 text-sm font-semibold text-ink-muted">Смена пароля (необязательно)</legend>

                    <div class="mb-3">
                        <label class="mb-1 block text-sm font-semibold text-ink">Текущий пароль</label>
                        <input
                            v-model="form.current_password"
                            type="password"
                            class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                        >
                        <p v-if="form.errors.current_password" class="mt-1 text-sm text-error">{{ form.errors.current_password }}</p>
                    </div>

                    <div class="mb-3">
                        <label class="mb-1 block text-sm font-semibold text-ink">Новый пароль</label>
                        <input
                            v-model="form.password"
                            type="password"
                            class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                        >
                        <p v-if="form.errors.password" class="mt-1 text-sm text-error">{{ form.errors.password }}</p>
                    </div>

                    <div>
                        <label class="mb-1 block text-sm font-semibold text-ink">Повтор нового пароля</label>
                        <input
                            v-model="form.password_confirmation"
                            type="password"
                            class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                        >
                    </div>
                </fieldset>

                <div class="flex items-center justify-between">
                    <RouterLink to="/now" class="text-sm font-semibold text-ink-muted hover:text-ink">← К дневнику</RouterLink>
                    <button
                        type="submit"
                        :disabled="form.processing || loggingOut"
                        class="rounded-full bg-accent px-4 py-2 font-semibold text-ink transition-colors hover:bg-accent-dark disabled:opacity-60"
                    >
                        Сохранить
                    </button>
                </div>
            </form>
        </div>
    </AppLayout>
</template>
