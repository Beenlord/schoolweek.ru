<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import debounce from 'lodash/debounce';
import keyBy from 'lodash/keyBy';
import { requestJson } from '@/api.js';
import { confirmedUserId, user } from '@/auth.js';
import { guessTimezone } from '@/dayjs.js';
import { eventsByDate } from '@/events.js';
import {
    getConflicts, getDaysInRange, getEvents, isWeekCached, markWeekCached,
    putCleanDays, putDirtyDay, restoreConflict,
} from '@/offline/db.js';
import { syncNow } from '@/offline/sync.js';
import { protectEditor } from '@/pwa.js';
import {
    addDays, formatDate, formatFullDate, isValidDate, isoWeekday, parseDate,
    todayIn, weekDates, weekInfo, weekStart,
} from '@/week.js';
import AppLayout from '@/Layouts/AppLayout.vue';
import DayModal from '@/Components/DayModal.vue';
import DaySearch from '@/Components/DaySearch.vue';
import EventModal from '@/Components/EventModal.vue';
import EventStrips from '@/Components/EventStrips.vue';
import RichText from '@/Components/RichText.vue';
import WeekPickerButton from '@/Components/WeekPickerButton.vue';

const route = useRoute();
const router = useRouter();
const accountId = user.value.id;
const timezone = computed(() => user.value?.timezone || guessTimezone());
const MONTHS = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];
const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const currentWeekStart = ref(wantedWeekStart());
const view = computed(() => weekInfo(parseDate(currentWeekStart.value)));
const viewYear = computed(() => view.value.year);
const viewMonth = computed(() => view.value.month);
const viewWeek = computed(() => view.value.week);
const editableDays = ref(makeDays(view.value.weekStart));
const weekLoaded = ref(false);
const weekLoading = ref(false);
const weekError = ref('');
const isOnline = ref(navigator.onLine);
const emptyLabel = computed(() => (weekLoaded.value ? 'пусто…' : 'нет данных'));

const editingDate = ref(null);
const editingDay = computed(() => editableDays.value.find((day) => day.date === editingDate.value) ?? null);
const editingTitle = computed(() => editingDay.value ? formatFullDate(editingDay.value.date) : '');
const saveError = ref('');
const pendingSaves = ref({});
let latestWrite = Promise.resolve(true);
let localEditTime = 0;
let releaseDayEditor;
let releaseEventEditor;
let active = true;
let loadToken = 0;

const flipSide = ref('');
const flipToken = ref(0);
const leftFlipClass = computed(() => flipSide.value === 'next' ? 'flip-page-cover' : '');
const rightFlipClass = computed(() => flipSide.value === 'prev' ? 'flip-page-cover' : '');

const events = ref([]);
const dayEvents = computed(() => eventsByDate(events.value, editableDays.value.map((day) => day.date)));
const conflicts = ref([]);
const conflictsOpen = ref(false);
const restoring = ref(false);
const conflictError = ref('');
const searchOpen = ref(false);
const eventForm = ref(null);

function wantedWeekStart(query = route.query.date) {
    const date = isValidDate(query) ? query : todayIn(timezone.value);
    return formatDate(weekStart(parseDate(date)));
}

function makeDays(start) {
    const today = todayIn(timezone.value);

    return weekDates(start).map((date) => ({
        date: formatDate(date),
        weekday: isoWeekday(date),
        content: null,
        updatedAt: null,
        isToday: formatDate(date) === today,
    }));
}

function applyLocalDays(rows) {
    const byDate = keyBy(rows, 'date');

    for (const day of editableDays.value) {
        // Локальная или серверная загрузка не меняет открытый документ Tiptap.
        if (day.date !== editingDate.value && byDate[day.date]) {
            day.content = byDate[day.date].content;
            day.updatedAt = byDate[day.date].updatedAt;
        }
    }
}

async function readWeek(start, token) {
    const end = formatDate(addDays(parseDate(start), 6));
    const [days, cached] = await Promise.all([
        getDaysInRange(accountId, start, end),
        isWeekCached(accountId, start),
    ]);

    if (active && token === loadToken) {
        applyLocalDays(days);
        weekLoaded.value = cached;
    }
}

