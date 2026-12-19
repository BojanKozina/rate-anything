#include <saucer/smartview.hpp>
#include <saucer/window.hpp>
#include <memory>
#include <mutex>
#include <string>
#include <thread>

#ifdef RA_EMBED_FRONTEND
#include <saucer/embedded/all.hpp>
#endif

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <Velopack.hpp>
#endif

coco::stray start(saucer::application *app)
{
    auto window  = saucer::window::create(app).value();
    auto webview = saucer::smartview::create({.window = window});

    const saucer::color background_color{0x0B, 0x09, 0x09, 0xFF};
    const saucer::size  min_window_size{960, 640};

    window->set_title("RateAnything");
    window->set_min_size(min_window_size);
    window->set_decorations(saucer::window::decoration::partial);
    window->set_background(background_color);
    webview->set_background(background_color);

    webview->inject({
        .code = R"js(
            (() => {
                const KEY = 'ra:zoom';
                const MIN = 0.7, MAX = 1.6, STEP = 0.1;
                let zoom = parseFloat(localStorage.getItem(KEY) || '1');

                const apply = (val) => {
                    zoom = Math.min(MAX, Math.max(MIN, Math.round(val * 100) / 100));
                    document.documentElement.style.zoom = String(zoom);
                    localStorage.setItem(KEY, String(zoom));
                };

                if (zoom !== 1) apply(zoom);

                window.addEventListener('keydown', (e) => {
                    if (!(e.ctrlKey || e.metaKey)) return;
                    if (e.key === '=' || e.key === '+') { e.preventDefault(); apply(zoom + STEP); }
                    else if (e.key === '-') { e.preventDefault(); apply(zoom - STEP); }
                    else if (e.key === '0') { e.preventDefault(); apply(1); }
                }, { passive: false });

                window.addEventListener('wheel', (e) => {
                    if (!(e.ctrlKey || e.metaKey)) return;
                    e.preventDefault();
                    apply(zoom + (e.deltaY < 0 ? STEP : -STEP));
                }, { passive: false });
            })();
        )js",
        .run_at = saucer::script::time::ready,
    });

#ifdef RA_EMBED_FRONTEND
    webview->embed(saucer::embedded::all());
    webview->serve("/index.html");
#else
    webview->set_dev_tools(true);
    webview->set_url("http://localhost:5173/");
#endif

#ifdef _WIN32
    struct UpdateGuard
    {
        std::mutex mu;
        bool alive{true};
    };
    auto guard = std::make_shared<UpdateGuard>();

    // The worker thread can outlive the event loop; it only hands results back via
    // app->post while the app is still alive, and resolve/quit run on the main thread.
    webview->expose("check_and_install_update", [app, guard](saucer::executor<std::string> exec) {
        std::thread([app, guard, exec = std::move(exec)]() mutable {
            auto finish = [&](std::string result, bool restart) {
                std::lock_guard lock(guard->mu);
                if (!guard->alive)
                    return;
                app->post([app, guard, exec = std::move(exec), result = std::move(result), restart]() mutable {
                    std::lock_guard lock(guard->mu);
                    if (!guard->alive)
                        return;
                    exec.resolve(result);
                    if (restart)
                        app->quit();
                });
            };
            try
            {
                auto source = std::make_unique<Velopack::GithubSource>("https://github.com/BojanKozina/rate-anything");
                Velopack::UpdateManager manager(std::move(source));
                auto update = manager.CheckForUpdates();
                if (!update)
                {
                    finish("up_to_date", false);
                    return;
                }
                manager.DownloadUpdates(*update);
                manager.WaitExitThenApplyUpdates(*update, true, true);
                finish("restarting", true);
            }
            catch (const std::exception &e)
            {
                finish(std::string("error:") + e.what(), false);
            }
        }).detach();
    });
#endif

    webview->on<saucer::webview::event::load>([&](auto) { window->show(); });

    co_await app->finish();

#ifdef _WIN32
    {
        std::lock_guard lock(guard->mu);
        guard->alive = false;
    }
#endif
}

int main()
{
#ifdef _WIN32
    Velopack::VelopackApp::Build().Run();

    HANDLE mutex = CreateMutexW(nullptr, TRUE, L"Local\\RateAnythingSingleInstanceMutex");
    if (mutex && GetLastError() == ERROR_ALREADY_EXISTS)
    {
        HWND existing = FindWindowW(nullptr, L"RateAnything");
        if (existing)
        {
            if (IsIconic(existing))
            {
                ShowWindow(existing, SW_RESTORE);
            }
            SetForegroundWindow(existing);
        }
        CloseHandle(mutex);
        return 0;
    }
#endif

    const int result = saucer::application::create({.id = "rate-anything"})->run(start);

#ifdef _WIN32
    if (mutex)
    {
        ReleaseMutex(mutex);
        CloseHandle(mutex);
    }
#endif

    return result;
}
