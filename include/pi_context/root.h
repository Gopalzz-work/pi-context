#ifndef PC_ROOT_H
#define PC_ROOT_H

#include <stdbool.h>

enum { PC_PATH = 8192 };
typedef struct {
    char path[PC_PATH];
    bool git;
    bool shared;
    bool personal;
} pc_project;

typedef enum { PC_OK, PC_PATH_ERROR, PC_IO_ERROR } pc_status;

/* Borrow a normalized absolute UTF-8 directory with forward slashes.
 * The caller owns the result. Use it only on PC_OK. */
pc_status pc_find_root(const char *cwd, pc_project *result);

#endif