async function loadWeek(start) {
    const token = ++loadToken;
    const changed = start !== currentWeekStart.value;

    if (changed) {
        currentWeekStart.value = start;
        editableDays.value = makeDays(view.value.weekStart);
        weekLoaded.value = false;
    } else {
        const today = todayIn(timezone.value);
        editableDays.value.forEach((day) => { day.isToday = day.date === today; });
    }

    weekError.value = '';
    weekLoading.value = navigator.onLine && confirmedUserId.value === accountId;

    try {
        await readWeek(start, token);

        if (!active || token !== loadToken || !weekLoading.value) {
            return;
        }

        const data = await requestJson('/api/weeks/' + start, { accountId });
        await putCleanDays(accountId, data.days);
        await markWeekCached(accountId, start);
        await readWeek(start, token);
    } catch {
        if (active && token === loadToken && !weekLoaded.value) {
            weekError.value = 'Не удалось загрузить неделю.';
        }
    } finally {
        if (token === loadToken) {
            weekLoading.value = false;
        }
    }
}

async function loadExtras() {
    try {
        const [rules, recovered] = await Promise.all([
            getEvents(accountId), getConflicts(accountId),
        ]);

        if (active) {
            events.value = rules;
            conflicts.value = recovered;
        }
    } catch {
        if (active) {
            weekError.value = 'Не удалось открыть локальное хранилище.';
        }
    }
}

async function syncDiary() {
    await syncNow(accountId);

    if (active) {
        try {
            await readWeek(currentWeekStart.value, loadToken);
            await loadExtras();
        } catch {
            weekError.value = 'Не удалось прочитать сохранённые записи.';
        }
    }
}

function goOnline() {
    isOnline.value = true;
    if (confirmedUserId.value === accountId) {
        loadWeek(currentWeekStart.value);
        syncDiary();
    }
}

function goOffline() {
    isOnline.value = false;
}

onMounted(() => {
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    loadWeek(currentWeekStart.value);
    loadExtras();
    if (confirmedUserId.value === accountId) {
        syncDiary();
    }
});

watch(confirmedUserId, (confirmed) => {
    if (confirmed === accountId) {
        loadWeek(wantedWeekStart());
        syncDiary();
    }
});

function dayByWeekday(n) {
    return computed(() => editableDays.value.find((day) => day.weekday === n));
}

const monday = dayByWeekday(1);
const tuesday = dayByWeekday(2);
const wednesday = dayByWeekday(3);
const thursday = dayByWeekday(4);
const friday = dayByWeekday(5);
const saturday = dayByWeekday(6);
const sunday = dayByWeekday(7);

// Каждую правку сразу пишем в IndexedDB. Debounce относится только к сети.
const syncSoon = debounce(syncDiary, 700, { maxWait: 5000 });

function persistDay(day) {
    const { date, content } = day;
    localEditTime = Math.max(localEditTime + 1, Date.now());
    const updatedAt = new Date(localEditTime).toISOString();

    pendingSaves.value[date] = updatedAt;
    latestWrite = latestWrite.then(async () => {
        try {
            await putDirtyDay(accountId, date, content, updatedAt);
            saveError.value = '';
            if (active) {
                syncSoon();
            }
            return true;
        } catch {
            saveError.value = 'Не удалось сохранить запись на этом устройстве. Попробуйте ещё раз.';
            return false;
        } finally {
            if (pendingSaves.value[date] === updatedAt) {
                delete pendingSaves.value[date];
            }
        }
    });

    return latestWrite;
}

function onEditorInput(content) {
    const day = editingDay.value;

    if (day) {
        day.content = content;
        persistDay(day);
    }
}

async function openDay(day) {
    if (!weekLoaded.value || editingDate.value || eventForm.value) {
        return;
    }

    const start = currentWeekStart.value;
    const release = await protectEditor();

    if (!release) {
        return;
    }
    if (!active || start !== currentWeekStart.value || editingDate.value || eventForm.value) {
        release();
        return;
    }

    releaseDayEditor = release;
    editingDate.value = day.date;
}

