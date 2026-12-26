/* Minimal shim for the Windows SDK EventToken.h (not shipped with mingw/zig libc).
   WebView2.h only needs the EventRegistrationToken typedef. Layout matches the SDK. */
#pragma once
#include <windef.h>

#ifndef _EVENTTOKEN_DEFINED
#define _EVENTTOKEN_DEFINED

typedef struct EventRegistrationToken {
  INT64 value;
} EventRegistrationToken;

#endif /* _EVENTTOKEN_DEFINED */
