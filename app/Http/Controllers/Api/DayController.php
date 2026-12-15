<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Day;
use App\Support\WeekCalculator;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * API дневника для авторизованного пользователя.
 */
class DayController extends Controller
{
    public function __construct(private readonly WeekCalculator $weeks)
    {
    }

    /**
     * Все дни недели, содержащей $date, включая ещё не созданные — как пустые заготовки.
     */
    public function week(Request $request, string $date): JsonResponse
    {
        $weekStart = $this->weeks->weekStart(CarbonImmutable::parse($date));
        $dates = $this->weeks->weekDates($weekStart);

        $existing = $request->user()->days()
            ->whereBetween('date', [$dates->first()->toDateString(), $dates->last()->toDateString()])
            ->get()
            ->keyBy(fn (Day $day) => $day->date->toDateString());

        $days = $dates->map(function (CarbonImmutable $d) use ($existing) {
            $day = $existing->get($d->toDateString());

            return [
                'date' => $d->toDateString(),
                'content' => $day?->content,
                // Клиент кладёт это в IndexedDB как метку синхронизации — по ней последующий
                // batch разрешает конфликты (см. batch() ниже), поэтому поле обязательно.
                'updatedAt' => $day?->updated_at?->toIso8601String(),
            ];
        })->all();

        return response()->json([
            'weekStart' => $weekStart->toDateString(),
            'days' => $days,
        ]);
    }

    public function show(Request $request, string $date): JsonResponse
    {
        $day = $request->user()->days()->whereDate('date', $date)->first();

        return response()->json([
            'date' => $date,
            'content' => $day?->content,
        ]);
    }

    public function update(Request $request, string $date): JsonResponse
    {
        $validated = $request->validate([
            'content' => ['nullable', 'string'],
        ]);

        $day = $request->user()->days()->updateOrCreate(
            ['date' => $date],
            ['content' => $validated['content'] ?? null],
        );

        return response()->json([
            'date' => $day->date->toDateString(),
            'content' => $day->content,
            'updatedAt' => $day->updated_at->toIso8601String(),
        ]);
    }

    /**
     * Дни, изменённые после $since (или все дни, если $since не передан) — для подтягивания на
     * клиент правок, сделанных с других устройств/вкладок, пока офлайн-клиент был не в сети.
     */
    public function sync(Request $request): JsonResponse
    {
        $since = $request->query('since') ? CarbonImmutable::parse($request->query('since')) : null;

        $query = $request->user()->days();

        if ($since) {
            $query->where('updated_at', '>', $since);
        }

        $days = $query->get()->map(fn (Day $day) => [
            'date' => $day->date->toDateString(),
            'content' => $day->content,
            'updatedAt' => $day->updated_at->toIso8601String(),
        ])->all();

        return response()->json([
            // Клиент сохраняет это как курсор для следующего sync?since= — не берём время с его часов,
            // чтобы рассинхронизация локальных часов устройства не ломала инкрементальную синхронизацию.
            'serverTime' => CarbonImmutable::now()->toIso8601String(),
            'days' => $days,
        ]);
    }

    /**
     * Приём пакета офлайн-правок сразу по нескольким дням. Конфликт (день параллельно менялся не
     * с этого устройства) разрешается по принципу «последняя правка побеждает»: сравниваем не
     * серверное время получения запроса, а заявленное клиентом время правки — иначе правка,
     * которая просто долго добиралась до сервера из офлайна, могла бы неправомерно перезаписать
     * более свежую правку с другого устройства.
     */
    public function batch(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'days' => ['required', 'array'],
            'days.*.date' => ['required', 'date_format:Y-m-d'],
            'days.*.content' => ['nullable', 'string'],
            'days.*.updatedAt' => ['required', 'date'],
            'days.*.baseContent' => ['nullable', 'string'],
            'days.*.preserveConflict' => ['sometimes', 'boolean'],
        ]);

        $result = DB::transaction(function () use ($request, $validated) {
            $applied = [];
            $skipped = [];

            foreach ($validated['days'] as $entry) {
                $clientUpdatedAt = CarbonImmutable::parse($entry['updatedAt']);
                $content = $entry['content'] ?? null;

                /** @var Day $day */
                $day = $request->user()->days()->lockForUpdate()->firstOrNew([
                    'date' => $entry['date'],
                ]);

                $previous = $day->exists ? [
                    'date' => $day->date->toDateString(),
                    'content' => $day->content,
                    'updatedAt' => $day->updated_at->toIso8601String(),
                ] : null;

                $conflict = $previous !== null && $previous['content'] !== $content
                    && (($entry['preserveConflict'] ?? false)
                        || (array_key_exists('baseContent', $entry)
                            && $entry['baseContent'] !== $previous['content']));

                if ($previous !== null
                    && ($conflict || $day->updated_at->greaterThan($clientUpdatedAt))) {
                    // Оставляем серверный текст на месте до явного восстановления.
                    // Если ответ оборвётся, обе версии переживут повтор запроса.
                    $skipped[] = $previous;
                    continue;
                }

                $day->content = $content;
                $day->created_at ??= $clientUpdatedAt;
                // updated_at отражает время правки, в том числе при отправке из офлайна.
                $day->timestamps = false;
                $day->updated_at = $clientUpdatedAt;
                $day->save();

                $applied[] = [
                    'date' => $day->date->toDateString(),
                    'updatedAt' => $day->updated_at->toIso8601String(),
                ];
            }

            return ['applied' => $applied, 'skipped' => $skipped];
        }, 3);

        return response()->json($result);
    }
}
