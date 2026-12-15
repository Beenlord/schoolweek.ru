<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class RegisteredUserController extends Controller
{
    public function secretQuestions(): JsonResponse
    {
        return response()->json([
            'secretQuestions' => config('secret_questions.list'),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users'],
            'password' => ['required', 'confirmed', Password::defaults()],
            'timezone' => ['required', 'timezone'],
            'secret_question' => ['required', 'string', Rule::in(config('secret_questions.list'))],
            'secret_answer' => ['required', 'string'],
        ]);

        $user = User::create($validated);

        // С remember, как и обычный вход (см. AuthenticatedSessionController::store): иначе
        // только что зарегистрировавшийся пользователь — единственный, кого приложение забывает
        // по истечении сессии.
        Auth::login($user, true);
        $request->session()->regenerate();

        return response()->json([
            'user' => $user->only(['id', 'name', 'email', 'timezone']),
        ], 201);
    }
}
