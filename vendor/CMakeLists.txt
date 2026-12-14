# c-cpp reads the compilation database. Limit this setting to third-party targets.
set(CMAKE_EXPORT_COMPILE_COMMANDS OFF)

add_library(yyjson STATIC yyjson/yyjson.c)
target_include_directories(yyjson SYSTEM PUBLIC yyjson)
target_compile_definitions(yyjson PUBLIC YYJSON_DISABLE_NON_STANDARD=1 YYJSON_DISABLE_FILE=1)
