<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: routes_path('api.php'),
    )
    ->withMiddleware(function (Middleware $middleware) {
        // PHP-FPM доступен только Caddy внутри сети Compose. Публичный прокси
        // передаёт исходные host и HTTPS через X-Forwarded-*.
        $middleware->trustProxies(at: '*', headers: Request::HEADER_X_FORWARDED_FOR
            | Request::HEADER_X_FORWARDED_HOST
            | Request::HEADER_X_FORWARDED_PORT
            | Request::HEADER_X_FORWARDED_PROTO);

        $middleware->statefulApi();
        $middleware->redirectGuestsTo('/login');
        $middleware->trimStrings(except: [
            'content', 'days.*.content', 'days.*.baseContent',
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions) {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api', 'api/*') || $request->expectsJson()
        );
    })
    ->create();
