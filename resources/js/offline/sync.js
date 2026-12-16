import { requestJson } from '@/api.js';
import { confirmedUserId } from '@/auth.js';
import {
    applySyncResult, getDirtyDays, getSyncCursor, putCleanDays, putEvents, setSyncCursor,
} from '@/offline/db.js';

const activeSyncs = new Map();

function canSync(userId) {
    return navigator.onLine && confirmedUserId.value === userId;
}

async function push(userId) {
    const days = await getDirtyDays(userId);

    if (!days.length || !canSync(userId)) {
        return;
    }

    const result = await requestJson('/api/days/batch', {
        method: 'POST',
        accountId: userId,
        body: {
            days: days.map(({ date, content, updatedAt, baseContent, legacy }) => ({
                date, content, updatedAt, baseContent, preserveConflict: Boolean(legacy),
            })),
        },
    });

    await applySyncResult(userId, days, result);
}

async function pull(userId, collection, write) {
    const since = await getSyncCursor(userId, collection);

    if (!canSync(userId)) {
        return;
    }

    const query = since ? '?since=' + encodeURIComponent(since) : '';
    const data = await requestJson('/api/' + collection + '/sync' + query, {
        accountId: userId,
    });

    await write(userId, data[collection]);
    await setSyncCursor(userId, collection, data.serverTime);
}

/**
 * Один проход может обслуживать несколько запросов. Правка, записанная
 * во время текущего прохода, запрашивает ещё один проход.
 */
export function syncNow(userId) {
    if (!canSync(userId)) {
        return Promise.resolve();
    }

    const active = activeSyncs.get(userId);

    if (active) {
        active.again = true;
        return active.done;
    }

    const sync = { again: false };

    async function run() {
        do {
            sync.again = false;
            await push(userId);
            await pull(userId, 'days', putCleanDays);
            await pull(userId, 'events', putEvents);
        } while (sync.again && canSync(userId));
    }

    const lockName = 'lemonade:sync:' + userId;
    const running = navigator.locks ? navigator.locks.request(lockName, run) : run();

    sync.done = running.catch(() => {
        // Записи остаются в очереди до следующего запуска или восстановления сети.
    }).finally(() => {
        activeSyncs.delete(userId);
    });

    activeSyncs.set(userId, sync);
    return sync.done;
}
