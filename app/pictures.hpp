#pragma once

#include <cstdint>
#include <filesystem>
#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <vector>

/// The add-ons' pictures, downloaded once and then read from disk. A folder per add-on;
/// past the limit the ones not seen for longest go first.
class picture_cache
{
  public:
    struct picture
    {
        std::vector<std::uint8_t> bytes;
        std::string mime;
    };
    using answer = std::function<void(std::optional<picture>)>;

    /// `limit` in bytes, until someone chooses another; 0 is no limit.
    picture_cache(std::filesystem::path root, std::uintmax_t limit);
    ~picture_cache();

    /// Answers on one of the cache's own threads, with nothing when there is no picture to give.
    void get(std::string addon, std::string url, answer done);
    std::uintmax_t size();
    void clear();
    std::uintmax_t limit();
    /// Kept for the next start, in a file beside the folder.
    void set_limit(std::uintmax_t limit);

  private:
    struct state;
    std::shared_ptr<state> m_state;
};
