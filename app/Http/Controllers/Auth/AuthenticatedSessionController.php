<?php

namespace App\Http\Controllers\Auth;

use App\Auth\DeviceTokens;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;

class AuthenticatedSessionController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json([
            'user' => $request->user()->only(['id', 'name', 'email', 'timezone']),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
        ]);

        // Запоминаем всегда: это личный дневник на своём устройстве, и выбрасывать человека из
        // сессии по таймауту здесь незачем — тем более что приложение ставится как PWA и должно
        // открываться сразу рабочим. Отдельной галочки в интерфейсе поэтому нет.
        if (!Auth::attempt($credentials, true)) {
            throw ValidationException::withMessages([
                'email' => 'Неверный email или пароль.',
            ]);
        }

        $request->session()->regenerate();

        return $this->show($request);
    }

    public function destroy(Request $request): Response
    {
        // Пользователя и токен этого устройства забираем до logout() — после него $request->user()
        // уже пуст. Сам logout() серверную запись не трогает (см. DeviceRememberUserProvider),
        // он только забывает cookie в этом браузере, поэтому гасим её здесь явно — и только её:
        // на остальных устройствах вход сохраняется.
        $user = $request->user();

        if ($user !== null) {
            DeviceTokens::revokeCurrent($user, $request);
        }

        Auth::guard('web')->logout();

        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent();
    }
}
