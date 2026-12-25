cmake_minimum_required(VERSION 3.21)
project(RateAnything LANGUAGES CXX VERSION 0.1.0)

set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# ------------------------------------------------------------
# Dependencies (CPM)
# ------------------------------------------------------------

include(cmake/CPM.cmake)

# saucer-fill decides whether to polyfill std::jthread / move_only_function / views::join_with by
# compiling AND LINKING a test program. Configure without the MSVC environment (VS Code's CMake
# Tools with no kit selected) and that link fails for want of the CRT, so fill concludes the types
# are missing and redeclares them into namespace std -- every build then dies on
# "C2874: multiple declaration of 'std::jthread'". MSVC 19.40+ has all three, so don't ask.
if(MSVC AND MSVC_VERSION GREATER_EQUAL 1940)
    set(fill_replacements "" CACHE STRING "Standard library features to polyfill" FORCE)
endif()

CPMAddPackage(
    NAME           saucer
    GIT_TAG ver/8.2.0
    GIT_REPOSITORY "https://github.com/saucer/saucer"
)

if(WIN32)
    include(FetchContent)
    FetchContent_Declare(
        velopack
        URL https://github.com/velopack/velopack/releases/download/1.2.161/velopack_libc_1.2.161.zip
        URL_HASH SHA256=31de8f2cf05a47bd5328a9f98b0c41aec1582156f6075f1058b26941f7f17c20
        DOWNLOAD_EXTRACT_TIMESTAMP TRUE
    )
    FetchContent_MakeAvailable(velopack)
endif()

# ------------------------------------------------------------
# Executable
# ------------------------------------------------------------

add_executable(RateAnything)
target_sources(RateAnything PRIVATE app/main.cpp)

if(WIN32)
    enable_language(RC)
    target_sources(RateAnything PRIVATE app/resources/app.rc app/pictures.cpp)
    target_link_libraries(RateAnything PRIVATE winhttp)
    # WebView2.h, which saucer downloads for itself: main.cpp turns off the webview's zoom
    target_include_directories(RateAnything PRIVATE
        ${saucer_BINARY_DIR}/nuget/packages/Microsoft.Web.WebView2.${saucer_webview2_version}/build/native/include)
    # RC deps are not scanned by the generator, so .ico edits alone would not relink
    set_property(SOURCE app/resources/app.rc PROPERTY OBJECT_DEPENDS
        ${CMAKE_CURRENT_SOURCE_DIR}/app/resources/app.ico)
endif()

target_compile_features(RateAnything PRIVATE cxx_std_23)
set_target_properties(RateAnything PROPERTIES CXX_STANDARD 23 CXX_STANDARD_REQUIRED ON)

target_link_libraries(RateAnything PRIVATE saucer::saucer)

if(WIN32)
    target_include_directories(RateAnything PRIVATE "${velopack_SOURCE_DIR}/include")
    target_link_libraries(RateAnything PRIVATE "${velopack_SOURCE_DIR}/lib/velopack_libc_win_x64_msvc.dll.lib")
    add_custom_command(TARGET RateAnything POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "${velopack_SOURCE_DIR}/lib/velopack_libc_win_x64_msvc.dll"
            "$<TARGET_FILE_DIR:RateAnything>/velopack_libc.dll"
    )
endif()

# ------------------------------------------------------------
# Frontend
# ------------------------------------------------------------
# Off: the window loads http://localhost:5173, so `npm run dev` has to be running.
# On: frontend/dist is compiled into the executable and served from it, which is the
# only build that works on a machine without this repo. Vite writes stable bundle
# names, so `npm run build` then `cmake --build` is enough; re-run cmake itself only
# when the build produces a file that did not exist before (a new lazy chunk), since
# the file list is globbed at configure time.
option(RA_EMBED_FRONTEND "Compile frontend/dist into the executable" OFF)

if(RA_EMBED_FRONTEND)
    if(NOT EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/frontend/dist/index.html")
        message(FATAL_ERROR "RA_EMBED_FRONTEND is ON but frontend/dist/index.html is missing. Run `npm run build` in frontend/ first.")
    endif()
    # DESTINATION is explicit because saucer_embed resolves it against the *source*
    # dir, which would drop generated C++ into the repo.
    saucer_embed("frontend/dist" TARGET RateAnything DESTINATION "${CMAKE_CURRENT_BINARY_DIR}/embedded")
    target_link_libraries(RateAnything PRIVATE saucer::embedded)
    target_compile_definitions(RateAnything PRIVATE RA_EMBED_FRONTEND)

    # No console window. A console app is handed one by Windows and dies when it is
    # closed, which is fine while developing — stderr has somewhere to go — and wrong
    # for something installed. /ENTRY keeps plain main() instead of needing WinMain.
    set_target_properties(RateAnything PROPERTIES WIN32_EXECUTABLE TRUE)
    if(MSVC)
        target_link_options(RateAnything PRIVATE "/ENTRY:mainCRTStartup")
    endif()
endif()