/* Стабы MSVC CRT locale для windows-gnu цели zig: libcxx ссылается на
   _create_locale/_free_locale (dllimport), которых нет в mingw import libs.
   Возвращаем статичный dummy-объект: webview не использует CRT-локали. */
#include <stddef.h>

struct hopify_dummy_locale { long magic; };
static struct hopify_dummy_locale g_locale = { 0x484f5031 };

void *_create_locale(int category, const char *locale) {
  (void)category; (void)locale;
  return &g_locale;
}
void _free_locale(void *loc) { (void)loc; }

/* Указатели импорта, которые ожидает dllimport-вызывающий код */
void *__imp__create_locale = (void *)_create_locale;
void *__imp__free_locale = (void *)_free_locale;