async function closeDay() {
    const day = editingDay.value;

    if (day) {
        let observed;
        do {
            observed = latestWrite;
            if (!await observed && !await persistDay(day)) {
                return false;
            }
        } while (latestWrite !== observed);
    }

    editingDate.value = null;
    releaseDayEditor?.();
    releaseDayEditor = null;
    syncSoon.flush();
    return true;
}

async function openEventForm(event = null) {
    if (eventForm.value) {
        return;
    }

    const release = await protectEditor();

    if (!release) {
        return;
    }
    if (!active || eventForm.value) {
        release();
        return;
    }

    releaseEventEditor = release;
    eventForm.value = { event };
}

function closeEventForm() {
    eventForm.value = null;
    releaseEventEditor?.();
    releaseEventEditor = null;
}

async function onEventSaved() {
    closeEventForm();
    await loadExtras();
}

onBeforeRouteUpdate(async (to, from) => {
    if (wantedWeekStart(to.query.date ?? '') !== wantedWeekStart(from.query.date ?? '')) {
        return closeDay();
    }
});

onBeforeRouteLeave(async () => closeDay());

watch(() => route.query.date, () => {
    if (route.name !== 'now') {
        return;
    }

    const wanted = wantedWeekStart();

    if (wanted !== currentWeekStart.value) {
        flipSide.value = wanted > currentWeekStart.value ? 'next' : 'prev';
        flipToken.value++;
        loadWeek(wanted);
    }
});

function navigateToWeek(start) {
    if (start === currentWeekStart.value) {
        return false;
    }

    router.push({ name: 'now', query: { date: start } });
    return true;
}

function goToWeek(offsetDays) {
    navigateToWeek(formatDate(addDays(parseDate(currentWeekStart.value), offsetDays)));
}

function goToToday() {
    if (!navigateToWeek(wantedWeekStart(''))) {
        router.replace({ name: 'now' });
    }
}

const HIGHLIGHT_DURATION = 2000;
const FLIP_DURATION = 620;
const highlightedDate = ref(null);
let highlightTimers = [];

function clearHighlight() {
    highlightTimers.forEach((timer) => clearTimeout(timer));
    highlightTimers = [];
    highlightedDate.value = null;
}

function highlightDay(date, delay) {
    clearHighlight();

    const show = () => {
        highlightedDate.value = date;
        highlightTimers.push(setTimeout(() => { highlightedDate.value = null; }, HIGHLIGHT_DURATION));
    };

    if (delay) {
        highlightTimers.push(setTimeout(show, delay));
    } else {
        show();
    }
}

function onWeekPicked(value) {
    if (isValidDate(value)) {
        const picked = formatDate(parseDate(value));
        const flipping = navigateToWeek(wantedWeekStart(picked));
        highlightDay(picked, flipping ? FLIP_DURATION : 0);
    }
}

function onSearchPick(date) {
    searchOpen.value = false;
    onWeekPicked(date);
}

async function recover(record) {
    conflictError.value = '';
    const release = await protectEditor();

    if (!release) {
        return;
    }

    restoring.value = true;

    try {
        await restoreConflict(accountId, record.id);
        await readWeek(currentWeekStart.value, loadToken);
        await loadExtras();
        syncDiary();
    } catch {
        conflictError.value = 'Не удалось восстановить запись. Копия сохранена.';
    } finally {
        restoring.value = false;
        release();
    }
}

const touchStartX = ref(null);
const touchStartY = ref(null);

function onTouchStart(e) {
    touchStartX.value = e.touches[0].clientX;
    touchStartY.value = e.touches[0].clientY;
}

function onTouchEnd(e) {
    if (touchStartX.value === null) return;

    const dx = e.changedTouches[0].clientX - touchStartX.value;
    const dy = e.changedTouches[0].clientY - touchStartY.value;
    touchStartX.value = null;

    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy)) return;

    goToWeek(dx < 0 ? 7 : -7);
}

onUnmounted(() => {
    active = false;
    window.removeEventListener('online', goOnline);
    window.removeEventListener('offline', goOffline);
    syncSoon.cancel();
    clearHighlight();
    latestWrite.finally(() => releaseDayEditor?.());
    releaseEventEditor?.();
});
</script>

