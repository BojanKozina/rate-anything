#include <saucer/smartview.hpp>
#include <saucer/window.hpp>
#include <atomic>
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
#include <wrl/client.h>
#include <saucer/modules/stable/webview2.hpp>
#include <Velopack.hpp>

#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <optional>
#include "pictures.hpp"

namespace
{
    namespace fs = std::filesystem;

    /// Beside the installed app, not inside it: the installer owns that folder.
    std::optional<fs::path> data_folder()
    {
        wchar_t *local = nullptr;
        std::size_t n  = 0;
        if (_wdupenv_s(&local, &n, L"LOCALAPPDATA") || !local)
            return std::nullopt;
        const fs::path folder = fs::path(local) / L"RateAnythingData";
        std::free(local);
        return folder;
    }

#ifdef RA_EMBED_FRONTEND
    /// Where the login, the settings and the add-on ratings live. Saucer's own choice is the
    /// temp folder, which Windows and cleaning tools empty, so up to 0.4.0 it all sat there.
    std::optional<fs::path> storage_folder()
    {
        const auto data = data_folder();
        if (!data)
            return std::nullopt;
        const auto folder = *data / L"webview";
        std::error_code ec;
        if (fs::exists(folder, ec))
            return folder;
        // the name saucer 8.2.0 makes of the id "rate-anything"
        const auto old = fs::temp_directory_path(ec) / L"saucer-55cc1948f1c27afaeb7226f67b904998f23e82476ba0df8a65dd25fd6d78e2";
        fs::create_directories(*data, ec);
        if (!fs::exists(old, ec))
            return folder;
        // a folder can't be moved to another drive, only copied; under another name until all of it is there
        if (old.root_name() != folder.root_name())
        {
            const auto half = *data / L"webview-copying";
            fs::remove_all(half, ec);
            fs::copy(old, half, fs::copy_options::recursive, ec);
            if (!ec)
                fs::rename(half, folder, ec);
            if (!ec)
                return folder;
            fs::remove_all(half, ec);
            return old;
        }
        // right after an update the previous version may still be letting go of it
        for (int i = 0; i < 15; ++i)
        {
            fs::rename(old, folder, ec);
            if (!ec)
                return folder;
            std::this_thread::sleep_for(std::chrono::milliseconds(200));
        }
        return old; // nobody gets signed out over this; the next start tries again
    }
#endif
} // namespace
#endif

/// Said out loud: without it the app just never appears.
void cannot_start()
{
#ifdef _WIN32
    MessageBoxW(nullptr,
                L"RateAnything needs Microsoft Edge WebView2, and it could not be started.\n\n"
                L"Install the WebView2 Runtime from microsoft.com, then open RateAnything again.",
                L"RateAnything", MB_OK | MB_ICONERROR);
#endif
}

