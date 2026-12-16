<?php

use App\Http\Controllers\Api\DayController;
use App\Http\Controllers\Api\EventController;
use App\Http\Controllers\Auth\AuthenticatedSessionController;
use App\Http\Controllers\Auth\PasswordRecoveryController;
use App\Http\Controllers\Auth\RegisteredUserController;
use App\Http\Controllers\ProfileController;
use App\Http\Middleware\EnsureAccountMatches;
use Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful;

Route::get('/secret-questions', [RegisteredUserController::class, 'secretQuestions'])
    ->name('api.secret-questions');

// Этим запросам нужна сессия и CSRF ещё до входа. Подключаем web
// явно, чтобы не запускать ту же цепочку middleware дважды.
Route::middleware('web')
    ->withoutMiddleware(EnsureFrontendRequestsAreStateful::class)
    ->group(function () {
        Route::post('/login', [AuthenticatedSessionController::class, 'store'])->name('api.login');
        Route::post('/register', [RegisteredUserController::class, 'store'])->name('api.register');
        Route::post('/password/question', [PasswordRecoveryController::class, 'question'])->name('api.password.question');
        Route::post('/password/verify', [PasswordRecoveryController::class, 'verify'])->name('api.password.verify');
        Route::post('/password/reset', [PasswordRecoveryController::class, 'reset'])->name('api.password.reset');
    });

Route::middleware('auth:sanctum')->group(function () {
    Route::get('/session', [AuthenticatedSessionController::class, 'show'])->name('api.session');
});

Route::middleware(['auth:sanctum', EnsureAccountMatches::class])->group(function () {
    Route::post('/logout', [AuthenticatedSessionController::class, 'destroy'])->name('api.logout');
    Route::get('/profile', [ProfileController::class, 'show'])->name('api.profile.show');
    Route::patch('/profile', [ProfileController::class, 'update'])->name('api.profile.update');
    Route::get('/weeks/{date}', [DayController::class, 'week'])->name('api.weeks.show');

    // Офлайн-синхронизация (см. README, «Offline и PWA»): sync — подтянуть чужие правки, batch —
    // отправить накопленные локально. Должны идти раньше /days/{date} — иначе wildcard-роут
    // перехватит /days/sync, приняв «sync» за значение {date}.
    Route::get('/days/sync', [DayController::class, 'sync'])->name('api.days.sync');
    Route::post('/days/batch', [DayController::class, 'batch'])->name('api.days.batch');

    Route::get('/days/{date}', [DayController::class, 'show'])->name('api.days.show');
    Route::put('/days/{date}', [DayController::class, 'update'])->name('api.days.update');

    // События дня. Эндпоинта «события на неделю» нет намеренно: сервер хранит правила, а раскрывает
    // их в конкретные дни клиент (см. EventController). sync — раньше wildcard-роутов, иначе
    // {event} перехватил бы «sync».
    Route::get('/events/sync', [EventController::class, 'sync'])->name('api.events.sync');
    Route::post('/events', [EventController::class, 'store'])->name('api.events.store');
    Route::put('/events/{event}', [EventController::class, 'update'])->name('api.events.update');
    Route::delete('/events/{event}', [EventController::class, 'destroy'])->name('api.events.destroy');
});