<template>
    <AppLayout fit :home-handler="goToToday" home-label="К текущей неделе">
        <div class="Now NowPage flex h-full min-h-0 flex-col">
            <div v-if="weekLoading" class="mb-2 h-0.5 shrink-0 animate-pulse bg-accent-dark" role="status" aria-label="Загрузка недели"></div>
            <p v-if="weekError" class="mb-2 shrink-0 text-sm text-error" role="alert">
                {{ weekError }}
                <button type="button" class="underline" @click="loadWeek(currentWeekStart)">Повторить</button>
            </p>
            <button v-if="conflicts.length" type="button"
                    class="mb-2 self-start rounded-lg bg-today px-3 py-1.5 text-sm font-semibold"
                    @click="conflictsOpen = true">
                Версии для восстановления ({{ conflicts.length }})
            </button>
            <p
                v-if="!isOnline"
                class="mb-4 shrink-0 rounded-lg border border-accent-dark bg-today px-4 py-2 text-sm font-semibold text-ink"
            >
                <template v-if="weekLoaded">
                    Офлайн — показаны последние сохранённые данные, правки отправятся при восстановлении сети.
                </template>
                <template v-else>
                    Офлайн — эта неделя не была загружена заранее, её содержимое неизвестно. Редактирование
                    недоступно, чтобы не затереть записи при синхронизации.
                </template>
            </p>

            <h1 class="mb-2 shrink-0 text-base font-bold text-ink sm:text-xl">
                <WeekPickerButton
                    :value="currentWeekStart"
                    class="-mx-1 inline-flex items-center gap-1.5 rounded-lg px-1 text-ink transition-colors hover:bg-today/60"
                    @pick="onWeekPicked"
                >
                    {{ MONTHS[viewMonth - 1] }} {{ viewYear }}
                    <span class="font-normal text-ink-muted">— неделя {{ viewWeek }}</span>
                </WeekPickerButton>
            </h1>

            <!-- Никакого overflow здесь: во время переворота створка выходит за пределы сетки,
                 и любой клиппинг по дороге режет анимацию. Полос прокрутки при этом не будет —
                 обрежет корень layout'а (h-dvh overflow-hidden), уже по краю экрана. -->
            <!-- touch-action: обработчики свайпа пассивные и отменить прокрутку не могут, поэтому
                 горизонтальную панораму запрещаем браузеру декларативно: иначе на iPadOS движение
                 пальцем поперёк страницы уводит её в отскок и «съедает» жест переключения недели.
                 pan-y оставлен, чтобы клетки дня по-прежнему прокручивались, pinch-zoom — чтобы не
                 отбирать у пользователя масштабирование (голый touch-pan-y запретил бы и его). -->
            <div
                class="grid min-h-0 flex-1 grid-cols-2 gap-1.5 bg-paper [touch-action:pan-y_pinch-zoom] sm:gap-3 md:gap-4"
                @touchstart.passive="onTouchStart"
                @touchend.passive="onTouchEnd"
            >
                <div class="relative min-h-0">
                <!-- Пустой разворот-заглушка: пока створка отвёрнута, её колонка иначе зияет
                     фоном страницы. Повторяет форму клеток, кликов не перехватывает.
                     Приглушается вместе с клетками: иначе сквозь полупрозрачную клетку проступала
                     бы эта заглушка, и гасло бы будто одно содержимое, а рамка и бумага оставались
                     на месте. Под выбранным днём она тоже приглушена, но этого не видно — он
                     непрозрачный и накрывает её целиком. -->
                <div
                    class="pointer-events-none absolute inset-0 z-0 grid grid-rows-3 gap-1.5 sm:gap-3 md:gap-4"
                    :class="{ 'day-dimmed': highlightedDate }"
                    aria-hidden="true"
                >
                    <div
                        v-for="n in 3"
                        :key="n"
                        class="ruled-paper ruled-margin rounded-lg bg-paper ring-1 ring-paper-line/50 [--line-h:1rem] sm:[--line-h:1.5rem]"
                    ></div>
                </div>

                <div :key="flipToken" class="flip-left h-full min-h-0" :class="leftFlipClass">
                <div class="flip-page-face grid h-full min-h-0 grid-rows-3 gap-1.5 sm:gap-3 md:gap-4">
                <template v-for="day in [monday, tuesday, wednesday]" :key="day.date">
                    <article
                        class="ruled-margin flex min-h-0 flex-col overflow-hidden rounded-lg bg-paper p-1.5 shadow-sm ring-1 ring-paper-line/70 sm:p-3"
                        :class="[{ 'ring-2 ring-accent-dark bg-today': day.isToday, 'day-dimmed': highlightedDate && day.date !== highlightedDate }, weekLoaded ? 'cursor-pointer' : 'cursor-default']"
                        @click="!editingDate && openDay(day)"
                    >
                        <header class="mb-0.5 flex items-baseline justify-between text-xs font-bold text-ink sm:mb-1 sm:text-sm">
                            <span>{{ WEEKDAY_LABELS[day.weekday - 1] }}</span>
                            <span class="font-normal text-ink-muted">{{ day.date.slice(8, 10) }}.{{ day.date.slice(5, 7) }}</span>
                        </header>

                        <div class="ruled-paper no-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [--line-h:1rem] sm:[--line-h:1.5rem]">
                            <div class="text-xs text-ink-muted sm:text-sm">
                                <div v-if="!day.content" class="italic leading-4 text-ink-muted/60 sm:leading-6">{{ emptyLabel }}</div>
                                <RichText v-else :content="day.content" class="leading-4 sm:leading-6" />
                            </div>
                        </div>

                        <!-- Полоски событий — вне прокрутки, третьим элементом флекс-колонки:
                             они жёстко привязаны к клетке и не уезжают вместе с текстом. Потолок
                             в две штуки, потому что место они отнимают у записи насовсем. -->
                        <EventStrips :events="dayEvents[day.date]" :limit="2" compact class="mt-0.5 shrink-0" @pick="openEventForm" />

                        <span v-if="pendingSaves[day.date]" class="mt-1 text-xs text-ink-muted">Сохранение…</span>
                    </article>
                </template>
                </div>
                </div>
                </div>

                <div class="relative min-h-0">
                <div
                    class="pointer-events-none absolute inset-0 z-0 grid grid-rows-3 gap-1.5 sm:gap-3 md:gap-4"
                    :class="{ 'day-dimmed': highlightedDate }"
                    aria-hidden="true"
                >
                    <div
                        v-for="n in 2"
                        :key="n"
                        class="ruled-paper ruled-margin rounded-lg bg-paper ring-1 ring-paper-line/50 [--line-h:1rem] sm:[--line-h:1.5rem]"
                    ></div>
                    <div class="grid grid-rows-2 gap-1.5 sm:gap-3 md:gap-4">
                        <div
                            v-for="n in 2"
                            :key="n"
                            class="ruled-paper ruled-margin rounded-lg bg-paper ring-1 ring-paper-line/50 [--line-h:1rem] sm:[--line-h:1.5rem]"
                        ></div>
                    </div>
                </div>

                <div :key="flipToken" class="flip-right h-full min-h-0" :class="rightFlipClass">
                <div class="flip-page-face grid h-full min-h-0 grid-rows-3 gap-1.5 sm:gap-3 md:gap-4">
                <template v-for="day in [thursday, friday]" :key="day.date">
                    <article
                        class="ruled-margin flex min-h-0 flex-col overflow-hidden rounded-lg bg-paper p-1.5 shadow-sm ring-1 ring-paper-line/70 sm:p-3"
                        :class="[{ 'ring-2 ring-accent-dark bg-today': day.isToday, 'day-dimmed': highlightedDate && day.date !== highlightedDate }, weekLoaded ? 'cursor-pointer' : 'cursor-default']"
                        @click="!editingDate && openDay(day)"
                    >
                        <header class="mb-0.5 flex items-baseline justify-between text-xs font-bold text-ink sm:mb-1 sm:text-sm">
                            <span>{{ WEEKDAY_LABELS[day.weekday - 1] }}</span>
                            <span class="font-normal text-ink-muted">{{ day.date.slice(8, 10) }}.{{ day.date.slice(5, 7) }}</span>
                        </header>

                        <div class="ruled-paper no-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [--line-h:1rem] sm:[--line-h:1.5rem]">
                            <div class="text-xs text-ink-muted sm:text-sm">
                                <div v-if="!day.content" class="italic leading-4 text-ink-muted/60 sm:leading-6">{{ emptyLabel }}</div>
                                <RichText v-else :content="day.content" class="leading-4 sm:leading-6" />
                            </div>
                        </div>

                        <!-- Полоски событий — вне прокрутки, третьим элементом флекс-колонки:
                             они жёстко привязаны к клетке и не уезжают вместе с текстом. Потолок
                             в две штуки, потому что место они отнимают у записи насовсем. -->
                        <EventStrips :events="dayEvents[day.date]" :limit="2" compact class="mt-0.5 shrink-0" @pick="openEventForm" />

                        <span v-if="pendingSaves[day.date]" class="mt-1 text-xs text-ink-muted">Сохранение…</span>
                    </article>
                </template>

                <!-- Сб/Вс: визуально одна клетка, как в бумажном дневнике, но фактически два
                     независимых поля вдвое меньшей высоты (см. README, «Концепция»). -->
                <div class="grid min-h-0 grid-rows-2 gap-1.5 sm:gap-3 md:gap-4">
                    <article
                        v-for="day in [saturday, sunday]"
                        :key="day.date"
                        class="ruled-margin flex min-h-0 flex-col overflow-hidden rounded-lg bg-paper p-1 shadow-sm ring-1 ring-paper-line/70 sm:p-2.5"
                        :class="[{ 'ring-2 ring-accent-dark bg-today': day.isToday, 'day-dimmed': highlightedDate && day.date !== highlightedDate }, weekLoaded ? 'cursor-pointer' : 'cursor-default']"
                        @click="!editingDate && openDay(day)"
                    >
                        <header class="mb-0.5 flex items-baseline justify-between text-xs font-bold text-ink sm:text-sm">
                            <span>{{ WEEKDAY_LABELS[day.weekday - 1] }}</span>
                            <span class="font-normal text-ink-muted">{{ day.date.slice(8, 10) }}.{{ day.date.slice(5, 7) }}</span>
                        </header>

                        <div class="ruled-paper no-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [--line-h:1rem] sm:[--line-h:1.5rem]">
                            <div class="text-xs text-ink-muted sm:text-sm">
                                <div v-if="!day.content" class="italic leading-4 text-ink-muted/60 sm:leading-6">{{ emptyLabel }}</div>
                                <RichText v-else :content="day.content" class="leading-4 sm:leading-6" />
                            </div>
                        </div>

                        <!-- Полоски событий — вне прокрутки, третьим элементом флекс-колонки:
                             они жёстко привязаны к клетке и не уезжают вместе с текстом. Потолок
                             в две штуки, потому что место они отнимают у записи насовсем. -->
                        <EventStrips :events="dayEvents[day.date]" :limit="2" compact class="mt-0.5 shrink-0" @pick="openEventForm" />

                        <span v-if="pendingSaves[day.date]" class="mt-1 text-xs text-ink-muted">Сохранение…</span>
                    </article>
                </div>
                </div>
                </div>
                </div>
            </div>
        </div>

        <!-- Редактор дня — модальный, как в ТЗ («Редактирование дня»). Рисуется один на страницу,
             а не по одному в каждой клетке: клетка слишком мала, чтобы писать в ней, и на телефоне
             её вдобавок наполовину закрывает клавиатура. :key заставляет пересоздать редактор при
             переходе на другой день — Tiptap задаёт документ один раз, при создании. -->
        <EventModal
            v-if="eventForm"
            :account-id="accountId"
            :event="eventForm.event"
            :default-date="todayIn(timezone)"
            @saved="onEventSaved"
            @close="closeEventForm"
        />

        <DaySearch
            v-if="searchOpen"
            :account-id="accountId"
            @pick="onSearchPick"
            @close="searchOpen = false"
        />

        <DayModal
            v-if="editingDay"
            :key="editingDay.date"
            :title="editingTitle"
            :events="dayEvents[editingDay.date]"
            :model-value="editingDay.content ?? ''"
            :save-error="saveError"
            @update:model-value="onEditorInput"
            @pick-event="openEventForm"
            @close="closeDay"
        />

        <Teleport to="body">
            <div v-if="conflictsOpen" class="fixed inset-0 z-[65] grid place-items-center bg-ink/30 p-4"
                 @click.self="conflictsOpen = false">
                <section role="dialog" aria-modal="true" aria-labelledby="conflicts-title"
                         class="max-h-[80dvh] w-full max-w-lg overflow-auto rounded-2xl bg-paper p-5 shadow-xl overscroll-contain">
                    <div class="flex items-center justify-between gap-4">
                        <h2 id="conflicts-title" class="text-lg font-bold">Версии для восстановления</h2>
                        <button type="button" class="text-sm underline" @click="conflictsOpen = false">Закрыть</button>
                    </div>
                    <p v-if="conflictError" class="mt-3 text-sm text-error" role="alert">{{ conflictError }}</p>
                    <p v-if="!conflicts.length" class="mt-3 text-sm text-ink-muted">Все выбранные версии восстановлены.</p>
                    <article v-for="record in conflicts" :key="record.id" class="mt-4 rounded-lg border border-paper-line p-3">
                        <h3 class="font-semibold">{{ formatFullDate(record.date) }}</h3>
                        <RichText v-if="record.alternate.content" :content="record.alternate.content"
                                  class="mt-2 max-h-40 overflow-auto text-sm" />
                        <p v-else class="mt-2 text-sm text-ink-muted">Пустая запись</p>
                        <button type="button" :disabled="restoring"
                                class="mt-3 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold disabled:opacity-60"
                                @click="recover(record)">
                            Восстановить эту версию
                        </button>
                    </article>
                </section>
            </div>
        </Teleport>

        <template #bottom-bar>
            <button
                type="button"
                aria-label="Предыдущая неделя"
                class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-today/60 hover:text-ink"
                @click="goToWeek(-7)"
            >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-6 w-6">
                    <path d="M15 19l-7-7 7-7" />
                </svg>
            </button>

            <!-- Поиск живёт в слоте страницы, а не в AppLayout: искать есть что только на /now.
                 На /me искать нечего, и офлайн та страница всё равно не открывается. -->
            <button
                type="button"
                aria-label="Поиск по записям"
                title="Поиск по записям"
                class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-today/60 hover:text-ink"
                @click="searchOpen = true"
            >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-6 w-6">
                    <circle cx="11" cy="11" r="7" />
                    <path d="M20 20l-4-4" />
                </svg>
            </button>

            <!-- Тот же выбор даты, что и в шапке, но под большим пальцем. -->
            <WeekPickerButton
                :value="currentWeekStart"
                icon-class="h-6 w-6"
                class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-today/60 hover:text-ink"
                @pick="onWeekPicked"
            />

            <!-- Создание события. Как и поиск — в слоте страницы, а не в AppLayout: события живут
                 в сетке недели, на других страницах их неоткуда показать. Правят их не отсюда,
                 а кликом по полоске в календаре.
                 Иконка намеренно НЕ календарь: слева уже стоит кнопка выбора даты с календарём, и
                 две похожие иконки подряд читались бы как одно и то же действие. Плюс в круге
                 однозначно значит «добавить». -->
            <button
                type="button"
                aria-label="Новое событие (бета)"
                title="Новое событие (бета)"
                class="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-today/60 hover:text-ink"
                @click="openEventForm()"
            >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-6 w-6">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 8v8M8 12h8" />
                </svg>

                <!-- Одна буква вместо слова «beta» — поэтому метка помещается в кружок и целиком
                     внутрь кнопки, не вылезая за остров. Кольцо цветом бумаги отделяет её от линий
                     иконки под ней.
                     aria-hidden — про бету уже сказано в aria-label кнопки, дублировать для
                     скринридера незачем, тем более одиноким греческим символом. -->
                <span
                    aria-hidden="true"
                    class="absolute right-0.5 bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[0.625rem] leading-none font-bold text-ink ring-1 ring-paper"
                >
                    β
                </span>
            </button>

            <button
                type="button"
                aria-label="Следующая неделя"
                class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-today/60 hover:text-ink"
                @click="goToWeek(7)"
            >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-6 w-6">
                    <path d="M9 5l7 7-7 7" />
                </svg>
            </button>
        </template>
    </AppLayout>
</template>
