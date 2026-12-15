<script setup>
import { useRoute } from 'vue-router';
import { acceptSession } from '@/auth.js';
import { useApiForm } from '@/composables/useApiForm.js';
import AuthLayout from '@/Layouts/AuthLayout.vue';
import { afterLogin } from '@/router.js';

// Галочки «запомнить меня» нет: вход всегда запоминает пользователя, см. комментарий
// в AuthenticatedSessionController::store.
const route = useRoute();
const { form, submit: submitForm } = useApiForm({
    email: '',
    password: '',
});

async function submit() {
    const result = await submitForm('/api/login');

    if (result) {
        await acceptSession(result.user);
        await afterLogin(route.query.next);
    }
}
</script>

<template>
    <AuthLayout>
        <template #title>Вход</template>

        <form class="Login LoginPage flex flex-col gap-4" @submit.prevent="submit">
            <p v-if="form.error" class="text-sm text-error" role="alert">{{ form.error }}</p>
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
                <label class="mb-1 block text-sm font-semibold text-ink">Пароль</label>
                <input
                    v-model="form.password"
                    type="password"
                    class="w-full rounded-lg border border-paper-line bg-paper px-3 py-2 text-ink outline-none focus:border-accent-dark focus:ring-2 focus:ring-accent/40"
                >
                <p v-if="form.errors.password" class="mt-1 text-sm text-error">{{ form.errors.password }}</p>
            </div>

            <button
                type="submit"
                :disabled="form.processing"
                class="mt-2 rounded-full bg-accent px-4 py-2 font-semibold text-ink transition-colors hover:bg-accent-dark disabled:opacity-60"
            >
                Войти
            </button>
        </form>

        <template #footer>
            <RouterLink to="/register" class="hover:text-ink">Ещё нет аккаунта? Зарегистрироваться</RouterLink>
            <RouterLink to="/forgot-password" class="hover:text-ink">Забыли пароль?</RouterLink>
        </template>
    </AuthLayout>
</template>
