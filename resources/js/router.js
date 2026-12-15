import { createRouter, createWebHistory } from 'vue-router';
import { sessionForNavigation, user } from '@/auth.js';
import Home from '@/Pages/Home.vue';
import Login from '@/Pages/Login.vue';
import Register from '@/Pages/Register.vue';
import ForgotPassword from '@/Pages/ForgotPassword.vue';
import Now from '@/Pages/Now.vue';
import Me from '@/Pages/Me.vue';
import NotFound from '@/Pages/NotFound.vue';

export const router = createRouter({
    history: createWebHistory(),
    routes: [
        { path: '/', name: 'home', component: Home },
        { path: '/login', name: 'login', component: Login, meta: { guest: true } },
        { path: '/register', name: 'register', component: Register, meta: { guest: true } },
        { path: '/forgot-password', component: ForgotPassword, meta: { guest: true } },
        { path: '/now', name: 'now', component: Now, meta: { account: true } },
        { path: '/me', name: 'profile', component: Me, meta: { account: true } },
        { path: '/:pathMatch(.*)*', component: NotFound },
    ],
});

router.beforeEach(async (to) => {
    if (to.meta.account || to.meta.guest) {
        await sessionForNavigation();
    }

    if (to.meta.account && !user.value) {
        return { name: 'login', query: { next: to.fullPath } };
    }

    if (to.meta.guest && user.value) {
        return { name: 'now' };
    }

    return true;
});

export function afterLogin(next) {
    if (typeof next === 'string' && /^\/(now|me)(?:\?|$)/.test(next)) {
        return router.replace(next);
    }

    return router.replace({ name: 'now' });
}
