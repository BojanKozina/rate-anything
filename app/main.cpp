#include <saucer/smartview.hpp>
#include <saucer/window.hpp>

#ifdef RA_EMBED_FRONTEND
#include <saucer/embedded/all.hpp>
#endif

coco::stray start(saucer::application *app)
{
    auto window  = saucer::window::create(app).value();
    auto webview = saucer::smartview::create({.window = window});

    const saucer::color background_color{0x0B, 0x09, 0x09, 0xFF};
    const saucer::size  min_window_size{800, 600};

    window->set_min_size(min_window_size);
    window->set_decorations(saucer::window::decoration::partial);
    window->set_background(background_color);
    webview->set_background(background_color);

#ifdef RA_EMBED_FRONTEND
    // Configured with -DRA_EMBED_FRONTEND=ON: frontend/dist is compiled into the
    // binary, so the app runs with no dev server and nothing of ours hosted anywhere.
    // Dev tools stay off here; this is the build that gets handed to someone else.
    webview->embed(saucer::embedded::all());
    webview->serve("/index.html");
#else
    // Default build: the Vite dev server, with dev tools, for working on the frontend.
    webview->set_dev_tools(true);
    webview->set_url("http://localhost:5173/");
#endif

    webview->on<saucer::webview::event::load>([&](auto) { window->show(); });

    co_await app->finish();
}

int main()
{
    return saucer::application::create({.id = "rate-anything"})->run(start);
}
