#include "pictures.hpp"

#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <winhttp.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <condition_variable>
#include <format>
#include <fstream>
#include <mutex>
#include <thread>
#include <utility>

namespace fs = std::filesystem;
using namespace std::chrono_literals;

namespace
{
    constexpr std::size_t MAX_PICTURE = 10 * 1024 * 1024;
    /// Two at a time with a pause after each: YGOPRODeck blocks whoever passes 20 requests a second.
    constexpr int WORKERS = 2;
    constexpr auto PAUSE  = 120ms;

    /// No SVG: it can carry scripts and links of its own.
    constexpr std::array<std::pair<const char *, const char *>, 5> KINDS{{
        {"image/jpeg", ".jpg"},
        {"image/png", ".png"},
        {"image/webp", ".webp"},
        {"image/gif", ".gif"},
        {"image/avif", ".avif"},
    }};

    struct closer
    {
        void operator()(void *h) const { WinHttpCloseHandle(h); }
    };
    using handle = std::unique_ptr<void, closer>;

    std::uint64_t fnv(const std::string &text, std::uint64_t hash)
    {
        for (const unsigned char c : text)
            hash = (hash ^ c) * 1099511628211ULL;
        return hash;
    }

    /// The name becomes a folder, so nothing that could climb out of the root gets through.
    bool safe_name(const std::string &name)
    {
        return !name.empty() && name.size() <= 80 && name.front() != '.' &&
               name.find("..") == std::string::npos && name.back() != '.' &&
               std::ranges::all_of(name, [](char c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '.'; });
    }

    std::optional<picture_cache::picture> download(const std::string &url)
    {
        // only plain ASCII: the app hands over what URL.href made of it
        if (url.size() > 2000 || std::ranges::any_of(url, [](unsigned char c) { return c <= 32 || c >= 127; }))
            return std::nullopt;
        const std::wstring wide(url.begin(), url.end());

        URL_COMPONENTS parts{};
        parts.dwStructSize      = sizeof(parts);
        parts.dwHostNameLength  = 1;
        parts.dwUrlPathLength   = 1;
        parts.dwExtraInfoLength = 1;
        if (!WinHttpCrackUrl(wide.c_str(), 0, 0, &parts) || parts.nScheme != INTERNET_SCHEME_HTTPS)
            return std::nullopt;
        const std::wstring host(parts.lpszHostName, parts.dwHostNameLength);
        std::wstring path(parts.lpszUrlPath, parts.dwUrlPathLength + parts.dwExtraInfoLength);
        path = path.substr(0, path.find(L'#'));

        const handle session{WinHttpOpen(L"RateAnything", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, nullptr, nullptr, 0)};
        if (!session)
            return std::nullopt;
        WinHttpSetTimeouts(session.get(), 8000, 8000, 8000, 15000);
        const handle connection{WinHttpConnect(session.get(), host.c_str(), parts.nPort, 0)};
        if (!connection)
            return std::nullopt;
        const handle request{WinHttpOpenRequest(connection.get(), L"GET", path.c_str(), nullptr, nullptr, nullptr, WINHTTP_FLAG_SECURE)};
        if (!request)
            return std::nullopt;

        // a redirect could lead to a website the add-on never listed
        DWORD never = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
        WinHttpSetOption(request.get(), WINHTTP_OPTION_REDIRECT_POLICY, &never, sizeof(never));
        DWORD off = WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
        WinHttpSetOption(request.get(), WINHTTP_OPTION_DISABLE_FEATURE, &off, sizeof(off));

        if (!WinHttpSendRequest(request.get(), nullptr, 0, nullptr, 0, 0, 0) || !WinHttpReceiveResponse(request.get(), nullptr))
            return std::nullopt;

        DWORD status = 0, length = sizeof(status);
        if (!WinHttpQueryHeaders(request.get(), WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &status, &length, nullptr) || status != 200)
            return std::nullopt;

        wchar_t type[128]{};
        length = sizeof(type) - sizeof(wchar_t);
        if (!WinHttpQueryHeaders(request.get(), WINHTTP_QUERY_CONTENT_TYPE, nullptr, type, &length, nullptr))
            return std::nullopt;
        std::string mime;
        for (const wchar_t *c = type; *c && *c != L';' && *c != L' '; ++c)
            mime += *c < 128 ? static_cast<char>(std::tolower(static_cast<int>(*c))) : '?';
        if (std::ranges::none_of(KINDS, [&](const auto &k) { return mime == k.first; }))
            return std::nullopt;

        picture_cache::picture out{.bytes = {}, .mime = mime};
        for (;;)
        {
            std::array<std::uint8_t, 65536> chunk;
            DWORD got = 0;
            if (!WinHttpReadData(request.get(), chunk.data(), static_cast<DWORD>(chunk.size()), &got))
                return std::nullopt;
            if (!got)
                break;
            if (out.bytes.size() + got > MAX_PICTURE)
                return std::nullopt;
            out.bytes.insert(out.bytes.end(), chunk.begin(), chunk.begin() + got);
        }
        return out.bytes.empty() ? std::nullopt : std::optional{std::move(out)};
    }

