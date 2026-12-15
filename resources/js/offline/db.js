import { openDB } from 'idb';
import escapeRegExp from 'lodash/escapeRegExp';
import { accountMigrations, LATEST_VERSION, migrations } from '@/offline/migrations.js';

export const SEARCH_MIN_LENGTH = 2;

const LEGACY_DATABASE = 'lemonade';
const ACCOUNT_DATABASE = 'lemonade-accounts';
const LEGACY_OWNER = 'legacy-owner';
const connections = new Map();

function openDatabase(name, version, steps) {
    if (!connections.has(name)) {
        const forgetConnection = () => {
            if (connections.get(name) === connection) {
                connections.delete(name);
            }
        };
        const connection = openDB(name, version, {
            async upgrade(db, oldVersion, _, tx) {
                try {
                    for (const step of steps) {
                        if (step.version > oldVersion) {
                            const result = step.up(db, tx);
                            if (result !== undefined) {
                                await result;
                            }
                        }
                    }
                } catch {
                    tx.abort();
                }
            },
            blocking() {
                forgetConnection();
                connection.then((db) => db.close()).catch(() => {});
            },
            terminated: forgetConnection,
        }).catch((error) => {
            forgetConnection();
            throw error;
        });

        connections.set(name, connection);
    }

    return connections.get(name);
}

function getDb() {
    return openDatabase(
        ACCOUNT_DATABASE, accountMigrations.at(-1).version, accountMigrations
    );
}

function conflictRecord(userId, date, alternate, current) {
    return {
        id: JSON.stringify([date, alternate.updatedAt, current.updatedAt, alternate.content]),
        userId,
        date,
        alternate,
        current,
        restoredAt: null,
    };
}

/**
 * Первый подтверждённый аккаунт получает старое хранилище. Снимок копируется
 * вместе с отметкой о переносе одной транзакцией. Старая база остаётся доступна
 * предыдущей сборке, а её поздние офлайн-правки можно подобрать при следующем входе.
 */
export async function importLegacyDiary(userId, onCopy = () => {}) {
    const db = await getDb();
    const oldOwner = await db.get('metadata', LEGACY_OWNER);

    if (oldOwner && oldOwner.userId !== userId) {
        return;
    }

    const legacy = await openDatabase(LEGACY_DATABASE, LATEST_VERSION, migrations);
    const snapshot = legacy.transaction(['days', 'weeks', 'events']);
    const [days, weeks, events] = await Promise.all([
        oldOwner ? snapshot.objectStore('days').index('by-dirty').getAll(1) : snapshot.objectStore('days').getAll(),
        oldOwner ? [] : snapshot.objectStore('weeks').getAll(),
        oldOwner ? [] : snapshot.objectStore('events').getAll(),
    ]);
    await snapshot.done;

    const changed = days.filter((day) => (
        !oldOwner || oldOwner.dirty[day.date] !== day.updatedAt
    ));

    if (!changed.length && !weeks.length && !events.length) {
        return;
    }

    onCopy();

    const tx = db.transaction(['days', 'weeks', 'events', 'metadata', 'conflicts'], 'readwrite');
    const metadata = tx.objectStore('metadata');
    const owner = await metadata.get(LEGACY_OWNER);

    if (owner && owner.userId !== userId) {
        await tx.done;
        return;
    }

    const imported = owner?.dirty ?? {};
    const dayStore = tx.objectStore('days');

    for (const day of changed) {
        if (owner && (!day.dirty || imported[day.date] === day.updatedAt)) {
            continue;
        }

        const current = await dayStore.get([userId, day.date]);

        if (!current || (day.dirty && !current.dirty)) {
            await dayStore.put({ ...day, userId, legacy: Boolean(day.dirty) });
        } else if (day.dirty && day.content !== current.content) {
            await tx.objectStore('conflicts').put(
                conflictRecord(userId, day.date, day, current)
            );
        }

        if (day.dirty) {
            imported[day.date] = day.updatedAt;
        }
    }

    if (!owner) {
        for (const week of weeks) {
            const store = tx.objectStore('weeks');
            if (!await store.get([userId, week.weekStart])) {
                await store.put({ ...week, userId });
            }
        }

        for (const event of events) {
            const store = tx.objectStore('events');
            if (!await store.get([userId, event.id])) {
                await store.put({ ...event, userId });
            }
        }
    }

    await metadata.put({ userId, dirty: imported }, LEGACY_OWNER);
    await tx.done;
}

export async function getDaysInRange(userId, from, to) {
    const db = await getDb();
    return db.getAll('days', IDBKeyRange.bound([userId, from], [userId, to]));
}

export async function searchDays(userId, query, limit = 100) {
    const needle = query.trim();

    if (needle.length < SEARCH_MIN_LENGTH) {
        return [];
    }

    const matcher = new RegExp(escapeRegExp(needle), 'iu');
    const db = await getDb();
    const range = IDBKeyRange.bound([userId, ''], [userId, '\uffff']);
    const found = [];
    let cursor = await db.transaction('days').store.openCursor(range, 'prev');

    while (cursor && found.length < limit) {
        if (cursor.value.content && matcher.test(cursor.value.content)) {
            found.push(cursor.value);
        }

        cursor = await cursor.continue();
    }

    return found;
}

