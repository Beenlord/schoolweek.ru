<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureAccountMatches
{
    public function handle(Request $request, Closure $next): Response
    {
        $account = $request->header('X-Account-Id');

        // Другая вкладка могла сменить cookie-сессию после того, как этот
        // экземпляр приложения открыл локальную очередь конкретного аккаунта.
        if ($account !== null && $account !== (string) $request->user()->getAuthIdentifier()) {
            return response()->json([
                'code' => 'account_changed',
                'message' => 'Аккаунт в браузере сменился. Войдите снова.',
            ], 409);
        }

        return $next($request);
    }
}