    std::optional<std::vector<std::uint8_t>> read(const fs::path &file)
    {
        std::ifstream in(file, std::ios::binary | std::ios::ate);
        if (!in)
            return std::nullopt;
        const auto size = static_cast<std::streamoff>(in.tellg());
        if (size <= 0)
            return std::nullopt;
        std::vector<std::uint8_t> bytes(static_cast<std::size_t>(size));
        in.seekg(0);
        in.read(reinterpret_cast<char *>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
        return in && !bytes.empty() ? std::optional{std::move(bytes)} : std::nullopt;
    }
} // namespace

struct picture_cache::state
{
    struct job
    {
        std::string addon, url;
        answer done;
    };
    struct entry
    {
        fs::path path;
        std::uintmax_t size;
        fs::file_time_type seen;
    };

    fs::path root;
    std::uintmax_t limit;

    std::mutex queue_mu;
    std::condition_variable wake;
    std::vector<job> jobs;
    bool stopping{false};

    /// Guards the files and `total`.
    std::mutex disk_mu;
    std::optional<std::uintmax_t> total;

    std::vector<entry> files() const
    {
        std::vector<entry> all;
        std::error_code ec;
        for (auto it = fs::recursive_directory_iterator(root, ec); !ec && it != fs::recursive_directory_iterator(); it.increment(ec))
        {
            std::error_code own;
            if (!it->is_regular_file(own))
                continue;
            const auto size = it->file_size(own);
            if (own) // the size is then the largest number there is, and would empty the folder
                continue;
            const auto seen = it->last_write_time(own);
            if (!own)
                all.push_back({it->path(), size, seen});
        }
        return all;
    }

    std::uintmax_t measured()
    {
        if (!total)
        {
            total = 0;
            for (const auto &f : files())
                *total += f.size;
        }
        return *total;
    }

    fs::path choice() const
    {
        auto file = root;
        file += "-limit";
        return file;
    }

    void make_room()
    {
        if (!limit || measured() <= limit)
            return;
        auto all = files();
        std::ranges::sort(all, {}, &entry::seen);
        std::uintmax_t left = 0;
        for (const auto &f : all)
            left += f.size;
        // a tenth more than needed, so this doesn't run again for every next picture
        for (const auto &f : all)
        {
            if (left <= limit - limit / 10)
                break;
            std::error_code ec;
            if (fs::remove(f.path, ec))
                left -= f.size;
        }
        total = left;
    }

    std::optional<picture> cached(const fs::path &base)
    {
        std::lock_guard lock(disk_mu);
        for (const auto &[mime, ext] : KINDS)
        {
            auto file = base;
            file += ext;
            if (auto bytes = read(file))
            {
                std::error_code ec;
                fs::last_write_time(file, fs::file_time_type::clock::now(), ec); // "last seen"
                return picture{std::move(*bytes), mime};
            }
        }
        return std::nullopt;
    }