coco::stray start(saucer::application *app)
{
    auto made = saucer::window::create(app);
    if (!made)
    {
        cannot_start();
        app->quit();
        co_return;
    }
    auto window = std::move(*made);
#if defined(_WIN32) && defined(RA_EMBED_FRONTEND)
    auto webview = saucer::smartview::create({.window = window, .storage_path = storage_folder()});
#else
    auto webview = saucer::smartview::create({.window = window});
#endif

    // no WebView2 on this computer
    if (!webview)
    {
        cannot_start();
        app->quit();
        co_return;
    }

    const saucer::color background_color{0x0B, 0x09, 0x09, 0xFF};
    const saucer::size  min_window_size{960, 640};

    window->set_title("RateAnything");
    window->set_min_size(min_window_size);
    window->set_decorations(saucer::window::decoration::partial);
    window->set_background(background_color);
    webview->set_background(background_color);

#ifdef _WIN32
    // no zooming: not with Ctrl and the wheel, not with two fingers. The keys for it are off in saucer.
    const Microsoft::WRL::ComPtr<ICoreWebView2> view{webview->native().webview};
    Microsoft::WRL::ComPtr<ICoreWebView2Settings> settings;
    if (view && SUCCEEDED(view->get_Settings(&settings)))
    {
        settings->put_IsZoomControlEnabled(false);
        if (Microsoft::WRL::ComPtr<ICoreWebView2Settings5> pinch; SUCCEEDED(settings.As(&pinch)))
            pinch->put_IsPinchZoomEnabled(false);
    }
#endif

#ifdef _WIN32
    struct AppGuard
    {
        std::mutex mu;
        bool alive{true};
        std::atomic<bool> updating{false};
    };
    auto guard = std::make_shared<AppGuard>();

    // rapic://p/<add-on>?<picture address, encoded>; the page only asks for listed websites
    std::error_code no_temp; // a broken temp folder must not stop the app
    auto pictures = std::make_shared<picture_cache>(
        data_folder().value_or(fs::temp_directory_path(no_temp) / L"RateAnythingData") / L"pictures", 500ull * 1024 * 1024);
    webview->handle_scheme("rapic", [app, pictures, guard](saucer::scheme::request request, saucer::scheme::executor exec) {
        const auto raw   = request.url().string();
        const auto start = raw.find("://p/");
        const auto mark  = raw.find('?');
        if (start == std::string::npos || mark == std::string::npos || mark < start + 5)
            return exec.reject(saucer::scheme::error::invalid);
        std::string address;
        for (std::size_t i = mark + 1; i < raw.size(); ++i)
        {
            const auto hex = [](char c) { return c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : -1; };
            if (raw[i] == '%' && i + 2 < raw.size() && hex(raw[i + 1]) >= 0 && hex(raw[i + 2]) >= 0)
            {
                address += static_cast<char>(hex(raw[i + 1]) * 16 + hex(raw[i + 2]));
                i += 2;
            }
            else
                address += raw[i];
        }
        pictures->get(raw.substr(start + 5, mark - start - 5), std::move(address), [app, guard, exec](std::optional<picture_cache::picture> pic) {
            std::lock_guard lock(guard->mu);
            if (!guard->alive)
                return;
            app->post([guard, exec, pic = std::move(pic)]() mutable {
                std::lock_guard lock(guard->mu);
                if (!guard->alive)
                    return;
                if (!pic)
                    return exec.reject(saucer::scheme::error::not_found);
                exec.resolve({.data    = saucer::stash::from(std::move(pic->bytes)),
                              .mime    = pic->mime,
                              .headers = {{"Cache-Control", "private, max-age=3600"}, {"Access-Control-Allow-Origin", "*"}}});
            });
        });
    });
    webview->expose("pictures_size", [pictures] { return static_cast<double>(pictures->size()); });
    // in megabytes, 0 for no limit
    webview->expose("pictures_limit", [pictures] { return static_cast<double>(pictures->limit() / (1024 * 1024)); });
    webview->expose("pictures_set_limit", [pictures](double megabytes) {
        pictures->set_limit(megabytes > 0 ? static_cast<std::uintmax_t>(megabytes) * 1024 * 1024 : 0);
        return true;
    });
    webview->expose("pictures_clear", [pictures] {
        pictures->clear();
        return true;
    });
#endif

#ifdef RA_EMBED_FRONTEND
    webview->embed(saucer::embedded::all());
    webview->serve("/index.html");
#else
    webview->set_dev_tools(true);
    webview->set_url("http://localhost:5173/");
#endif

#ifdef _WIN32
    // The worker thread can outlive the event loop; it only hands results back via
    // app->post while the app is still alive, and resolve/quit run on the main thread.
    auto updater = [app, guard](saucer::executor<std::string> exec, bool install) {
        // one at a time: two would write into the same download
        if (guard->updating.exchange(true))
            return exec.resolve("error:An update is already on its way.");
        std::thread([app, guard, install, exec = std::move(exec)]() mutable {
            auto finish = [&](std::string result, bool restart) {
                guard->updating = false;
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
                if (!install)
                {
                    finish("available:" + update->TargetFullRelease.Version, false);
                    return;
                }
                manager.DownloadUpdates(*update);
                {
                    // closed meanwhile: it must not open again by itself
                    std::lock_guard lock(guard->mu);
                    if (!guard->alive)
                        return;
                    manager.WaitExitThenApplyUpdates(*update, true, true);
                }
                finish("restarting", true);
            }
            catch (const std::exception &e)
            {
                finish(std::string("error:") + e.what(), false);
            }
        }).detach();
    };
    webview->expose("check_for_update", [updater](saucer::executor<std::string> exec) { updater(std::move(exec), false); });
    webview->expose("check_and_install_update", [updater](saucer::executor<std::string> exec) { updater(std::move(exec), true); });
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
            // still hidden when its page never loaded
            ShowWindow(existing, IsIconic(existing) ? SW_RESTORE : SW_SHOW);
            SetForegroundWindow(existing);
        }
        CloseHandle(mutex);
        return 0;
    }
#endif

    // has to happen before the first window
    saucer::webview::register_scheme("rapic");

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