export async function getDirtyDays(userId) {
    const db = await getDb();
    return db.getAllFromIndex('days', 'by-dirty', [userId, 1]);
}

function cleanDay(userId, day) {
    return {
        userId,
        date: day.date,
        content: day.content ?? null,
        updatedAt: day.updatedAt ?? null,
        dirty: 0,
    };
}

export async function putCleanDays(userId, days) {
    if (!days.length) {
        return;
    }

    const db = await getDb();
    const tx = db.transaction('days', 'readwrite');

    for (const day of days) {
        const current = await tx.store.get([userId, day.date]);

        // Сетевая загрузка недели может завершиться после ответа на сохранение.
        if (current?.dirty || Date.parse(current?.updatedAt) > (Date.parse(day.updatedAt) || 0)) {
            continue;
        }

        await tx.store.put(cleanDay(userId, day));
    }

    await tx.done;
}

function dirtyDay(userId, date, content, updatedAt, current) {
    return {
        userId, date, content, updatedAt, dirty: 1,
        baseContent: current?.dirty ? current.baseContent : current?.content ?? null,
        legacy: Boolean(current?.legacy),
    };
}

export async function putDirtyDay(userId, date, content, updatedAt) {
    const db = await getDb();
    const tx = db.transaction('days', 'readwrite');
    const current = await tx.store.get([userId, date]);

    await tx.store.put(dirtyDay(userId, date, content, updatedAt, current));
    await tx.done;
}

export async function applySyncResult(userId, sent, { applied, skipped }) {
    const db = await getDb();
    const tx = db.transaction(['days', 'conflicts'], 'readwrite');
    const days = tx.objectStore('days');
    const conflicts = tx.objectStore('conflicts');
    const sentByDate = new Map(sent.map((day) => [day.date, day]));

    const recordConflict = async (date, alternate, current) => {
        if (alternate.content !== current.content) {
            const record = conflictRecord(userId, date, alternate, current);
            if (!await conflicts.get([userId, record.id])) {
                await conflicts.put(record);
            }
        }
    };

    for (const [saved, changed] of [[true, applied], [false, skipped]]) {
        for (const day of changed) {
            const submitted = sentByDate.get(day.date);
            if (!submitted) {
                continue;
            }

            const server = { ...day, content: saved ? submitted.content : day.content };
            const current = await days.get([userId, day.date]);

            if (!saved) {
                await recordConflict(day.date, submitted, server);
            }

            if (current?.dirty
                && current.updatedAt === submitted.updatedAt
                && current.content === submitted.content) {
                await days.put(cleanDay(userId, server));
            } else if (saved && current?.dirty && current.baseContent === submitted.baseContent) {
                // Следующая правка была набрана во время отправки предыдущей.
                await days.put({ ...current, baseContent: submitted.content });
            }
        }
    }

    await tx.done;
}

export async function getConflicts(userId) {
    const db = await getDb();
    const records = await db.getAllFromIndex('conflicts', 'by-user', userId);
    return records.filter((record) => !record.restoredAt);
}

export async function restoreConflict(userId, id) {
    const db = await getDb();
    const tx = db.transaction(['days', 'conflicts'], 'readwrite');
    const conflicts = tx.objectStore('conflicts');
    const record = await conflicts.get([userId, id]);

    if (!record || record.restoredAt) {
        await tx.done;
        return;
    }

    const days = tx.objectStore('days');
    const current = await days.get([userId, record.date]);
    const serverTime = Date.parse(current?.updatedAt) || 0;
    const updatedAt = new Date(Math.max(Date.now(), serverTime + 1)).toISOString();

    // Если день редактировался после конфликта, оставляем и этот текст
    // доступным для восстановления перед записью выбранной версии.
    if (current && current.content !== record.alternate.content
        && current.content !== record.current.content) {
        await conflicts.put(conflictRecord(userId, record.date, current, {
            ...record.alternate, updatedAt,
        }));
    }

    await days.put(dirtyDay(userId, record.date, record.alternate.content, updatedAt, current));
    await conflicts.put({ ...record, restoredAt: updatedAt });
    await tx.done;
}

export async function markWeekCached(userId, weekStart) {
    const db = await getDb();
    await db.put('weeks', { userId, weekStart });
}

export async function isWeekCached(userId, weekStart) {
    const db = await getDb();
    return (await db.get('weeks', [userId, weekStart])) !== undefined;
}

export async function getEvents(userId) {
    const db = await getDb();
    return db.getAllFromIndex('events', 'by-user', userId);
}

export async function putEvents(userId, events) {
    if (!events.length) {
        return;
    }

    const db = await getDb();
    const tx = db.transaction('events', 'readwrite');

    for (const event of events) {
        if (event.deleted) {
            await tx.store.delete([userId, event.id]);
        } else {
            await tx.store.put({ ...event, userId });
        }
    }

    await tx.done;
}

export async function getSyncCursor(userId, collection) {
    const db = await getDb();
    return db.get('metadata', [userId, collection]);
}

export async function setSyncCursor(userId, collection, serverTime) {
    const db = await getDb();
    const tx = db.transaction('metadata', 'readwrite');
    const key = [userId, collection];
    const previous = await tx.store.get(key);

    if (!previous || Date.parse(serverTime) > Date.parse(previous)) {
        await tx.store.put(serverTime, key);
    }

    await tx.done;
}