    void keep(const fs::path &base, const picture &pic)
    {
        std::lock_guard lock(disk_mu);
        measured();
        std::error_code ec;
        fs::create_directories(base.parent_path(), ec);
        auto file = base;
        file += std::ranges::find_if(KINDS, [&](const auto &k) { return pic.mime == k.first; })->second;
        auto part = base;
        part += std::format(".{}.part", GetCurrentThreadId());
        {
            std::ofstream out(part, std::ios::binary | std::ios::trunc);
            out.write(reinterpret_cast<const char *>(pic.bytes.data()), static_cast<std::streamsize>(pic.bytes.size()));
            if (!out.flush())
            {
                out.close();
                fs::remove(part, ec); // the disk is full: the picture still shows, it just isn't kept
                return;
            }
        }
        const bool again = fs::exists(file, ec);
        fs::rename(part, file, ec);
        if (ec)
        {
            fs::remove(part, ec);
            return;
        }
        if (!again)
            *total += pic.bytes.size();
        make_room();
    }

    void work()
    {
        for (;;)
        {
            job next;
            {
                std::unique_lock lock(queue_mu);
                wake.wait(lock, [&] { return stopping || !jobs.empty(); });
                if (stopping)
                    return;
                // newest first: the page being looked at doesn't wait for the ones already left
                next = std::move(jobs.back());
                jobs.pop_back();
            }
            std::optional<picture> pic;
            try
            {
                const auto base = root / next.addon / std::format("{:016x}{:016x}", fnv(next.url, 14695981039346656037ULL), fnv(next.url, 1099511628211ULL));
                pic             = cached(base);
                if (!pic)
                {
                    pic = download(next.url);
                    if (pic)
                        keep(base, *pic);
                    std::this_thread::sleep_for(PAUSE);
                }
            }
            catch (const std::exception &)
            {
                pic.reset();
            }
            next.done(std::move(pic));
        }
    }
};

picture_cache::picture_cache(fs::path root, std::uintmax_t limit) : m_state(std::make_shared<state>())
{
    m_state->root  = std::move(root);
    m_state->limit = limit;
    if (std::uintmax_t chosen{}; std::ifstream(m_state->choice()) >> chosen)
        m_state->limit = chosen;
    // detached, holding the state: closing the app must not wait for a slow website
    for (int i = 0; i < WORKERS; ++i)
        std::thread([s = m_state] { s->work(); }).detach();
}

picture_cache::~picture_cache()
{
    std::lock_guard lock(m_state->queue_mu);
    m_state->stopping = true;
    m_state->jobs.clear();
    m_state->wake.notify_all();
}

void picture_cache::get(std::string addon, std::string url, answer done)
{
    if (!safe_name(addon))
        return done(std::nullopt);
    std::lock_guard lock(m_state->queue_mu);
    m_state->jobs.push_back({std::move(addon), std::move(url), std::move(done)});
    m_state->wake.notify_one();
}

std::uintmax_t picture_cache::size()
{
    std::lock_guard lock(m_state->disk_mu);
    return m_state->measured();
}

void picture_cache::clear()
{
    std::lock_guard lock(m_state->disk_mu);
    std::error_code ec;
    fs::remove_all(m_state->root, ec);
    m_state->total.reset();
}

std::uintmax_t picture_cache::limit()
{
    std::lock_guard lock(m_state->disk_mu);
    return m_state->limit;
}

void picture_cache::set_limit(std::uintmax_t limit)
{
    std::lock_guard lock(m_state->disk_mu);
    m_state->limit = limit;
    std::error_code ec;
    fs::create_directories(m_state->root.parent_path(), ec);
    std::ofstream(m_state->choice(), std::ios::trunc) << limit;
    m_state->make_room();
}
